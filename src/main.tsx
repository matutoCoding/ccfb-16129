import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { getWebGpuContext, getLastWebGpuError, processPivGpu, debugGpuCorrelation } from './lib/gpu/pivGpu';
import { generateSyntheticPair, defaultSynthesis } from './lib/synthesis';
import { defaultFlow } from './lib/flow';
import { evaluateAccuracy } from './lib/accuracy';

if (import.meta.env.DEV) {
  (window as any).__pivDebug = {
    getWebGpuContext, getLastWebGpuError, processPivGpu, debugGpuCorrelation,
    generateSyntheticPair, defaultSynthesis, defaultFlow, evaluateAccuracy,
  };
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
