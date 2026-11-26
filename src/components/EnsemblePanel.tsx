import { useEffect, useMemo, useRef, useState } from 'react';
import { useStudio } from '../state';
import { getField } from '../lib/db';
import { ensembleStatistics } from '../lib/stats';
import type { VectorField } from '../types';
import { Card, Badge } from './ui';

type Stats = ReturnType<typeof ensembleStatistics>;

export function EnsemblePanel() {
  const { pairs } = useStudio();
  const [ids, setIds] = useState<string[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'mean' | 'rms'>('mean');

  useEffect(() => {
    let alive = true;
    void (async () => {
      const fs: VectorField[] = [];
      for (const p of pairs) {
        const f = await getField(p.id);
        if (f) fs.push(f);
      }
      if (!alive) return;
      setIds(fs.map((f) => f.pairId));
      try {
        const reference = fs[0];
        const same = reference ? fs.filter((f) => f.cols === reference.cols && f.rows === reference.rows) : [];
        setStats(same.length ? ensembleStatistics(same) : null);
        setError(fs.length !== same.length ? '部分矢量网格不同，已只合并同网格字段' : '');
      } catch (e) { setError(String(e)); }
    })();
    return () => { alive = false; };
  }, [pairs]);

  const maxRms = useMemo(() => stats ? Math.max(1, ...Array.from(stats.rmsSpeedFluctuation)) : 1, [stats]);
  const meanSpeed = useMemo(() => {
    if (!stats) return new Float32Array();
    return Float32Array.from(stats.averageU, (u, i) => Math.hypot(u, stats.averageV[i]));
  }, [stats]);
  const maxMean = useMemo(() => meanSpeed.length ? Math.max(1, ...Array.from(meanSpeed)) : 1, [meanSpeed]);
  const firstField = useFirstField(ids[0]);

  if (!stats) return <div className="empty"><strong>还没有可统计的批量矢量场</strong><span>后台队列完成多对图像后，这里自动计算平均流场和脉动强度。</span></div>;

  return (
    <Card
      title="平均流场与脉动强度"
      hint={`合并 ${ids.length} 个同网格矢量场；均值/Welford 脉动 RMS 逐格累积`}
      right={<div className="row-inline">{error ? <Badge tone="warn">{error}</Badge> : <Badge tone="good">就绪</Badge>}<div className="tabs"><button className={mode === 'mean' ? 'active' : ''} onClick={() => setMode('mean')}>平均流场</button><button className={mode === 'rms' ? 'active' : ''} onClick={() => setMode('rms')}>脉动 RMS</button></div></div>}
    >
      <div className="kpi-row">
        <div className="kpi"><div className="label">图像对数量</div><div className="value">{ids.length}</div></div>
        <div className="kpi"><div className="label">最大平均速度</div><div className="value">{maxMean.toFixed(1)}</div><div className="sub">mm/s</div></div>
        <div className="kpi"><div className="label">最大脉动 RMS</div><div className="value">{maxRms.toFixed(1)}</div><div className="sub">mm/s</div></div>
      </div>
      {firstField && (
        <div style={{ position: 'relative', marginTop: 12 }}>
          <Heatmap
            field={firstField}
            values={mode === 'mean' ? meanSpeed : stats.rmsSpeedFluctuation}
            max={mode === 'mean' ? maxMean : maxRms}
            mode={mode}
          />
          {mode === 'mean' && <MeanQuiver field={firstField} stats={stats} />}
        </div>
      )}
      <div className="small muted" style={{ marginTop: 6 }}>
        {mode === 'mean' ? '平均速度大小热力图与平均矢量箭头（蓝青箭头）' : '脉动速度 RMS 热力图（红=高）'}
      </div>
    </Card>
  );
}

function useFirstField(id?: string) {
  const [f, setF] = useState<VectorField | null>(null);
  useEffect(() => { if (id) void getField(id).then((f) => setF(f ?? null)); }, [id]);
  return f;
}

function Heatmap({ field, values, max, mode }: { field: VectorField; values: Float32Array; max: number; mode: 'mean' | 'rms' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const w = field.cols;
    const h = field.rows;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < values.length; i++) {
      const t = Math.min(1, values[i] / max);
      if (mode === 'rms') {
        img.data[i * 4] = Math.round(40 + 215 * t);
        img.data[i * 4 + 1] = Math.round(180 * (1 - t) + 40);
        img.data[i * 4 + 2] = Math.round(255 * (1 - t));
      } else {
        // Navy -> cyan -> warm yellow.
        img.data[i * 4] = Math.round(18 + 230 * Math.max(0, t - 0.55) / 0.45);
        img.data[i * 4 + 1] = Math.round(70 + 180 * t);
        img.data[i * 4 + 2] = Math.round(150 + 80 * (1 - t));
      }
      img.data[i * 4 + 3] = 210;
    }
    ctx.putImageData(img, 0, 0);
  }, [field.cols, field.rows, values, max, mode]);
  const cssH = Math.round(720 * field.rows / field.cols);
  return <canvas ref={ref} style={{ width: '100%', height: cssH, imageRendering: 'pixelated', borderRadius: 12, border: '1px solid var(--border)' }} />;
}

function MeanQuiver({ field, stats }: { field: VectorField; stats: Stats }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = field.width;
    canvas.height = field.height;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const maxU = Math.max(1, ...Array.from(stats.averageU, (u, i) => Math.hypot(u, stats.averageV[i])));
    ctx.strokeStyle = 'rgba(232,238,252,.9)';
    ctx.fillStyle = 'rgba(76,201,240,.95)';
    ctx.lineWidth = Math.max(1.4, field.width / 1100);
    for (let j = 1; j < field.rows - 1; j += 2) {
      for (let i = 1; i < field.cols - 1; i += 2) {
        const k = j * field.cols + i;
        const v = field.vectors[k];
        if (!v) continue;
        const mag = Math.hypot(stats.averageU[k], stats.averageV[k]);
        const len = 8 + 26 * mag / maxU;
        const ang = Math.atan2(stats.averageV[k], stats.averageU[k]);
        const x2 = v.x + Math.cos(ang) * len;
        const y2 = v.y + Math.sin(ang) * len;
        ctx.beginPath(); ctx.moveTo(v.x, v.y); ctx.lineTo(x2, y2); ctx.stroke();
        const head = 6;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
        ctx.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45));
        ctx.closePath(); ctx.fill();
      }
    }
  }, [field, stats]);
  return <canvas ref={ref} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />;
}
