// 合成图像页：参数控制、A/B 帧生成与预览、参数规划、一键推荐参数重合成+重处理
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { useSynthStore } from '../synth-store';
import { generateSyntheticPair, type SyntheticFrames } from '../core/synthesis';
import { renderFrame } from '../components/canvas-utils';
import { planParameters, velocityToPxPerSec } from '../core/planning';
import { frameToBlob, saveImagePair } from '../core/storage';
import { processPair } from '../core/engine';
import { saveResult } from '../core/storage';
import type { ProcessingResult, SyntheticConfig } from '../types';
import { uid } from '../core/math-utils';

export function SyntheticPage() {
  const [tab, setTab] = useState<'generate' | 'planning'>('generate');
  const { config, setConfig, flow, sheet, outOfPlaneRms, setOutOfPlane } = useSynthStore();
  const [frames, setFrames] = useState<SyntheticFrames | null>(null);
  const [generating, setGenerating] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [quickResult, setQuickResult] = useState<ProcessingResult | null>(null);
  const currentExperimentId = useStore((s) => s.currentExperimentId);
  const settings = useStore((s) => s.settings);
  const exp = useStore((s) => s.experiments.find((e) => e.id === s.currentExperimentId));

  const generate = () => {
    setGenerating(true);
    setTimeout(() => {
      const f = generateSyntheticPair(config, flow, outOfPlaneRms);
      setFrames(f);
      setSavedName(null);
      setQuickResult(null);
      setGenerating(false);
    }, 20);
  };

  useEffect(() => {
    generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveAndProcess = async () => {
    if (!frames) return;
    if (!currentExperimentId) {
      alert('请先在「实验档案」页选择或新建一个实验');
      return;
    }
    const pairId = uid('pair');
    const name = `合成_${flow.type}_${new Date().toLocaleTimeString()}`;
    await saveImagePair({
      id: pairId,
      experimentId: currentExperimentId,
      kind: 'synthetic',
      name,
      width: frames.width,
      height: frames.height,
      bitDepth: config.bitDepth,
      frameA: frameToBlob(frames.frameA),
      frameB: frameToBlob(frames.frameB),
      syntheticConfig: config,
      flowParams: flow,
      lightSheet: sheet,
      createdAt: Date.now(),
    });
    const result = await processPair(
      frames.frameA,
      frames.frameB,
      frames.width,
      frames.height,
      {
        passes: settings.defaultWindowSizes.map((ws, i) => ({
          windowSize: ws,
          overlap: settings.defaultOverlap,
        })),
        subpixel: 'gaussian3',
        deformation: true,
        storeCorrelationPlanes: false,
      },
      pairId,
      { backend: settings.backend, storePlanes: false, flow, dt: config.dt },
    );
    await saveResult(result);
    setQuickResult(result);
    setSavedName(name);
    useStore.getState().setCurrent(currentExperimentId, pairId, result.id);
  };

  return (
    <div>
      <h2 className="page-title">合成图像</h2>
      <p className="page-sub">按粒子在高斯片光内的位置算亮度，衍射极限高斯斑成像，含本底/噪声/坏像素与面外损失，生成跨帧 A、B 两图。</p>
      <div className="tabs">
        <button className={tab === 'generate' ? 'active' : ''} onClick={() => setTab('generate')}>合成控制</button>
        <button className={tab === 'planning' ? 'active' : ''} onClick={() => setTab('planning')}>参数规划</button>
      </div>

      {tab === 'generate' ? (
        <div className="grid-2">
          <div className="panel">
            <h3>粒子与片光</h3>
            <NumField label="粒子浓度（个/32px 窗口）" value={config.particlesPerWindow} min={2} max={40} step={1}
              onChange={(v) => setConfig({ ...config, particlesPerWindow: v })} />
            <NumField label="粒子像直径 (px)" value={config.particleImageDiameter} min={1} max={6} step={0.1}
              onChange={(v) => setConfig({ ...config, particleImageDiameter: v })} />
            <NumField label="片光厚度 (px)" value={config.sheetThicknessPx} min={2} max={40} step={0.5}
              onChange={(v) => setConfig({ ...config, sheetThicknessPx: v })} />
            <NumField label="粒子域半深 (px)" value={config.domainHalfDepthPx} min={2} max={40} step={0.5}
              onChange={(v) => setConfig({ ...config, domainHalfDepthPx: v })} />
            <NumField label="面外速度 RMS (px/s)" value={outOfPlaneRms} min={0} max={3000} step={50}
              onChange={setOutOfPlane} />

            <h3>相机与量化</h3>
            <div className="row">
              <label className="field">
                <span>位深</span>
                <select value={config.bitDepth} onChange={(e) => setConfig({ ...config, bitDepth: +e.target.value as 8 | 16 })}>
                  <option value={16}>16 bit</option>
                  <option value={8}>8 bit</option>
                </select>
              </label>
              <NumField label="随机种子" value={config.seed} min={1} step={1}
                onChange={(v) => setConfig({ ...config, seed: v })} />
            </div>
            <NumField label="峰值灰度" value={config.peakGray} min={1000} max={60000} step={500}
              onChange={(v) => setConfig({ ...config, peakGray: v })} />
            <NumField label="本底灰度" value={config.background} min={0} max={5000} step={50}
              onChange={(v) => setConfig({ ...config, background: v })} />
            <NumField label="读出噪声 σ (gray)" value={config.noiseStd} min={0} max={1000} step={10}
              onChange={(v) => setConfig({ ...config, noiseStd: v })} />
            <NumField label="坏像素比例" value={config.deadPixelFraction} min={0} max={0.02} step={0.0005}
              onChange={(v) => setConfig({ ...config, deadPixelFraction: v })} />
            <NumField label="跨帧时间 Δt (μs)" value={config.dt * 1e6} min={10} max={5000} step={10}
              onChange={(v) => setConfig({ ...config, dt: v / 1e6 })} />

            <div className="row mt">
              <button onClick={generate} disabled={generating}>{generating ? '生成中…' : '重新生成 A/B 帧'}</button>
              <button className="secondary" onClick={() => void saveAndProcess()} disabled={!frames}>
                存入档案并处理
              </button>
            </div>
            {savedName && <div className="ok-box mt">已保存「{savedName}」并完成处理，可到互相关/后处理页查看。</div>}
          </div>

          <div className="panel">
            <h3>跨帧图像对</h3>
            {frames ? (
              <>
                <div className="row">
                  <FrameView title="帧 A（第一次曝光）" frame={frames.frameA} w={frames.width} h={frames.height} />
                  <FrameView title="帧 B（第二次曝光）" frame={frames.frameB} w={frames.width} h={frames.height} />
                </div>
                <table className="mt">
                  <tbody>
                    <tr><th>生成粒子总数</th><td>{frames.particleCount}</td></tr>
                    <tr><th>A 帧可见</th><td>{frames.visibleInA}</td></tr>
                    <tr><th>B 帧可见</th><td>{frames.visibleInB}</td></tr>
                    <tr><th>面外损失</th><td>{frames.visibleInA - frames.visibleInB} 个粒子亮度消失或大幅下降</td></tr>
                  </tbody>
                </table>
                {quickResult && (
                  <div className="ok-box mt">
                    快速处理：RMSE = <b>{quickResult.stats.rmsePx?.toFixed(4) ?? '—'} px</b>，
                    坏矢量 { (quickResult.stats.outlierFraction * 100).toFixed(2)}%，
                    后端 {quickResult.backend}，耗时 {quickResult.elapsedMs.toFixed(0)} ms
                  </div>
                )}
              </>
            ) : (
              <div className="empty">点击「重新生成」</div>
            )}
          </div>
        </div>
      ) : (
        <PlanningTab config={config} setConfig={setConfig}
          pixelSize={exp?.camera.pixelSize ?? 7.4e-6}
          magnification={exp?.camera.magnification ?? 0.1}
          velocity={exp?.facility.velocityRange.max ?? 0.3}
          onApplied={generate} />
      )}
    </div>
  );
}

function FrameView({ title, frame, w, h }: { title: string; frame: Uint16Array; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    renderFrame(ctx, frame, w, h);
  }, [frame, w, h]);
  return (
    <div>
      <div className="muted mb" style={{ fontSize: 12 }}>{title}</div>
      <canvas ref={ref} style={{ width: '100%' }} />
    </div>
  );
}

function NumField(props: { label: string; value: number; min: number; max?: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span>{props.label} <b>{props.value}</b></span>
      <input type="number" min={props.min} max={props.max} step={props.step} value={props.value}
        onChange={(e) => props.onChange(+e.target.value)} />
    </label>
  );
}

function PlanningTab({
  config, setConfig, pixelSize, magnification, velocity, onApplied,
}: {
  config: SyntheticConfig;
  setConfig: (c: SyntheticConfig) => void;
  pixelSize: number;
  magnification: number;
  velocity: number;
  onApplied: () => void;
}) {
  const maxRatio = useStore((s) => s.settings.maxDisplacementRatio);
  const vPx = velocityToPxPerSec(velocity, magnification, pixelSize);
  const verdict = planParameters(
    { velocity, magnification, dt: config.dt, windowSize: 32 },
    pixelSize,
    maxRatio,
  );

  const applyAll = () => {
    setConfig({
      ...config,
      dt: verdict.recommendedDt,
      particlesPerWindow: verdict.recommendedConcentration,
    });
    setTimeout(onApplied, 50);
  };

  return (
    <div className="grid-2">
      <div className="panel">
        <h3>位移核算</h3>
        <table>
          <tbody>
            <tr><th>物理流速</th><td>{velocity.toFixed(3)} m/s</td></tr>
            <tr><th>像素速度</th><td className="mono">{vPx.toFixed(1)} px/s</td></tr>
            <tr><th>当前跨帧时间</th><td className="mono">{(config.dt * 1e6).toFixed(1)} μs</td></tr>
            <tr><th>帧间位移</th><td className="mono">{verdict.displacementPx.toFixed(2)} px</td></tr>
            <tr><th>占 32px 窗口比例</th><td className={verdict.ok ? 'tag ok' : 'tag err'}>
              {(verdict.ratio * 100).toFixed(1)}%（准则 {(maxRatio * 100).toFixed(0)}%）</td></tr>
          </tbody>
        </table>
        {!verdict.ok && (
          <div className="warn-box mt">
            {verdict.warnings.map((w) => <div key={w}>⚠ {w}</div>)}
          </div>
        )}
        <h3>推荐参数</h3>
        <table>
          <tbody>
            <tr><th>推荐跨帧时间</th><td className="mono">{(verdict.recommendedDt * 1e6).toFixed(1)} μs</td></tr>
            <tr><th>推荐窗口</th><td>{verdict.recommendedWindow} px（首轮 64、末轮 32 多轮迭代）</td></tr>
            <tr><th>推荐粒子浓度</th><td>{verdict.recommendedConcentration} 个/32px 窗口</td></tr>
          </tbody>
        </table>
        <button className="mt" onClick={applyAll}>一键应用推荐参数并重新合成</button>
      </div>
      <div className="panel">
        <h3>1/4 准则说明</h3>
        <p className="muted" style={{ fontSize: 13, lineHeight: 1.7 }}>
          PIV 经验准则要求帧间粒子位移不超过判读窗口边长的 1/4：位移过大时相关峰展宽、信噪比下降，
          窗口内粒子对丢失严重，多轮窗口变形也难以收敛。<br /><br />
          本系统的处理顺序：先按 64px 大窗口求粗位移，再用 32px 小窗口 + 窗口变形求精位移，
          因此末轮位移应控制在 32px 的 1/4（约 8px）以内。<br /><br />
          推荐浓度对应每窗口约 10–20 个粒子像，是相关峰质量与粒子图像重叠之间的经验平衡点。
        </p>
      </div>
    </div>
  );
}
