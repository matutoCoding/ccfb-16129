import { useEffect, useRef, useState } from 'react';
import type { FlowConfig, SynthesisConfig } from '../types';
import { flowVelocity } from '../lib/flow';

interface P3 { x: number; y: number; z: number }

export function FlowSheet3D({ flow, synth }: { flow: FlowConfig; synth: SynthesisConfig }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [yaw, setYaw] = useState(-0.72);
  const [pitch, setPitch] = useState(0.46);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = rect.width;
    const H = rect.height;
    ctx.clearRect(0, 0, W, H);

    const L = synth.width / synth.pxPerMm;
    const D = synth.height / synth.pxPerMm;
    const Z = Math.max(24, flow.sheetThicknessMm * 14);
    const cx = W / 2;
    const cy = H / 2 + 34;
    const scale = Math.min(W / (L * 1.65), H / (D * 1.6 + Z * 1.4));
    const project = (p: P3) => {
      // Center physical coordinates. Image y becomes scene depth; physical z becomes vertical.
      const x = p.x - L / 2;
      const depth = p.y - D / 2;
      const z = p.z - flow.sheetZMm;
      const x1 = x * Math.cos(yaw) - depth * Math.sin(yaw);
      const d1 = x * Math.sin(yaw) + depth * Math.cos(yaw);
      const vertical = z;
      const d2 = d1 * Math.cos(pitch) - vertical * Math.sin(pitch);
      const z2 = d1 * Math.sin(pitch) + vertical * Math.cos(pitch);
      return { x: cx + x1 * scale, y: cy + d2 * scale * 0.72 - z2 * scale, depth: z2 };
    };

    const line3 = (a: P3, b: P3, color: string, width = 1, dash?: number[]) => {
      const pa = project(a);
      const pb = project(b);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash ?? []);
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      ctx.setLineDash([]);
    };

    // Tank / wind-tunnel wire box.
    const x0 = 0, x1 = L, y0 = 0, y1 = D, z0 = flow.sheetZMm - Z / 2, z1 = flow.sheetZMm + Z / 2;
    const edges: [P3, P3][] = [
      [{ x: x0, y: y0, z: z0 }, { x: x1, y: y0, z: z0 }],
      [{ x: x1, y: y0, z: z0 }, { x: x1, y: y1, z: z0 }],
      [{ x: x1, y: y1, z: z0 }, { x: x0, y: y1, z: z0 }],
      [{ x: x0, y: y1, z: z0 }, { x: x0, y: y0, z: z0 }],
      [{ x: x0, y: y0, z: z1 }, { x: x1, y: y0, z: z1 }],
      [{ x: x1, y: y0, z: z1 }, { x: x1, y: y1, z: z1 }],
      [{ x: x1, y: y1, z: z1 }, { x: x0, y: y1, z: z1 }],
      [{ x: x0, y: y1, z: z1 }, { x: x0, y: y0, z: z1 }],
      [{ x: x0, y: y0, z: z0 }, { x: x0, y: y0, z: z1 }],
      [{ x: x1, y: y0, z: z0 }, { x: x1, y: y0, z: z1 }],
      [{ x: x1, y: y1, z: z0 }, { x: x1, y: y1, z: z1 }],
      [{ x: x0, y: y1, z: z0 }, { x: x0, y: y1, z: z1 }],
    ];
    edges.forEach(([a, b]) => line3(a, b, 'rgba(147,164,195,.34)', 1));

    // Gaussian light-sheet slab.
    const th = flow.sheetThicknessMm;
    const sheetZ0 = flow.sheetZMm - th / 2;
    const sheetZ1 = flow.sheetZMm + th / 2;
    const corners: P3[] = [
      { x: 0, y: 0, z: sheetZ0 }, { x: L, y: 0, z: sheetZ0 },
      { x: L, y: D, z: sheetZ0 }, { x: 0, y: D, z: sheetZ0 },
    ];
    const top: P3[] = [
      { x: 0, y: 0, z: sheetZ1 }, { x: L, y: 0, z: sheetZ1 },
      { x: L, y: D, z: sheetZ1 }, { x: 0, y: D, z: sheetZ1 },
    ];
    const poly = (pts: P3[], fill: string) => {
      const pp = pts.map(project);
      ctx.beginPath(); ctx.moveTo(pp[0].x, pp[0].y);
      pp.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = 'rgba(76,201,240,.75)'; ctx.stroke();
    };
    poly(corners, 'rgba(76,201,240,.10)');
    poly(top, 'rgba(76,201,240,.20)');
    for (const [a, b] of [[corners[0], top[0]], [corners[1], top[1]], [corners[2], top[2]], [corners[3], top[3]]] as [P3, P3][]) line3(a, b, 'rgba(76,201,240,.55)', 1.5);

    // Streamlines integrated in the sheet plane.
    const seeds: P3[] = [];
    for (let y = D * 0.12; y < D * 0.95; y += D / 7) seeds.push({ x: L * 0.06, y, z: flow.sheetZMm });
    if (flow.kind !== 'uniform') {
      for (let k = 0; k < 10; k++) {
        const a = k / 10 * Math.PI * 2;
        seeds.push({ x: flow.centerXMm + Math.cos(a) * flow.coreRadiusMm * 2.2, y: flow.centerYMm + Math.sin(a) * flow.coreRadiusMm * 2.2, z: flow.sheetZMm });
      }
    }
    ctx.lineWidth = 1.6;
    for (const seed of seeds) {
      let x = seed.x;
      let y = seed.y;
      ctx.beginPath();
      for (let k = 0; k < 120; k++) {
        const v = flowVelocity(flow, x, y);
        const mag = Math.hypot(v.x, v.y) || 1;
        const h = Math.min(L, D) * 0.018;
        x += h * v.x / mag;
        y += h * v.y / mag;
        if (x < 0 || x > L || y < 0 || y > D) break;
        const p = project({ x, y, z: flow.sheetZMm });
        if (k === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = 'rgba(124,92,255,.82)';
      ctx.stroke();
    }

    // Coordinate labels.
    const label = (text: string, p: P3, color = '#93a4c3') => {
      const q = project(p);
      ctx.fillStyle = color;
      ctx.font = '12px ui-monospace, Consolas, monospace';
      ctx.fillText(text, q.x + 5, q.y - 5);
    };
    label('x', { x: L * 1.04, y: 0, z: z0 }, '#4cc9f0');
    label('y/image', { x: 0, y: D * 1.04, z: z0 }, '#4cc9f0');
    label('z/片光法向', { x: 0, y: 0, z: z1 * 1.05 }, '#ffd166');
    ctx.fillStyle = '#e8eefc';
    ctx.font = '13px system-ui, Microsoft YaHei';
    ctx.fillText(`片光 z=${flow.sheetZMm.toFixed(1)} mm · FWHM ${flow.sheetThicknessMm.toFixed(2)} mm · 拖拽旋转`, 14, 22);
  }, [flow, synth, yaw, pitch]);

  return (
    <canvas
      ref={ref} className="canvas-3d"
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, yaw, pitch }; }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        setYaw(drag.current.yaw + (e.clientX - drag.current.x) * 0.009);
        setPitch(Math.max(-0.35, Math.min(1.2, drag.current.pitch + (e.clientY - drag.current.y) * 0.006)));
      }}
      onPointerUp={() => { drag.current = null; }}
    />
  );
}
