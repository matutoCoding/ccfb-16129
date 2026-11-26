import { useMemo, useState } from 'react';
import { useStudio } from '../state';
import { Card, Field, NumberInput, Badge, Kpi, Empty } from '../components/ui';
import { VectorCanvas } from '../components/VectorCanvas';
import { Histogram, Surface3D } from '../components/charts';
import { runPairProcessing, resolveOptics } from '../lib/runner';
import { inspectWindow } from '../lib/piv';
import { webGpuAvailable } from '../lib/gpu/pivGpu';
import { enqueuePairIds } from '../lib/queue';
import type { PassConfig } from '../types';

export function ProcessingPage() {
  const s = useStudio();
  const pair = s.currentPair;
  const field = s.field && s.field.pairId === pair?.id ? s.field : undefined;
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [frame, setFrame] = useState<'a' | 'b'>('a');
  const [gain, setGain] = useState(7);
  const [selected, setSelected] = useState<number | undefined>();
  const [showPlane, setShowPlane] = useState(false);
  const gpu = useMemo(() => webGpuAvailable(), []);

  const optics = resolveOptics(pair, s.currentExperiment);
  const selectedVector = selected !== undefined ? field?.vectors[selected] : undefined;
  const inspection = useMemo(() => {
    if (!pair || selected === undefined || !showPlane) return null;
    try {
      return inspectWindow({ width: pair.width, height: pair.height, data: pair.a }, { width: pair.width, height: pair.height, data: pair.b }, field ?? emptyField(pair.id), selected);
    } catch (err) {
      console.error(err);
      return null;
    }
  }, [pair, selected, showPlane, field]);

  const updatePass = (i: number, patch: Partial<PassConfig>) => {
    s.setProcessConfig((c) => ({ ...c, passes: c.passes.map((p, j) => j === i ? { ...p, ...patch } : p) }));
  };

  const run = async () => {
    if (!pair) return;
    setRunning(true);
    setProgress(0.01);
    setMessage('准备图像与 FFT 管线…');
    try {
      const f = await runPairProcessing(pair, s.processConfig, {
        ...optics,
        experiment: s.currentExperiment,
        onProgress: (p, m) => { setProgress(p); setMessage(m); },
      });
      s.setField(f);
      setSelected(undefined);
      s.toast(`${f.engine} 完成：${f.cols}×${f.rows} 矢量，${f.elapsedMs.toFixed(0)} ms`, f.elapsedMs <= 2000 ? 'good' : undefined);
    } catch (err) {
      s.toast(err instanceof Error ? err.message : String(err), 'bad');
    } finally {
      setRunning(false);
      setMessage('');
    }
  };

  return (
    <div className="page-grid">
      <Card
        title="互相关处理"
        hint="多级 FFT 判读、窗口变形、三点高斯亚像素峰拟合；点击任意窗口检查相关平面"
        right={<div className="row-inline">
          <Badge tone={gpu ? 'good' : 'warn'}>{gpu ? 'WebGPU 可用' : 'WebGPU 不可用 · CPU 回退'}</Badge>
          <select className="input sm" style={{ width: 280 }} value={s.currentPairId ?? ''} onChange={(e) => s.selectPair(e.target.value)}>
            {s.pairs.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.width}×{p.height})</option>)}
          </select>
        </div>}
      >
        <div className="form-grid">
          {s.processConfig.passes.map((p, i) => (
            <div key={i} className="full" style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
              <div className="row-inline" style={{ justifyContent: 'space-between' }}>
                <strong>第 {i + 1} 轮 {i === 0 ? '大窗口初位移' : '小窗口变形迭代'}</strong>
                <label className="check-row"><input type="checkbox" checked={p.deform} disabled={i === 0} onChange={(e) => updatePass(i, { deform: e.target.checked })} />窗口变形</label>
              </div>
              <div className="form-grid" style={{ marginTop: 10 }}>
                <Field label="判读窗口 px">
                  <select className="input" value={p.windowSize} onChange={(e) => updatePass(i, { windowSize: Number(e.target.value) as 32 | 64 })}>
                    <option value={64}>64 × 64</option><option value={32}>32 × 32</option>
                  </select>
                </Field>
                <Field label={`重叠率 ${Math.round(p.overlap * 100)}%`}>
                  <input type="range" min={0} max={0.75} step={0.25} value={p.overlap} onChange={(e) => updatePass(i, { overlap: Number(e.target.value) })} />
                </Field>
              </div>
            </div>
          ))}
          <Field label="最大搜索位移 px"><NumberInput value={s.processConfig.maxShiftPx} min={4} max={31} onChange={(v) => s.setProcessConfig((c) => ({ ...c, maxShiftPx: v }))} /></Field>
          <Field label="计算后端">
            <label className="check-row" style={{ paddingTop: 8 }}><input type="checkbox" checked={s.processConfig.useGpu} onChange={(e) => s.setProcessConfig((c) => ({ ...c, useGpu: e.target.checked }))} />优先 WebGPU 计算着色器 FFT</label>
          </Field>
          <div className="full row-inline">
            <button className="btn primary" disabled={!pair || running} onClick={run}>{running ? '处理中…' : '运行互相关'}</button>
            <button className="btn" disabled={!pair} onClick={() => pair && enqueuePairIds([pair.id], pair.experimentId)}>放入后台队列</button>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div className="progress"><i style={{ width: `${progress * 100}%` }} /></div>
              <div className="small muted" style={{ marginTop: 5 }}>{message || '2048² 目标：WebGPU 端到端 < 2 s'}</div>
            </div>
          </div>
        </div>
      </Card>

      {field?.metrics && (
        <div className="kpi-row">
          <Kpi label="有效矢量 RMSE" value={`${field.metrics.rmsePx.toFixed(3)} px`} sub={field.metrics.rmsePx < 0.1 ? '满足 < 0.1 px 验收' : '高于 0.1 px 目标'} />
          <Kpi label="坏矢量率" value={`${(field.metrics.badRate * 100).toFixed(2)}%`} sub={`${field.metrics.badCount}/${field.metrics.compared}，阈值 1 px`} />
          <Kpi label="耗时" value={`${(field.elapsedMs / 1000).toFixed(2)} s`} sub={`${field.engine} · ${field.cols}×${field.rows}`} />
          <Kpi label="峰锁定指数" value={field.lockIndex.toFixed(2)} sub="显著 >1 提示整数像素锁定" />
        </div>
      )}

      <div className="page-grid grid-canvas">
        <Card
          title="矢量叠图"
          hint="箭头长度/颜色表示速度；点击窗口看相关峰"
          right={<div className="row-inline">
            <div className="tabs"><button className={frame === 'a' ? 'active' : ''} onClick={() => setFrame('a')}>A</button><button className={frame === 'b' ? 'active' : ''} onClick={() => setFrame('b')}>B</button></div>
          </div>}
        >
          {pair ? <VectorCanvas pair={pair} field={field} frame={frame} arrowGain={gain} selectedIndex={selected} onSelect={(i) => { setSelected(i); setShowPlane(true); }} /> : <Empty title="请选择图像对" />}
          <div style={{ marginTop: 12 }} className="form-grid">
            <Field label={`箭头增益 ${gain}×`} full><input type="range" min={1} max={18} step={0.5} value={gain} onChange={(e) => setGain(Number(e.target.value))} /></Field>
          </div>
          {selectedVector && (
            <div className="small" style={{ marginTop: 10, lineHeight: 1.8 }}>
              <div>窗口 #{selected}：x={selectedVector.x.toFixed(1)}, y={selectedVector.y.toFixed(1)}</div>
              <div>dx={selectedVector.dx.toFixed(3)} px, dy={selectedVector.dy.toFixed(3)} px</div>
              <div>PPR={selectedVector.ppr.toFixed(2)}, SNR={selectedVector.snr.toFixed(2)}</div>
              <button className="btn sm" style={{ marginTop: 6 }} onClick={() => setShowPlane(true)}>弹出相关平面 3D</button>
            </div>
          )}
        </Card>

        <div className="page-grid">
          <Card title="位移直方图与峰锁定诊断" hint="三点高斯拟合后仍出现整数尖峰，通常是粒子斑过小、峰值饱和或拟合邻域异常">
            {field ? <Histogram field={field} /> : <Empty icon="📈" title="尚无矢量场" />}
          </Card>
          <Card title="处理质量" hint="每个窗口的峰值比 PPR 和信噪比 SNR 均已保存">
            {field ? <QualityTable field={field} onSelect={(i) => { setSelected(i); setShowPlane(true); }} selected={selected} /> : <Empty title="运行后显示" />}
          </Card>
        </div>
      </div>

      {showPlane && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowPlane(false); }}>
          <Card className="modal" title="相关平面三维检查" hint="可拖拽旋转；双峰通常表示两个速度层/误匹配，噪声峰低说明粒子浓度或像质不足" right={<button className="btn sm" onClick={() => setShowPlane(false)}>关闭</button>}>
            <Surface3D plane={inspection?.plane ?? null} n={inspection?.size ?? 32} />
            {inspection && <div className="kpi-row" style={{ marginTop: 14 }}>
              <Kpi label="拟合位移" value={`${inspection.dx.toFixed(3)}, ${inspection.dy.toFixed(3)}`} sub="dx, dy px" />
              <Kpi label="PPR" value={inspection.ppr.toFixed(2)} sub="主峰/第二峰" />
              <Kpi label="SNR" value={inspection.snr.toFixed(2)} sub="peak/RMS" />
            </div>}
          </Card>
        </div>
      )}
    </div>
  );
}

function QualityTable({ field, onSelect, selected }: { field: NonNullable<ReturnType<typeof useStudio>['field']>; onSelect: (i: number) => void; selected?: number }) {
  const worst = field.vectors
    .map((v, i) => ({ v, i }))
    .sort((a, b) => a.v.ppr - b.v.ppr)
    .slice(0, 12);
  return (
    <div className="table-wrap" style={{ maxHeight: 300 }}>
      <table className="data">
        <thead><tr><th>#</th><th>x,y</th><th>dx,dy</th><th>PPR</th><th>SNR</th></tr></thead>
        <tbody>
          {worst.map(({ v, i }) => (
            <tr key={i} className={selected === i ? 'active' : ''} onClick={() => onSelect(i)}>
              <td>{i}</td>
              <td>{v.x.toFixed(0)},{v.y.toFixed(0)}</td>
              <td>{v.dx.toFixed(2)},{v.dy.toFixed(2)}</td>
              <td><Badge tone={v.ppr > 2 ? 'good' : v.ppr > 1.4 ? 'warn' : 'bad'}>{v.ppr.toFixed(2)}</Badge></td>
              <td>{v.snr.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function emptyField(pairId: string): any {
  return { pairId, cols: 0, rows: 0, vectors: [], config: { passes: [{ windowSize: 32 }] } };
}
