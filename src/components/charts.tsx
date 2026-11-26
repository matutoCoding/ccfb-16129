import { useEffect, useRef, useState } from 'react';
import type { VectorField } from '../types';

export function Histogram({ field }: { field: VectorField }) {
  const W = 720;
  const H = 190;
  const pad = 28;
  const max = Math.max(1, ...field.histogram);
  const edges = field.histogramEdges;
  const min = edges[0];
  const maxEdge = edges[edges.length - 1];
  const x = (v: number) => pad + (v - min) / (maxEdge - min) * (W - pad * 2);
  const bw = (W - pad * 2) / field.histogram.length;
  return (
    <svg className="histogram" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <line key={t} x1={pad} x2={W - pad} y1={pad + t * (H - pad * 2)} y2={pad + t * (H - pad * 2)} stroke="var(--grid)" />
      ))}
      {field.histogram.map((c, i) => {
        const h = c / max * (H - pad * 2);
        const center = (edges[i] + edges[i + 1]) / 2;
        const integer = Math.abs(center - Math.round(center)) < 0.09 && Math.abs(center) > 0.4;
        return <rect key={i} x={pad + i * bw} y={H - pad - h} width={Math.max(0.5, bw - 0.3)} height={h} fill={integer ? 'var(--warn)' : 'var(--accent)'} opacity={integer ? 0.9 : 0.62} />;
      })}
      {[-8, -4, 0, 4, 8].map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={pad - 4} y2={H - pad} stroke={t === 0 ? 'var(--muted)' : 'var(--grid)'} />
          <text x={x(t)} y={H - 8} fontSize="11" fill="var(--muted)" textAnchor="middle">{t}</text>
        </g>
      ))}
      <text x={pad} y={16} fontSize="12" fill="var(--muted)">dx/dy 分数位移分布；黄色为整数像素 ±0.08</text>
    </svg>
  );
}

export function ProfileChart({ profile, axis }: { profile: { coordinate: number; u: number; v: number; speed: number }[]; axis: 'x' | 'y' }) {
  const W = 720;
  const H = 260;
  const pad = 42;
  if (profile.length < 2) return <div className="empty">剖面有效点不足</div>;
  const xs = profile.map((p) => p.coordinate);
  const ys = profile.flatMap((p) => [p.u, p.v, p.speed]);
  const xmin = Math.min(...xs), xmax = Math.max(...xs);
  const ymin = Math.min(0, ...ys), ymax = Math.max(...ys, 1);
  const X = (x: number) => pad + (x - xmin) / Math.max(1e-6, xmax - xmin) * (W - pad * 2);
  const Y = (y: number) => H - pad - (y - ymin) / Math.max(1e-6, ymax - ymin) * (H - pad * 2);
  const path = (key: 'u' | 'v' | 'speed') => profile.map((p, i) => `${i ? 'L' : 'M'}${X(p.coordinate).toFixed(1)},${Y(p[key]).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 280 }}>
      {[0, .25, .5, .75, 1].map((t) => <line key={t} x1={pad} x2={W - pad} y1={pad + t * (H - pad * 2)} y2={pad + t * (H - pad * 2)} stroke="var(--grid)" />)}
      <line x1={pad} x2={W - pad} y1={Y(0)} y2={Y(0)} stroke="var(--muted)" />
      <path d={path('speed')} fill="none" stroke="var(--good)" strokeWidth="3" />
      <path d={path('u')} fill="none" stroke="var(--accent)" strokeWidth="2" />
      <path d={path('v')} fill="none" stroke="var(--accent2)" strokeWidth="2" />
      <text x={pad} y={20} fill="var(--muted)" fontSize="12">{axis === 'y' ? '固定 x，沿 y 的速度剖面' : '固定 y，沿 x 的速度剖面'}（px → mm/s）</text>
      <text x={W - pad} y={H - 12} fill="var(--muted)" fontSize="12" textAnchor="end">coordinate px</text>
    </svg>
  );
}

export function Surface3D({ plane, n }: { plane: Float32Array | null; n: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [yaw, setYaw] = useState(-0.65);
  const [pitch, setPitch] = useState(0.52);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const W = rect.width;
    const H = rect.height;
    ctx.clearRect(0, 0, W, H);

    const cx = W / 2;
    const cy = H / 2 + 24;
    const scale = Math.min(W, H) * 0.34;
    const project = (x: number, y: number, z: number) => {
      const x1 = x * Math.cos(yaw) - y * Math.sin(yaw);
      const y1 = x * Math.sin(yaw) + y * Math.cos(yaw);
      const z1 = z;
      const y2 = y1 * Math.cos(pitch) - z1 * Math.sin(pitch);
      const z2 = y1 * Math.sin(pitch) + z1 * Math.cos(pitch);
      return { x: cx + x1 * scale * 1.5, y: cy + y2 * scale * 1.15 - z2 * scale * 0.18, depth: z2 };
    };

    // axes/base
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    ctx.strokeStyle = 'rgba(147,164,195,.35)';
    corners.forEach(([x, y], i) => {
      const a = project(x, y, -1.05);
      const b = project(...corners[(i + 1) % 4] as [number, number], -1.05);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    });

    if (!plane) {
      ctx.fillStyle = 'var(--muted)';
      ctx.font = '14px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('点击矢量窗口后在此显示相关平面', cx, cy);
      return;
    }

    const step = n > 40 ? 2 : 1;
    let maxV = 1e-9;
    let minV = Infinity;
    for (const v of plane) { maxV = Math.max(maxV, v); minV = Math.min(minV, v); }
    const norm = (v: number) => {
      const clipped = Math.max(minV, v);
      return Math.pow(Math.max(0, clipped / maxV), 0.72) * 1.65 - 1.05;
    };
    const coord = (i: number) => (i / (n - 1) - 0.5) * 2;
    const lines: Array<{ depth: number; draw: () => void }> = [];

    for (let y = 0; y < n; y += step) {
      for (let x = 0; x < n; x += step) {
        if (x + step < n) {
          const z0 = norm(plane[y * n + x]);
          const z1 = norm(plane[y * n + x + step]);
          const a = project(coord(x), coord(y), z0);
          const b = project(coord(x + step), coord(y), z1);
          const strength = Math.max(0, (z0 + z1 + 2.1) / 3.7);
          lines.push({
            depth: (a.depth + b.depth) / 2,
            draw: () => {
              ctx.strokeStyle = `hsla(${205 - strength * 190}, 95%, ${48 + strength * 20}%, .82)`;
              ctx.lineWidth = 1.15;
              ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            },
          });
        }
        if (y + step < n) {
          const z0 = norm(plane[y * n + x]);
          const z1 = norm(plane[(y + step) * n + x]);
          const a = project(coord(x), coord(y), z0);
          const b = project(coord(x), coord(y + step), z1);
          const strength = Math.max(0, (z0 + z1 + 2.1) / 3.7);
          lines.push({
            depth: (a.depth + b.depth) / 2,
            draw: () => {
              ctx.strokeStyle = `hsla(${205 - strength * 190}, 95%, ${48 + strength * 20}%, .72)`;
              ctx.lineWidth = 1.05;
              ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            },
          });
        }
      }
    }
    lines.sort((a, b) => a.depth - b.depth).forEach((l) => l.draw());

    ctx.fillStyle = 'var(--muted)';
    ctx.font = '12px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`peak=${maxV.toExponential(2)} 拖拽旋转`, 14, 20);
  }, [plane, n, yaw, pitch]);

  return (
    <canvas
      ref={ref} className="surface-canvas"
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, yaw, pitch }; }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        setYaw(drag.current.yaw + (e.clientX - drag.current.x) * 0.01);
        setPitch(Math.max(-0.2, Math.min(1.35, drag.current.pitch + (e.clientY - drag.current.y) * 0.008)));
      }}
      onPointerUp={() => { drag.current = null; }}
    />
  );
}
