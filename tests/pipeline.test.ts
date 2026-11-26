import { describe, it, expect } from 'vitest';
import { generateSyntheticPair } from '../src/core/synthesis';
import { runCorrelation, sampleTruth } from '../src/core/cpu-correlation';
import { rejectAndInterpolate, computeStats } from '../src/core/postprocess';
import { velocityAt, defaultFlowParams } from '../src/core/flow-fields';
import type { CorrelationConfig, FlowParams, SyntheticConfig } from '../src/types';

const baseConfig: SyntheticConfig = {
  width: 512,
  height: 512,
  dt: 600e-6,
  particlesPerWindow: 12,
  particleImageDiameter: 2.4,
  sheetThicknessPx: 12,
  domainHalfDepthPx: 16,
  peakGray: 42000,
  background: 400,
  noiseStd: 120,
  deadPixelFraction: 0,
  deadPixelValue: 0,
  seed: 42,
  bitDepth: 16,
};

const config: CorrelationConfig = {
  passes: [
    { windowSize: 64, overlap: 0.5 },
    { windowSize: 32, overlap: 0.5 },
  ],
  subpixel: 'gaussian3',
  deformation: true,
  storeCorrelationPlanes: false,
};

function rmseOverValid(field: ReturnType<typeof runCorrelation>['field'], truth: { dx: Float32Array; dy: Float32Array }) {
  let sq = 0;
  let n = 0;
  for (let i = 0; i < field.dx.length; i++) {
    if (field.flag[i] !== 0) continue; // 仅原始有效矢量参与精度统计
    sq += (field.dx[i] - truth.dx[i]) ** 2 + (field.dy[i] - truth.dy[i]) ** 2;
    n += 2;
  }
  return { rmse: Math.sqrt(sq / n), validCount: n / 2, total: field.dx.length };
}

describe('端到端精度验收（合成图 → 互相关 → 解析真值）', () => {
  it('均匀流：有效矢量位移 RMSE < 0.1 px，坏矢量 < 2%', () => {
    const flow: FlowParams = { ...defaultFlowParams(512, 512), type: 'uniform', u0: 8000 };
    const frames = generateSyntheticPair(baseConfig, flow, 400);
    const { field } = runCorrelation(frames.frameA, frames.frameB, 512, 512, config);
    const truth = sampleTruth((x, y) => velocityAt(flow, x, y), baseConfig.dt, field);
    const bad = rejectAndInterpolate(field);
    const { rmse, validCount, total } = rmseOverValid(field, truth);

    // 先打印，便于人工核查实际量级
    console.log(`[均匀流] RMSE=${rmse.toFixed(4)}px, 坏矢量=${bad.length}/${total} (${((bad.length / total) * 100).toFixed(2)}%), 有效=${validCount}`);
    expect(rmse).toBeLessThan(0.1);
    expect(bad.length / total).toBeLessThan(0.02);
    expect(validCount / total).toBeGreaterThan(0.95);

    // 位移均值接近真值 4.8 px
    const meanDx = field.dx.reduce((a, b) => a + b, 0) / field.dx.length;
    expect(meanDx).toBeCloseTo(4.8, 1);
  });

  it('兰金涡：旋转流场 RMSE < 0.1 px，坏矢量 < 2%', () => {
    const flow: FlowParams = {
      ...defaultFlowParams(512, 512),
      type: 'rankine',
      center: { x: 256, y: 256 },
      coreRadius: 60,
      vortexStrength: 6000,
    };
    const frames = generateSyntheticPair(baseConfig, flow, 400);
    const { field } = runCorrelation(frames.frameA, frames.frameB, 512, 512, config);
    const truth = sampleTruth((x, y) => velocityAt(flow, x, y), baseConfig.dt, field);
    const bad = rejectAndInterpolate(field);
    const { rmse } = rmseOverValid(field, truth);

    console.log(`[兰金涡] RMSE=${rmse.toFixed(4)}px, 坏矢量=${(bad.length / field.dx.length * 100).toFixed(2)}%`);
    expect(rmse).toBeLessThan(0.1);
    expect(bad.length / field.dx.length).toBeLessThan(0.02);

    // 涡核两侧 y 方向速度反号（图像 y 向下；32px 窗口、50% 重叠 → 步长 16）
    const above = field.dy.find((_, i) => Math.abs(field.x[i] - 256) < 0.01 && Math.abs(field.y[i] - 192) < 0.01);
    const below = field.dy.find((_, i) => Math.abs(field.x[i] - 256) < 0.01 && Math.abs(field.y[i] - 320) < 0.01);
    expect(above).toBeDefined();
    expect(below).toBeDefined();
    expect(Math.sign(above!)).toBe(-Math.sign(below!));
  });

  it('单轮 64px 无变形也能给出合理位移（粗估路径）', () => {
    const flow: FlowParams = { ...defaultFlowParams(512, 512), type: 'uniform', u0: 5000 };
    const cfg = { ...baseConfig, dt: 500e-6 };
    const frames = generateSyntheticPair(cfg, flow, 0);
    const { field } = runCorrelation(frames.frameA, frames.frameB, 512, 512, {
      passes: [{ windowSize: 64, overlap: 0.5 }],
      subpixel: 'gaussian3',
      deformation: false,
      storeCorrelationPlanes: false,
    });
    const meanDx = field.dx.reduce((a, b) => a + b, 0) / field.dx.length;
    expect(meanDx).toBeCloseTo(2.5, 1);
  });
});

describe('面外损失', () => {
  it('强面外速度使 B 帧可见粒子明显少于 A 帧', () => {
    const flow = { ...defaultFlowParams(512, 512), type: 'uniform' as const, u0: 2000 };
    const quiet = generateSyntheticPair(baseConfig, flow, 0);
    const violent = generateSyntheticPair(baseConfig, flow, 20000);
    expect(violent.visibleInB).toBeLessThan(quiet.visibleInB * 0.8);
  });
});
