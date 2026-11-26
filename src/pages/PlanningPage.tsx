import { useMemo, useState } from 'react';
import { useStudio } from '../state';
import { Card, Field, NumberInput, Kpi, Badge } from '../components/ui';
import { planParameters } from '../lib/planning';
import { runPairProcessing } from '../lib/runner';

export function PlanningPage() {
  const s = useStudio();
  const [velocity, setVelocity] = useState(s.currentExperiment?.velocityMax ?? 45);
  const [windowPx, setWindowPx] = useState<32 | 64>(32);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const plan = useMemo(() => planParameters({
    velocityMmS: velocity,
    pxPerMm: s.synth.pxPerMm,
    dtUs: s.synth.dtUs,
    windowPx,
    particlesPerPixel: s.synth.particlesPerPixel,
  }), [velocity, s.synth.pxPerMm, s.synth.dtUs, s.synth.particlesPerPixel, windowPx]);

  const ratioTone = plan.displacementRatio > 0.25 ? 'bad' : plan.displacementRatio > 0.2 ? 'warn' : 'good';

  return (
    <div className="page-grid">
      <Card title="PIV 参数规划器" hint="按“最大位移不超过判读窗 1/4”和每窗 8–12 粒可靠粒子的经验规则反推跨帧时间与浓度">
        <div className="form-grid">
          <Field label="特征流速 mm/s"><NumberInput value={velocity} onChange={setVelocity} /></Field>
          <Field label="物方比例 px/mm"><NumberInput value={s.synth.pxPerMm} onChange={(v) => s.setSynth((c) => ({ ...c, pxPerMm: v }))} /></Field>
          <Field label="当前跨帧时间 µs"><NumberInput value={s.synth.dtUs} step={500} onChange={(v) => s.setSynth((c) => ({ ...c, dtUs: v }))} /></Field>
          <Field label="规划窗口 px">
            <select className="input" value={windowPx} onChange={(e) => setWindowPx(Number(e.target.value) as 32 | 64)}><option value={32}>32</option><option value={64}>64</option></select>
          </Field>
          <Field label="粒子浓度 ppp"><NumberInput value={s.synth.particlesPerPixel} step={0.001} onChange={(v) => s.setSynth((c) => ({ ...c, particlesPerPixel: v }))} /></Field>
          <Field label="相机像元 µm"><NumberInput value={s.currentExperiment?.cameraPixelSizeUm ?? 7.4} onChange={(v) => s.currentExperiment && s.upsertExperiment({ ...s.currentExperiment, cameraPixelSizeUm: v })} /></Field>
        </div>
      </Card>

      <div className="kpi-row">
        <Kpi label="最大位移" value={`${plan.maxDisplacementPx.toFixed(2)} px`} sub={`U·Δt·M，窗口 ${windowPx}px`} />
        <Kpi label="位移/窗口" value={`${(plan.displacementRatio * 100).toFixed(1)}%`} sub={plan.displacementRatio > 0.25 ? '超过 25% 红线' : '≤25% 可用'} />
        <Kpi label="推荐跨帧时间" value={`${plan.recommendedDtUs}`} sub="µs" />
        <Kpi label="每窗粒子数" value={plan.concentrationParticlesPerWindow.toFixed(1)} sub={`推荐 ppp≈${plan.recommendedPpp}`} />
      </div>

      <div className="page-grid grid-2">
        <Card title="窗口占用">
          <div style={{ height: 26, borderRadius: 999, border: '1px solid var(--border-strong)', overflow: 'hidden', background: 'var(--bg-elev2)' }}>
            <div style={{ width: `${Math.min(100, plan.displacementRatio / 0.5 * 100)}%`, height: '100%', background: plan.status === 'danger' ? 'var(--bad)' : plan.status === 'warn' ? 'var(--warn)' : 'var(--good)', transition: 'width .2s' }} />
          </div>
          <div className="row-inline" style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <Badge tone={ratioTone as any}>{plan.status === 'danger' ? '位移过大' : plan.status === 'warn' ? '接近上限' : '区间合理'}</Badge>
            <span className="small muted">刻度满格 = 50% 窗口；红线为 25%</span>
          </div>
          <div className="hr" />
          <ul style={{ lineHeight: 1.8, paddingLeft: 20, margin: 0 }}>
            {plan.messages.map((m, i) => <li key={i}>{m}</li>)}
          </ul>
        </Card>

        <Card title="一键推荐 → 合成 → 处理" hint="会使用推荐 Δt、粒子浓度和 64→32 多轮变形窗口">
          <div className="page-grid">
            <div className="small">推荐处理链：<Badge>64px / 50%</Badge> → <Badge tone="accent">32px / 50% / deform</Badge>，三点高斯拟合，归一化中值后处理。</div>
            <button className="btn good block" disabled={busy} onClick={async () => {
              setBusy(true);
              try {
                const cfg = {
                  ...s.processConfig,
                  maxShiftPx: 16,
                  useGpu: true,
                  passes: [
                    { windowSize: 64 as const, overlap: 0.5, deform: false },
                    { windowSize: 32 as const, overlap: 0.5, deform: true },
                  ],
                };
                s.setProcessConfig(cfg);
                setProgress('用推荐参数合成…');
                const pair = await s.createSyntheticPair('一键推荐-均匀+兰金涡', {
                  synth: { dtUs: plan.recommendedDtUs, particlesPerPixel: plan.recommendedPpp },
                  flow: {
                    kind: 'rankine',
                    uniformOverlay: { enabled: true, velocity: velocity * 0.4, angleDeg: 8 },
                  },
                });
                if (!pair) throw new Error('合成失败');
                setProgress('WebGPU/CPU FFT 处理中…');
                const field = await runPairProcessing(pair, cfg, {
                  dtUs: plan.recommendedDtUs,
                  pxPerMm: s.synth.pxPerMm,
                  experiment: s.currentExperiment,
                  onProgress: (_p, m) => setProgress(m),
                });
                s.setField(field);
                s.selectPair(pair.id);
                s.toast(`推荐流程完成：RMSE ${field.metrics?.rmsePx.toFixed(3) ?? '-'} px，${field.elapsedMs.toFixed(0)} ms`, 'good');
                s.setPage('processing');
              } catch (err) {
                s.toast(err instanceof Error ? err.message : String(err), 'bad');
              } finally {
                setBusy(false);
                setProgress('');
              }
            }}>{busy ? (progress || '执行中…') : '⚡ 用推荐参数重新合成并重新处理'}</button>
            {progress && <div className="small muted">{progress}</div>}
          </div>
        </Card>
      </div>
    </div>
  );
}
