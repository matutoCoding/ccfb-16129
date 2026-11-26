export type ID = string;

export type FlowKind = 'uniform' | 'rankine' | 'shear' | 'cylinder';

export interface Vec2 { x: number; y: number }

export interface Experiment {
  id: ID;
  name: string;
  facility: 'water-tunnel' | 'wind-tunnel' | 'other';
  lengthMm: number;
  widthMm: number;
  depthMm: number;
  velocityMin: number;
  velocityMax: number;
  medium: 'water' | 'air';
  particleMaterial: string;
  particleDiameterUm: number;
  laserEnergyMj: number;
  cameraPixelSizeUm: number;
  magnification: number; // px/mm on object plane
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface FlowConfig {
  kind: FlowKind;
  velocity: number; // mm/s, uniform / free stream
  angleDeg: number;
  centerXMm: number;
  centerYMm: number;
  coreRadiusMm: number;
  circulation: number; // mm²/s, Rankine outer vortex
  shearThicknessMm: number;
  cylinderRadiusMm: number;
  sheetZMm: number;
  sheetThicknessMm: number; // Gaussian FWHM
  sheetWidthMm: number;
  outOfPlaneVelocity: number; // mm/s
  uniformOverlay?: { enabled: boolean; velocity: number; angleDeg: number };
}

export interface SynthesisConfig {
  width: number;
  height: number;
  pxPerMm: number;
  dtUs: number; // inter-frame time, microseconds
  particlesPerPixel: number;
  particleSigmaPx: number;
  peakIntensity: number; // 16-bit counts
  background: number;
  readNoise: number;
  photonNoise: boolean;
  hotPixelRate: number;
  hotPixelValue: number;
  deadPixelRate: number;
  laserNonuniformity: number;
  seed: number;
  outOfPlaneLoss: boolean;
}

export interface ImagePair {
  id: ID;
  experimentId: ID;
  name: string;
  source: 'synthetic' | 'imported';
  width: number;
  height: number;
  createdAt: number;
  meta?: Record<string, unknown>;
  // Stored as structured-cloneable typed arrays in IndexedDB.
  a: Uint16Array;
  b: Uint16Array;
  truth?: {
    flow: FlowConfig;
    synthesis: SynthesisConfig;
  };
}

export interface PassConfig {
  windowSize: 32 | 64;
  overlap: number; // 0..0.75
  deform: boolean;
}

export interface ProcessConfig {
  passes: PassConfig[];
  fftPad: 1 | 2;
  maxShiftPx: number;
  useGpu: boolean;
  savePlanes: boolean;
  batchId?: ID;
}

export interface Vector {
  i: number;
  j: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  u: number; // mm/s
  v: number;
  valid: boolean;
  replaced?: boolean;
  ppr: number; // peak-to-second-peak ratio
  snr: number; // peak / correlation RMS
  detect?: {
    normalizedMedian: number;
    reason?: string;
  };
}

export interface VectorField {
  pairId: ID;
  width: number;
  height: number;
  stepX: number;
  stepY: number;
  cols: number;
  rows: number;
  vectors: Vector[];
  processedAt: number;
  elapsedMs: number;
  engine: 'webgpu-fft' | 'cpu-fft' | 'truth';
  config: ProcessConfig;
  planning: PlanningResult;
  histogram: number[];
  histogramEdges: number[];
  lockIndex: number;
  metrics?: AccuracyMetrics;
  average?: { u: Float32Array | number[]; v: Float32Array | number[]; count: Uint16Array | number[] };
  rms?: { u: Float32Array | number[]; v: Float32Array | number[] };
}

export interface AccuracyMetrics {
  rmsePx: number;
  meanErrorPx: number;
  badRate: number;
  badCount: number;
  compared: number;
  thresholdPx: number;
}

export interface PlanningResult {
  velocityMmS: number;
  magnification: number;
  dtUs: number;
  maxDisplacementPx: number;
  windowPx: number;
  displacementRatio: number;
  recommendedDtUs: number;
  recommendedWindow: 32 | 64;
  recommendedPpp: number;
  concentrationParticlesPerWindow: number;
  status: 'ok' | 'warn' | 'danger';
  messages: string[];
}

export interface JobRecord {
  id: ID;
  pairId: ID;
  experimentId: ID;
  name: string;
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  progress: number;
  total: number;
  message: string;
  createdAt: number;
  updatedAt: number;
  resultId?: ID;
  error?: string;
}

export interface Settings {
  id: 'app';
  theme: 'light' | 'dark';
  preferredEngine: 'auto' | 'webgpu' | 'cpu';
  exportPrecision: number;
  defaultExperimentId?: ID;
}
