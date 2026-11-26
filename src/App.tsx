import { StudioProvider, useStudio, type PageKey } from './state';
import { ExperimentsPage } from './pages/ExperimentsPage';
import { FlowSheetPage } from './pages/FlowSheetPage';
import { SynthesisPage } from './pages/SynthesisPage';
import { ProcessingPage } from './pages/ProcessingPage';
import { PostprocessPage } from './pages/PostprocessPage';
import { PlanningPage } from './pages/PlanningPage';
import { SettingsPage } from './pages/SettingsPage';

const NAV: Array<{ key: PageKey; label: string; icon: string; desc: string }> = [
  { key: 'experiments', label: '实验档案', icon: '📁', desc: '水槽/风洞、粒子、激光与图像对' },
  { key: 'flow', label: '流场与片光', icon: '🌊', desc: '解析流场和三维片光位置' },
  { key: 'synthesis', label: '合成图像', icon: '✨', desc: '三维粒子、高斯斑与相机噪声' },
  { key: 'processing', label: '互相关处理', icon: '⚡', desc: 'WebGPU FFT、多轮变形和相关峰检查' },
  { key: 'postprocess', label: '矢量后处理', icon: '🧭', desc: '中值检测、涡量、流线与导出' },
  { key: 'planning', label: '参数规划', icon: '📐', desc: '跨帧时间、浓度和窗口推荐' },
  { key: 'settings', label: '设置', icon: '⚙️', desc: 'WebGPU、IndexedDB 与验收' },
];

function Shell() {
  const s = useStudio();
  const current = NAV.find((n) => n.key === s.page)!;
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">PIV</div>
          <div className="brand-text">
            <div className="brand-title">Web-PIV Studio</div>
            <div className="brand-sub">合成标定 · GPU 处理</div>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <button key={n.key} className={`nav-btn ${s.page === n.key ? 'active' : ''}`} onClick={() => s.setPage(n.key)}>
              <span className="nav-icon">{n.icon}</span>
              <span className="nav-label">{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div style={{ fontWeight: 750, marginBottom: 5 }}>断点队列已启用</div>
          实验、图像、矢量场与任务均存于本机 IndexedDB。
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1>{current.label}</h1>
            <div className="small muted">{current.desc}</div>
          </div>
          <div className="spacer" />
          <select
            className="input"
            style={{ width: 240 }}
            value={s.currentExperimentId? s.currentExperiment?.id ?? '' : ''}
            onChange={(e) => s.setCurrentExperimentId(e.target.value)}
            aria-label="切换实验"
          >
            {s.experiments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <span className="badge accent nowrap">{s.jobs.filter((j) => j.status === 'running' || j.status === 'queued').length} 队列</span>
        </header>

        <div className="content">
          {s.page === 'experiments' && <ExperimentsPage />}
          {s.page === 'flow' && <FlowSheetPage />}
          {s.page === 'synthesis' && <SynthesisPage />}
          {s.page === 'processing' && <ProcessingPage />}
          {s.page === 'postprocess' && <PostprocessPage />}
          {s.page === 'planning' && <PlanningPage />}
          {s.page === 'settings' && <SettingsPage />}
        </div>
      </main>

      {s.busy && (
        <div className="modal-backdrop">
          <div className="card" style={{ padding: 22, width: 'min(460px, 90vw)' }}>
            <div className="row-inline"><span className="pill-dot running" /><strong>正在工作</strong></div>
            <p className="muted" style={{ lineHeight: 1.7 }}>{s.busy}</p>
            <div className="progress"><i style={{ width: '72%', animation: 'pulse 1.1s infinite' }} /></div>
          </div>
        </div>
      )}

      <div className="toast-stack">
        {s.toasts.map((t) => <div key={t.id} className={`toast ${t.kind ?? ''}`}>{t.text}</div>)}
      </div>
    </div>
  );
}

export default function App() {
  return <StudioProvider><Shell /></StudioProvider>;
}
