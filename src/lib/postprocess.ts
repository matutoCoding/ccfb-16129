import type { Vector, VectorField } from '../types';

export interface PostprocessOptions {
  neighbors?: 3 | 5;
  threshold?: number; // normalized median residual threshold
  interpolate?: boolean;
  smooth?: number; // 0..1
}

function median(values: number[]): number {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return Number.NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Westerweel-style normalized median test and neighborhood interpolation. */
export function postprocessField(field: VectorField, options: PostprocessOptions = {}): VectorField {
  const radius = options.neighbors === 3 ? 1 : 2;
  const threshold = options.threshold ?? 2.4;
  const vectors: Vector[] = field.vectors.map((v) => ({ ...v, detect: undefined }));
  const at = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < field.cols && j < field.rows ? vectors[j * field.cols + i] : undefined;

  for (const v of vectors) {
    const us: number[] = [];
    const vs: number[] = [];
    for (let dj = -radius; dj <= radius; dj++) {
      for (let di = -radius; di <= radius; di++) {
        if (di === 0 && dj === 0) continue;
        const n = at(v.i + di, v.j + dj);
        if (n && n.valid && !n.replaced) {
          us.push(n.dx);
          vs.push(n.dy);
        }
      }
    }
    if (us.length < 4) {
      v.detect = { normalizedMedian: 0, reason: 'neighborhood-too-sparse' };
      continue;
    }
    const um = median(us);
    const vm = median(vs);
    const ru = us.map((x) => Math.abs(x - um));
    const rv = vs.map((x) => Math.abs(x - vm));
    const rum = median(ru) + 0.1;
    const rvm = median(rv) + 0.1;
    const residual = Math.hypot((v.dx - um) / (2 * rum), (v.dy - vm) / (2 * rvm));
    if (residual > threshold) {
      v.valid = false;
      v.replaced = false;
      v.detect = { normalizedMedian: residual, reason: `normalized residual ${residual.toFixed(2)} > ${threshold}` };
    } else {
      v.detect = { normalizedMedian: residual };
    }
  }

  if (options.interpolate !== false) {
    for (let pass = 0; pass < radius + 1; pass++) {
      for (const v of vectors) {
        if (v.valid) continue;
        let wsum = 0;
        let dx = 0;
        let dy = 0;
        let u = 0;
        let vv = 0;
        for (let dj = -radius; dj <= radius; dj++) {
          for (let di = -radius; di <= radius; di++) {
            if (di === 0 && dj === 0) continue;
            const n = at(v.i + di, v.j + dj);
            if (n && n.valid) {
              const w = 1 / Math.hypot(di, dj);
              wsum += w;
              dx += n.dx * w;
              dy += n.dy * w;
              u += n.u * w;
              vv += n.v * w;
            }
          }
        }
        if (wsum > 0) {
          v.dx = dx / wsum;
          v.dy = dy / wsum;
          v.u = u / wsum;
          v.v = vv / wsum;
          v.valid = true;
          v.replaced = true;
        }
      }
    }
  }

  const smooth = options.smooth ?? 0;
  if (smooth > 0) {
    const old = vectors.map((v) => ({ dx: v.dx, dy: v.dy }));
    for (const v of vectors) {
      let sx = v.dx;
      let sy = v.dy;
      let wsum = 1;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = at(v.i + di, v.j + dj);
        if (n?.valid) {
          sx += old[n.j * field.cols + n.i].dx;
          sy += old[n.j * field.cols + n.i].dy;
          wsum++;
        }
      }
      const ax = sx / wsum;
      const ay = sy / wsum;
      v.dx = v.dx * (1 - smooth) + ax * smooth;
      v.dy = v.dy * (1 - smooth) + ay * smooth;
    }
  }

  return { ...field, vectors };
}

export interface DerivedField {
  vorticity: Float32Array; // 1/s
  divergence: Float32Array;
  speed: Float32Array;
}

export function computeDerived(field: VectorField): DerivedField {
  const n = field.cols * field.rows;
  const vorticity = new Float32Array(n);
  const divergence = new Float32Array(n);
  const speed = new Float32Array(n);
  const idx = (i: number, j: number) => j * field.cols + i;
  const get = (i: number, j: number): Vector | undefined =>
    i >= 0 && j >= 0 && i < field.cols && j < field.rows ? field.vectors[idx(i, j)] : undefined;

  const pxPerMm = field.planning.magnification || 1;
  const dxMm = field.stepX / pxPerMm;
  const dyMm = field.stepY / pxPerMm;
  for (let j = 0; j < field.rows; j++) {
    for (let i = 0; i < field.cols; i++) {
      const v = field.vectors[idx(i, j)];
      if (!v?.valid) continue;
      speed[idx(i, j)] = Math.hypot(v.u, v.v);
      const l = get(i - 1, j) ?? v;
      const r = get(i + 1, j) ?? v;
      const u = get(i, j - 1) ?? v;
      const d = get(i, j + 1) ?? v;
      const dudx = (r.u - l.u) / (2 * dxMm);
      const dudy = (d.u - u.u) / (2 * dyMm);
      const dvdx = (r.v - l.v) / (2 * dxMm);
      const dvdy = (d.v - u.v) / (2 * dyMm);
      divergence[idx(i, j)] = dudx + dvdy;
      vorticity[idx(i, j)] = dvdx - dudy;
    }
  }
  return { vorticity, divergence, speed };
}

export function streamlines(field: VectorField, seeds?: Array<{ x: number; y: number }>, steps = 160): Array<Array<{ x: number; y: number }>> {
  const lines: Array<Array<{ x: number; y: number }>> = [];
  const sample = (x: number, y: number) => {
    const fx = (x - field.stepX / 2) / field.stepX;
    const fy = (y - field.stepY / 2) / field.stepY;
    const i0 = Math.floor(fx);
    const j0 = Math.floor(fy);
    const tx = fx - i0;
    const ty = fy - j0;
    const get = (i: number, j: number) => field.vectors[Math.max(0, Math.min(field.rows - 1, j)) * field.cols + Math.max(0, Math.min(field.cols - 1, i))];
    const a = get(i0, j0);
    const b = get(i0 + 1, j0);
    const c = get(i0, j0 + 1);
    const d = get(i0 + 1, j0 + 1);
    const u = (a.u * (1 - tx) + b.u * tx) * (1 - ty) + (c.u * (1 - tx) + d.u * tx) * ty;
    const v = (a.v * (1 - tx) + b.v * tx) * (1 - ty) + (c.v * (1 - tx) + d.v * tx) * ty;
    return { u, v };
  };
  const startSeeds = seeds ?? [];
  if (!seeds) {
    for (let y = 128; y < field.height; y += 160) {
      for (let x = 96; x < field.width; x += 220) startSeeds.push({ x, y });
    }
  }
  for (const seed of startSeeds) {
    const line = [{ ...seed }];
    let x = seed.x;
    let y = seed.y;
    for (let k = 0; k < steps; k++) {
      const s = sample(x, y);
      const mag = Math.hypot(s.u, s.v) || 1;
      const h = 7;
      x += h * s.u / mag;
      y += h * s.v / mag;
      if (x < 0 || y < 0 || x > field.width || y > field.height) break;
      line.push({ x, y });
    }
    if (line.length > 4) lines.push(line);
  }
  return lines;
}

export function velocityProfile(field: VectorField, axis: 'x' | 'y', positionPx: number): { coordinate: number; u: number; v: number; speed: number }[] {
  const out = [];
  if (axis === 'y') {
    const i = Math.round((positionPx - field.stepX / 2) / field.stepX);
    for (let j = 0; j < field.rows; j++) {
      const v = field.vectors[j * field.cols + Math.max(0, Math.min(field.cols - 1, i))];
      if (v?.valid) out.push({ coordinate: v.y, u: v.u, v: v.v, speed: Math.hypot(v.u, v.v) });
    }
  } else {
    const j = Math.round((positionPx - field.stepY / 2) / field.stepY);
    for (let i = 0; i < field.cols; i++) {
      const v = field.vectors[Math.max(0, Math.min(field.rows - 1, j)) * field.cols + i];
      if (v?.valid) out.push({ coordinate: v.x, u: v.u, v: v.v, speed: Math.hypot(v.u, v.v) });
    }
  }
  return out;
}
