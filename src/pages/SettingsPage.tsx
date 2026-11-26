// 设置页：后端选择、默认处理参数、1/4 准则阈值、存储用量、断点恢复
import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { deleteJob, listJobs, storageUsage } from '../core/storage';
import { rescanJobs } from '../components/worker-client';
import type { Settings } from '../types';

export function SettingsPage() {
  const { settings, updateSettings, gpuAvailable } = useStore();
  const [usage, setUsage] = useState({ usage: 0, quota: 0 });
  const [jobs, setJobs] = useState<Awaited<ReturnType<typeof listJobs>>>([]);

  const refresh = async () => {
    setUsage(await storageUsage());
    setJobs(await listJobs());
  };
  useEffect(() => {
    void refresh();
  }, []);

  const set = (patch: Partial<Settings>) => void updateSettings(patch);
  const fmt = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${(b / 1e3).toFixed(1)} KB`);

  return (
    <div>
      <h2 className="page-title">设置</h2>
      <p className="page-sub">计算后端、默认互相关参数与存储管理。无 WebGPU 时系统自动回退到 CPU 参考实现，数值约定完全一致。</p>
      <div className="grid-2">
        <div className="panel">
          <h3>计算后端</h3>
          <label className="field">
            <span>后端模式</span>
            <select value={settings.backend} onChange={(e) => set({ backend: e.target.value as Settings['backend'] })}>
              <option value="auto">自动（优先 WebGPU）</option>
              <option value="webgpu" disabled={!gpuAvailable}>仅 WebGPU{gpuAvailable ? '' : '（本机不可用）'}</option>
              <option value="cpu">仅 CPU（参考实现）</option>
            </select>
          </label>
          <div className={`tag ${gpuAvailable ? 'ok' : 'warn'}`}>
            {gpuAvailable === null ? '检测中…' : gpuAvailable ? 'WebGPU 设备已就绪，WGSL 计算着色器可用' : 'WebGPU 不可用，将使用 CPU（多轮 FFT 互相关）'}
          </div>

          <h3>默认互相关参数</h3>
          <label className="field">
            <span>默认窗口轮次</span>
            <select
              value={settings.defaultWindowSizes.join(',')}
              onChange={(e) => set({ defaultWindowSizes: e.target.value.split(',').map(Number) })}
            >
              <option value="64,32">64 → 32 px</option>
              <option value="64">仅 64 px</option>
              <option value="32">仅 32 px</option>
              <option value="64,48,32">64 → 48 → 32 px</option>
            </select>
          </label>
          <label className="field">
            <span>默认重叠率 <b>{(settings.defaultOverlap * 100).toFixed(0)}%</b></span>
            <input type="range" min={0} max={0.75} step={0.25} value={settings.defaultOverlap}
              onChange={(e) => set({ defaultOverlap: +e.target.value })} />
          </label>
          <label className="field">
            <span>默认跨帧时间 (μs)</span>
            <input type="number" value={settings.defaultDt * 1e6}
              onChange={(e) => set({ defaultDt: +e.target.value / 1e6 })} />
          </label>
          <label className="field">
            <span>位移占窗口告警阈值 <b>{(settings.maxDisplacementRatio * 100).toFixed(0)}%</b></span>
            <input type="range" min={0.1} max={0.4} step={0.01} value={settings.maxDisplacementRatio}
              onChange={(e) => set({ maxDisplacementRatio: +e.target.value })} />
          </label>
        </div>

        <div className="panel">
          <h3>IndexedDB 存储</h3>
          <table>
            <tbody>
              <tr><th>已用</th><td className="mono">{fmt(usage.usage)}</td></tr>
              <tr><th>配额</th><td className="mono">{fmt(usage.quota)}</td></tr>
              <tr><th>占用率</th>
                <td>
                  <div className="progress"><div style={{ width: `${usage.quota ? (usage.usage / usage.quota) * 100 : 0}%` }} /></div>
                </td>
              </tr>
            </tbody>
          </table>
          <p className="muted" style={{ fontSize: 12 }}>
            16 位原始帧以 Blob 存放；2048×2048 单帧约 8 MB，导入数百对前请留意配额。
          </p>

          <h3>后台任务与断点</h3>
          <button className="secondary" onClick={() => { rescanJobs(); void refresh(); }}>
            扫描并恢复未完成任务
          </button>
          <table className="mt">
            <tbody>
              {jobs.length === 0 && <tr><td className="muted">无任务</td></tr>}
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td>
                    {j.imagePairIds.length} 对 · {j.completedPairs.length}/{j.imagePairIds.length}
                    <span className={`tag ${j.status === 'done' ? 'ok' : j.status === 'error' ? 'err' : 'warn'}`} style={{ marginLeft: 8 }}>
                      {j.status}
                    </span>
                  </td>
                  <td style={{ width: 60 }}>
                    <button className="small danger" onClick={async () => { await deleteJob(j.id); await refresh(); }}>删</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3>关于</h3>
          <p className="muted" style={{ fontSize: 12, lineHeight: 1.7 }}>
            PIV Studio v0.1 — TypeScript + WebGPU 计算着色器。<br />
            数值链路：解析流场 → 高斯片光合成成像 → FFT 循环互相关 → 三点高斯亚像素 →
            归一化中值检测 → 涡量/流线/统计。CPU 与 GPU 实现共享同一套数学约定，可交叉验证。
          </p>
        </div>
      </div>
    </div>
  );
}
