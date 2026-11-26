import type { FlowConfig, SynthesisConfig } from '../types';
import { flowDisplacement } from './flow';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussianRandom(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface SyntheticImages {
  a: Uint16Array;
  b: Uint16Array;
  width: number;
  height: number;
  particleCount: number;
  lostOutsideSheet: number;
}

/**
 * Renders two 16-bit frames. Particles are volumetric; brightness follows a
 * Gaussian laser sheet and each diffraction-limited image is a Gaussian spot.
 * Coordinate convention: x=column, y=row, positive y is downward.
 */
export function generateSyntheticPair(flow: FlowConfig, cfg: SynthesisConfig): SyntheticImages {
  const { width: W, height: H } = cfg;
  const n = W * H;
  const rawA = new Float32Array(n);
  const rawB = new Float32Array(n);
  const rng = mulberry32(cfg.seed);
  const dtS = cfg.dtUs / 1e6;
  const pxmm = cfg.pxPerMm;

  const fwhm = Math.max(0.01, flow.sheetThicknessMm);
  const sigmaZ = fwhm / 2.354820045;
  const spotSigma = Math.max(0.35, cfg.particleSigmaPx);
  const spotRadius = Math.min(7, Math.max(2, Math.ceil(spotSigma * 3.2)));
  const twoSigma2 = 2 * spotSigma * spotSigma;
  const z2Den = 2 * sigmaZ * sigmaZ;

  const count = Math.round(W * H * cfg.particlesPerPixel);
  let lost = 0;

  // A deterministic smooth laser-profile map adds gentle stripes/vignetting.
  const profilePhase = rng() * Math.PI * 2;
  const paintSpot = (img: Float32Array, cx: number, cy: number, amplitude: number) => {
    if (amplitude <= 0.5) return;
    const x0 = Math.max(0, Math.floor(cx - spotRadius));
    const x1 = Math.min(W - 1, Math.ceil(cx + spotRadius));
    const y0 = Math.max(0, Math.floor(cy - spotRadius));
    const y1 = Math.min(H - 1, Math.ceil(cy + spotRadius));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      let idx = y * W + x0;
      for (let x = x0; x <= x1; x++, idx++) {
        const dx = x + 0.5 - cx;
        const r2 = dx * dx + dy * dy;
        if (r2 > spotRadius * spotRadius * 1.2) continue;
        img[idx] += amplitude * Math.exp(-r2 / twoSigma2);
      }
    }
  };

  for (let p = 0; p < count; p++) {
    // Generate slightly outside the sensor so entering/exiting edges are natural.
    const xPx = rng() * W;
    const yPx = rng() * H;
    const z = gaussianRandom(rng) * sigmaZ * 1.4;
    const xMm = xPx / pxmm;
    const yMm = yPx / pxmm;
    const dMm = flowDisplacement(flow, xMm, yMm, dtS);
    const dxPx = dMm.x * pxmm;
    const dyPx = dMm.y * pxmm;
    const xBPx = xPx + dxPx;
    const yBPx = yPx + dyPx;
    const zB = z + flow.outOfPlaneVelocity * dtS;

    const sheetA = Math.exp(-((z - flow.sheetZMm) ** 2) / z2Den);
    const sheetB = Math.exp(-((zB - flow.sheetZMm) ** 2) / z2Den);
    if (cfg.outOfPlaneLoss && sheetB < 0.12) lost++;

    // Per-particle scattering variation and mild laser stripe.
    const scatter = 0.65 + 0.7 * rng();
    const stripe = 1 - cfg.laserNonuniformity * 0.5 +
      cfg.laserNonuniformity * 0.5 * Math.sin((xPx / W) * Math.PI * 4 + profilePhase);
    const ampA = cfg.peakIntensity * scatter * sheetA * stripe;
    const ampB = cfg.peakIntensity * scatter * sheetB * stripe;

    paintSpot(rawA, xPx, yPx, ampA);
    if (xBPx > -spotRadius && xBPx < W + spotRadius && yBPx > -spotRadius && yBPx < H + spotRadius) {
      paintSpot(rawB, xBPx, yBPx, ampB);
    }
  }

  const a = new Uint16Array(n);
  const b = new Uint16Array(n);
  const hot = cfg.hotPixelRate > 0 ? new Set<number>() : null;
  const dead = cfg.deadPixelRate > 0 ? new Set<number>() : null;
  if (hot) {
    const hc = Math.floor(n * cfg.hotPixelRate);
    for (let i = 0; i < hc; i++) hot.add(Math.floor(rng() * n));
  }
  if (dead) {
    const dc = Math.floor(n * cfg.deadPixelRate);
    for (let i = 0; i < dc; i++) dead.add(Math.floor(rng() * n));
  }

  for (let i = 0; i < n; i++) {
    let va = cfg.background + rawA[i];
    let vb = cfg.background + rawB[i];
    if (cfg.photonNoise) {
      va += gaussianRandom(rng) * Math.sqrt(Math.max(0, va));
      vb += gaussianRandom(rng) * Math.sqrt(Math.max(0, vb));
    }
    va += gaussianRandom(rng) * cfg.readNoise;
    vb += gaussianRandom(rng) * cfg.readNoise;
    if (hot?.has(i)) {
      va = cfg.hotPixelValue * (0.75 + 0.25 * rng());
      vb = cfg.hotPixelValue * (0.75 + 0.25 * rng());
    }
    if (dead?.has(i)) {
      va = cfg.background * 0.25;
      vb = cfg.background * 0.25;
    }
    a[i] = Math.max(0, Math.min(65535, Math.round(va)));
    b[i] = Math.max(0, Math.min(65535, Math.round(vb)));
  }

  return { a, b, width: W, height: H, particleCount: count, lostOutsideSheet: lost };
}

export function defaultSynthesis(width = 2048, height = 2048): SynthesisConfig {
  return {
    width,
    height,
    pxPerMm: 10,
    dtUs: 20000,
    particlesPerPixel: 0.035,
    particleSigmaPx: 1.25,
    peakIntensity: 9000,
    background: 900,
    readNoise: 28,
    photonNoise: true,
    hotPixelRate: 0.00002,
    hotPixelValue: 52000,
    deadPixelRate: 0.00001,
    laserNonuniformity: 0.12,
    seed: 16129,
    outOfPlaneLoss: true,
  };
}
