import { NavLink, Route, Routes, Navigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useStore } from './store';
import { ExperimentsPage } from './pages/ExperimentsPage';
import { FlowSheetPage } from './pages/FlowSheetPage';
import { SyntheticPage } from './pages/SyntheticPage';
import { CorrelationPage } from './pages/CorrelationPage';
import { PostprocessPage } from './pages/PostprocessPage';
import { SettingsPage } from './pages/SettingsPage';

const NAV = [
  { to: '/experiments', label: '实验档案' },
  { to: '/flow', label: '流场与片光' },
  { to: '/synthetic', label: '合成图像' },
  { to: '/correlation', label: '互相关处理' },
  { to: '/postprocess', label: '矢量后处理' },
  { to: '/settings', label: '设置' },
];

export default function App() {
  const { detectGpu, gpuAvailable, refreshExperiments } = useStore();
  useEffect(() => {
    void detectGpu();
    void refreshExperiments();
  }, [detectGpu, refreshExperiments]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          PIV Studio
          <small>二维粒子图像测速 · 实验规划与处理</small>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? 'active' : '')}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <span className={`backend-badge ${gpuAvailable ? 'gpu' : 'cpu'}`}>
          {gpuAvailable === null ? '检测后端…' : gpuAvailable ? 'WebGPU 可用' : 'CPU 模式'}
        </span>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/experiments" replace />} />
          <Route path="/experiments" element={<ExperimentsPage />} />
          <Route path="/flow" element={<FlowSheetPage />} />
          <Route path="/synthetic" element={<SyntheticPage />} />
          <Route path="/correlation" element={<CorrelationPage />} />
          <Route path="/postprocess" element={<PostprocessPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}
