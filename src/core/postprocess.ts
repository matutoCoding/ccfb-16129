// 矢量后处理：归一化中值检测（Westerweel & Scarano 2005）、邻域插值、
// 涡量、流线、速度剖面、统计量与峰锁定指标
import type { ResultStats, VectorField } from '../types';
import { sampleBilinear } from './math-utils';

export interface PostOptions {
  epsilon: number; // 归一化分母小量，典型 0.1 px
  threshold: number; // 典型 2.0
}

export const DEFAULT_POST: PostOptions = { epsilon: 0.1, threshold: 2.0 };

function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const m = n >> 1;
  return n % 2 ? sorted[m] : 0.5 * (sorted[m - 1] + sorted[m]);
}

/** 归一化中值检测，返回被判废的索引 */
export function normalizedMedianTest(field: VectorField, opts: PostOptions = DEFAULT_POST): number[] {
  const { cols, rows } = field.meta;
  const rejected: number[] = [];
  const comp = (arr: Float32Array) => {
    const out: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const neigh: number[] = [];
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const rr = r + dr;
            const cc = c + dc;
            if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
            const j = rr * cols + cc;
            if (field.flag[j] === 1) continue;
            neigh.push(arr[j]);
          }
        }
        if (neigh.length < 4) continue;
        const sorted = [...neigh].sort((p, q) => p - q);
        const med = median(sorted);
        const residuals = sorted.map((v) => Math.abs(v - med)).sort((p, q) => p - q);
        const rMed = median(residuals);
        const norm = Math.abs(arr[i] - med) / (rMed + opts.epsilon);
        if (norm > opts.threshold) out.push(i);
      }
    }
    return out;
  };
  const rx = comp(field.dx);
  const ry = comp(field.dy);
  return Array.from(new Set([...rx, ...ry]));
}

/** 标记坏矢量并用有效邻域反距离加权迭代补全，返回被替换索引 */
export function rejectAndInterpolate(field: VectorField, opts: PostOptions = DEFAULT_POST): number[] {
  const bad = normalizedMedianTest(field, opts);
  for (const i of bad) field.flag[i] = 1;
  const { cols, rows } = field.meta;
  let remaining = new Set(bad);
  // 逐层扩张：只引用上一轮仍有效的邻居，保证传播顺序确定
  while (remaining.size > 0) {
    const filled: number[] = [];
    for (const i of remaining) {
      const r = (i / cols) | 0;
      const c = i % cols;
      let wsum = 0;
      let sx = 0;
      let sy = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
          const j = rr * cols + cc;
          if (field.flag[j] === 1) continue;
          const w = 1 / Math.hypot(dr, dc);
          wsum += w;
          sx += w * field.dx[j];
          sy += w * field.dy[j];
        }
      }
      if (wsum > 0) {
        field.dx[i] = sx / wsum;
        field.dy[i] = sy / wsum;
        field.flag[i] = 2;
        filled.push(i);
      }
    }
    if (filled.length === 0) break;
    for (const i of filled) remaining.delete(i);
  }
  return bad;
}

/** 涡量 ω = dv/dx − du/dy（图像坐标 y 向下，中心差分，单位 1/s 需乘 dt 换算） */
export function vorticity(field: VectorField): Float32Array {
  const { cols, rows, step } = field.meta;
  const omega = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const cl = Math.max(0, c - 1);
      const cr = Math.min(cols - 1, c + 1);
      const rt = Math.max(0, r - 1);
      const rb = Math.min(rows - 1, r + 1);
      const dvdx = (field.dy[r * cols + cr] - field.dy[r * cols + cl]) / ((cr - cl) * step || step);
      const dudy = (field.dx[rb * cols + c] - field.dx[rt * cols + c]) / ((rb - rt) * step || step);
      omega[i] = dvdx - dudy;
    }
  }
  return omega;
}

/** 速度幅值 */
export function magnitude(field: VectorField): Float32Array {
  const m = new Float32Array(field.dx.length);
  for (let i = 0; i < m.length; i++) m[i] = Math.hypot(field.dx[i], field.dy[i]);
  return m;
}

export interface Streamline {
  points: { x: number; y: number }[];
}

/** RK2 流线，从规则种子网格出发 */
export function streamlines(field: VectorField, seedStep = 2, maxSteps = 400): Streamline[] {
  const { cols, rows, width, height } = field.meta;
  const sample = (x: number, y: number) => {
    const gx = (x - field.x[0]) / field.meta.step;
    const gy = (y - field.y[0]) / field.meta.step;
    if (gx < 0 || gx > cols - 1 || gy < 0 || gy > rows - 1) return null;
    return {
      u: sampleBilinear(field.dx, cols, rows, gx, gy),
      v: sampleBilinear(field.dy, cols, rows, gx, gy),
    };
  };
  const lines: Streamline[] = [];
  for (let r = 0; r < rows; r += seedStep) {
    for (let c = 0; c < cols; c += seedStep) {
      const start = { x: field.x[c], y: field.y[r * cols] };
      const pts: { x: number; y: number }[] = [start];
      let x = start.x;
      let y = start.y;
      const h = field.meta.step * 0.5;
      for (let dir of [1, -1]) {
        let px = x;
        let py = y;
        const local: { x: number; y: number }[] = [];
        for (let s = 0; s < maxSteps / 2; s++) {
          const k1 = sample(px, py);
          if (!k1) break;
          const k2 = sample(px + dir * h * k1.u, py + dir * h * k1.v);
          if (!k2) break;
          px += dir * h * 0.5 * (k1.u + k2.u);
          py += dir * h * 0.5 * (k1.v + k2.v);
          if (px < 0 || px > width || py < 0 || py > height) break;
          local.push({ x: px, y: py });
        }
        if (dir === -1) local.reverse();
        pts.splice(dir === -1 ? 0 : pts.length, 0, ...local);
      }
      if (pts.length > 2) lines.push({ points: pts });
    }
  }
  return lines;
}

export interface ProfilePoint {
  pos: number;
  u: number;
  v: number;
  speed: number;
}

/** 沿水平(y 固定) 或垂直(x 固定) 直线提取速度剖面 */
export function velocityProfile(field: VectorField, axis: 'h' | 'v', fixed: number, samples = 100): ProfilePoint[] {
  const { cols, rows, width, height } = field.meta;
  const out: ProfilePoint[] = [];
  for (let s = 0; s < samples; s++) {
    const t = s / (samples - 1);
    const px = axis === 'h' ? t * width : fixed;
    const py = axis === 'h' ? fixed : t * height;
    const gx = (px - field.x[0]) / field.meta.step;
    const gy = (py - field.y[0]) / field.meta.step;
    if (gx < 0 || gx > cols - 1 || gy < 0 || gy > rows - 1) continue;
    const u = sampleBilinear(field.dx, cols, rows, gx, gy);
    const v = sampleBilinear(field.dy, cols, rows, gx, gy);
    out.push({ pos: axis === 'h' ? px : py, u, v, speed: Math.hypot(u, v) });
  }
  return out;
}

/** 峰锁定指数：小数位移直方图与均匀分布的 L1 偏差，0=无锁定，1=完全锁定整数像素 */
export function peakLockingIndex(field: VectorField): number {
  const bins = 20;
  const hist = new Array(bins).fill(0);
  let n = 0;
  for (let i = 0; i < field.dx.length; i++) {
    if (field.flag[i] === 1) continue;
    for (const d of [field.dx[i], field.dy[i]]) {
      const frac = d - Math.floor(d);
      hist[Math.min(bins - 1, Math.floor(frac * bins))]++;
      n++;
    }
  }
  if (n === 0) return 0;
  let dev = 0;
  for (const c of hist) dev += Math.abs(c / n - 1 / bins);
  return dev / 2;
}

export function computeStats(
  field: VectorField,
  truth?: { dx: Float32Array; dy: Float32Array },
): ResultStats {
  const n = field.dx.length;
  let valid = 0;
  let sumDisp = 0;
  let maxDisp = 0;
  let sumPr = 0;
  let sumSnr = 0;
  let sqErr = 0;
  let errN = 0;
  for (let i = 0; i < n; i++) {
    if (field.flag[i] === 1) continue;
    valid++;
    const d = Math.hypot(field.dx[i], field.dy[i]);
    sumDisp += d;
    maxDisp = Math.max(maxDisp, d);
    sumPr += field.peakRatio[i];
    sumSnr += field.snr[i];
    if (truth) {
      const ex = field.dx[i] - truth.dx[i];
      const ey = field.dy[i] - truth.dy[i];
      sqErr += ex * ex + ey * ey;
      errN += 2;
    }
  }
  return {
    totalVectors: n,
    validVectors: valid,
    outlierFraction: (n - valid) / n,
    rmsePx: truth && errN ? Math.sqrt(sqErr / errN) : undefined,
    meanDisplacement: valid ? sumDisp / valid : 0,
    maxDisplacement: maxDisp,
    meanPeakRatio: valid ? sumPr / valid : 0,
    meanSnr: valid ? sumSnr / valid : 0,
    peakLockingIndex: peakLockingIndex(field),
  };
}

/** 多组场的平均与脉动强度（RMS），网格需一致 */
export function ensembleStats(fields: VectorField[]): {
  mean: { u: Float32Array; v: Float32Array };
  rms: { u: Float32Array; v: Float32Array };
} {
  const n = fields[0].dx.length;
  const mu = new Float32Array(n);
  const mv = new Float32Array(n);
  for (const f of fields) {
    for (let i = 0; i < n; i++) {
      mu[i] += f.dx[i];
      mv[i] += f.dy[i];
    }
  }
  for (let i = 0; i < n; i++) {
    mu[i] /= fields.length;
    mv[i] /= fields.length;
  }
  const ru = new Float32Array(n);
  const rv = new Float32Array(n);
  for (const f of fields) {
    for (let i = 0; i < n; i++) {
      ru[i] += (f.dx[i] - mu[i]) ** 2;
      rv[i] += (f.dy[i] - mv[i]) ** 2;
    }
  }
  for (let i = 0; i < n; i++) {
    ru[i] = Math.sqrt(ru[i] / fields.length);
    rv[i] = Math.sqrt(rv[i] / fields.length);
  }
  return { mean: { u: mu, v: mv }, rms: { u: ru, v: rv } };
}
