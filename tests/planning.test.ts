import { describe, it, expect } from 'vitest';
import { planParameters, sheetThicknessToPx, diffractionImageDiameter } from '../src/core/planning';
import type { Experiment } from '../src/types';

const pixelSize = 7.4e-6;

describe('参数规划', () => {
  it('位移超 1/4 时报警并给出更短的推荐 Δt', () => {
    const verdict = planParameters(
      { velocity: 0.5, magnification: 0.1, dt: 1000e-6, windowSize: 32 },
      pixelSize,
      0.25,
    );
    // 像素速度 = 0.5*0.1/7.4e-6 ≈ 6757 px/s；位移 ≈ 6.76px，占 32px 的 21%
    expect(verdict.displacementPx).toBeCloseTo(6.76, 1);
    const big = planParameters(
      { velocity: 2, magnification: 0.1, dt: 1000e-6, windowSize: 32 },
      pixelSize,
    );
    expect(big.ok).toBe(false);
    expect(big.warnings.length).toBeGreaterThan(0);
    expect(big.recommendedDt).toBeLessThan(1000e-6);
  });

  it('合规参数不报警', () => {
    const verdict = planParameters(
      { velocity: 0.2, magnification: 0.1, dt: 200e-6, windowSize: 32 },
      pixelSize,
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.ratio).toBeLessThan(0.25);
  });

  it('片光厚度物理→像素换算', () => {
    expect(sheetThicknessToPx(0.002, 0.1, pixelSize)).toBeCloseTo(27.03, 1);
  });

  it('衍射极限像径随光圈增大而增大', () => {
    const base = {
      id: 'e', name: 'e', createdAt: 0, updatedAt: 0,
      facility: { type: 'water-channel' as const, length: 1, height: 1, depth: 1, velocityRange: { min: 0, max: 1 } },
      particles: { material: 'p', density: 1000, diameter: 10e-6 },
      laser: { model: 'l', energyPerPulse: 100, wavelength: 532 },
      camera: { model: 'c', pixelSize, resolution: { w: 1024, h: 1024 }, magnification: 0.1, fNumber: 4, focalLength: 50 },
      dt: 1e-3,
    };
    const d4 = diffractionImageDiameter(base);
    const d16 = diffractionImageDiameter({ ...base, camera: { ...base.camera, fNumber: 16 } });
    expect(d16).toBeGreaterThan(d4);
    expect(d4).toBeGreaterThan(0);
  });
});
