import { useEffect, useState } from 'react';
import { useStudio } from '../state';
import { Card, Field, Badge } from '../components/ui';
import { QueuePanel } from '../components/QueuePanel';
import { webGpuAvailable, getWebGpuContext } from '../lib/gpu/pivGpu';
import { db } from '../lib/db';

export function SettingsPage() {
  const s = useStudio();
  const [gpuInfo, setGpuInfo] = useState<string>('检测中…');
  const [usage, setUsage] = useState<string>('未知');

  useEffect(() => {
    void (async () => {
      if (!webGpuAvailable()) { setGpuInfo('当前浏览器未暴露 navigator.gpu；将使用优化 CPU FFT。请使用最新 Chrome/Edge 并确认硬件加速开启。'); return; }
      const ctx = await getWebGpuContext();
      setGpuInfo(ctx ? `WebGPU 计算设备已初始化：${ctx.device?.label || '默认 GPU'}。FFT、复数相乘和逆变换由 WGSL compute shader 执行。` : '检测到 WebGPU API，但适配器/设备创建失败；会自动回退 CPU。');
    })();
    if (navigator.storage?.estimate) void navigator.storage.estimate().then((e) => setUsage(`${((e.usage ?? 0) / 1024 / 1024).toFixed(1)} MB / 配额约 ${((e.quota ?? 0) / 1024 / 1024 / 1024).toFixed(1)} GB`));
  }, []);

  return (
    <div className="page-grid grid-2">
      <Card title="通用与计算设置" hint="设置保存在 IndexedDB，处理参数同时写入 localStorage 供断点队列使用">
        <div className="form-grid">
          <Field label="界面主题">
            <select className="input" value={s.settings.theme} onChange={(e) => s.setSettings({ ...s.settings, theme: e.target.value as 'dark' | 'light' })}>
              <option value="dark">深色实验室</option><option value="light">浅色</option>
            </select>
          </Field>
          <Field label="默认计算后端">
            <select className="input" value={s.settings.preferredEngine} onChange={(e) => {
              const preferredEngine = e.target.value as any;
              void s.setSettings({ ...s.settings, preferredEngine });
              s.setProcessConfig((c) => ({ ...c, useGpu: preferredEngine !== 'cpu' }));
            }}>
              <option value="auto">自动（优先 WebGPU）</option><option value="webgpu">强制 WebGPU</option><option value="cpu">CPU FFT 回退</option>
            </select>
          </Field>
          <Field label="导出小数位"><input className="input" type="number" min={2} max={12} value={s.settings.exportPrecision} onChange={(e) => s.setSettings({ ...s.settings, exportPrecision: Number(e.target.value) })} /></Field>
          <Field label="存储占用"><input className="input" readOnly value={usage} /></Field>
          <div className="full"><Badge tone={webGpuAvailable() ? 'good' : 'warn'}>{webGpuAvailable() ? 'navigator.gpu 存在' : 'WebGPU 不存在'}</Badge><p className="small muted" style={{ lineHeight: 1.7 }}>{gpuInfo}</p></div>
          <div className="full row-inline">
            <button className="btn danger" onClick={async () => {
              if (!window.confirm('确定清空全部实验、图像对、矢量场和任务记录？此操作不可恢复。')) return;
              const d = await db();
              await Promise.all(['experiments', 'pairs', 'fields', 'jobs'].map((name) => d.clear(name as any)));
              location.reload();
            }}>清空 IndexedDB 全部数据</button>
          </div>
        </div>
      </Card>

      <Card title="验收口径" hint="精度测试已内置为 Vitest，可在仓库运行 npm test">
        <ol style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li>合成 2048² 均匀流与 Rankine 涡，粒子浓度约 0.035–0.04 ppp。</li>
          <li>64 px 初判 → 32 px 变形迭代，50% 重叠，三点高斯亚像素拟合。</li>
          <li>与解析/Lagrangian 真值比较：有效矢量位移 RMSE &lt; 0.1 px。</li>
          <li>误差 &gt; 1 px 记为坏矢量，比例应 &lt; 2%。</li>
          <li>性能目标：WebGPU 端到端处理一对 2048² 图像 &lt; 2 s（冷启动着色器编译不计入稳定运行）。</li>
        </ol>
      </Card>

      <Card className="full" title="任务与断点状态"><QueuePanel /></Card>
    </div>
  );
}
