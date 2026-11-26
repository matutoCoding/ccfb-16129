import type { PlanningResult } from '../types';

export interface PlanningInput {
  velocityMmS: number;
  pxPerMm: number;
  dtUs: number;
  windowPx?: 32 | 64;
  particlesPerPixel?: number;
}

export function planParameters(input: PlanningInput): PlanningResult {
  const windowPx = input.windowPx ?? 32;
  const dtS = input.dtUs / 1e6;
  const maxDisplacementPx = Math.abs(input.velocityMmS) * dtS * input.pxPerMm;
  const ratio = maxDisplacementPx / windowPx;
  const messages: string[] = [];

  // PIV rule of thumb: maximum displacement <= 1/4 interrogation window.
  const maxAllowed = windowPx / 4;
  let recommendedDtUs = input.dtUs;
  if (maxDisplacementPx > maxAllowed) {
    recommendedDtUs = Math.floor((maxAllowed / (Math.abs(input.velocityMmS) * input.pxPerMm)) * 1e6 / 100) * 100;
    messages.push(`最大位移 ${maxDisplacementPx.toFixed(2)} px 超过 ${windowPx} px 窗口的 1/4（${maxAllowed} px），相关峰可能跳出或偏置。`);
  } else if (maxDisplacementPx < 2) {
    recommendedDtUs = Math.ceil((3 / (Math.max(1, Math.abs(input.velocityMmS)) * input.pxPerMm)) * 1e6 / 100) * 100;
    messages.push(`最大位移仅 ${maxDisplacementPx.toFixed(2)} px，亚像素相对误差会变大；可适当增大跨帧时间。`);
  } else {
    messages.push(`最大位移/窗口 = ${ratio.toFixed(3)}，处于常用的 0.10–0.25 区间。`);
  }

  // ~8–12 particles per final 32×32 window is a robust target.
  const recommendedPpp = windowPx === 32 ? 0.012 : 0.006;
  const concentration = (input.particlesPerPixel ?? recommendedPpp) * windowPx * windowPx;
  if (concentration < 6) messages.push(`每窗口约 ${concentration.toFixed(1)} 颗粒子，低于 6 粒的可靠下限；建议提高撒粒子浓度。`);
  else if (concentration > 25) messages.push(`每窗口约 ${concentration.toFixed(1)} 颗粒子，浓度偏高，注意散斑重叠和片光多次散射。`);
  else messages.push(`每窗口约 ${concentration.toFixed(1)} 颗粒子，浓度合适。`);

  const recommendedWindow: 32 | 64 = maxDisplacementPx > 7 ? 64 : 32;
  let status: PlanningResult['status'] = 'ok';
  if (ratio > 0.25) status = 'danger';
  else if (ratio > 0.2 || concentration < 6) status = 'warn';

  return {
    velocityMmS: input.velocityMmS,
    magnification: input.pxPerMm,
    dtUs: input.dtUs,
    maxDisplacementPx,
    windowPx,
    displacementRatio: ratio,
    recommendedDtUs: Math.max(100, recommendedDtUs),
    recommendedWindow,
    recommendedPpp,
    concentrationParticlesPerWindow: concentration,
    status,
    messages,
  };
}
