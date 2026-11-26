import { describe, it, expect } from 'vitest';
import { fft, ifft, crossCorrelate2D } from '../src/core/fft';

describe('FFT', () => {
  it('正逆变换还原原始信号', () => {
    const n = 64;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = Math.sin((2 * Math.PI * 3 * i) / n) + 0.5 * Math.cos((2 * Math.PI * 7 * i) / n);
    const re0 = Float64Array.from(re);
    fft(re, im);
    // 频谱：单频正弦在 bin 3 与 bin 61 应有能量
    const mag3 = Math.hypot(re[3], im[3]);
    const mag7 = Math.hypot(re[7], im[7]);
    expect(mag3).toBeGreaterThan(10);
    expect(mag7).toBeGreaterThan(5);
    ifft(re, im);
    for (let i = 0; i < n; i++) {
      expect(re[i]).toBeCloseTo(re0[i], 10);
      expect(im[i]).toBeCloseTo(0, 10);
    }
  });

  it('二维互相关峰位置对应已知平移（B 右移 3px、下移 2px）', () => {
    const ws = 32;
    const a = new Float32Array(ws * ws);
    const b = new Float32Array(ws * ws);
    // 在 A 中放一个亮斑，B 中平移
    for (let r = 10; r < 14; r++) {
      for (let c = 10; c < 14; c++) {
        a[r * ws + c] = 1;
        b[(r + 2) * ws + (c + 3)] = 1;
      }
    }
    const plane = crossCorrelate2D(a, b, ws);
    let idx = 0;
    for (let i = 1; i < plane.length; i++) if (plane[i] > plane[idx]) idx = i;
    const col = idx % ws;
    const row = (idx / ws) | 0;
    // A·conj(B) 峰在 -d 处，环形索引
    expect(col).toBe(ws - 3);
    expect(row).toBe(ws - 2);
  });
});
