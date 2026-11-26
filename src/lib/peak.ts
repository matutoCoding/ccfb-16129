export interface PeakResult {
  dx: number;
  dy: number;
  ppr: number;
  snr: number;
  peak: number;
  plane: Float32Array;
}

export function subpixelGaussian(left: number, center: number, right: number): number {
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
}

export interface PeakMetrics {
  dx: number;
  dy: number;
  ppr: number;
  snr: number;
  peak: number;
  pkX: number;
  pkY: number;
}

export function analyzeCorrelationMetrics(
  values: ArrayLike<number>,
  n: number,
  searchRadius: number,
  base = 0,
  stride = 1,
): PeakMetrics {
  const atIndex = (ix: number, iy: number) => {
    const x = (ix + n) % n;
    const y = (iy + n) % n;
    return values[base + (y * n + x) * stride];
  };
  const radius = Math.max(1, Math.min(Math.floor(n / 2) - 1, searchRadius));
  let pkX = 0;
  let pkY = 0;
  let peak = -Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const v = atIndex(dx, dy);
      if (v > peak) {
        peak = v;
        pkX = dx;
        pkY = dy;
      }
    }
  }
  const sx = subpixelGaussian(atIndex(pkX - 1, pkY), peak, atIndex(pkX + 1, pkY));
  const sy = subpixelGaussian(atIndex(pkX, pkY - 1), peak, atIndex(pkX, pkY + 1));

  let second = -Infinity;
  let sumSq = 0;
  let count = 0;
  for (let dy = -n / 2; dy < n / 2; dy++) {
    for (let dx = -n / 2; dx < n / 2; dx++) {
      const v = atIndex(dx, dy);
      sumSq += v * v;
      count++;
      if (Math.abs(dx - pkX) <= 2 && Math.abs(dy - pkY) <= 2) continue;
      if (v > second) second = v;
    }
  }
  const rms = Math.sqrt(sumSq / count) || 1;
  return {
    dx: pkX + sx,
    dy: pkY + sy,
    ppr: peak / Math.max(second, rms * 0.1, 1e-9),
    snr: peak / rms,
    peak,
    pkX,
    pkY,
  };
}

/** Analyze one unshifted IFFT correlation plane and retain a plottable shifted plane. */
export function analyzeCorrelation(
  values: ArrayLike<number>,
  n: number,
  searchRadius: number,
  base = 0,
  stride = 1,
): PeakResult {
  const atIndex = (ix: number, iy: number) => {
    const x = (ix + n) % n;
    const y = (iy + n) % n;
    return values[base + (y * n + x) * stride];
  };
  const radius = Math.max(1, Math.min(Math.floor(n / 2) - 1, searchRadius));
  let pkX = 0;
  let pkY = 0;
  let peak = -Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const v = atIndex(dx, dy);
      if (v > peak) {
        peak = v;
        pkX = dx;
        pkY = dy;
      }
    }
  }

  const sx = subpixelGaussian(atIndex(pkX - 1, pkY), peak, atIndex(pkX + 1, pkY));
  const sy = subpixelGaussian(atIndex(pkX, pkY - 1), peak, atIndex(pkX, pkY + 1));
  let second = -Infinity;
  let sumSq = 0;
  let count = 0;
  for (let dy = -n / 2; dy < n / 2; dy++) {
    for (let dx = -n / 2; dx < n / 2; dx++) {
      const v = atIndex(dx, dy);
      sumSq += v * v;
      count++;
      if (Math.abs(dx - pkX) <= 2 && Math.abs(dy - pkY) <= 2) continue;
      if (v > second) second = v;
    }
  }
  const rms = Math.sqrt(sumSq / count) || 1;
  const ppr = peak / Math.max(second, rms * 0.1, 1e-9);
  const snr = peak / rms;

  const plane = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    const lagY = y - n / 2;
    for (let x = 0; x < n; x++) {
      plane[y * n + x] = atIndex(x - n / 2, lagY);
    }
  }
  return { dx: pkX + sx, dy: pkY + sy, ppr, snr, peak, plane };
}
