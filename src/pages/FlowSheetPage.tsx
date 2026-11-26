import { useStudio } from '../state';
import { Card, Field, NumberInput, Badge } from '../components/ui';
import { FlowSheet3D } from '../components/Flow3D';
import type { FlowKind } from '../types';

const formulas: Record<FlowKind, string> = {
  uniform: 'u = U cos α, v = U sin α；有限跨帧时间内为严格匀速平移。',
  rankine: 'r≤r_c 刚体旋转 Ω=Γ/(2πr_c²)；r>r_c 势涡 vθ=Γ/(2πr)。合成位移按精确转角积分。',
  shear: 'u = U tanh((y-y0)/δ), v=0；y 不随时间变化，因此有限时间位移仍有解析解。',
  cylinder: '圆柱势流：u=U[1-a²(x²-y²)/r⁴], v=-2Ua²xy/r⁴；粒子轨迹用 8 段 RK4 求真值。',
};

export function FlowSheetPage() {
  const { flow, setFlow, synth, setSynth, setPage, createSyntheticPair } = useStudio();
  const set = <K extends keyof typeof flow>(k: K, v: (typeof flow)[K]) => setFlow((f) => ({ ...f, [k]: v }));
  const coreEdgeVelocity = flow.circulation / (2 * Math.PI * Math.max(0.001, flow.coreRadiusMm));

  return (
    <div className="page-grid grid-2">
      <Card title="解析流场" hint="这些函数同时用于合成粒子平流和最终精度真值">
        <div className="form-grid">
          <Field label="流场类型" full>
            <select className="input" value={flow.kind} onChange={(e) => set('kind', e.target.value as FlowKind)}>
              <option value="uniform">均匀流 Uniform</option>
              <option value="rankine">兰金涡 Rankine vortex</option>
              <option value="shear">剪切层 Shear layer</option>
              <option value="cylinder">圆柱绕流 Cylinder</option>
            </select>
          </Field>
          <Field label="自由流/参考速度 mm/s"><NumberInput value={flow.velocity} onChange={(v) => set('velocity', v)} /></Field>
          <Field label="均匀流方向 °"><NumberInput value={flow.angleDeg} onChange={(v) => set('angleDeg', v)} /></Field>
          <Field label="中心 x mm"><NumberInput value={flow.centerXMm} step={1} onChange={(v) => set('centerXMm', v)} /></Field>
          <Field label="中心 y mm"><NumberInput value={flow.centerYMm} step={1} onChange={(v) => set('centerYMm', v)} /></Field>

          {flow.kind === 'rankine' && <>
            <Field label="涡核半径 mm"><NumberInput value={flow.coreRadiusMm} min={1} onChange={(v) => set('coreRadiusMm', v)} /></Field>
            <Field label="环量 Γ mm²/s"><NumberInput value={flow.circulation} onChange={(v) => set('circulation', v)} /></Field>
            <Field label="涡核边缘速度 mm/s" full><input className="input" readOnly value={coreEdgeVelocity.toFixed(2)} /></Field>
          </>}
          {flow.kind === 'shear' && <Field label="剪切层厚度 δ mm" full><NumberInput value={flow.shearThicknessMm} min={0.1} onChange={(v) => set('shearThicknessMm', v)} /></Field>}
          {flow.kind === 'cylinder' && <Field label="圆柱半径 a mm" full><NumberInput value={flow.cylinderRadiusMm} min={1} onChange={(v) => set('cylinderRadiusMm', v)} /></Field>}

          <div className="full muted small" style={{ lineHeight: 1.6, padding: 10, border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg-elev2)' }}>{formulas[flow.kind]}</div>
          <div className="full row-inline">
            <button className="btn" onClick={() => setFlow((f) => ({ ...f, centerXMm: synth.width / synth.pxPerMm / 2, centerYMm: synth.height / synth.pxPerMm / 2 }))}>中心对准画面</button>
            <button className="btn" onClick={() => { set('coreRadiusMm', 30); set('circulation', 2 * Math.PI * 30 * 45); }}>验收涡参数</button>
            <button className="btn primary" onClick={() => setPage('synthesis')}>用此流场合成 →</button>
          </div>
        </div>
      </Card>

      <Card title="三维片光位置" hint="线框为测量空间，紫色为解析流线，青色透明体为高斯片光">
        <FlowSheet3D flow={flow} synth={synth} />
        <div className="hr" />
        <div className="form-grid">
          <Field label="片光法向位置 z mm" value={flow.sheetZMm.toFixed(2)} full>
            <input type="range" min={-20} max={20} step={0.1} value={flow.sheetZMm} onChange={(e) => set('sheetZMm', Number(e.target.value))} />
          </Field>
          <Field label="片光 FWHM 厚度 mm" value={flow.sheetThicknessMm.toFixed(2)}>
            <input type="range" min={0.2} max={10} step={0.1} value={flow.sheetThicknessMm} onChange={(e) => set('sheetThicknessMm', Number(e.target.value))} />
          </Field>
          <Field label="面外速度 mm/s" value={flow.outOfPlaneVelocity.toFixed(1)}>
            <input type="range" min={-100} max={100} step={1} value={flow.outOfPlaneVelocity} onChange={(e) => set('outOfPlaneVelocity', Number(e.target.value))} />
          </Field>
          <Field label="物方比例 px/mm" value={synth.pxPerMm.toFixed(1)}>
            <input type="range" min={2} max={30} step={0.5} value={synth.pxPerMm} onChange={(e) => setSynth((c) => ({ ...c, pxPerMm: Number(e.target.value) }))} />
          </Field>
          <Field label="跨帧时间 µs" value={synth.dtUs}>
            <input type="range" min={500} max={100000} step={500} value={synth.dtUs} onChange={(e) => setSynth((c) => ({ ...c, dtUs: Number(e.target.value) }))} />
          </Field>
        </div>
        <div className="hr" />
        <div className="row-inline">
          <Badge tone="good">高斯光强 I(z)=exp[−z²/(2σ²)]</Badge>
          <button className="btn primary" onClick={async () => { const p = await createSyntheticPair(); if (p) setPage('processing'); }}>直接合成并去处理</button>
        </div>
      </Card>
    </div>
  );
}
