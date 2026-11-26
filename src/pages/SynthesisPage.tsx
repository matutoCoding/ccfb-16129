import { useState } from 'react';
import { useStudio } from '../state';
import { Card, Field, NumberInput, Badge } from '../components/ui';
import { VectorCanvas } from '../components/VectorCanvas';

export function SynthesisPage() {
  const s = useStudio();
  const { synth: c, setSynth } = s;
  const [frame, setFrame] = useState<'a' | 'b'>('a');
  const set = <K extends keyof typeof c>(k: K, v: (typeof c)[K]) => setSynth((p) => ({ ...p, [k]: v }));

  return (
    <div className="page-grid grid-canvas">
      <Card title="合成图像参数" hint="粒子三维位置 → 高斯片光 → 衍射斑 → 噪声/本底/坏像素">
        <div className="form-grid">
          <Field label="宽度 px"><NumberInput value={c.width} step={256} onChange={(v) => set('width', Math.max(256, Math.round(v)))} /></Field>
          <Field label="高度 px"><NumberInput value={c.height} step={256} onChange={(v) => set('height', Math.max(256, Math.round(v)))} /></Field>
          <Field label="物方比例 px/mm"><NumberInput value={c.pxPerMm} step={0.5} onChange={(v) => set('pxPerMm', v)} /></Field>
          <Field label="跨帧时间 µs"><NumberInput value={c.dtUs} step={500} onChange={(v) => set('dtUs', v)} /></Field>
          <Field label="粒子浓度 ppp" value={c.particlesPerPixel.toFixed(3)} full>
            <input type="range" min={0.004} max={0.09} step={0.001} value={c.particlesPerPixel} onChange={(e) => set('particlesPerPixel', Number(e.target.value))} />
          </Field>
          <Field label="衍射斑 σ px" value={c.particleSigmaPx.toFixed(2)}>
            <input type="range" min={0.55} max={2.6} step={0.05} value={c.particleSigmaPx} onChange={(e) => set('particleSigmaPx', Number(e.target.value))} />
          </Field>
          <Field label="峰值强度 /16-bit"><NumberInput value={c.peakIntensity} step={500} onChange={(v) => set('peakIntensity', v)} /></Field>
          <Field label="本底计数"><NumberInput value={c.background} step={50} onChange={(v) => set('background', v)} /></Field>
          <Field label="读出噪声"><NumberInput value={c.readNoise} step={2} onChange={(v) => set('readNoise', v)} /></Field>
          <Field label="热坏点率"><NumberInput value={c.hotPixelRate} step={0.00001} min={0} onChange={(v) => set('hotPixelRate', v)} /></Field>
          <Field label="死点率"><NumberInput value={c.deadPixelRate} step={0.00001} min={0} onChange={(v) => set('deadPixelRate', v)} /></Field>
          <Field label="激光不均度" value={c.laserNonuniformity.toFixed(2)} full>
            <input type="range" min={0} max={0.5} step={0.01} value={c.laserNonuniformity} onChange={(e) => set('laserNonuniformity', Number(e.target.value))} />
          </Field>
          <label className="check-row"><input type="checkbox" checked={c.photonNoise} onChange={(e) => set('photonNoise', e.target.checked)} />光子散粒噪声</label>
          <label className="check-row"><input type="checkbox" checked={c.outOfPlaneLoss} onChange={(e) => set('outOfPlaneLoss', e.target.checked)} />计算粒子穿出高斯片光导致的损失</label>
          <Field label="随机种子"><NumberInput value={c.seed} onChange={(v) => set('seed', Math.round(v))} /></Field>
          <div className="full row-inline">
            <button className="btn primary" disabled={!!s.busy} onClick={() => s.createSyntheticPair()}>{s.busy ?? '生成 A/B 图像对'}</button>
            <button className="btn" onClick={async () => {
              const p = await s.createSyntheticPair('验收-均匀流-2048', {
                flow: { kind: 'uniform', velocity: 30, angleDeg: 12, uniformOverlay: { enabled: false, velocity: 0, angleDeg: 0 } },
                synth: { width: 2048, height: 2048, dtUs: 10000, particlesPerPixel: 0.035, seed: 16129 },
              });
              if (p) s.setPage('processing');
            }}>均匀流验收</button>
            <button className="btn" onClick={async () => {
              const p = await s.createSyntheticPair('验收-兰金涡-2048', {
                flow: { kind: 'rankine', coreRadiusMm: 30, circulation: 2 * Math.PI * 30 * 45, uniformOverlay: { enabled: false, velocity: 0, angleDeg: 0 } },
                synth: { width: 2048, height: 2048, dtUs: 12000, particlesPerPixel: 0.04, seed: 16129 },
              });
              if (p) s.setPage('processing');
            }}>兰金涡验收</button>
            <button className="btn good" onClick={async () => {
              const p = await s.createSyntheticPair('验收-均匀流叠加兰金涡', {
                flow: {
                  kind: 'rankine', coreRadiusMm: 34,
                  circulation: 2 * Math.PI * 34 * 38,
                  uniformOverlay: { enabled: true, velocity: 18, angleDeg: 8 },
                },
                synth: { width: 2048, height: 2048, dtUs: 12000, particlesPerPixel: 0.04, seed: 20261127 },
              });
              if (p) s.setPage('processing');
            }}>均匀+涡组合</button>
          </div>
        </div>
      </Card>

      <Card
        title="合成帧预览"
        hint={s.currentPair ? `${s.currentPair.name} · ${s.currentPair.width}×${s.currentPair.height}` : '生成后显示；对比度按 0.2%–99.8% 自动拉伸'}
        right={<div className="tabs"><button className={frame === 'a' ? 'active' : ''} onClick={() => setFrame('a')}>A 帧</button><button className={frame === 'b' ? 'active' : ''} onClick={() => setFrame('b')}>B 帧</button></div>}
      >
        {s.currentPair ? <VectorCanvas pair={s.currentPair} frame={frame} showVectors={false} /> : <div className="empty"><div className="big">✨</div><strong>尚未生成</strong><span>左侧参数全部会进入真值和处理报告。</span></div>}
        {s.currentPair?.meta && (
          <div className="row-inline" style={{ marginTop: 12 }}>
            <Badge tone="accent">粒子 {String(s.currentPair.meta.particleCount)}</Badge>
            <Badge tone="warn">面外弱光/损失 {String(s.currentPair.meta.lostOutsideSheet)}</Badge>
            <Badge>16-bit Uint16</Badge>
          </div>
        )}
      </Card>
    </div>
  );
}
