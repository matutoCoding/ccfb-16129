// 性能基准：模拟 2048×2048 实拍图的处理耗时
// 用法：npx tsx scripts/benchmark.ts [尺寸，默认 2048]
// 注意：2 秒验收针对浏览器 WebGPU 后端；Node 下只能跑 CPU 参考实现，
// 数值与 GPU 完全同构，耗时仅作参考量级对比。
import { generateSyntheticPair } from '../src/core/synthesis';
import { runCorrelation } from '../src/core/cpu-correlation';
import { defaultFlowParams } from '../src/core/flow-fields';
import type { CorrelationConfig, SyntheticConfig } from '../src/types';

const size = Number(process.argv[2] ?? 2048);

const cfg: SyntheticConfig = {
  width: size,
  height: size,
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
  seed: 7,
  bitDepth: 16,
};

const corr: CorrelationConfig = {
  passes: [
    { windowSize: 64, overlap: 0.5 },
    { windowSize: 32, overlap: 0.5 },
  ],
  subpixel: 'gaussian3',
  deformation: true,
  storeCorrelationPlanes: false,
};

const flow = { ...defaultFlowParams(size, size), type: 'uniform' as const, u0: 8000 };

console.log(`生成 ${size}×${size} 合成图…`);
const t0 = performance.now();
const frames = generateSyntheticPair(cfg, flow, 400);
console.log(`合成耗时 ${(performance.now() - t0).toFixed(0)} ms，粒子 ${frames.particleCount}`);

const t1 = performance.now();
const { field } = runCorrelation(frames.frameA, frames.frameB, size, size, corr);
const elapsed = performance.now() - t1;
console.log(`CPU 两轮(64→32, 50%重叠) 处理耗时 ${elapsed.toFixed(0)} ms`);
console.log(`矢量网格 ${field.meta.cols}×${field.meta.rows} = ${field.dx.length} 个`);
const meanDx = field.dx.reduce((a, b) => a + b, 0) / field.dx.length;
console.log(`平均 dx=${meanDx.toFixed(3)} px（真值 4.8 px）`);
console.log('');
console.log('验收对照：浏览器 WebGPU 后端目标 < 2000 ms；CPU 耗时为参考量级。');
