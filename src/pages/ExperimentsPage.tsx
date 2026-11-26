import { useEffect, useRef, useState } from 'react';
import { useStudio } from '../state';
import { Card, Field, NumberInput, Badge } from '../components/ui';
import { QueuePanel } from '../components/QueuePanel';
import { deletePair } from '../lib/db';
import { enqueuePairIds } from '../lib/queue';
import type { Experiment } from '../types';

export function ExperimentsPage() {
  const s = useStudio();
  const e = s.currentExperiment;
  const [form, setForm] = useState<Experiment | undefined>(e);
  const [dtUs, setDtUs] = useState(20000);
  const [pxPerMm, setPxPerMm] = useState(e?.magnification ?? 10);
  const [autoQueue, setAutoQueue] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setForm(e ? { ...e } : undefined); setPxPerMm(e?.magnification ?? 10); }, [e?.id]);

  if (!form || !e) return <div className="empty">请先创建实验档案</div>;
  const set = <K extends keyof Experiment>(k: K, v: Experiment[K]) => setForm((f) => f ? { ...f, [k]: v } : f);

  return (
    <div className="page-grid grid-2">
      <Card title="实验档案" hint="水槽 / 风洞几何、流速、粒子、激光与相机参数" right={<Badge tone="accent">IndexedDB</Badge>}>
        <div className="form-grid">
          <Field label="实验名称" full><input className="input" value={form.name} onChange={(ev) => set('name', ev.target.value)} /></Field>
          <Field label="设备类型">
            <select className="input" value={form.facility} onChange={(ev) => set('facility', ev.target.value as Experiment['facility'])}>
              <option value="water-tunnel">水槽</option>
              <option value="wind-tunnel">小风洞</option>
              <option value="other">其他</option>
            </select>
          </Field>
          <Field label="介质">
            <select className="input" value={form.medium} onChange={(ev) => set('medium', ev.target.value as Experiment['medium'])}>
              <option value="water">水</option><option value="air">空气</option>
            </select>
          </Field>
          <Field label="长度 mm"><NumberInput value={form.lengthMm} onChange={(v) => set('lengthMm', v)} /></Field>
          <Field label="宽度 mm"><NumberInput value={form.widthMm} onChange={(v) => set('widthMm', v)} /></Field>
          <Field label="水深/洞高 mm"><NumberInput value={form.depthMm} onChange={(v) => set('depthMm', v)} /></Field>
          <Field label="粒径 µm"><NumberInput value={form.particleDiameterUm} step={0.1} onChange={(v) => set('particleDiameterUm', v)} /></Field>
          <Field label="最低流速 mm/s"><NumberInput value={form.velocityMin} onChange={(v) => set('velocityMin', v)} /></Field>
          <Field label="最高流速 mm/s"><NumberInput value={form.velocityMax} onChange={(v) => set('velocityMax', v)} /></Field>
          <Field label="粒子材料" full><input className="input" value={form.particleMaterial} onChange={(ev) => set('particleMaterial', ev.target.value)} /></Field>
          <Field label="激光能量 mJ"><NumberInput value={form.laserEnergyMj} onChange={(v) => set('laserEnergyMj', v)} /></Field>
          <Field label="像元尺寸 µm"><NumberInput value={form.cameraPixelSizeUm} step={0.1} onChange={(v) => set('cameraPixelSizeUm', v)} /></Field>
          <Field label="物方放大 px/mm"><NumberInput value={form.magnification} step={0.1} onChange={(v) => set('magnification', v)} /></Field>
          <Field label="备注" full><textarea className="input" rows={3} value={form.notes} onChange={(ev) => set('notes', ev.target.value)} /></Field>
          <div className="full row-inline">
            <button className="btn primary" onClick={() => s.upsertExperiment({ ...form, magnification: pxPerMm })}>保存档案</button>
            <button className="btn" onClick={() => s.setPage('flow')}>去调流场与片光 →</button>
          </div>
        </div>
      </Card>

      <div className="page-grid">
        <Card title="批量导入拍回的 16 位 TIFF" hint="文件名以 A/B 或 _A/_B 结尾会自动配对；几百对可一次选择">
          <div className="form-grid">
            <Field label="跨帧时间 µs"><NumberInput value={dtUs} onChange={setDtUs} step={100} /></Field>
            <Field label="物方比例 px/mm"><NumberInput value={pxPerMm} onChange={setPxPerMm} step={0.1} /></Field>
            <label className="check-row full"><input type="checkbox" checked={autoQueue} onChange={(ev) => setAutoQueue(ev.target.checked)} />导入后立即放入后台 FFT 队列，刷新/重开页面自动续跑</label>
            <div className="full row-inline">
              <input ref={fileRef} type="file" accept=".tif,.tiff" multiple hidden onChange={async (ev) => {
                const files = Array.from(ev.target.files ?? []);
                try {
                  const ids = await s.importTiffPairList(files, dtUs, pxPerMm);
                  if (autoQueue && ids.length && s.currentExperiment) await enqueuePairIds(ids, s.currentExperiment.id);
                } catch (err) { s.toast(err instanceof Error ? err.message : String(err), 'bad'); }
                ev.target.value = '';
              }} />
              <button className="btn primary" onClick={() => fileRef.current?.click()}>选择 TIFF（可多选）</button>
              <button className="btn" onClick={() => s.setPage('processing')}>进入互相关处理</button>
            </div>
          </div>
        </Card>

        <Card title="后台处理队列与断点" hint="每个图像对完成后立即写入 IndexedDB；未完成项重开后继续">
          <QueuePanel limit={6} />
        </Card>
      </div>

      <Card className="full" title={`图像对（${s.pairs.length}）`} hint="每个实验档案下可挂多组合成或实拍图像对">
        {s.pairs.length === 0 ? (
          <div className="empty"><div className="big">🧪</div><strong>这个档案下还没有图像对</strong><span>可先生成合成图验证参数，也可直接批量导入 TIFF。</span>
            <div className="row-inline" style={{ justifyContent: 'center' }}>
              <button className="btn primary" onClick={() => s.setPage('synthesis')}>去合成图像</button>
              <button className="btn" onClick={() => fileRef.current?.click()}>导入 TIFF</button>
            </div>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>名称</th><th>来源</th><th>尺寸</th><th>创建时间</th><th>元信息</th><th /></tr></thead>
              <tbody>
                {s.pairs.map((p) => (
                  <tr key={p.id} className={p.id === s.currentPairId ? 'active' : ''} onClick={() => s.selectPair(p.id)}>
                    <td><strong>{p.name}</strong></td>
                    <td><Badge tone={p.source === 'synthetic' ? 'accent' : 'good'}>{p.source === 'synthetic' ? '合成' : '实拍 TIFF'}</Badge></td>
                    <td className="mono">{p.width}×{p.height}</td>
                    <td>{new Date(p.createdAt).toLocaleString()}</td>
                    <td className="small muted">{p.meta?.particleCount ? `粒子 ${String(p.meta.particleCount)}` : `${p.meta?.bitsPerSample ?? 16}-bit`}</td>
                    <td onClick={(ev) => ev.stopPropagation()}>
                      <div className="row-inline">
                        <button className="btn sm" onClick={() => { s.selectPair(p.id); s.setPage('processing'); }}>处理</button>
                        <button className="btn sm danger" onClick={async () => { await deletePair(p.id); await s.reloadPairs(); s.toast('图像对已删除'); }}>删除</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
