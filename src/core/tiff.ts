// 最小 TIFF 解析器：基线灰度 8/16 位，支持无压缩与 PackBits；
// 兼容 ImageJ 多帧 TIFF（逐 IFD 链读取），实拍 PIV 图像的常见格式
export interface TiffImage {
  width: number;
  height: number;
  bitsPerSample: 8 | 16;
  samples: Uint8Array | Uint16Array;
}

class ByteReader {
  view: DataView;
  littleEndian = false;
  offset = 0;
  constructor(buf: ArrayBuffer) {
    this.view = new DataView(buf);
  }
  u16(at: number) {
    return this.view.getUint16(at, this.littleEndian);
  }
  u32(at: number) {
    return this.view.getUint32(at, this.littleEndian);
  }
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 };

interface IfdEntry {
  tag: number;
  type: number;
  count: number;
  valueOffset: number;
}

function readEntries(r: ByteReader, ifdOffset: number): { entries: Map<number, IfdEntry>; next: number } {
  const count = r.u16(ifdOffset);
  const entries = new Map<number, IfdEntry>();
  let p = ifdOffset + 2;
  for (let i = 0; i < count; i++) {
    const tag = r.u16(p);
    const type = r.u16(p + 2);
    const cnt = r.u32(p + 4);
    const valueOffset = r.u32(p + 8);
    entries.set(tag, { tag, type, count: cnt, valueOffset });
    p += 12;
  }
  return { entries, next: r.u32(p) };
}

function entryValues(r: ByteReader, e: IfdEntry): number[] {
  const size = TYPE_SIZE[e.type] ?? 1;
  const total = size * e.count;
  const out: number[] = [];
  if (total <= 4) {
    // TIFF 规范：总长度 ≤4 字节时值直接内联在 value/offset 字段
    // 小端左对齐，即 SHORT 在低 2 字节、BYTE 在低 1 字节
    if (e.type === 3) out.push(e.valueOffset & 0xffff);
    else if (e.type === 4) out.push(e.valueOffset >>> 0);
    else out.push(e.valueOffset & 0xff);
    if (e.count > 1 && e.type === 1) {
      for (let i = 1; i < e.count; i++) out.push((e.valueOffset >>> (8 * i)) & 0xff);
    }
    return out;
  }
  // 否则该字段是指向数据区的偏移
  for (let i = 0; i < e.count; i++) {
    const pos = e.valueOffset + i * size;
    if (e.type === 3) out.push(r.u16(pos));
    else if (e.type === 4) out.push(r.u32(pos));
    else out.push(r.view.getUint8(pos));
  }
  return out;
}

function unpackPackbits(src: Uint8Array, expected: number): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < src.length && out.length < expected) {
    const n = src[i++];
    if (n < 128) {
      const len = n + 1;
      for (let k = 0; k < len; k++) out.push(src[i++]);
    } else if (n > 128) {
      const len = 257 - n;
      const v = src[i++];
      for (let k = 0; k < len; k++) out.push(v);
    }
  }
  return Uint8Array.from(out);
}

export function parseTiff(buffer: ArrayBuffer): TiffImage[] {
  const byte0 = new Uint8Array(buffer)[0];
  const byte1 = new Uint8Array(buffer)[1];
  if (byte0 === 0x49 && byte1 === 0x49) {
    // little endian (II)
  } else if (byte0 === 0x4d && byte1 === 0x4d) {
    // big endian (MM) — 实验相机几乎都是 LE，这里显式拒绝避免静默错误
    throw new Error('暂不支持大端 TIFF，请另存为小端格式');
  } else {
    throw new Error('不是有效的 TIFF 文件');
  }
  const r = new ByteReader(buffer);
  r.littleEndian = true;
  const magic = r.u16(2);
  if (magic !== 42) throw new Error('不是经典 TIFF（BigTIFF 暂不支持）');
  let ifdOffset = r.u32(4);
  const images: TiffImage[] = [];

  while (ifdOffset !== 0) {
    const { entries, next } = readEntries(r, ifdOffset);
    const width = entryValues(r, entries.get(256)!)[0];
    const height = entryValues(r, entries.get(257)!)[0];
    const bps = entryValues(r, entries.get(258)!)[0];
    const compression = entries.has(259) ? entryValues(r, entries.get(259)!)[0] : 1;
    const stripOffsets = entryValues(r, entries.get(273)!);
    const stripByteCounts = entryValues(r, entries.get(279)!);
    if (bps !== 8 && bps !== 16) throw new Error(`仅支持 8/16 位灰度，收到 ${bps} 位`);

    const bytesPerSample = bps / 8;
    const raw = new Uint8Array(buffer, stripOffsets[0], stripByteCounts.reduce((a, b) => a + b, 0));
    let pixels: Uint8Array | Uint16Array;
    if (compression === 1) {
      pixels = bps === 16 ? new Uint16Array(buffer, stripOffsets[0], width * height) : new Uint8Array(raw);
    } else if (compression === 32773) {
      const unpacked = unpackPackbits(raw, width * height * bytesPerSample);
      pixels = bps === 16 ? new Uint16Array(unpacked.buffer, unpacked.byteOffset, width * height) : unpacked;
    } else {
      throw new Error(`不支持的压缩方式 ${compression}（仅无压缩/PackBits）`);
    }
    images.push({ width, height, bitsPerSample: bps as 8 | 16, samples: pixels.slice() });
    ifdOffset = next;
  }
  return images;
}

// 批量文件按文件名配对：A-B、_1-_2、a-b 模式，失败时按排序相邻配对
export function pairFileNames(names: string[]): [string, string][] {
  const pairs: [string, string][] = [];
  const used = new Set<string>();
  const patterns: [RegExp, string][] = [
    [/^(.*?)[Aa](\.[^.]+)$/, 'B'],
    [/^(.*?)[Bb](\.[^.]+)$/, 'A'],
    [/^(.*?)[_-]1(\.[^.]+)$/, '2'],
    [/^(.*?)[_-]2(\.[^.]+)$/, '1'],
  ];
  for (const name of names) {
    if (used.has(name)) continue;
    for (const [re, partner] of patterns) {
      const m = name.match(re);
      if (!m) continue;
      const candidate = `${m[1]}${partner}${m[2]}`;
      if (names.includes(candidate) && !used.has(candidate)) {
        const ordered = partner === 'B' || partner === '2' ? [name, candidate] : [candidate, name];
        pairs.push(ordered as [string, string]);
        used.add(name);
        used.add(candidate);
        break;
      }
    }
  }
  const rest = names.filter((n) => !used.has(n)).sort();
  for (let i = 0; i + 1 < rest.length; i += 2) {
    pairs.push([rest[i], rest[i + 1]]);
    used.add(rest[i]);
    used.add(rest[i + 1]);
  }
  return pairs;
}
