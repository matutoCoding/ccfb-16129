// 实验参数规划：物理量与像素换算、位移占比检查、推荐参数一键重算
import type { Experiment, SyntheticConfig } from '../types';

export interface PlanningInput {
  velocity: number; // m/s
  magnification: number;
  dt: number; // s
  windowSize: number; // px
}

export interface PlanningVerdict {
  /** 像素位移 (px) */
  displacementPx: number;
  /** 位移占窗口比例 */
  ratio: number;
  ok: boolean;
  /** 推荐跨帧时间 (s) */
  recommendedDt: number;
  /** 推荐窗口 (px) */
  recommendedWindow: number;
  /** 推荐粒子浓度（个/32px 窗口） */
  recommendedConcentration: number;
  warnings: string[];
}

/** 物理速度 → 像素速度：u_px = u * m / pixelSize */
export function velocityToPxPerSec(velocity: number, magnification: number, pixelSize: number): number {
  return (velocity * magnification) / pixelSize;
}

export function planParameters(input: PlanningInput, pixelSize: number, maxRatio = 0.25): PlanningVerdict {
  const vPx = velocityToPxPerSec(input.velocity, input.magnification, pixelSize);
  const displacementPx = vPx * input.dt;
  const ratio = displacementPx / input.windowSize;
  const warnings: string[] = [];
  const ok = ratio <= maxRatio;
  if (!ok) warnings.push(`位移占窗口 ${(ratio * 100).toFixed(1)}%，超过 1/4 准则，相关峰易丢失`);

  // 推荐 dt：令位移 = maxRatio × 当前窗口
  const recommendedDt = vPx > 0 ? (maxRatio * input.windowSize) / vPx : input.dt;
  // 推荐窗口：若当前 dt 不可改，选能容纳位移的最小标准窗口
  const need = displacementPx / maxRatio;
  const recommendedWindow = need <= 32 ? 32 : need <= 48 ? 48 : 64;
  // 经验值：每 32px 窗口 10-20 个粒子对（Adrian & Westerweel）
  const recommendedConcentration = 12;

  if (vPx * recommendedDt > input.windowSize * 0.5) {
    warnings.push('即使按推荐 dt，位移仍偏大，建议降低流速或减小放大倍数');
  }
  return {
    displacementPx,
    ratio,
    ok,
    recommendedDt,
    recommendedWindow,
    recommendedConcentration,
    warnings,
  };
}

/** 片光物理厚度 (m) → 像素 */
export function sheetThicknessToPx(thickness: number, magnification: number, pixelSize: number): number {
  return (thickness * magnification) / pixelSize;
}

/** 衍射极限粒子像直径 dτ = 2.44 (1+m) f# λ (m)，再换算像素 */
export function diffractionImageDiameter(exp: Experiment): number {
  const lambda = exp.laser.wavelength * 1e-9;
  const dObj = 2.44 * (1 + exp.camera.magnification) * exp.camera.fNumber * lambda;
  // 与像元尺寸卷积近似：d_eff = sqrt(dτ^2 + dp^2)（像方）
  const dImage = Math.sqrt(dObj * dObj + exp.camera.pixelSize ** 2);
  return (dImage * exp.camera.magnification) / exp.camera.pixelSize;
}

/** 用推荐参数重算合成配置 */
export function applyRecommendation(
  cfg: SyntheticConfig,
  verdict: PlanningVerdict,
  dt: number,
): SyntheticConfig {
  return {
    ...cfg,
    dt,
    particlesPerWindow: verdict.recommendedConcentration,
  };
}
