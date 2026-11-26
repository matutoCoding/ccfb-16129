// 全局合成会话状态：流场/片光/合成配置在流场页与合成页之间共享
import { create } from 'zustand';
import { defaultFlowParams } from './core/flow-fields';
import type { FlowParams, LightSheetParams, SyntheticConfig } from './types';

const W = 512;
const H = 512;

interface SynthState {
  flow: FlowParams;
  sheet: LightSheetParams;
  config: SyntheticConfig;
  outOfPlaneRms: number;
  setFlow: (f: FlowParams) => void;
  setSheet: (s: LightSheetParams) => void;
  setConfig: (c: SyntheticConfig) => void;
  setOutOfPlane: (v: number) => void;
}

export const defaultSynthConfig = (): SyntheticConfig => ({
  width: W,
  height: H,
  dt: 500e-6,
  particlesPerWindow: 12,
  particleImageDiameter: 2.4,
  sheetThicknessPx: 12,
  domainHalfDepthPx: 16,
  peakGray: 42000,
  background: 400,
  noiseStd: 120,
  deadPixelFraction: 0,
  deadPixelValue: 0,
  seed: 20261126,
  bitDepth: 16,
});

export const useSynthStore = create<SynthState>((set) => ({
  flow: defaultFlowParams(W, H),
  sheet: { thickness: 0.002, zCenter: 0, peakIntensity: 1, yaw: 0 },
  config: defaultSynthConfig(),
  outOfPlaneRms: 600,
  setFlow: (flow) => set({ flow }),
  setSheet: (sheet) => set({ sheet }),
  setConfig: (config) => set({ config }),
  setOutOfPlane: (outOfPlaneRms) => set({ outOfPlaneRms }),
}));
