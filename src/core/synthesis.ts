// 合成 PIV 图像生成
// 物理建模：
//  1) 粒子在三维片层内均匀分布，片光沿 z 高斯分布（厚度为 1/e^2 全宽）
//  2) 粒子像为衍射极限高斯斑（直径 dτ 为 1/e^2 直径）
//  3) 面外速度使粒子在 B 帧移出片光 → 亮度下降/消失（out-of-plane loss）
//  4) 相机本底、读出噪声（含与信号相关的散粒噪声）、坏像素
import type { FlowParams, Particle3D, SyntheticConfig } from '../types';
import { clamp, gaussian, mulberry32 } from './math-utils';
import { displace } from './flow-fields';

export interface SyntheticFrames {
  width: number;
  height: number;
  /** 始终以 16bit 容器返回；bitDepth=8 时量化到 0-255 后左移 */
  frameA: Uint16Array;
  frameB: Uint16Array;
  particleCount: number;
  visibleInA: number;
  visibleInB: number;
}

/** 片光高斯包络：z=±thickness/2 处强度为 1/e^2 */
export function sheetIntensity(z: number, sheetThicknessPx: number): number {
  if (sheetThicknessPx <= 0) return 1;
  const half = sheetThicknessPx / 2;
  return Math.exp(-2 * (z / half) * (z / half));
}

function generateParticles(cfg: SyntheticConfig): Particle3D[] {
  const rng = mulberry32(cfg.seed);
  const windowArea = 32 * 32;
  const total = Math.round((cfg.particlesPerWindow * cfg.width * cfg.height) / windowArea);
  const particles: Particle3D[] = new Array(total);
  for (let i = 0; i < total; i++) {
    particles[i] = {
      x: rng() * cfg.width,
      y: rng() * cfg.height,
      z: (rng() * 2 - 1) * cfg.domainHalfDepthPx,
      brightness: 0.7 + 0.6 * rng(),
    };
  }
  return particles;
}

function splat(
  buf: Float32Array,
  w: number,
  h: number,
  px: number,
  py: number,
  peak: number,
  diameter: number,
): void {
  const sigma = diameter / (2 * Math.SQRT2); // 1/e^2 直径 → sigma
  const radius = Math.max(1, Math.ceil(diameter * 1.25));
  const x0 = Math.max(0, Math.floor(px) - radius);
  const x1 = Math.min(w - 1, Math.ceil(px) + radius);
  const y0 = Math.max(0, Math.floor(py) - radius);
  const y1 = Math.min(h - 1, Math.ceil(py) + radius);
  const inv2s2 = 1 / (2 * sigma * sigma);
  for (let y = y0; y <= y1; y++) {
    const dy = y - py;
    for (let x = x0; x <= x1; x++) {
      const dx = x - px;
      buf[y * w + x] += peak * Math.exp(-(dx * dx + dy * dy) * inv2s2);
    }
  }
}

function quantize(buf: Float32Array, cfg: SyntheticConfig, rng: () => number): Uint16Array {
  const maxVal = cfg.bitDepth === 8 ? 255 : 65535;
  const out = new Uint16Array(buf.length);
  const dead = new Set<number>();
  if (cfg.deadPixelFraction > 0) {
    const n = Math.round(cfg.deadPixelFraction * buf.length);
    for (let i = 0; i < n; i++) dead.add(Math.floor(rng() * buf.length));
  }
  for (let i = 0; i < buf.length; i++) {
    if (dead.has(i)) {
      out[i] = cfg.deadPixelValue;
      continue;
    }
    // 本底 + 读出噪声 + 散粒噪声（信号相关，高斯近似）
    const shot = gaussian(rng) * Math.sqrt(Math.max(0, buf[i]) + 1);
    const v = cfg.background + buf[i] + gaussian(rng) * cfg.noiseStd + shot;
    out[i] = clamp(Math.round(v), 0, maxVal);
  }
  return out;
}

export function generateSyntheticPair(
  cfg: SyntheticConfig,
  flow: FlowParams,
  outOfPlaneRms = 0,
): SyntheticFrames {
  const { width: w, height: h } = cfg;
  const rng = mulberry32(cfg.seed ^ 0x9e3779b9);
  const particles = generateParticles(cfg);
  const bufA = new Float32Array(w * h);
  const bufB = new Float32Array(w * h);
  let visA = 0;
  let visB = 0;

  for (const p of particles) {
    // 每粒子随机面外速度 (px/s)
    const vz = outOfPlaneRms > 0 ? gaussian(rng) * outOfPlaneRms : 0;
    const zB = p.z + vz * cfg.dt;
    const iA = sheetIntensity(p.z, cfg.sheetThicknessPx);
    const iB = sheetIntensity(zB, cfg.sheetThicknessPx);
    if (iA < 0.02 && iB < 0.02) continue;

    const disp = displace(flow, p.x, p.y, cfg.dt);
    const xB = p.x + disp.x;
    const yB = p.y + disp.y;

    if (iA >= 0.02 && p.x >= 0 && p.x < w && p.y >= 0 && p.y < h) {
      splat(bufA, w, h, p.x, p.y, cfg.peakGray * p.brightness * iA, cfg.particleImageDiameter);
      visA++;
    }
    if (iB >= 0.02 && xB >= 0 && xB < w && yB >= 0 && yB < h) {
      splat(bufB, w, h, xB, yB, cfg.peakGray * p.brightness * iB, cfg.particleImageDiameter);
      visB++;
    }
  }

  const noiseRng = mulberry32(cfg.seed ^ 0x12345678);
  const frameA = quantize(bufA, cfg, noiseRng);
  const frameB = quantize(bufB, cfg, noiseRng);
  if (cfg.bitDepth === 8) {
    for (let i = 0; i < frameA.length; i++) {
      frameA[i] = frameA[i] << 8;
      frameB[i] = frameB[i] << 8;
    }
  }
  return { width: w, height: h, frameA, frameB, particleCount: particles.length, visibleInA: visA, visibleInB: visB };
}
