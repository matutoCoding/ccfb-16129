// 全局 UI 状态：当前实验/图像对、GPU 可用性、设置
import { create } from 'zustand';
import type { Experiment, Settings } from './types';
import { listExperiments, loadSettings, saveSettings } from './core/storage';
import { getGpu } from './core/engine';

interface AppState {
  experiments: Experiment[];
  currentExperimentId: string | null;
  currentPairId: string | null;
  currentResultId: string | null;
  settings: Settings;
  gpuAvailable: boolean | null;
  refreshExperiments: () => Promise<void>;
  setCurrent: (expId: string | null, pairId?: string | null, resultId?: string | null) => void;
  updateSettings: (s: Partial<Settings>) => Promise<void>;
  detectGpu: () => Promise<void>;
}

export const useStore = create<AppState>((set, get) => ({
  experiments: [],
  currentExperimentId: null,
  currentPairId: null,
  currentResultId: null,
  settings: {
    backend: 'auto',
    defaultDt: 500e-6,
    defaultWindowSizes: [64, 32],
    defaultOverlap: 0.5,
    maxDisplacementRatio: 0.25,
  },
  gpuAvailable: null,

  refreshExperiments: async () => {
    const experiments = await listExperiments();
    set({ experiments });
    const cur = get().currentExperimentId;
    if (!cur && experiments.length) set({ currentExperimentId: experiments[0].id });
  },

  setCurrent: (expId, pairId = null, resultId = null) =>
    set({
      currentExperimentId: expId,
      currentPairId: pairId,
      currentResultId: resultId,
    }),

  updateSettings: async (partial) => {
    const next = { ...get().settings, ...partial };
    set({ settings: next });
    await saveSettings(next);
  },

  detectGpu: async () => {
    const settings = await loadSettings();
    set({ settings });
    try {
      const gpu = await getGpu();
      set({ gpuAvailable: !!gpu });
    } catch {
      set({ gpuAvailable: false });
    }
  },
}));
