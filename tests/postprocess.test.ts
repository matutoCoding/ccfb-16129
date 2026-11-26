import { describe, it, expect } from 'vitest';
import { normalizedMedianTest, rejectAndInterpolate, peakLockingIndex } from '../src/core/postprocess';
import type { VectorField, VectorGridMeta } from '../src/types';

function makeField(dxValues: number[], cols = 5, rows = 5): VectorField {
  const n = cols * rows;
  const meta: VectorGridMeta = { cols, rows, windowSize: 32, overlap: 0.5, step: 16, width: 256, height: 256 };
  return {
    meta,
    x: Float32Array.from({ length: n }, (_, i) => (i % cols) * 16 + 16),
    y: Float32Array.from({ length: n }, (_, i) => Math.floor(i / cols) * 16 + 16),
    dx: Float32Array.from(dxValues),
    dy: new Float32Array(n),
    peakRatio: new Float32Array(n).fill(5),
    snr: new Float32Array(n).fill(8),
    flag: new Uint8Array(n),
  };
}

describe('归一化中值检测', () => {
  it('检出离群位移并以邻域插值补全', () => {
    const vals = new Array(25).fill(3);
    vals[12] = 20; // 中心坏矢量
    const field = makeField(vals);
    const bad = normalizedMedianTest(field);
    expect(bad).toContain(12);
    expect(bad.length).toBe(1);

    const replaced = rejectAndInterpolate(field);
    expect(replaced).toContain(12);
    expect(field.flag[12]).toBe(2);
    expect(field.dx[12]).toBeCloseTo(3, 5);
  });

  it('正常均匀场不误报', () => {
    const field = makeField(new Array(25).fill(3));
    const bad = normalizedMedianTest(field);
    expect(bad.length).toBe(0);
  });
});

function makeFieldCustom(dxValues: number[], dyValues: number[], cols = 5, rows = 5): VectorField {
  const f = makeField(dxValues, cols, rows);
  f.dy = Float32Array.from(dyValues);
  return f;
}

describe('峰锁定指标', () => {
  it('整数锁定场指数接近 1，均匀小数场指数接近 0', () => {
    const locked = makeField(new Array(25).fill(4)); // 小数部分全为 0
    expect(peakLockingIndex(locked)).toBeGreaterThan(0.9);
    // 5×8 场共 40 矢量、80 个小数位移；dx、dy 各让 20 个 bin 精确出现 2 次 → 理论零偏差
    const cols = 8;
    const rows = 5;
    const n = cols * rows;
    const dx = Array.from({ length: n }, (_, i) => 2 + ((i % 20) + 0.5) / 20);
    const dy = Array.from({ length: n }, (_, i) => 3 + (((i + 5) % 20) + 0.5) / 20);
    const spread = makeFieldCustom(dx, dy, cols, rows);
    expect(peakLockingIndex(spread)).toBeLessThan(0.03);
  });
});
