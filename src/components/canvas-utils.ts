// Canvas 工具：16bit 帧显示、矢量场叠加
import type { VectorField } from '../types';

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  frame: Uint16Array | Uint8Array,
  w: number,
  h: number,
): void {
  const canvas = ctx.canvas;
  canvas.width = w;
  canvas.height = h;
  const img = ctx.createImageData(w, h);
  let max = 1;
  for (let i = 0; i < frame.length; i++) max = Math.max(max, frame[i]);
  const is16 = frame instanceof Uint16Array;
  for (let i = 0; i < frame.length; i++) {
    const v = is16 ? Math.min(255, Math.round((frame[i] / max) * 255)) : frame[i];
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function speedColor(t: number): string {
  // 蓝 → 青 → 绿 → 黄 → 红
  const stops = [
    [40, 90, 180],
    [40, 180, 200],
    [60, 200, 120],
    [240, 200, 60],
    [230, 80, 70],
  ];
  const x = Math.min(0.999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = stops[i];
  const b = stops[Math.min(stops.length - 1, i + 1)];
  const c = a.map((v, k) => Math.round(v + (b[k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export interface OverlayOptions {
  arrowScale: number;
  showReplaced: boolean;
  onPick?: (index: number) => void;
}

export function drawVectorOverlay(
  ctx: CanvasRenderingContext2D,
  field: VectorField,
  opts: OverlayOptions,
): () => number | null {
  const { meta } = field;
  let maxSpeed = 0;
  for (let i = 0; i < field.dx.length; i++) {
    maxSpeed = Math.max(maxSpeed, Math.hypot(field.dx[i], field.dy[i]));
  }
  maxSpeed = maxSpeed || 1;
  const hit: { x: number; y: number; r: number; idx: number }[] = [];

  for (let i = 0; i < field.x.length; i++) {
    const cx = field.x[i];
    const cy = field.y[i];
    const u = field.dx[i];
    const v = field.dy[i];
    const speed = Math.hypot(u, v);
    const len = speed * opts.arrowScale;
    const ang = Math.atan2(v, u);
    const replaced = field.flag[i] === 2;
    if (replaced && !opts.showReplaced) continue;

    ctx.strokeStyle = replaced ? '#c084fc' : speedColor(speed / maxSpeed);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 1.4;
    const ex = cx + Math.cos(ang) * len;
    const ey = cy + Math.sin(ang) * len;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    // 箭头
    const head = Math.min(5, len * 0.5);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - head * Math.cos(ang - 0.45), ey - head * Math.sin(ang - 0.45));
    ctx.lineTo(ex - head * Math.cos(ang + 0.45), ey - head * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
    hit.push({ x: cx, y: cy, r: Math.max(meta.step * 0.6, 8), idx: i });
  }

  return () => null; // 命中检测由组件层基于事件坐标做
}

export function pickVector(
  field: VectorField,
  px: number,
  py: number,
  scaleX: number,
  scaleY: number,
): number {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < field.x.length; i++) {
    const dx = field.x[i] * scaleX - px;
    const dy = field.y[i] * scaleY - py;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
