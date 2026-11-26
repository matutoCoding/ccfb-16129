// 处理服务：统一封装 GPU/CPU 后端选择、结果落库
import type { CorrelationConfig, ProcessingResult, VectorField } from '../types';
import { runCorrelation } from './cpu-correlation';
import { GpuBackend, isWebGpuAvailable } from '../gpu/backend';
import { computeStats } from './postprocess';
import { rejectAndInterpolate } from './postprocess';
import { DEFAULT_POST } from './postprocess';
import { velocityAt } from './flow-fields';
import { sampleTruth } from './cpu-correlation';
import type { FlowParams } from '../types';
import { uid } from './math-utils';

let gpuSingleton: GpuBackend | null | undefined;

export async function getGpu(): Promise<GpuBackend | null> {
  if (gpuSingleton === undefined) {
    gpuSingleton = (await isWebGpuAvailable()) ? await GpuBackend.create() : null;
  }
  return gpuSingleton;
}

export interface ProcessOptions {
  backend: 'auto' | 'webgpu' | 'cpu';
  storePlanes: boolean;
  flow?: FlowParams;
  dt?: number;
}

export async function processPair(
  imgA: Uint16Array | Float32Array,
  imgB: Uint16Array | Float32Array,
  width: number,
  height: number,
  config: CorrelationConfig,
  pairId: string,
  opts: ProcessOptions,
): Promise<ProcessingResult> {
  const wantsGpu = opts.backend !== 'cpu';
  const gpu = wantsGpu ? await getGpu() : null;
  const gpuOk = gpu && config.passes.every((p) => p.windowSize <= 64);

  let field: VectorField;
  let elapsedMs: number;
  let backend: 'webgpu' | 'cpu';

  if (gpuOk && gpu) {
    try {
      const r = await gpu.runCorrelation(imgA, imgB, width, height, config, opts.storePlanes);
      field = r.field;
      elapsedMs = r.elapsedMs;
      backend = 'webgpu';
    } catch (e) {
      console.warn('WebGPU 处理失败，回退 CPU：', e);
      const r = runCorrelation(imgA, imgB, width, height, config, opts.storePlanes);
      field = r.field;
      elapsedMs = r.elapsedMs;
      backend = 'cpu';
    }
  } else {
    const r = runCorrelation(imgA, imgB, width, height, config, opts.storePlanes);
    field = r.field;
    elapsedMs = r.elapsedMs;
    backend = 'cpu';
  }

  const replaced = rejectAndInterpolate(field, DEFAULT_POST);
  const truth =
    opts.flow && opts.dt !== undefined
      ? sampleTruth((x, y) => velocityAt(opts.flow!, x, y), opts.dt, field)
      : undefined;
  const stats = computeStats(field, truth);

  return {
    id: uid('res'),
    imagePairId: pairId,
    config,
    field,
    post: { epsilon: DEFAULT_POST.epsilon, threshold: DEFAULT_POST.threshold, replaced },
    stats,
    elapsedMs,
    backend,
    createdAt: Date.now(),
  };
}
