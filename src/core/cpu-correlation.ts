// CPU 互相关引擎（参考实现 + WebGPU 不可用时的回退）
// 多轮：大窗口 → 小窗口，后序轮次按上一轮位移场对 B 帧做窗口变形，相关求残差
import type { CorrelationConfig, VectorField, VectorGridMeta } from '../types';
import { crossCorrelate2D } from './fft';
import { sampleBilinear } from './math-utils';
import { velocityAt } from './flow-fields';

export interface Grid {
  cols: number;
  rows: number;
  step: number;
  ws: number;
  /** 窗口左上角 */
  x0: Int32Array;
  y0: Int32Array;
  /** 窗口中心 */
  cx: Float32Array;
  cy: Float32Array;
}

export function buildGrid(w: number, h: number, ws: number, overlap: number): Grid {
  const step = Math.max(1, Math.round(ws * (1 - clamp01(overlap))));
  const cols = Math.max(1, Math.floor((w - ws) / step) + 1);
  const rows = Math.max(1, Math.floor((h - ws) / step) + 1);
  const n = cols * rows;
  const x0 = new Int32Array(n);
  const y0 = new Int32Array(n);
  const cx = new Float32Array(n);
  const cy = new Float32Array(n);
  let k = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const gx = c * step;
      const gy = r * step;
      x0[k] = gx;
      y0[k] = gy;
      cx[k] = gx + ws / 2;
      cy[k] = gy + ws / 2;
      k++;
    }
  }
  return { cols, rows, step, ws, x0, y0, cx, cy };
}

function clamp01(v: number) {
  return Math.min(1, Math.max(0, v));
}

/** 提取窗口并做均值扣除 + 标准差归一化（零均值归一化互相关） */
function extractNormalized(img: Float32Array, w: number, gx: number, gy: number, ws: number): Float32Array {
  const win = new Float32Array(ws * ws);
  let sum = 0;
  for (let r = 0; r < ws; r++) {
    const srcOff = (gy + r) * w + gx;
    const dstOff = r * ws;
    for (let c = 0; c < ws; c++) sum += win[dstOff + c] = img[srcOff + c];
  }
  const mean = sum / (ws * ws);
  let varSum = 0;
  for (let i = 0; i < win.length; i++) {
    win[i] -= mean;
    varSum += win[i] * win[i];
  }
  const std = Math.sqrt(varSum / win.length) || 1;
  for (let i = 0; i < win.length; i++) win[i] /= std;
  return win;
}

/** 按给定位移场变形后提取 B 窗口（双线性采样，位移在像素坐标上逐点给出） */
function extractDeformed(
  img: Float32Array,
  w: number,
  h: number,
  gx: number,
  gy: number,
  ws: number,
  dispX: Float32Array,
  dispY: Float32Array,
  grid: Grid,
): Float32Array {
  const win = new Float32Array(ws * ws);
  let sum = 0;
  for (let r = 0; r < ws; r++) {
    for (let c = 0; c < ws; c++) {
      const px = gx + c;
      const py = gy + r;
      const dx = sampleField(dispX, grid, px, py);
      const dy = sampleField(dispY, grid, px, py);
      const v = sampleBilinear(img, w, h, px + dx, py + dy);
      win[r * ws + c] = v;
      sum += v;
    }
  }
  const mean = sum / (ws * ws);
  let varSum = 0;
  for (let i = 0; i < win.length; i++) {
    win[i] -= mean;
    varSum += win[i] * win[i];
  }
  const std = Math.sqrt(varSum / win.length) || 1;
  for (let i = 0; i < win.length; i++) win[i] /= std;
  return win;
}

/** 双线性采样上一轮位移场（按网格中心坐标） */
function sampleField(field: Float32Array, grid: Grid, px: number, py: number): number {
  const fx = (px - grid.cx[0]) / grid.step;
  const fy = (py - grid.cy[0]) / grid.step;
  const c0 = Math.floor(fx);
  const r0 = Math.floor(fy);
  const tx = fx - c0;
  const ty = fy - r0;
  const c1 = Math.min(grid.cols - 1, c0 + 1);
  const r1 = Math.min(grid.rows - 1, r0 + 1);
  const cc0 = Math.max(0, c0);
  const rr0 = Math.max(0, r0);
  const i00 = rr0 * grid.cols + cc0;
  const i01 = rr0 * grid.cols + c1;
  const i10 = r1 * grid.cols + cc0;
  const i11 = r1 * grid.cols + c1;
  return (
    field[i00] * (1 - tx) * (1 - ty) +
    field[i01] * tx * (1 - ty) +
    field[i10] * (1 - tx) * ty +
    field[i11] * tx * ty
  );
}

export interface PeakResult {
  /** 位移（px，A→B，含亚像素） */
  dx: number;
  dy: number;
  peakRatio: number;
  snr: number;
}

/** 整数峰 + 三点高斯亚像素 + 峰值比/信噪比 */
export function analyzePlane(plane: Float32Array, ws: number): PeakResult {
  let peakIdx = 0;
  let peakVal = -Infinity;
  for (let i = 0; i < plane.length; i++) {
    if (plane[i] > peakVal) {
      peakVal = plane[i];
      peakIdx = i;
    }
  }
  const peakCol = peakIdx % ws;
  const peakRow = (peakIdx / ws) | 0;

  // 次峰：排除主峰 3×3 邻域
  let secondVal = -Infinity;
  for (let r = 0; r < ws; r++) {
    for (let c = 0; c < ws; c++) {
      if (Math.abs(r - peakRow) <= 1 && Math.abs(c - peakCol) <= 1) continue;
      const v = plane[r * ws + c];
      if (v > secondVal) secondVal = v;
    }
  }
  const peakRatio = secondVal > 0 ? peakVal / secondVal : peakVal > 0 ? 99 : 0;

  // 信噪比：主峰 / 背景均方根（排除 3×3 邻域）
  let sq = 0;
  let cnt = 0;
  for (let r = 0; r < ws; r++) {
    for (let c = 0; c < ws; c++) {
      if (Math.abs(r - peakRow) <= 1 && Math.abs(c - peakCol) <= 1) continue;
      sq += plane[r * ws + c] ** 2;
      cnt++;
    }
  }
  const bgRms = Math.sqrt(sq / Math.max(1, cnt));
  const snr = bgRms > 1e-12 ? peakVal / bgRms : 99;

  // 环形 FFT 索引 → 有符号位移（crossCorrelate2D 使用 A·conj(B)，峰在 -d 处）
  const wrap = (i: number) => (i > ws / 2 ? i - ws : i);
  const intDx = -wrap(peakCol);
  const intDy = -wrap(peakRow);

  const gauss1D = (rm: number, r0: number, rp: number): number => {
    if (rm <= 0 || r0 <= 0 || rp <= 0) return 0;
    const lm = Math.log(rm);
    const l0 = Math.log(r0);
    const lp = Math.log(rp);
    const denom = lm - 2 * l0 + lp;
    if (Math.abs(denom) < 1e-12) return 0;
    return 0.5 * (lm - lp) / denom;
  };

  const left = plane[peakRow * ws + ((peakCol - 1 + ws) % ws)];
  const right = plane[peakRow * ws + ((peakCol + 1) % ws)];
  const up = plane[((peakRow - 1 + ws) % ws) * ws + peakCol];
  const down = plane[((peakRow + 1) % ws) * ws + peakCol];
  // 亚像素修正方向与整数位移相反（峰索引 = -位移）
  const subX = -gauss1D(left, peakVal, right);
  const subY = -gauss1D(up, peakVal, down);

  return { dx: intDx + subX, dy: intDy + subY, peakRatio, snr };
}

export interface CorrelationRun {
  field: VectorField;
  elapsedMs: number;
}

export function runCorrelation(
  imgA: Uint16Array | Float32Array,
  imgB: Uint16Array | Float32Array,
  width: number,
  height: number,
  config: CorrelationConfig,
  storePlanes = false,
): CorrelationRun {
  const t0 = performance.now();
  const a = toFloat(imgA);
  const b = toFloat(imgB);

  let prev: { grid: Grid; dx: Float32Array; dy: Float32Array } | null = null;
  let field: VectorField | null = null;

  for (let pass = 0; pass < config.passes.length; pass++) {
    const { windowSize: ws, overlap } = config.passes[pass];
    const grid = buildGrid(width, height, ws, overlap);
    const n = grid.cols * grid.rows;
    const dx = new Float32Array(n);
    const dy = new Float32Array(n);
    const peakRatio = new Float32Array(n);
    const snr = new Float32Array(n);
    const planes: Float32Array[] | undefined = storePlanes ? new Array(n) : undefined;

    for (let k = 0; k < n; k++) {
      const winA = extractNormalized(a, width, grid.x0[k], grid.y0[k], ws);
      let winB: Float32Array;
      if (config.deformation && prev) {
        const defB = extractDeformed(b, width, height, grid.x0[k], grid.y0[k], ws, prev.dx, prev.dy, prev.grid);
        const plane = crossCorrelate2D(winA, defB, ws);
        const res = analyzePlane(plane, ws);
        // 残差位移叠加到上一轮估计
        const baseX = sampleField(prev.dx, prev.grid, grid.cx[k], grid.cy[k]);
        const baseY = sampleField(prev.dy, prev.grid, grid.cx[k], grid.cy[k]);
        dx[k] = baseX + res.dx;
        dy[k] = baseY + res.dy;
        peakRatio[k] = res.peakRatio;
        snr[k] = res.snr;
        if (planes) planes[k] = plane;
      } else {
        winB = extractNormalized(b, width, grid.x0[k], grid.y0[k], ws);
        const plane = crossCorrelate2D(winA, winB, ws);
        const res = analyzePlane(plane, ws);
        dx[k] = res.dx;
        dy[k] = res.dy;
        peakRatio[k] = res.peakRatio;
        snr[k] = res.snr;
        if (planes) planes[k] = plane;
      }
    }
    const meta: VectorGridMeta = {
      cols: grid.cols,
      rows: grid.rows,
      windowSize: ws,
      overlap,
      step: grid.step,
      width,
      height,
    };
    field = {
      meta,
      x: Float32Array.from(grid.cx),
      y: Float32Array.from(grid.cy),
      dx,
      dy,
      peakRatio,
      snr,
      planes,
      flag: new Uint8Array(n),
    };
    prev = { grid, dx, dy };
  }

  const elapsedMs = performance.now() - t0;
  return { field: field!, elapsedMs };
}

function toFloat(img: Uint16Array | Float32Array): Float32Array {
  if (img instanceof Float32Array) return img;
  const out = new Float32Array(img.length);
  for (let i = 0; i < img.length; i++) out[i] = img[i] / 65535;
  return out;
}

/** 在给定矢量网格上采样解析真值位移（px） */
export function sampleTruth(
  flow: (x: number, y: number) => { x: number; y: number },
  dt: number,
  field: VectorField,
): { dx: Float32Array; dy: Float32Array } {
  const n = field.x.length;
  const dx = new Float32Array(n);
  const dy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = flow(field.x[i], field.y[i]);
    dx[i] = v.x * dt;
    dy[i] = v.y * dt;
  }
  return { dx, dy };
}

export { velocityAt };
