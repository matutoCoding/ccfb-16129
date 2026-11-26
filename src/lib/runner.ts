import type { Experiment, ImagePair, ProcessConfig, VectorField } from '../types';
import { processPivCpu } from './piv';
import { processPivGpu, webGpuAvailable } from './gpu/pivGpu';
import { evaluateAccuracy } from './accuracy';
import { postprocessField } from './postprocess';
import { saveField } from './db';

export interface RunOptions {
  dtUs: number;
  pxPerMm: number;
  experiment?: Experiment;
  postprocess?: boolean;
  onProgress?: (p: number, message: string) => void;
  persist?: boolean;
}

export function resolveOptics(pair: ImagePair | undefined, experiment?: Experiment): { dtUs: number; pxPerMm: number } {
  const pxPerMm = pair?.truth?.synthesis.pxPerMm ??
    (pair?.meta?.pxPerMm as number | undefined) ??
    experiment?.magnification ?? 10;
  const dtUs = pair?.truth?.synthesis.dtUs ??
    (pair?.meta?.dtUs as number | undefined) ??
    20000;
  return { pxPerMm, dtUs };
}

export async function runPairProcessing(
  pair: ImagePair,
  config: ProcessConfig,
  options: RunOptions,
): Promise<VectorField> {
  const raw = { width: pair.width, height: pair.height, data: pair.a };
  const rawB = { width: pair.width, height: pair.height, data: pair.b };
  let field: VectorField;
  const wantGpu = config.useGpu && webGpuAvailable();
  if (wantGpu) {
    try {
      field = await processPivGpu(raw, rawB, config, pair.id, options.dtUs, options.pxPerMm, options.onProgress);
    } catch (err) {
      console.warn('WebGPU PIV 失败，回退 CPU', err);
      options.onProgress?.(0.02, 'WebGPU 路径失败，已回退 CPU FFT');
      field = await processPivCpu(raw, rawB, config, pair.id, options.dtUs, options.pxPerMm, options.onProgress);
    }
  } else {
    field = await processPivCpu(raw, rawB, config, pair.id, options.dtUs, options.pxPerMm, options.onProgress);
  }

  if (pair.truth) {
    field.metrics = evaluateAccuracy(field, pair.truth.flow, pair.truth.synthesis, { thresholdPx: 1 });
  }
  if (options.postprocess) {
    field = postprocessField(field, { threshold: 2.4, interpolate: true });
    if (pair.truth) field.metrics = evaluateAccuracy(field, pair.truth.flow, pair.truth.synthesis, { thresholdPx: 1 });
  }
  if (options.persist !== false) await saveField(field);
  return field;
}
