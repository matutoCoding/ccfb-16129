// 矢量后处理页：归一化中值检测、插值补全（颜色区分）、涡量/流线/速度剖面、
// 批量平均流场与脉动强度、Tecplot/MATLAB/参数报告导出
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import {
  blobToFrame, getImagePair, listImagePairs, listResults,
} from '../core/storage';
import {
  DEFAULT_POST, magnitude, normalizedMedianTest, rejectAndInterpolate,
  streamlines, velocityProfile, vorticity,
  type Streamline,
} from '../core/postprocess';
import { ensembleStats } from '../core/postprocess';
import { drawVectorOverlay, renderFrame } from '../components/canvas-utils';
import { downloadAll, toMatlabScript, toTecplot, downloadText, toParameterReport } from '../core/exporters';
import type { ProcessingResult, VectorField } from '../types';

type ViewMode = 'vectors' | 'vorticity' | 'streamlines' | 'profile';

export function PostprocessPage() {
  const [pairs, setPairs] = useState<{ id: string; name: string }[]>([]);
  const [results, setResults] = useState<ProcessingResult[]>([]);
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [threshold, setThreshold] = useState(DEFAULT_POST.threshold);
  const [epsilon, setEpsilon] = useState(DEFAULT_POST.epsilon);
  const [mode, setMode] = useState<ViewMode>('vectors');
  const [ensemble, setEnsemble] = useState<{ mean: VectorField; rms: VectorField } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const currentExperimentId = useStore((s) => s.currentExperimentId);

  useEffect(() => {
    (async () => {
      if (!currentExperimentId) return;
      const ps = await listImagePairs(currentExperimentId);
      setPairs(ps.map((p) => ({ id: p.id, name: p.name })));
      const all = (await Promise.all(ps.map((p) => listResults(p.id)))).flat();
      setResults(all.sort((a, b) => b.createdAt - a.createdAt));
      if (all.length) setSelectedResultId(all[0].id);
    })();
  }, [currentExperimentId]);

  const original = results.find((r) => r.id === selectedResultId) ?? null;

  // 深拷贝一份用于交互式后处理，不污染已存结果
  const working = useMemo<ProcessingResult | null>(() => {
    if (!original) return null;
    const f: VectorField = {
      ...original.field,
      x: original.field.x.slice(),
      y: original.field.y.slice(),
      dx: original.field.dx.slice(),
      dy: original.field.dy.slice(),
      peakRatio: original.field.peakRatio.slice(),
      snr: original.field.snr.slice(),
      flag: new Uint8Array(original.field.flag.length),
    };
    return { ...original, field: f };
  }, [original]);

  useEffect(() => {
    if (!working) return;
    const f = working.field;
    f.flag.fill(0);
    f.dx.set(original!.field.dx);
    f.dy.set(original!.field.dy);
    rejectAndInterpolate(f, { epsilon, threshold });
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working, threshold, epsilon, mode]);

  const redraw = async () => {
    if (!working || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d')!;
    const pair = await getImagePair(working.imagePairId);
    if (pair?.frameA) {
      const frame = await blobToFrame(pair.frameA);
      renderFrame(ctx, frame, pair.width, pair.height);
    } else {
      ctx.canvas.width = working.field.meta.width;
      ctx.canvas.height = working.field.meta.height;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    const f = working.field;
    if (mode === 'vectors') {
      drawVectorOverlay(ctx, f, { arrowScale: 1.6, showReplaced: true });
    } else if (mode === 'vorticity') {
      drawScalarField(ctx, vorticity(f), f);
    } else if (mode === 'streamlines') {
      drawStreamlines(ctx, streamlines(f), f);
    } else {
      drawVectorOverlay(ctx, f, { arrowScale: 1.6, showReplaced: true });
      drawProfileLine(ctx, f);
    }
  };

  const buildEnsemble = () => {
    const fields = results.map((r) => r.field).filter((f) => f.meta.cols === results[0].field.meta.cols);
    if (fields.length < 2) {
      alert('至少需要两个同网格结果才能做统计');
      return;
    }
    const { mean, rms } = ensembleStats(fields);
    const base = fields[0];
    const mk = (u: Float32Array, v: Float32Array): VectorField => ({
      meta: base.meta,
      x: base.x.slice(), y: base.y.slice(),
      dx: u, dy: v,
      peakRatio: base.peakRatio.slice(), snr: base.snr.slice(),
      flag: new Uint8Array(base.flag.length),
    });
    setEnsemble({ mean: mk(mean.u, mean.v), rms: mk(rms.u, rms.v) });
  };

  return (
    <div>
      <h2 className="page-title">矢量后处理</h2>
      <p className="page-sub">归一化中值检测剔除坏矢量并以邻域插值补全（紫色），输出涡量、流线、速度剖面、平均流场与脉动强度，并导出 Tecplot / MATLAB / 参数报告。</p>
      <div className="grid-2">
        <div className="panel">
          <h3>选择处理结果</h3>
          {results.length === 0 && <div className="empty">还没有处理结果，先到互相关页处理图像对</div>}
          <table>
            <tbody>
              {results.map((r) => (
                <tr key={r.id} style={{ cursor: 'pointer', background: selectedResultId === r.id ? 'var(--panel-2)' : undefined }}
                  onClick={() => setSelectedResultId(r.id)}>
                  <td>
                    <b>{pairs.find((p) => p.id === r.imagePairId)?.name ?? r.imagePairId}</b>
                    <div className="muted" style={{ fontSize: 11 }}>
                      {r.backend} · {r.field.meta.cols}×{r.field.meta.rows} · {new Date(r.createdAt).toLocaleTimeString()}
                    </div>
                  </td>
                  <td style={{ width: 90 }}>
                    {r.stats.rmsePx !== undefined && (
                      <span className={`tag ${r.stats.rmsePx < 0.1 ? 'ok' : 'err'}`}>
                        RMSE {r.stats.rmsePx.toFixed(3)}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3>归一化中值检测</h3>
          <label className="field">
            <span>阈值系数 <b>{threshold.toFixed(1)}</b>（典型 2.0）</span>
            <input type="range" min={1} max={4} step={0.1} value={threshold}
              onChange={(e) => setThreshold(+e.target.value)} />
          </label>
          <label className="field">
            <span>归一化小量 ε (px) <b>{epsilon.toFixed(2)}</b></span>
            <input type="range" min={0.02} max={0.5} step={0.01} value={epsilon}
              onChange={(e) => setEpsilon(+e.target.value)} />
          </label>
          {working && (
            <table>
              <tbody>
                <tr><th>本轮判废/插值</th><td>{working.field.flag.filter((f) => f > 0).length} 个</td></tr>
                <tr><th>原始判废（处理时）</th><td>{original?.post.replaced.length ?? 0} 个</td></tr>
              </tbody>
            </table>
          )}

          <h3>显示模式</h3>
          <div className="tabs">
            {([['vectors', '矢量'], ['vorticity', '涡量'], ['streamlines', '流线'], ['profile', '速度剖面']] as [ViewMode, string][]).map(
              ([m, label]) => (
                <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>{label}</button>
              ),
            )}
          </div>

          <h3>导出与统计</h3>
          <div className="row mb">
            <button disabled={!working} onClick={() => working && downloadAll(working, 'piv_field')}>导出三件套</button>
            <button className="secondary" disabled={results.length < 2} onClick={buildEnsemble}>平均/RMS</button>
          </div>
          {working && (
            <div className="row">
              <button className="small secondary"
                onClick={() => downloadText('piv_tecplot.dat', toTecplot(working.field))}>Tecplot</button>
              <button className="small secondary"
                onClick={() => downloadText('piv_matlab.m', toMatlabScript(working.field))}>MATLAB</button>
              <button className="small secondary"
                onClick={() => downloadText('piv_report.md', toParameterReport(working), 'text/markdown')}>报告</button>
            </div>
          )}
          <div className="muted" style={{ fontSize: 11.5, marginTop: 8 }}>
            紫色箭头 = 邻域插值补全；导出文件中 flag 列：0 原始有效，1 判废，2 插值。
          </div>
        </div>

        <div className="panel">
          {!working ? (
            <div className="empty">选择左侧结果</div>
          ) : (
            <>
              <canvas ref={canvasRef} style={{ width: '100%' }} />
              {mode === 'profile' && <ProfileChart field={working.field} />}
              {ensemble && (
                <div className="mt">
                  <h3>集合统计（{results.length} 个场）</h3>
                  <div className="row">
                    <div>
                      <div className="muted mb" style={{ fontSize: 12 }}>平均流场</div>
                      <SmallField field={ensemble.mean} scalar={magnitude(ensemble.mean)} title="|U|mean" />
                    </div>
                    <div>
                      <div className="muted mb" style={{ fontSize: 12 }}>脉动强度 RMS</div>
                      <SmallField field={ensemble.rms} scalar={magnitude(ensemble.rms)} title="u'rms" />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function drawScalarField(ctx: CanvasRenderingContext2D, scalar: Float32Array, f: VectorField) {
  const { cols, rows, step, windowSize } = f.meta;
  for (let i = 0; i < scalar.length; i++) {
    const c = i % cols;
    const r = (i / cols) | 0;
    const t = scalar[i];
    const hue = 240 - Math.min(240, Math.max(0, (t + 0.05) * 1800));
    ctx.fillStyle = `hsla(${hue},85%,55%,0.75)`;
    ctx.fillRect(c * step, r * step, step, step);
  }
  void windowSize;
}

function drawStreamlines(ctx: CanvasRenderingContext2D, lines: Streamline[], f: VectorField) {
  ctx.strokeStyle = 'rgba(77,163,255,0.9)';
  ctx.lineWidth = 1.2;
  for (const line of lines) {
    ctx.beginPath();
    line.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
  void f;
}

function drawProfileLine(ctx: CanvasRenderingContext2D, f: VectorField) {
  const y = f.meta.height / 2;
  ctx.strokeStyle = '#f5a623';
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(f.meta.width, y);
  ctx.stroke();
  ctx.setLineDash([]);
}

function ProfileChart({ field }: { field: VectorField }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const profile = velocityProfile(field, 'h', field.meta.height / 2, 120);
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    c.width = 500;
    c.height = 180;
    ctx.fillStyle = '#0a0f16';
    ctx.fillRect(0, 0, c.width, c.height);
    const maxU = Math.max(1, ...profile.map((p) => Math.abs(p.u)));
    ctx.strokeStyle = '#4da3ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    profile.forEach((p, i) => {
      const x = (i / (profile.length - 1)) * c.width;
      const y = c.height / 2 - (p.u / maxU) * (c.height / 2 - 16);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = '#8a99ab';
    ctx.font = '11px sans-serif';
    ctx.fillText('水平中线速度剖面 u(x)', 10, 16);
    ctx.fillText(`u min ${Math.min(...profile.map((p) => p.u)).toFixed(2)} / max ${Math.max(...profile.map((p) => p.u)).toFixed(2)} px`, 10, c.height - 8);
  }, [field]);
  return <canvas ref={ref} className="mt" style={{ width: '100%' }} />;
}

function SmallField({ field, scalar, title }: { field: VectorField; scalar: Float32Array; title: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    c.width = field.meta.cols;
    c.height = field.meta.rows;
    const max = Math.max(...scalar);
    for (let i = 0; i < scalar.length; i++) {
      const t = scalar[i] / (max || 1);
      ctx.fillStyle = `hsl(${220 - t * 200},80%,${20 + t * 45}%)`;
      ctx.fillRect(i % field.meta.cols, (i / field.meta.cols) | 0, 1, 1);
    }
  }, [field, scalar]);
  return (
    <div>
      <canvas ref={ref} style={{ width: '100%', imageRendering: 'pixelated' }} />
      <div className="muted" style={{ fontSize: 11 }}>{title}</div>
    </div>
  );
}
