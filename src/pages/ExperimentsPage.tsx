import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { deleteExperiment, listImagePairs, saveExperiment } from '../core/storage';
import type { Experiment } from '../types';
import { uid } from '../core/math-utils';
import { diffractionImageDiameter } from '../core/planning';

function blankExperiment(): Experiment {
  const now = Date.now();
  return {
    id: uid('exp'),
    name: '新实验',
    createdAt: now,
    updatedAt: now,
    facility: { type: 'water-channel', length: 2.0, height: 0.4, depth: 0.4, velocityRange: { min: 0, max: 0.5 } },
    particles: { material: '空心玻璃微珠', density: 1050, diameter: 10e-6 },
    laser: { model: '双脉冲 Nd:YAG', energyPerPulse: 120, wavelength: 532 },
    camera: {
      model: '跨帧 CCD',
      pixelSize: 7.4e-6,
      resolution: { w: 2048, h: 2048 },
      magnification: 0.1,
      fNumber: 8,
      focalLength: 50,
    },
    dt: 500e-6,
    notes: '',
  };
}

export function ExperimentsPage() {
  const { experiments, refreshExperiments, currentExperimentId, setCurrent } = useStore();
  const [editing, setEditing] = useState<Experiment | null>(null);
  const [pairCounts, setPairCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    void refreshExperiments();
  }, [refreshExperiments]);

  useEffect(() => {
    void Promise.all(experiments.map(async (e) => [e.id, (await listImagePairs(e.id)).length] as const)).then(
      (rows) => setPairCounts(Object.fromEntries(rows)),
    );
  }, [experiments]);

  const save = async () => {
    if (!editing) return;
    await saveExperiment(editing);
    setEditing(null);
    await refreshExperiments();
  };

  const remove = async (id: string) => {
    if (!confirm('删除实验将同时删除其全部图像对与处理结果，确定？')) return;
    await deleteExperiment(id);
    if (currentExperimentId === id) setCurrent(null);
    await refreshExperiments();
  };

  return (
    <div>
      <h2 className="page-title">实验档案</h2>
      <p className="page-sub">水槽 / 风洞尺寸、流速范围、示踪粒子、激光能量与相机像元参数；每个实验下挂多组图像对。</p>

      <div className="grid-2">
        <div className="panel">
          <div className="flex-between mb">
            <h3 style={{ margin: 0 }}>实验列表</h3>
            <button className="small" onClick={() => setEditing(blankExperiment())}>
              新建实验
            </button>
          </div>
          {experiments.length === 0 && <div className="empty">还没有实验，点击「新建实验」开始</div>}
          <table>
            <tbody>
              {experiments.map((e) => (
                <tr
                  key={e.id}
                  style={{ cursor: 'pointer', background: currentExperimentId === e.id ? 'var(--panel-2)' : undefined }}
                  onClick={() => setCurrent(e.id)}
                >
                  <td>
                    <b>{e.name}</b>
                    <div className="muted" style={{ fontSize: 11 }}>
                      {e.facility.type === 'water-channel' ? '水槽' : '风洞'} · {pairCounts[e.id] ?? 0} 组图像对
                    </div>
                  </td>
                  <td style={{ width: 130 }}>
                    <div className="row">
                      <button
                        className="small secondary"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setEditing(structuredClone(e));
                        }}
                      >
                        编辑
                      </button>
                      <button className="small danger" onClick={(ev) => { ev.stopPropagation(); void remove(e.id); }}>
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {editing ? (
          <div className="panel">
            <h3>编辑实验参数</h3>
            <label className="field">
              <span>实验名称</span>
              <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </label>

            <h3>试验段</h3>
            <label className="field">
              <span>设施类型</span>
              <select
                value={editing.facility.type}
                onChange={(e) => setEditing({ ...editing, facility: { ...editing.facility, type: e.target.value as Experiment['facility']['type'] } })}
              >
                <option value="water-channel">水槽</option>
                <option value="wind-tunnel">风洞</option>
              </select>
            </label>
            <div className="row">
              <label className="field">
                <span>长 (m)</span>
                <input type="number" step="0.01" value={editing.facility.length}
                  onChange={(e) => setEditing({ ...editing, facility: { ...editing.facility, length: +e.target.value } })} />
              </label>
              <label className="field">
                <span>高 (m)</span>
                <input type="number" step="0.01" value={editing.facility.height}
                  onChange={(e) => setEditing({ ...editing, facility: { ...editing.facility, height: +e.target.value } })} />
              </label>
              <label className="field">
                <span>展向深 (m)</span>
                <input type="number" step="0.01" value={editing.facility.depth}
                  onChange={(e) => setEditing({ ...editing, facility: { ...editing.facility, depth: +e.target.value } })} />
              </label>
            </div>
            <div className="row">
              <label className="field">
                <span>流速下限 (m/s)</span>
                <input type="number" step="0.01" value={editing.facility.velocityRange.min}
                  onChange={(e) => setEditing({ ...editing, facility: { ...editing.facility, velocityRange: { ...editing.facility.velocityRange, min: +e.target.value } } })} />
              </label>
              <label className="field">
                <span>流速上限 (m/s)</span>
                <input type="number" step="0.01" value={editing.facility.velocityRange.max}
                  onChange={(e) => setEditing({ ...editing, facility: { ...editing.facility, velocityRange: { ...editing.facility.velocityRange, max: +e.target.value } } })} />
              </label>
            </div>

            <h3>示踪粒子</h3>
            <div className="row">
              <label className="field">
                <span>种类</span>
                <input value={editing.particles.material}
                  onChange={(e) => setEditing({ ...editing, particles: { ...editing.particles, material: e.target.value } })} />
              </label>
              <label className="field">
                <span>密度 (kg/m³)</span>
                <input type="number" value={editing.particles.density}
                  onChange={(e) => setEditing({ ...editing, particles: { ...editing.particles, density: +e.target.value } })} />
              </label>
              <label className="field">
                <span>粒径 (μm)</span>
                <input type="number" step="0.1" value={editing.particles.diameter * 1e6}
                  onChange={(e) => setEditing({ ...editing, particles: { ...editing.particles, diameter: +e.target.value * 1e-6 } })} />
              </label>
            </div>

            <h3>激光与相机</h3>
            <div className="row">
              <label className="field">
                <span>单脉冲能量 (mJ)</span>
                <input type="number" value={editing.laser.energyPerPulse}
                  onChange={(e) => setEditing({ ...editing, laser: { ...editing.laser, energyPerPulse: +e.target.value } })} />
              </label>
              <label className="field">
                <span>波长 (nm)</span>
                <input type="number" value={editing.laser.wavelength}
                  onChange={(e) => setEditing({ ...editing, laser: { ...editing.laser, wavelength: +e.target.value } })} />
              </label>
            </div>
            <div className="row">
              <label className="field">
                <span>像元尺寸 (μm)</span>
                <input type="number" step="0.1" value={editing.camera.pixelSize * 1e6}
                  onChange={(e) => setEditing({ ...editing, camera: { ...editing.camera, pixelSize: +e.target.value * 1e-6 } })} />
              </label>
              <label className="field">
                <span>放大倍数</span>
                <input type="number" step="0.01" value={editing.camera.magnification}
                  onChange={(e) => setEditing({ ...editing, camera: { ...editing.camera, magnification: +e.target.value } })} />
              </label>
              <label className="field">
                <span>光圈 f#</span>
                <input type="number" value={editing.camera.fNumber}
                  onChange={(e) => setEditing({ ...editing, camera: { ...editing.camera, fNumber: +e.target.value } })} />
              </label>
            </div>
            <div className="ok-box">
              衍射极限粒子像直径（含像元卷积）：<b>{diffractionImageDiameter(editing).toFixed(2)} px</b>
            </div>

            <h3>采集</h3>
            <label className="field">
              <span>跨帧时间 Δt (μs)</span>
              <input type="number" value={editing.dt * 1e6}
                onChange={(e) => setEditing({ ...editing, dt: +e.target.value * 1e-6 })} />
            </label>
            <label className="field">
              <span>备注</span>
              <textarea rows={2} value={editing.notes ?? ''}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
            </label>
            <div className="row">
              <button onClick={() => void save()}>保存</button>
              <button className="secondary" onClick={() => setEditing(null)}>取消</button>
            </div>
          </div>
        ) : (
          <div className="panel">
            {currentExperimentId ? (
              <ExperimentDetail id={currentExperimentId} />
            ) : (
              <div className="empty">选择左侧实验查看详情，或新建实验</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ExperimentDetail({ id }: { id: string }) {
  const e = useStore((s) => s.experiments.find((x) => x.id === id));
  if (!e) return <div className="empty">实验不存在</div>;
  return (
    <div>
      <h3>{e.name}</h3>
      <table>
        <tbody>
          <tr><th>设施</th><td>{e.facility.type === 'water-channel' ? '水槽' : '风洞'}，{e.facility.length} × {e.facility.height} × {e.facility.depth} m</td></tr>
          <tr><th>流速范围</th><td>{e.facility.velocityRange.min} – {e.facility.velocityRange.max} m/s</td></tr>
          <tr><th>示踪粒子</th><td>{e.particles.material}，{e.particles.diameter * 1e6} μm，ρ={e.particles.density} kg/m³</td></tr>
          <tr><th>激光</th><td>{e.laser.model}，{e.laser.energyPerPulse} mJ，{e.laser.wavelength} nm</td></tr>
          <tr><th>相机</th><td>{e.camera.model}，像元 {e.camera.pixelSize * 1e6} μm，放大 {e.camera.magnification}，f/{e.camera.fNumber}</td></tr>
          <tr><th>跨帧时间</th><td className="mono">{(e.dt * 1e6).toFixed(1)} μs</td></tr>
          <tr><th>衍射极限像径</th><td>{diffractionImageDiameter(e).toFixed(2)} px</td></tr>
        </tbody>
      </table>
      {e.notes && <p className="muted mt">{e.notes}</p>}
    </div>
  );
}
