// 互相关处理页：单对处理（GPU/CPU）+ 实拍 TIFF 批量导入与断点续跑队列
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import {
  blobToFrame, deleteImagePair, frameToBlob, getImagePair,
  listImagePairs, listJobs, saveImagePair, saveJob,
} from '../core/storage';
import { processPair } from '../core/engine';
import { saveResult } from '../core/storage';
import { parseTiff, pairFileNames } from '../core/tiff';
import { drawVectorOverlay, pickVector, renderFrame } from '../components/canvas-utils';
import { CorrelationPlane3D } from '../components/CorrelationPlane3D';
import { DisplacementHistogram } from '../components/DisplacementHistogram';
import { onWorkerMessage, pauseJob, resumeJob, startJob } from '../components/worker-client';
import type { CorrelationConfig, ImagePair, ProcessingJob, ProcessingResult } from '../types';
import { uid } from '../core/math-utils';

export function CorrelationPage() {
  const [tab, setTab] = useState<'single' | 'import' | 'queue'>('single');
  const [pairs, setPairs] = useState<ImagePair[]>([]);
  const [jobs, setJobs] = useState<ProcessingJob[]>([]);
  const currentExperimentId = useStore((s) => s.currentExperimentId);
  const currentPairId = useStore((s) => s.currentPairId);
  const setCurrent = useStore((s) => s.setCurrent);

  const refresh = useCallback(async () => {
    if (!currentExperimentId) {
      setPairs([]);
      return;
    }
    setPairs(await listImagePairs(currentExperimentId));
    setJobs(await listJobs());
  }, [currentExperimentId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => onWorkerMessage((m) => {
    if (m.type === 'progress' || m.type === 'done' || m.type === 'error') void refresh();
  }), [refresh]);

  return (
    <div>
      <h2 className="page-title">互相关处理</h2>
      <p className="page-sub">GPU FFT 多轮迭代互相关（32–64px 窗口、重叠率可调、窗口变形），三点高斯亚像素；实拍 16 位 TIFF 批量导入后台排队，断点续跑。</p>
      <div className="tabs">
        <button className={tab === 'single' ? 'active' : ''} onClick={() => setTab('single')}>单对处理</button>
        <button className={tab === 'import' ? 'active' : ''} onClick={() => setTab('import')}>TIFF 批量导入</button>
        <button className={tab === 'queue' ? 'active' : ''} onClick={() => setTab('queue')}>处理队列 ({jobs.filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused').length})</button>
      </div>

      {!currentExperimentId && <div className="warn-box">请先在「实验档案」页选择一个实验。</div>}

      {tab === 'single' && (
        <SingleTab
          pairs={pairs}
          selectedId={currentPairId}
          onSelect={(id) => setCurrent(currentExperimentId, id)}
          onChanged={() => void refresh()}
          onDelete={async (id) => { await deleteImagePair(id); await refresh(); }}
        />
      )}
      {tab === 'import' && <ImportTab onDone={() => { void refresh(); setTab('queue'); }} />}
      {tab === 'queue' && (
        <QueueTab jobs={jobs} onChange={() => void refresh()}
          onPause={(id) => pauseJob(id)} onResume={(id) => resumeJob(id)} />
      )}
    </div>
  );
}

function SingleTab({
  pairs, selectedId, onSelect, onChanged, onDelete,
}: {
  pairs: ImagePair[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onChanged: () => void;
  onDelete: (id: string) => void;
}) {
  const settings = useStore((s) => s.settings);
  const [windowSizes, setWindowSizes] = useState<number[]>(settings.defaultWindowSizes);
  const [overlap, setOverlap] = useState(settings.defaultOverlap);
  const [deformation, setDeformation] = useState(true);
  const [storePlanes, setStorePlanes] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pair = pairs.find((p) => p.id === selectedId) ?? pairs[0];

  const config: CorrelationConfig = {
    passes: windowSizes.map((ws) => ({ windowSize: ws, overlap })),
    subpixel: 'gaussian3',
    deformation,
    storeCorrelationPlanes: storePlanes,
  };

  const run = async () => {
    if (!pair) return;
    setBusy(true);
    const full = await getImagePair(pair.id);
    const [a, b] = await Promise.all([blobToFrame(full!.frameA!), blobToFrame(full!.frameB!)]);
    const r = await processPair(a, b, pair.width, pair.height, config, pair.id, {
      backend: settings.backend,
      storePlanes,
      flow: pair.flowParams,
      dt: pair.syntheticConfig?.dt,
    });
    await saveResult(r);
    setResult(r);
    setPicked(null);
    setBusy(false);
    onChanged();
  };

  const lastPairId = useRef<string | null>(null);
  useEffect(() => {
    // 仅在真正切换图像对时清空；列表刷新导致的 pair 对象重建不应清空结果
    const id = pair?.id ?? null;
    if (id && lastPairId.current !== id) {
      lastPairId.current = id;
      setResult(null);
      setPicked(null);
    }
  }, [pair?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!result || !canvasRef.current || !pair) return;
    let cancelled = false;
    (async () => {
      const full = await getImagePair(pair.id);
      if (cancelled || !full) return;
      const frame = await blobToFrame(full.frameA!);
      const ctx = canvasRef.current!.getContext('2d')!;
      renderFrame(ctx, frame, pair.width, pair.height);
      drawVectorOverlay(ctx, result.field, { arrowScale: 1.6, showReplaced: true });
    })();
    return () => {
      cancelled = true;
    };
  }, [result, pair]);

  const onCanvasClick = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    if (!result || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const sx = canvasRef.current.width / rect.width;
    const sy = canvasRef.current.height / rect.height;
    const idx = pickVector(result.field, (ev.clientX - rect.left) * sx, (ev.clientY - rect.top) * sy, 1, 1);
    setPicked(idx);
  };

  return (
    <div className="grid-2">
      <div className="panel">
        <h3>图像对</h3>
        {pairs.length === 0 && <div className="empty">当前实验暂无图像对，先到「合成图像」生成或导入 TIFF</div>}
        <table>
          <tbody>
            {pairs.map((p) => (
              <tr key={p.id} style={{ cursor: 'pointer', background: pair?.id === p.id ? 'var(--panel-2)' : undefined }}
                onClick={() => onSelect(p.id)}>
                <td>
                  <b>{p.name}</b>
                  <div className="muted" style={{ fontSize: 11 }}>
                    {p.kind === 'synthetic' ? '合成' : '实拍'} · {p.width}×{p.height} · {p.bitDepth}bit
                  </div>
                </td>
                <td style={{ width: 60 }}>
                  <button className="small danger" onClick={(e) => { e.stopPropagation(); onDelete(p.id); }}>删</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3>互相关参数</h3>
        <label className="field">
          <span>多轮窗口（大→小）</span>
          <select value={windowSizes.join(',')} onChange={(e) => setWindowSizes(e.target.value.split(',').map(Number))}>
            <option value="64,32">64 → 32 px（推荐）</option>
            <option value="64">仅 64 px</option>
            <option value="32">仅 32 px</option>
            <option value="64,48,32">64 → 48 → 32 px</option>
          </select>
        </label>
        <label className="field">
          <span>重叠率 <b>{(overlap * 100).toFixed(0)}%</b></span>
          <input type="range" min={0} max={0.75} step={0.25} value={overlap}
            onChange={(e) => setOverlap(+e.target.value)} />
        </label>
        <label className="field">
          <span>
            <input type="checkbox" style={{ width: 'auto', marginRight: 6 }} checked={deformation}
              onChange={(e) => setDeformation(e.target.checked)} />
            后序轮次窗口变形
          </span>
        </label>
        <label className="field">
          <span>
            <input type="checkbox" style={{ width: 'auto', marginRight: 6 }} checked={storePlanes}
              onChange={(e) => setStorePlanes(e.target.checked)} />
            保留相关平面（可点击查看 3D，占内存）
          </span>
        </label>
        <button onClick={() => void run()} disabled={!pair || busy}>{busy ? '处理中…' : '开始处理'}</button>
      </div>

      <div className="panel">
        {!result ? (
          <div className="empty">{pair ? '点击「开始处理」' : '无图像对'}</div>
        ) : (
          <>
            <div className="flex-between mb">
              <h3 style={{ margin: 0 }}>矢量场叠加（点击任意矢量查看相关平面）</h3>
              <span className={`tag ${result.backend === 'webgpu' ? 'ok' : 'warn'}`}>{result.backend} · {result.elapsedMs.toFixed(0)} ms</span>
            </div>
            <canvas ref={canvasRef} onClick={onCanvasClick}
              style={{ width: '100%', cursor: 'crosshair' }} />
            <div className="stat-grid mt">
              <Stat k="有效矢量" v={`${result.stats.validVectors}/${result.stats.totalVectors}`}
                good={result.stats.outlierFraction < 0.02} />
              <Stat k="坏矢量比例" v={`${(result.stats.outlierFraction * 100).toFixed(2)}%`}
                good={result.stats.outlierFraction < 0.02} />
              <Stat k="位移 RMSE" v={result.stats.rmsePx !== undefined ? `${result.stats.rmsePx.toFixed(4)} px` : '无真值'}
                good={result.stats.rmsePx !== undefined && result.stats.rmsePx < 0.1} />
              <Stat k="平均峰值比" v={result.stats.meanPeakRatio.toFixed(2)} />
              <Stat k="平均信噪比" v={result.stats.meanSnr.toFixed(2)} />
              <Stat k="峰锁定指数" v={result.stats.peakLockingIndex.toFixed(3)}
                good={result.stats.peakLockingIndex < 0.15} />
            </div>

            {picked !== null && (
              <div className="panel mt" style={{ background: 'var(--panel-2)' }}>
                <div className="flex-between mb">
                  <h3 style={{ margin: 0 }}>窗口 #{picked} 相关平面</h3>
                  <button className="small secondary" onClick={() => setPicked(null)}>关闭</button>
                </div>
                {result.field.planes?.[picked] ? (
                  <>
                    <CorrelationPlane3D plane={result.field.planes[picked]} ws={result.field.meta.windowSize} />
                    <table className="mt">
                      <tbody>
                        <tr><th>位移 (dx, dy)</th><td className="mono">({result.field.dx[picked].toFixed(3)}, {result.field.dy[picked].toFixed(3)}) px</td></tr>
                        <tr><th>峰值比</th><td>{result.field.peakRatio[picked].toFixed(2)}（双峰时接近 1）</td></tr>
                        <tr><th>信噪比</th><td>{result.field.snr[picked].toFixed(2)}（噪声峰时偏低）</td></tr>
                        <tr><th>状态</th><td>{['有效', '已判废', '邻域插值'][result.field.flag[picked]]}</td></tr>
                      </tbody>
                    </table>
                  </>
                ) : (
                  <div className="empty">未保留相关平面，请勾选后重新处理</div>
                )}
              </div>
            )}
            <div className="mt">
              <DisplacementHistogram field={result.field} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ k, v, good }: { k: string; v: string; good?: boolean }) {
  return (
    <div className="stat">
      <div className="k">{k}</div>
      <div className={`v ${good === undefined ? '' : good ? 'good' : 'bad'}`}>{v}</div>
    </div>
  );
}

function ImportTab({ onDone }: { onDone: () => void }) {
  const currentExperimentId = useStore((s) => s.currentExperimentId);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const importFiles = async (files: FileList) => {
    if (!currentExperimentId) {
      alert('请先选择实验');
      return;
    }
    setBusy(true);
    const arr = Array.from(files);
    const pairs = pairFileNames(arr.map((f) => f.name));
    const byName = new Map(arr.map((f) => [f.name, f]));
    const imported: string[] = [];
    for (const [na, nb] of pairs) {
      try {
        const fa = byName.get(na)!;
        const fb = byName.get(nb)!;
        const [imgsA, imgsB] = await Promise.all([
          fa.arrayBuffer().then((b) => parseTiff(b)),
          fb.arrayBuffer().then((b) => parseTiff(b)),
        ]);
        const n = Math.min(imgsA.length, imgsB.length);
        for (let i = 0; i < n; i++) {
          const a = imgsA[i];
          const b = imgsB[i];
          if (a.width !== b.width || a.height !== b.height) {
            setLog((l) => [...l, `⚠ ${na}/${nb} 第 ${i + 1} 帧尺寸不一致，跳过`]);
            continue;
          }
          const to16 = (img: typeof a): Uint16Array =>
            img.bitsPerSample === 16
              ? (img.samples as Uint16Array)
              : Uint16Array.from(img.samples as Uint8Array, (v) => v << 8);
          const frameA = to16(a);
          const frameB = to16(b);
          const pairId = uid('pair');
          await saveImagePair({
            id: pairId,
            experimentId: currentExperimentId,
            kind: 'imported',
            name: `${na.replace(/\.[^.]+$/, '')}_${i + 1}`,
            width: a.width,
            height: a.height,
            bitDepth: a.bitsPerSample,
            frameA: frameToBlob(frameA),
            frameB: frameToBlob(frameB),
            createdAt: Date.now(),
          });
          imported.push(pairId);
        }
        setLog((l) => [...l, `✓ ${na} + ${nb} → ${n} 对`]);
      } catch (e) {
        setLog((l) => [...l, `✗ ${na}/${nb}: ${e instanceof Error ? e.message : String(e)}`]);
      }
    }
    // 自动建任务并入队
    if (imported.length) {
      const settings = useStore.getState().settings;
      const job: ProcessingJob = {
        id: uid('job'),
        experimentId: currentExperimentId,
        imagePairIds: imported,
        config: {
          passes: settings.defaultWindowSizes.map((ws) => ({ windowSize: ws, overlap: settings.defaultOverlap })),
          subpixel: 'gaussian3',
          deformation: true,
          storeCorrelationPlanes: false,
        },
        status: 'queued',
        completedPairs: [],
        resultIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await saveJob(job);
      startJob(job.id);
      setLog((l) => [...l, `已入队 ${imported.length} 对，后台开始处理`]);
    }
    setBusy(false);
    onDone();
  };

  return (
    <div className="panel">
      <h3>16 位灰度 TIFF 批量导入</h3>
      <p className="muted" style={{ fontSize: 12.5 }}>
        支持无压缩 / PackBits 的 8/16 位灰度 TIFF 与 ImageJ 多帧 TIFF。文件按 A/B、_1/_2、a/b 命名自动配对，
        一次可选数百对；导入后自动创建后台处理任务，关闭页面再开会从断点继续。
      </p>
      <input type="file" accept=".tif,.tiff" multiple disabled={!currentExperimentId || busy}
        onChange={(e) => e.target.files && void importFiles(e.target.files)} />
      <div className="mt scroll-x" style={{ maxHeight: 320, overflowY: 'auto' }}>
        {log.map((l, i) => (
          <div key={i} className="mono" style={{ fontSize: 12, padding: '2px 0' }}>{l}</div>
        ))}
      </div>
    </div>
  );
}

function QueueTab({
  jobs, onPause, onResume, onChange,
}: {
  jobs: ProcessingJob[];
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onChange: () => void;
}) {
  useEffect(() => {
    const t = setInterval(onChange, 1500);
    return () => clearInterval(t);
  }, [onChange]);
  if (!jobs.length) return <div className="empty">暂无后台任务</div>;
  return (
    <div className="panel">
      <table>
        <thead>
          <tr><th>任务</th><th>进度</th><th>状态</th><th>操作</th></tr>
        </thead>
        <tbody>
          {jobs.map((j) => {
            const pct = (j.completedPairs.length / j.imagePairIds.length) * 100;
            return (
              <tr key={j.id}>
                <td>
                  <b>{j.imagePairIds.length} 对图像</b>
                  <div className="muted" style={{ fontSize: 11 }}>
                    {j.config.passes.map((p) => `${p.windowSize}px`).join(' → ')} · 重叠 {(j.config.passes[0].overlap * 100).toFixed(0)}%
                  </div>
                  {j.error && <div className="tag err mt">{j.error}</div>}
                </td>
                <td style={{ minWidth: 200 }}>
                  <div className="progress"><div style={{ width: `${pct}%` }} /></div>
                  <span className="muted" style={{ fontSize: 11 }}>
                    {j.completedPairs.length}/{j.imagePairIds.length}（断点已保存）
                  </span>
                </td>
                <td>
                  <span className={`tag ${j.status === 'done' ? 'ok' : j.status === 'error' ? 'err' : j.status === 'paused' ? 'warn' : ''}`}>
                    { { queued: '排队中', running: '处理中', paused: '已暂停', done: '完成', error: '错误' }[j.status] }
                  </span>
                </td>
                <td style={{ width: 140 }}>
                  <div className="row">
                    {j.status === 'running' || j.status === 'queued' ? (
                      <button className="small secondary" onClick={() => onPause(j.id)}>暂停</button>
                    ) : (
                      <button className="small" disabled={j.status === 'done'} onClick={() => onResume(j.id)}>继续</button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
