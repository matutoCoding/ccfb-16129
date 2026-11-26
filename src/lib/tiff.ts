export interface DecodedTiff {
  width: number;
  height: number;
  data: Uint16Array;
  bitsPerSample: number;
  compression: number;
  photometric: number;
}

interface TiffTags {
  width: number;
  height: number;
  bits: number;
  compression: number;
  photometric: number;
  strips: number[];
  byteCounts: number[];
  samplesPerPixel: number;
  sampleFormat: number;
}

/** Decode common uncompressed / PackBits / LZW grayscale TIFF files. */
export function decodeTiff(buffer: ArrayBuffer): DecodedTiff {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8) throw new Error('文件太短，不是 TIFF');
  const little = bytes[0] === 0x49 && bytes[1] === 0x49;
  if (!little && !(bytes[0] === 0x4d && bytes[1] === 0x4d)) throw new Error('TIFF 字节序标记无效');
  const dv = new DataView(buffer);
  const magic = dv.getUint16(2, little);
  if (magic !== 42) throw new Error(`暂只支持 Classic TIFF (magic=42)，收到 ${magic}`);
  const ifdOffset = dv.getUint32(4, little);
  const tags = readIfd(dv, bytes, ifdOffset, little);

  if (tags.samplesPerPixel !== 1) {
    // Still accept RGB-ish scientific exports by taking first sample later if needed.
    if (tags.samplesPerPixel < 1) throw new Error('无效 SamplesPerPixel');
  }
  if (![8, 16, 32].includes(tags.bits)) throw new Error(`暂不支持 ${tags.bits}-bit TIFF`);

  const raw = concatStrips(bytes, tags, little);
  let pixels: Uint8Array;
  if (tags.compression === 1) pixels = raw;
  else if (tags.compression === 32773) pixels = decodePackBits(raw);
  else if (tags.compression === 5) pixels = decodeLzw(raw);
  else throw new Error(`暂不支持 TIFF 压缩方式 ${tags.compression}，请在相机软件中改为无压缩/LZW/PackBits`);

  const expected = tags.width * tags.height * tags.samplesPerPixel * (tags.bits / 8);
  if (pixels.byteLength < expected) throw new Error(`TIFF 数据长度不足：${pixels.byteLength} < ${expected}`);

  const out = new Uint16Array(tags.width * tags.height);
  if (tags.bits === 16) {
    const view = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    for (let i = 0; i < out.length; i++) out[i] = view.getUint16(i * 2, little);
  } else if (tags.bits === 8) {
    for (let i = 0; i < out.length; i++) out[i] = pixels[i * tags.samplesPerPixel] * 257;
  } else {
    const view = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    for (let i = 0; i < out.length; i++) {
      const f = view.getFloat32(i * 4 * tags.samplesPerPixel, little);
      out[i] = Math.max(0, Math.min(65535, Math.round(f * 65535)));
    }
  }

  // Some camera TIFFs store photometric min-is-white; invert for PIV bright particles.
  if (tags.photometric === 0) {
    for (let i = 0; i < out.length; i++) out[i] = 65535 - out[i];
  }
  return { width: tags.width, height: tags.height, data: out, bitsPerSample: tags.bits, compression: tags.compression, photometric: tags.photometric };
}

function readIfd(dv: DataView, bytes: Uint8Array, offset: number, little: boolean): TiffTags {
  const count = dv.getUint16(offset, little);
  const getU16 = (o: number) => dv.getUint16(o, little);
  const getU32 = (o: number) => dv.getUint32(o, little);
  const tag: TiffTags = {
    width: 0, height: 0, bits: 1, compression: 1, photometric: 1,
    strips: [], byteCounts: [], samplesPerPixel: 1, sampleFormat: 1,
  };

  for (let e = 0; e < count; e++) {
    const p = offset + 2 + e * 12;
    const id = getU16(p);
    const type = getU16(p + 2);
    const n = getU32(p + 4);
    const valueOffset = p + 8;
    const readShort = (index = 0) => {
      // Inline if one SHORT, otherwise offset to array.
      if (n === 1 && index === 0) return getU16(valueOffset);
      const base = getU32(valueOffset);
      return getU16(base + index * 2);
    };
    const readLong = (index = 0) => {
      if (type === 3) return readShort(index);
      if (n === 1 && index === 0) return getU32(valueOffset);
      const base = getU32(valueOffset);
      return getU32(base + index * 4);
    };

    switch (id) {
      case 256: tag.width = readLong(); break;
      case 257: tag.height = readLong(); break;
      case 258: tag.bits = readShort(); break;
      case 259: tag.compression = readShort(); break;
      case 262: tag.photometric = readShort(); break;
      case 277: tag.samplesPerPixel = readShort(); break;
      case 339: tag.sampleFormat = readShort(); break;
      case 273:
        tag.strips = type === 3 && n === 1 ? [getU16(valueOffset)] : readNumberArray(dv, valueOffset, n, type, little, bytes);
        break;
      case 279:
        tag.byteCounts = type === 3 && n === 1 ? [getU16(valueOffset)] : readNumberArray(dv, valueOffset, n, type, little, bytes);
        break;
      case 278: break; // rows per strip not needed once strip byte counts exist
    }
  }
  if (!tag.width || !tag.height) throw new Error('TIFF 缺少宽/高标签');
  if (!tag.strips.length) throw new Error('TIFF 缺少 StripOffsets');
  if (!tag.byteCounts.length) tag.byteCounts = [tag.width * tag.height * Math.max(1, tag.bits / 8)];
  return tag;
}

function readNumberArray(dv: DataView, valueField: number, n: number, type: number, little: boolean, bytes: Uint8Array): number[] {
  const inlineBytes = type === 3 ? 2 * n : 4 * n;
  const base = inlineBytes <= 4 ? valueField : dv.getUint32(valueField, little);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (type === 3) out.push(dv.getUint16(base + i * 2, little));
    else out.push(dv.getUint32(base + i * 4, little));
  }
  void bytes;
  return out;
}

function concatStrips(bytes: Uint8Array, tags: TiffTags, little: boolean): Uint8Array {
  void little;
  const total = tags.byteCounts.reduce((a, b) => a + b, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (let i = 0; i < tags.strips.length; i++) {
    const off = tags.strips[i];
    const len = tags.byteCounts[i] ?? 0;
    out.set(bytes.subarray(off, off + len), pos);
    pos += len;
  }
  return out;
}

function decodePackBits(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < input.length) {
    let n = input[i++] as number;
    if (n > 127) n -= 256;
    if (n >= 0) {
      for (let k = 0; k <= n && i < input.length; k++) out.push(input[i++]);
    } else if (n !== -128) {
      const v = input[i++];
      for (let k = 0; k <= -n; k++) out.push(v);
    }
  }
  return Uint8Array.from(out);
}

function decodeLzw(input: Uint8Array): Uint8Array {
  // TIFF LZW is MSB-first and uses early code-length change (not PDF variant).
  const out: number[] = [];
  let bitPos = 0;
  const readBits = (bits: number) => {
    let v = 0;
    for (let b = 0; b < bits; b++) {
      const byteIndex = (bitPos >> 3);
      const bitIndex = 7 - (bitPos & 7);
      const bit = byteIndex < input.length ? (input[byteIndex] >> bitIndex) & 1 : 0;
      v = (v << 1) | bit;
      bitPos++;
    }
    return v;
  };

  let dict: number[][] = [];
  const reset = () => {
    dict = Array.from({ length: 256 }, (_, i) => [i]);
    dict[256] = [];
    dict[257] = [];
  };
  reset();
  let codeSize = 9;
  let prev: number[] | null = null;

  while (bitPos + codeSize <= input.length * 8) {
    const code = readBits(codeSize);
    if (code === 256) {
      reset(); codeSize = 9; prev = null; continue;
    }
    if (code === 257) break;
    let entry: number[];
    if (code < dict.length && dict[code]) entry = dict[code];
    else if (prev && code === dict.length) entry = [...prev, prev[0]];
    else throw new Error('LZW 解码遇到无效码');

    for (const b of entry) out.push(b);
    if (prev) dict.push([...prev, entry[0]]);
    prev = entry;
    if (dict.length === 511) codeSize = 10;
    else if (dict.length === 1023) codeSize = 11;
    else if (dict.length === 2047) codeSize = 12;
    if (dict.length >= 4096) {
      // Wait for clear code; adding beyond 4095 is invalid.
    }
  }
  return Uint8Array.from(out);
}

export interface PairedFiles {
  key: string;
  a?: File;
  b?: File;
}

export function pairTiffFiles(files: File[]): PairedFiles[] {
  const images = files.filter((f) => /\.tiff?$/i.test(f.name));
  const map = new Map<string, PairedFiles>();
  for (const file of images) {
    const base = file.name.replace(/\.tiff?$/i, '');
    let key = base;
    let side: 'a' | 'b' | undefined;
    if (/[_\-. ]A$/i.test(base)) { side = 'a'; key = base.replace(/[_\-. ]A$/i, ''); }
    else if (/[_\-. ]B$/i.test(base)) { side = 'b'; key = base.replace(/[_\-. ]B$/i, ''); }
    else if (/A[_\-.]?\d+$/i.test(base)) { side = 'a'; key = base.replace(/A(?=\d+$)/i, ''); }
    else if (/B[_\-.]?\d+$/i.test(base)) { side = 'b'; key = base.replace(/B(?=\d+$)/i, ''); }
    if (!map.has(key)) map.set(key, { key });
    const pair = map.get(key)!;
    if (side === 'a') pair.a = file;
    else if (side === 'b') pair.b = file;
    else if (!pair.a) pair.a = file;
    else pair.b = file;
  }
  return [...map.values()].sort((x, y) => x.key.localeCompare(y.key, undefined, { numeric: true }));
}
