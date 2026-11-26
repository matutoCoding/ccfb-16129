import type { ProcessConfig, Vector, VectorField } from '../types';
import { fft1d } from './fft';
import { planParameters } from './planning';

export interface RawImage {
  width: number;
  height: number;
  data: Uint16Array | Float32Array;
}

export interface WindowCorrelation {
  dx: number;
  dy: number;
  ppr: number;
  snr: number;
  peak: number;
  plane: Float32Array;
  size: number;
}

export interface PriorField {
  cols: number;
  rows: number;
  windowSize: number;
  step: number;
  dx: Float32Array;
  dy: Float32Array;
}

function bilinearImage(img: RawImage, x: number, y: number): number {
  const { width: W, height: H, data } = img;
  if (x < 0 || y < 0 || x > W - 1 || y > H - 1) {
    x = Math.min(W - 1, Math.max(0, x));
    y = Math.min(H - 1, Math.max(0, y));
  }
  const x0 = x | 0;
  const y0 = y | 0;
  const x1 = Math.min(W - 1, x0 + 1);
  const y1 = Math.min(H - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const i00 = y0 * W + x0;
  const i10 = y0 * W + x1;
  const i01 = y1 * W + x0;
  const i11 = y1 * W + x1;
  const a = data[i00] * (1 - fx) + data[i10] * fx;
  const b = data[i01] * (1 - fx) + data[i11] * fx;
  return a * (1 - fy) + b * fy;
}

export function samplePrior(prior: PriorField | null, xPx: number, yPx: number): { dx: number; dy: number } {
  if (!prior) return { dx: 0, dy: 0 };
  // Centers are windowSize/2 + i*step in pixel coordinates.
  const fx = (xPx - prior.windowSize / 2) / prior.step;
  const fy = (yPx - prior.windowSize / 2) / prior.step;
  const x0 = Math.max(0, Math.min(prior.cols - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(prior.rows - 1, Math.floor(fy)));
  const x1 = Math.min(prior.cols - 1, x0 + 1);
  const y1 = Math.min(prior.rows - 1, y0 + 1);
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const i00 = y0 * prior.cols + x0;
  const i10 = y0 * prior.cols + x1;
  const i01 = y1 * prior.cols + x0;
  const i11 = y1 * prior.cols + x1;
  const dx = (prior.dx[i00] * (1 - tx) + prior.dx[i10] * tx) * (1 - ty) +
    (prior.dx[i01] * (1 - tx) + prior.dx[i11] * tx) * ty;
  const dy = (prior.dy[i00] * (1 - tx) + prior.dy[i10] * tx) * (1 - ty) +
    (prior.dy[i01] * (1 - tx) + prior.dy[i11] * tx) * ty;
  return { dx, dy };
}

/** Replace isolated hot/dead pixels before correlation. O(WH), no allocations. */
export function cleanImpulsePixels(img: RawImage): RawImage {
  const { width: W, height: H, data } = img;
  const out = new Float32Array(data.length);
  out.set(data);
  for (let y = 1; y < H - 1; y++) {
    let i = y * W + 1;
    for (let x = 1; x < W - 1; x++, i++) {
      const c = data[i];
      const n = (data[i - W] + data[i + W] + data[i - 1] + data[i + 1]) * 0.25;
      const diag = (data[i - W - 1] + data[i - W + 1] + data[i + W - 1] + data[i + W + 1]) * 0.25;
      const med = n * 0.65 + diag * 0.35;
      if (c > med + 1200 && c > med * 2.2) out[i] = med;
      else if (c < med - 500 && c < med * 0.45) out[i] = med;
    }
  }
  return { width: W, height: H, data: out };
}

function extractWindow(
  img: RawImage,
  cx: number,
  cy: number,
  n: number,
  prior: PriorField | null,
  side: -1 | 1,
  deform: boolean,
): Float64Array {
  const out = new Float64Array(n * n);
  for (let jy = 0; jy < n; jy++) {
    const ly = jy - n / 2 + 0.5;
    for (let jx = 0; jx < n; jx++) {
      const lx = jx - n / 2 + 0.5;
      const gx = cx + lx;
      const gy = cy + ly;
      let sx = gx;
      let sy = gy;
      if (deform && prior) {
        const p = samplePrior(prior, gx, gy);
        // side=-1 extracts A at m-d/2; side=+1 extracts B at m+d/2.
        sx = gx + side * 0.5 * p.dx;
        sy = gy + side * 0.5 * p.dy;
      }
      out[jy * n + jx] = bilinearImage(img, sx, sy);
    }
  }
  return out;
}

function centerNormalize(a: Float64Array, b: Float64Array): { sa: number; sb: number } {
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
  ma /= a.length;
  mb /= b.length;

  // Robust clipping based on RMS prevents a residual hot pixel dominating.
  let va = 0;
  let vb = 0;
  for (let i = 0; i < a.length; i++) {
    const da = a[i] - ma;
    const db = b[i] - mb;
    va += da * da;
    vb += db * db;
  }
  let sa = Math.sqrt(va / a.length) || 1;
  let sb = Math.sqrt(vb / b.length) || 1;
  const ka = 5 * sa;
  const kb = 5 * sb;
  va = 0; vb = 0;
  for (let i = 0; i < a.length; i++) {
    let x = Math.max(-ka, Math.min(ka, a[i] - ma));
    let y = Math.max(-kb, Math.min(kb, b[i] - mb));
    // Mild Gaussian window suppresses edge wrap/deformation discontinuities.
    const gx = (i % Math.sqrt(a.length)) / Math.sqrt(a.length) - 0.5;
    const gy = Math.floor(i / Math.sqrt(a.length)) / Math.sqrt(a.length) - 0.5;
    const w = Math.exp(-(gx * gx + gy * gy) / 0.18);
    x *= w;
    y *= w;
    a[i] = x;
    b[i] = y;
    va += x * x;
    vb += y * y;
  }
  sa = Math.sqrt(va / a.length) || 1;
  sb = Math.sqrt(vb / b.length) || 1;
  for (let i = 0; i < a.length; i++) {
    a[i] /= sa;
    b[i] /= sb;
  }
  return { sa, sb };
}

export function prepareWindowPair(
  imgA: RawImage,
  imgB: RawImage,
  cx: number,
  cy: number,
  n: number,
  prior: PriorField | null,
  deform: boolean,
): { a: Float64Array; b: Float64Array } {
  const wa = extractWindow(imgA, cx, cy, n, prior, -1, deform);
  const wb = extractWindow(imgB, cx, cy, n, prior, 1, deform);
  centerNormalize(wa, wb);
  return { a: wa, b: wb };
}

function correlateWindow(
  imgA: RawImage,
  imgB: RawImage,
  cx: number,
  cy: number,
  n: number,
  prior: PriorField | null,
  deform: boolean,
  searchRadius: number,
): WindowCorrelation {
  const { a: wa, b: wb } = prepareWindowPair(imgA, imgB, cx, cy, n, prior, deform);

  const reA = wa;
  const imA = new Float64Array(n * n);
  const reB = wb;
  const imB = new Float64Array(n * n);

  // In-place 2D FFT using contiguous rows and columns. Reuse column arrays.
  const rowR = new Float64Array(n);
  const rowI = new Float64Array(n);
  for (let y = 0; y < n; y++) {
    const off = y * n;
    for (let x = 0; x < n; x++) { rowR[x] = reA[off + x]; rowI[x] = 0; }
    fft1d(rowR, rowI, false);
    for (let x = 0; x < n; x++) { reA[off + x] = rowR[x]; imA[off + x] = rowI[x]; }
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) { rowR[y] = reA[y * n + x]; rowI[y] = imA[y * n + x]; }
    fft1d(rowR, rowI, false);
    for (let y = 0; y < n; y++) { reA[y * n + x] = rowR[y]; imA[y * n + x] = rowI[y]; }
  }
  for (let y = 0; y < n; y++) {
    const off = y * n;
    for (let x = 0; x < n; x++) { rowR[x] = reB[off + x]; rowI[x] = 0; }
    fft1d(rowR, rowI, false);
    for (let x = 0; x < n; x++) { reB[off + x] = rowR[x]; imB[off + x] = rowI[x]; }
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) { rowR[y] = reB[y * n + x]; rowI[y] = imB[y * n + x]; }
    fft1d(rowR, rowI, false);
    for (let y = 0; y < n; y++) { reB[y * n + x] = rowR[y]; imB[y * n + x] = rowI[y]; }
  }

  // R = IFFT(conj(A) * B)
  const re = new Float64Array(n * n);
  const im = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) {
    re[i] = reA[i] * reB[i] + imA[i] * imB[i];
    im[i] = reA[i] * imB[i] - imA[i] * reB[i];
  }
  for (let y = 0; y < n; y++) {
    const off = y * n;
    for (let x = 0; x < n; x++) { rowR[x] = re[off + x]; rowI[x] = im[off + x]; }
    fft1d(rowR, rowI, true);
    for (let x = 0; x < n; x++) { re[off + x] = rowR[x]; im[off + x] = rowI[x]; }
  }
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) { rowR[y] = re[y * n + x]; rowI[y] = im[y * n + x]; }
    fft1d(rowR, rowI, true);
    for (let y = 0; y < n; y++) { re[y * n + x] = rowR[y]; im[y * n + x] = rowI[y]; }
  }

  // Search lags around zero. FFT index lag mapping is index>N/2 => index-N.
  const radius = Math.max(1, Math.min(Math.floor(n / 2) - 1, searchRadius));
  let pkX = 0;
  let pkY = 0;
  let peak = -Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    const iy = (dy + n) % n;
    for (let dx = -radius; dx <= radius; dx++) {
      const ix = (dx + n) % n;
      const v = re[iy * n + ix];
      if (v > peak) { peak = v; pkX = dx; pkY = dy; }
    }
  }

  const at = (dx: number, dy: number) => re[((dy + n) % n) * n + ((dx + n) % n)];
  const vl = at(pkX - 1, pkY);
  const vc = at(pkX, pkY);
  const vr = at(pkX + 1, pkY);
  const vt = at(pkX, pkY - 1);
  const vb = at(pkX, pkY + 1);

  const subpixel = (left: number, center: number, right: number): number => {
    // Three-point Gaussian estimator, with parabolic fallback for non-positive samples.
    const eps = 1e-8 * Math.max(1, Math.abs(center));
    if (left > eps && center > eps && right > eps) {
      const ll = Math.log(left);
      const lc = Math.log(center);
      const lr = Math.log(right);
      const denom = 2 * (ll - 2 * lc + lr);
      if (denom < -1e-8) {
        const d = (ll - lr) / denom;
        if (Number.isFinite(d) && Math.abs(d) <= 1.25) return d;
      }
    }
    const denom = left - 2 * center + right;
    if (denom < 0) {
      const d = 0.5 * (left - right) / denom;
      if (Number.isFinite(d) && Math.abs(d) <= 1.25) return d;
    }
    return 0;
  };
  const sx = subpixel(vl, vc, vr);
  const sy = subpixel(vt, vc, vb);

  // Second peak outside a 3x3 neighborhood of the primary peak.
  let second = -Infinity;
  let sumSq = 0;
  let count = 0;
  for (let dy = -n / 2; dy < n / 2; dy++) {
    for (let dx = -n / 2; dx < n / 2; dx++) {
      const v = at(dx, dy);
      sumSq += v * v;
      count++;
      if (Math.abs(dx - pkX) <= 2 && Math.abs(dy - pkY) <= 2) continue;
      if (v > second) second = v;
    }
  }
  const rms = Math.sqrt(sumSq / count) || 1;
  const ppr = peak / Math.max(second, rms * 0.1, 1e-9);
  const snr = peak / rms;

  // Shift plane so index [0,0] is lag -n/2. Useful for the 3D correlation plot.
  const plane = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    const lagY = y - n / 2;
    for (let x = 0; x < n; x++) {
      const lagX = x - n / 2;
      plane[y * n + x] = at(lagX, lagY);
    }
  }

  return { dx: pkX + sx, dy: pkY + sy, ppr, snr, peak, plane, size: n };
}

export interface CpuProgress {
  (progress: number, message: string): void;
}

export async function processPivCpu(
  imageA: RawImage,
  imageB: RawImage,
  config: ProcessConfig,
  pairId = 'cpu',
  dtUs = 20000,
  pxPerMm = 10,
  onProgress?: CpuProgress,
): Promise<VectorField> {
  const started = performance.now();
  const cleanA = cleanImpulsePixels(imageA);
  const cleanB = cleanImpulsePixels(imageB);
  let prior: PriorField | null = null;
  let vectors: Vector[] = [];

  for (let passIndex = 0; passIndex < config.passes.length; passIndex++) {
    const pass = config.passes[passIndex];
    const n = pass.windowSize;
    const step = Math.max(4, Math.round(n * (1 - pass.overlap)));
    const cols = Math.floor((imageA.width - n) / step) + 1;
    const rows = Math.floor((imageA.height - n) / step) + 1;
    const dxArr = new Float32Array(cols * rows);
    const dyArr = new Float32Array(cols * rows);
    vectors = new Array(cols * rows);
    const deform = pass.deform && passIndex > 0 && prior !== null;
    const search = passIndex === 0 ? Math.min(config.maxShiftPx, Math.floor(n / 2) - 1) : Math.max(4, Math.ceil(n / 4));

    for (let j = 0; j < rows; j++) {
      const cy = n / 2 + j * step;
      for (let i = 0; i < cols; i++) {
        const cx = n / 2 + i * step;
        const predicted = deform ? samplePrior(prior, cx, cy) : { dx: 0, dy: 0 };
        const corr = correlateWindow(
          cleanA, cleanB, cx, cy, n, prior,
          deform,
          search,
        );
        const totalDx = predicted.dx + corr.dx;
        const totalDy = predicted.dy + corr.dy;
        const id = j * cols + i;
        dxArr[id] = totalDx;
        dyArr[id] = totalDy;
        const mmPerPx = 1 / pxPerMm;
        vectors[id] = {
          i, j, x: cx, y: cy,
          dx: totalDx, dy: totalDy,
          u: totalDx * mmPerPx / (dtUs / 1e6),
          v: totalDy * mmPerPx / (dtUs / 1e6),
          valid: corr.ppr > 1.25 && corr.snr > 1.8,
          ppr: corr.ppr,
          snr: corr.snr,
        };
      }
      if (onProgress) {
        onProgress((passIndex + (j + 1) / rows) / config.passes.length * 0.96, `CPU FFT 第 ${passIndex + 1}/${config.passes.length} 轮：${j + 1}/${rows} 行`);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    prior = { cols, rows, windowSize: n, step, dx: dxArr, dy: dyArr };
  }

  const finalPass = config.passes[config.passes.length - 1];
  const step = Math.max(4, Math.round(finalPass.windowSize * (1 - finalPass.overlap)));
  const cols = Math.floor((imageA.width - finalPass.windowSize) / step) + 1;
  const rows = Math.floor((imageA.height - finalPass.windowSize) / step) + 1;
  const hist = displacementHistogram(vectors);
  const planning = planParameters({ velocityMmS: 0, pxPerMm, dtUs, windowPx: finalPass.windowSize });
  planning.maxDisplacementPx = percentile(vectors.map((v) => Math.hypot(v.dx, v.dy)), 0.95);
  planning.displacementRatio = planning.maxDisplacementPx / finalPass.windowSize;

  return {
    pairId,
    width: imageA.width,
    height: imageA.height,
    stepX: step,
    stepY: step,
    cols,
    rows,
    vectors,
    processedAt: Date.now(),
    elapsedMs: performance.now() - started,
    engine: 'cpu-fft',
    config,
    planning,
    histogram: hist.counts,
    histogramEdges: hist.edges,
    lockIndex: peakLockIndex(vectors),
  };
}

function percentile(values: number[], q: number): number {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0;
}

export function displacementHistogram(vectors: Vector[], bins = 120, max = 12): { counts: number[]; edges: number[] } {
  const counts = new Array(bins).fill(0);
  const edges = Array.from({ length: bins + 1 }, (_, i) => -max + (2 * max * i) / bins);
  for (const v of vectors) {
    for (const d of [v.dx, v.dy]) {
      if (!Number.isFinite(d) || Math.abs(d) > max) continue;
      const b = Math.min(bins - 1, Math.max(0, Math.floor((d + max) / (2 * max) * bins)));
      counts[b]++;
    }
  }
  return { counts, edges };
}

export function peakLockIndex(vectors: Vector[]): number {
  let nearInteger = 0;
  let total = 0;
  for (const v of vectors) {
    if (!v.valid) continue;
    for (const d of [v.dx, v.dy]) {
      if (Math.abs(d) < 0.4) continue;
      const frac = Math.abs(d - Math.round(d));
      total++;
      if (frac < 0.08) nearInteger++;
    }
  }
  // For uniform fractional parts, 16% lie within ±0.08 of an integer.
  return total ? nearInteger / total / 0.16 : 1;
}

/** Recompute one correlation plane for the inspector without storing every plane. */
export function inspectWindow(
  imageA: RawImage,
  imageB: RawImage,
  field: VectorField,
  vectorIndex: number,
): WindowCorrelation | null {
  const v = field.vectors[vectorIndex];
  if (!v) return null;
  const n = field.config.passes[field.config.passes.length - 1].windowSize;
  return correlateWindow(
    cleanImpulsePixels(imageA), cleanImpulsePixels(imageB),
    v.x, v.y, n, null, false, Math.floor(n / 2) - 1,
  );
}
