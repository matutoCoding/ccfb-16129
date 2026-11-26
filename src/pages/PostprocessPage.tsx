import { useEffect, useMemo, useRef, useState } from 'react';
import { useStudio } from '../state';
import { Card, Field, Badge, Empty } from '../components/ui';
import { VectorCanvas } from '../components/VectorCanvas';
import { ProfileChart } from '../components/charts';
import { EnsemblePanel } from '../components/EnsemblePanel';
import { postprocessField, computeDerived, streamlines, velocityProfile } from '../lib/postprocess';
import { downloadText, toTecplot, toMatlabText, processingReport, vectorToAscii } from '../lib/export';
import { saveField } from '../lib/db';

export function PostprocessPage() {
  const s = useStudio();
  const sourceField = s.field;
  const [processed, setProcessed] = useState(sourceField);
  const [threshold, setThreshold] = useState(2.4);
  const [radius, setRadius] = useState<3 | 5>(3);
  const [interpolate, setInterpolate] = useState(true);
  const [smooth, setSmooth] = useState(0);
  const [view, setView] = useState<'vectors' | 'vorticity' | 'streamline'>('vectors');
  const [profileAxis, setProfileAxis] = useState<'x' | 'y'>('y');
  const [profilePos, setProfilePos] = useState(1024);
  const heatRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => { setProcessed(sourceField); }, [sourceField?.pairId, sourceField?.processedAt]);
  const field = processed && processed.pairId === s.currentPairId ? processed : sourceField;
  const derived = useMemo(() => field ? computeDerived(field) : null, [field]);
  const lines = useMemo(() => field ? streamlines(field) : [], [field]);
  const profile = useMemo(() => field ? velocityProfile(field, profileAxis, profilePos) : [], [field, profileAxis, profilePos]);

  useEffect(() => {
    if (!field || !derived || view === 'vectors') return;
    const canvas = heatRef.current;
    if (!canvas) return;
    const W = field.cols;
    const H = field.rows;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(W, H);
    const values = view === 'vorticity' ? derived.vorticity : derived.speed;
    const maxV = Math.max(1e-6, ...Array.from(values).map((v) => Math.abs(v)));
    for (let i = 0; i < values.length; i++) {
      const t = Math.max(-1, Math.min(1, values[i] / maxV));
      if (view === 'vorticity') {
        img.data[i * 4] = t > 0 ? 255 : 40;
        img.data[i * 4 + 1] = 70 + Math.round(120 * (1 - Math.abs(t)));
        img.data[i * 4 + 2] = t < 0 ? 255 : 80;
      } else {
        const q = Math.abs(t);
        img.data[i * 4] = Math.round(30 + 225 * q);
        img.data[i * 4 + 1] = Math.round(80 + 150 * (1 - q));
        img.data[i * 4 + 2] = Math.round(255 * (1 - q));
      }
      img.data[i * 4 + 3] = field.vectors[i]?.valid ? 210 : 0;
    }
    ctx.putImageData(img, 0, 0);
  }, [field, derived, view]);

  if (!s.currentPair) return <Empty icon="🧭" title="请先选择图像对" />;
  if (!field) return <Empty icon="🧮" title="还没有矢量场" ><button className="btn primary" onClick={() => s.setPage('processing')}>去互相关处理</button></Empty>;

  const originalBad = field.vectors.filter((v) => !v.valid).length;
  const replaced = field.vectors.filter((v) => v.replaced).length;

  const apply = () => {
    const next = postprocessField(field, { threshold, neighbors: radius, interpolate, smooth });
    setProcessed(next);
    s.setField(next);
    s.toast(`归一化中值检测完成：${next.vectors.filter((v) => v.replaced).length} 个矢量被插值替换`, 'good');
  };
  const persist = async () => { await saveField(field); s.toast('后处理结果已写回 IndexedDB', 'good'); };

  return (
    <div className="page-grid">
      <Card title="矢量后处理与导出" hint="归一化中值检测、邻域插值、涡量/流线/剖面和 Tecplot/MATLAB 导出">
        <div className="form-grid">
          <Field label={`检测阈值 ${threshold.toFixed(1)}`} full><input type="range" min={1.4} max={4} step={0.1} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} /></Field>
          <Field label="邻域">
            <select className="input" value={radius} onChange={(e) => setRadius(Number(e.target.value) as 3 | 5)}><option value={3}>3×3</option><option value={5}>5×5</option></select>
          </Field>
          <Field label={`平滑 ${smooth.toFixed(2)}`}><input type="range" min={0} max={0.7} step={0.05} value={smooth} onChange={(e) => setSmooth(Number(e.target.value))} /></Field>
          <label className="check-row full"><input type="checkbox" checked={interpolate} onChange={(e) => setInterpolate(e.target.checked)} />剔除后用反距离邻域插值补齐；紫色为补点，青色为原始矢量</label>
          <div className="full row-inline">
            <button className="btn primary" onClick={apply}>执行中值检测/插值</button>
            <button className="btn" onClick={persist}>保存结果</button>
            <button className="btn" onClick={() => downloadText(`${s.currentPair?.name ?? 'piv'}.tec`, toTecplot(field))}>导出 Tecplot</button>
            <button className="btn" onClick={() => { const m = toMatlabText(field); downloadText(`${s.currentPair?.name ?? 'piv'}_matlab.dat`, m.data); downloadText('read_piv.m', m.loader, 'text/x-matlab'); }}>导出 MATLAB</button>
            <button className="btn" onClick={() => downloadText(`${s.currentPair?.name ?? 'piv'}_vectors.dat`, vectorToAscii(field, s.settings.exportPrecision))}>导出 ASCII</button>
            <button className="btn" onClick={() => downloadText('piv_processing_report.txt', processingReport(s.currentExperiment, s.currentPair, field), 'text/plain')}>处理报告</button>
          </div>
        </div>
      </Card>

      <div className="kpi-row">
        <div className="kpi"><div className="label">总矢量</div><div className="value">{field.vectors.length}</div></div>
        <div className="kpi"><div className="label">当前无效</div><div className="value" style={{ color: 'var(--bad)' }}>{originalBad}</div></div>
        <div className="kpi"><div className="label">插值替换</div><div className="value" style={{ color: '#c77dff' }}>{replaced}</div></div>
        <div className="kpi"><div className="label">最大涡量</div><div className="value">{derived ? Math.max(...Array.from(derived.vorticity).map(Math.abs)).toFixed(2) : '-'}</div><div className="sub">s⁻¹</div></div>
      </div>

      <div className="page-grid grid-canvas">
        <Card
          title="空间场显示"
          right={<div className="tabs">
            <button className={view === 'vectors' ? 'active' : ''} onClick={() => setView('vectors')}>矢量</button>
            <button className={view === 'vorticity' ? 'active' : ''} onClick={() => setView('vorticity')}>涡量/速度</button>
            <button className={view === 'streamline' ? 'active' : ''} onClick={() => setView('streamline')}>流线</button>
          </div>}
        >
          <div style={{ position: 'relative' }}>
            <VectorCanvas pair={s.currentPair} field={field} showVectors={view === 'vectors'} colorMode="post" arrowGain={6} />
            {view !== 'vectors' && (
              <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: 12, pointerEvents: 'none' }}>
                <canvas ref={heatRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', imageRendering: 'pixelated', mixBlendMode: 'screen', opacity: view === 'vorticity' ? 0.72 : 0.45 }} />
                {view === 'streamline' && <StreamlineOverlay field={field} lines={lines} />}
              </div>
            )}
          </div>
          <div className="legend" style={{ marginTop: 10 }}>
            <span><i style={{ background: '#4cc9f0' }} />原始有效矢量</span>
            <span><i style={{ background: '#c77dff' }} />剔除后插值补点</span>
            <span><i style={{ background: '#ff5d73' }} />低质量/无效</span>
          </div>
        </Card>

        <div className="page-grid">
          <Card title="速度剖面" hint="选择固定 x 或固定 y 的提取位置">
            <div className="form-grid">
              <Field label="剖面方向">
                <select className="input" value={profileAxis} onChange={(e) => setProfileAxis(e.target.value as 'x' | 'y')}><option value="y">固定 x，沿 y</option><option value="x">固定 y，沿 x</option></select>
              </Field>
              <Field label={`位置 ${profilePos} px`}><input type="range" min={32} max={field.height - 32} step={field.stepX} value={profilePos} onChange={(e) => setProfilePos(Number(e.target.value))} /></Field>
            </div>
            <ProfileChart profile={profile} axis={profileAxis} />
          </Card>
          <EnsemblePanel />
        </div>
      </div>
    </div>
  );
}

function StreamlineOverlay({ field, lines }: { field: NonNullable<ReturnType<typeof useStudio>['field']>; lines: ReturnType<typeof streamlines> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = field.width; c.height = field.height;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.lineWidth = Math.max(2, field.width / 900);
    ctx.strokeStyle = 'rgba(255,209,102,.86)';
    for (const line of lines) {
      ctx.beginPath();
      line.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.stroke();
    }
  }, [field, lines]);
  return <canvas ref={ref} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />;
}
