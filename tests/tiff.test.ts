import { describe, it, expect } from 'vitest';
import { pairFileNames, parseTiff } from '../src/core/tiff';

// 手工构造一个最小 16bit 无压缩灰度 TIFF（单 IFD，单 strip）
function makeTiff(width: number, height: number, bits: 8 | 16, values: number[]): ArrayBuffer {
  const entries: [number, number, number, number][] = [];
  const bytes: number[] = [];
  // 头部 8 字节 + IFD（2 + n*12 + 4）
  const nEntries = 9;
  const ifdSize = 2 + nEntries * 12 + 4;
  let dataOffset = 8 + ifdSize;
  const pixelBytes = values.length * (bits / 8);
  // 条带数据按字对齐
  dataOffset = Math.ceil(dataOffset / 2) * 2;

  const add = (tag: number, type: number, count: number, value: number) => entries.push([tag, type, count, value]);
  add(256, 4, 1, width);
  add(257, 4, 1, height);
  add(258, 3, 1, bits);
  add(259, 3, 1, 1); // 无压缩
  add(262, 3, 1, 1); // 灰度
  add(273, 4, 1, dataOffset);
  add(277, 3, 1, 1);
  add(278, 4, 1, height);
  add(279, 4, 1, pixelBytes);
  entries.sort((a, b) => a[0] - b[0]);

  const buf = new Uint8Array(dataOffset + pixelBytes + 2);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 0x4949, true); // II
  dv.setUint16(2, 42, true);
  dv.setUint32(4, 8, true); // 首个 IFD 偏移
  dv.setUint16(8, nEntries, true);
  let p = 10;
  for (const [tag, type, count, value] of entries) {
    dv.setUint16(p, tag, true);
    dv.setUint16(p + 2, type, true);
    dv.setUint32(p + 4, count, true);
    dv.setUint32(p + 8, value, true);
    p += 12;
  }
  dv.setUint32(p, 0, true); // 无下一 IFD
  values.forEach((v, i) => {
    if (bits === 16) dv.setUint16(dataOffset + i * 2, v, true);
    else dv.setUint8(dataOffset + i, v);
  });
  void bytes;
  return buf.buffer;
}

describe('TIFF 解析', () => {
  it('解析 16bit 无压缩 TIFF 并还原像素', () => {
    const vals = [100, 200, 300, 65535, 0, 12345];
    const buf = makeTiff(3, 2, 16, vals);
    const imgs = parseTiff(buf);
    expect(imgs).toHaveLength(1);
    expect(imgs[0].width).toBe(3);
    expect(imgs[0].height).toBe(2);
    expect(imgs[0].bitsPerSample).toBe(16);
    expect(Array.from(imgs[0].samples as Uint16Array)).toEqual(vals);
  });

  it('8bit TIFF 同样可读', () => {
    const vals = [0, 128, 255];
    const buf = makeTiff(3, 1, 8, vals);
    const imgs = parseTiff(buf);
    expect(imgs[0].bitsPerSample).toBe(8);
    expect(Array.from(imgs[0].samples as Uint8Array)).toEqual(vals);
  });

  it('文件名配对：A/B、_1/_2、兜底相邻', () => {
    const pairs = pairFileNames(['run01A.tif', 'run01B.tif', 'shot_1.tiff', 'shot_2.tiff', 'x.tif', 'y.tif']);
    expect(pairs).toContainEqual(['run01A.tif', 'run01B.tif']);
    expect(pairs).toContainEqual(['shot_1.tiff', 'shot_2.tiff']);
    expect(pairs).toContainEqual(['x.tif', 'y.tif']);
  });

  it('非 TIFF 抛错', () => {
    const bad = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
    expect(() => parseTiff(bad)).toThrow();
  });
});
