import type { ProcessConfig, Vector, VectorField } from '../../types';
import { planParameters } from '../planning';
import { analyzeCorrelation, analyzeCorrelationMetrics } from '../peak';
import {
  cleanImpulsePixels,
  prepareWindowPair,
  samplePrior,
  displacementHistogram,
  peakLockIndex,
  type PriorField,
  type RawImage,
} from '../piv';

export function webGpuAvailable(): boolean {
  return typeof navigator !== 'undefined' && !!(navigator as any).gpu;
}

const FFT_SHADER_TEMPLATE = /* wgsl */ `
struct Params {
  n: u32,
  transpose: u32,
  inverse: u32,
  reserved: u32,
};
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> spectrum: array<vec2<f32>>;

var<workgroup> real: array<f32, __WG_SIZE__>;
var<workgroup> imag: array<f32, __WG_SIZE__>;

fn reverse_bits(value: u32, n: u32) -> u32 {
  var result: u32 = 0u;
  var v: u32 = value;
  var m: u32 = n;
  loop {
    if (m <= 1u) { break; }
    result = (result << 1u) | (v & 1u);
    v = v >> 1u;
    m = m >> 1u;
  }
  return result;
}

@compute @workgroup_size(__WG_SIZE__, 1, 1)
fn fft1d(
  @builtin(workgroup_id) wid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let tid = lid.x;
  let n = params.n;
  let line = wid.x;
  let q = line % n;
  let batch = line / n;
  // transpose=0: line q is a row, base=q*n stride=1. transpose=1: line q is a column, base=q stride=n.
  let base = batch * n * n + select(q * n, q, params.transpose == 1u);
  let stride = select(1u, n, params.transpose == 1u);

  if (tid < n) {
    let z = spectrum[base + tid * stride];
    real[tid] = z.x;
    imag[tid] = z.y;
  } else {
    real[tid] = 0.0;
    imag[tid] = 0.0;
  }
  workgroupBarrier();

  if (tid < n) {
    let j = reverse_bits(tid, n);
    if (tid < j) {
      let tr = real[tid]; real[tid] = real[j]; real[j] = tr;
      let ti = imag[tid]; imag[tid] = imag[j]; imag[j] = ti;
    }
  }
  workgroupBarrier();

  var len: u32 = 2u;
  loop {
    if (len > n) { break; }
    let half = len >> 1u;
    if (tid < n / 2u) {
      let group = tid / half;
      let k = tid % half;
      let a = group * len + k;
      let b = a + half;
      let sign = select(-1.0, 1.0, params.inverse == 1u);
      let angle = sign * 6.28318530718 * f32(k) / f32(len);
      let wr = cos(angle);
      let wi = sin(angle);
      let ar = real[a];
      let ai = imag[a];
      let br = real[b];
      let bi = imag[b];
      let tr = wr * br - wi * bi;
      let ti = wr * bi + wi * br;
      real[a] = ar + tr;
      imag[a] = ai + ti;
      real[b] = ar - tr;
      imag[b] = ai - ti;
    }
    workgroupBarrier();
    len = len << 1u;
  }

  if (params.inverse == 1u && tid < n) {
    real[tid] = real[tid] / f32(n);
    imag[tid] = imag[tid] / f32(n);
  }
  if (tid < n) {
    spectrum[base + tid * stride] = vec2<f32>(real[tid], imag[tid]);
  }
}

@group(0) @binding(0) var<storage, read_write> aMul: array<vec2<f32>>;
@group(0) @binding(1) var<storage, read> bMul: array<vec2<f32>>;

@compute @workgroup_size(256, 1, 1)
fn multiply(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  let a = aMul[i];
  let b = bMul[i];
  // conj(A) * B
  aMul[i] = vec2<f32>(a.x * b.x + a.y * b.y, a.x * b.y - a.y * b.x);
}
`;

function buildFftShader(workgroupSize: 32 | 64): string {
  return FFT_SHADER_TEMPLATE.replaceAll('__WG_SIZE__', String(workgroupSize));
}

interface GpuContext {
  device: any;
  fftPipelines: Record<number, any>;
  pipelineMul: any;
}

let contextPromise: Promise<GpuContext | null> | null = null;
let lastWebGpuError: unknown = null;

export function getLastWebGpuError(): unknown {
  return lastWebGpuError;
}

export async function getWebGpuContext(): Promise<GpuContext | null> {
  if (!webGpuAvailable()) return null;
  if (!contextPromise) {
    contextPromise = (async () => {
      try {
        const adapter = await (navigator as any).gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter) {
          lastWebGpuError = new Error('requestAdapter returned null');
          return null;
        }
        const device = await adapter.requestDevice();
        device.addEventListener?.('uncapturederror', (ev: any) => {
          lastWebGpuError = ev.error ?? ev;
          console.error('WebGPU uncaptured error', ev.error ?? ev);
        });
        const fftPipelines: Record<number, any> = {};
        for (const wg of [32, 64] as const) {
          const module = device.createShaderModule({ code: buildFftShader(wg) });
          fftPipelines[wg] = await device.createComputePipelineAsync({
            layout: 'auto',
            compute: { module, entryPoint: 'fft1d' },
          });
        }
        const multiplyModule = device.createShaderModule({ code: FFT_SHADER_TEMPLATE.replaceAll('__WG_SIZE__', '64') });
        const pipelineMul = await device.createComputePipelineAsync({
          layout: 'auto',
          compute: { module: multiplyModule, entryPoint: 'multiply' },
        });
        return { device, fftPipelines, pipelineMul };
      } catch (err) {
        lastWebGpuError = err;
        console.warn('WebGPU 初始化失败，将使用 CPU FFT', err);
        return null;
      }
    })();
  }
  return contextPromise;
}

const GPU_USAGE = (globalThis as any).GPUBufferUsage ?? {
  MAP_READ: 0x1,
  COPY_SRC: 0x4,
  COPY_DST: 0x8,
  UNIFORM: 0x40,
  STORAGE: 0x80,
};

function makeUniformBuffer(device: any, n: number, transpose: 0 | 1, inverse: 0 | 1): any {
  const buf = device.createBuffer({ size: 16, usage: GPU_USAGE.UNIFORM | GPU_USAGE.COPY_DST });
  const data = new ArrayBuffer(16);
  const u32 = new Uint32Array(data);
  u32[0] = n; u32[1] = transpose; u32[2] = inverse; u32[3] = 0;
  device.queue.writeBuffer(buf, 0, data);
  return buf;
}

interface PassGpuResources {
  bufferA: any;
  bufferB: any;
  staging: any;
  bgA: any[];
  bgB: any[];
  bgInv: any[];
  bgMul: any;
  pipelineFft: any;
  batchSize: number;
  n: number;
}

function createPassResources(ctx: GpuContext, n: number, batchSize: number): PassGpuResources {
  const { device, pipelineMul } = ctx;
  const pipelineFft = ctx.fftPipelines[n <= 32 ? 32 : 64];
  const floats = batchSize * n * n * 2;
  const bytes = floats * 4;
  const usageStorage = GPU_USAGE.STORAGE;
  const usageCopyDst = GPU_USAGE.COPY_DST;
  const usageCopySrc = GPU_USAGE.COPY_SRC;
  const usageMapRead = GPU_USAGE.MAP_READ;
  const bufferA = device.createBuffer({ size: bytes, usage: usageStorage | usageCopyDst | usageCopySrc });
  const bufferB = device.createBuffer({ size: bytes, usage: usageStorage | usageCopyDst });
  const staging = device.createBuffer({ size: bytes, usage: usageMapRead | usageCopyDst });

  const fftBg = (buffer: any, transpose: 0 | 1, inverse: 0 | 1) => {
    const uniform = makeUniformBuffer(device, n, transpose, inverse);
    return device.createBindGroup({
      layout: pipelineFft.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: { buffer } },
      ],
    });
  };

  return {
    bufferA, bufferB, staging, batchSize, n,
    bgA: [fftBg(bufferA, 0, 0), fftBg(bufferA, 1, 0)],
    bgB: [fftBg(bufferB, 0, 0), fftBg(bufferB, 1, 0)],
    bgInv: [fftBg(bufferA, 0, 1), fftBg(bufferA, 1, 1)],
    bgMul: device.createBindGroup({
      layout: pipelineMul.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: bufferA } },
        { binding: 1, resource: { buffer: bufferB } },
      ],
    }),
    pipelineFft,
  };
}

function destroyResources(r: PassGpuResources): void {
  try {
    r.bufferA.destroy();
    r.bufferB.destroy();
    r.staging.destroy();
  } catch { /* already unmapped/destroyed */ }
}

export async function debugGpuCorrelation(a: ArrayLike<number>, b: ArrayLike<number>, n: number): Promise<{ real: Float32Array; peak: ReturnType<typeof analyzeCorrelation> }> {
  const ctx = await getWebGpuContext();
  if (!ctx) throw new Error('no webgpu');
  const res = createPassResources(ctx, n, 1);
  const interA = new Float32Array(n * n * 2);
  const interB = new Float32Array(n * n * 2);
  for (let i = 0; i < n * n; i++) {
    interA[i * 2] = a[i] as number;
    interB[i * 2] = b[i] as number;
  }
  ctx.device.queue.writeBuffer(res.bufferA, 0, interA);
  ctx.device.queue.writeBuffer(res.bufferB, 0, interB);
  const encoder = ctx.device.createCommandEncoder();
  const p = encoder.beginComputePass();
  p.setPipeline(res.pipelineFft);
  p.setBindGroup(0, res.bgA[0]); p.dispatchWorkgroups(n);
  p.setBindGroup(0, res.bgA[1]); p.dispatchWorkgroups(n);
  p.setBindGroup(0, res.bgB[0]); p.dispatchWorkgroups(n);
  p.setBindGroup(0, res.bgB[1]); p.dispatchWorkgroups(n);
  p.setPipeline(ctx.pipelineMul); p.setBindGroup(0, res.bgMul); p.dispatchWorkgroups(Math.ceil(n * n / 256));
  p.setPipeline(res.pipelineFft);
  p.setBindGroup(0, res.bgInv[0]); p.dispatchWorkgroups(n);
  p.setBindGroup(0, res.bgInv[1]); p.dispatchWorkgroups(n);
  p.end();
  encoder.copyBufferToBuffer(res.bufferA, 0, res.staging, 0, n * n * 8);
  ctx.device.queue.submit([encoder.finish()]);
  await res.staging.mapAsync(1);
  const raw = new Float32Array(res.staging.getMappedRange().slice(0));
  res.staging.unmap();
  const real = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) real[i] = raw[i * 2];
  destroyResources(res);
  return { real, peak: analyzeCorrelation(raw, n, Math.floor(n / 2) - 1, 0, 2) };
}

export async function processPivGpu(
  imageA: RawImage,
  imageB: RawImage,
  config: ProcessConfig,
  pairId = 'gpu',
  dtUs = 20000,
  pxPerMm = 10,
  onProgress?: (p: number, msg: string) => void,
): Promise<VectorField> {
  const ctx = await getWebGpuContext();
  if (!ctx) throw new Error('WebGPU 不可用');
  const started = performance.now();
  const cleanA = cleanImpulsePixels(imageA);
  const cleanB = cleanImpulsePixels(imageB);
  let prior: PriorField | null = null;
  let vectors: Vector[] = [];

  for (let passIndex = 0; passIndex < config.passes.length; passIndex++) {
    const pass = config.passes[passIndex];
    const n = pass.windowSize;
    const step = Math.max(4, Math.round(n * (1 - pass.overlap)));
    const cols = Math.floor((imageA.width - n) / step) + 1;
    const rows = Math.floor((imageA.height - n) / step) + 1;
    const totalWindows = cols * rows;
    const dxArr = new Float32Array(totalWindows);
    const dyArr = new Float32Array(totalWindows);
    vectors = new Array(totalWindows);
    const deform = pass.deform && passIndex > 0 && prior !== null;
    const search = passIndex === 0 ? Math.min(config.maxShiftPx, Math.floor(n / 2) - 1) : Math.max(4, Math.ceil(n / 4));
    const batchSize = n >= 64 ? 256 : 1024;
    const resources = createPassResources(ctx, n, Math.min(batchSize, totalWindows));

    for (let start = 0; start < totalWindows; start += resources.batchSize) {
      const count = Math.min(resources.batchSize, totalWindows - start);
      const interleaved = new Float32Array(count * n * n * 2);
      const meta: Array<{ cx: number; cy: number; predicted: { dx: number; dy: number }; id: number }> = [];
      let p = 0;
      for (let w = 0; w < count; w++) {
        const id = start + w;
        const i = id % cols;
        const j = Math.floor(id / cols);
        const cx = n / 2 + i * step;
        const cy = n / 2 + j * step;
        const predicted = deform ? samplePrior(prior, cx, cy) : { dx: 0, dy: 0 };
        const { a, b } = prepareWindowPair(cleanA, cleanB, cx, cy, n, prior, deform);
        for (let k = 0; k < n * n; k++) {
          interleaved[p++] = a[k]; interleaved[p++] = 0;
        }
        // B is uploaded separately below; store B immediately after A in a second view.
        // To avoid a second large allocation, create bArray here.
        (interleaved as any)._b = (interleaved as any)._b ?? new Float32Array(count * n * n * 2);
        const bArray = (interleaved as any)._b as Float32Array;
        let q = w * n * n * 2;
        for (let k = 0; k < n * n; k++) {
          bArray[q++] = b[k]; bArray[q++] = 0;
        }
        meta.push({ cx, cy, predicted, id });
      }
      const bArray: Float32Array = (interleaved as any)._b;
      ctx.device.queue.writeBuffer(resources.bufferA, 0, interleaved);
      ctx.device.queue.writeBuffer(resources.bufferB, 0, bArray);

      const encoder = ctx.device.createCommandEncoder();
      const passEnc = encoder.beginComputePass();
      passEnc.setPipeline(resources.pipelineFft);
      passEnc.setBindGroup(0, resources.bgA[0]);
      passEnc.dispatchWorkgroups(count * n);
      passEnc.setBindGroup(0, resources.bgA[1]);
      passEnc.dispatchWorkgroups(count * n);
      passEnc.setBindGroup(0, resources.bgB[0]);
      passEnc.dispatchWorkgroups(count * n);
      passEnc.setBindGroup(0, resources.bgB[1]);
      passEnc.dispatchWorkgroups(count * n);
      passEnc.setPipeline(ctx.pipelineMul);
      passEnc.setBindGroup(0, resources.bgMul);
      passEnc.dispatchWorkgroups(Math.ceil(count * n * n / 256));
      passEnc.setPipeline(resources.pipelineFft);
      passEnc.setBindGroup(0, resources.bgInv[0]);
      passEnc.dispatchWorkgroups(count * n);
      passEnc.setBindGroup(0, resources.bgInv[1]);
      passEnc.dispatchWorkgroups(count * n);
      passEnc.end();
      const bytes = count * n * n * 8;
      encoder.copyBufferToBuffer(resources.bufferA, 0, resources.staging, 0, bytes);
      ctx.device.queue.submit([encoder.finish()]);

      await resources.staging.mapAsync(1);
      const mapped = resources.staging.getMappedRange();
      const readback = new Float32Array(mapped);

      for (let w = 0; w < count; w++) {
        const m = meta[w];
        const peak = analyzeCorrelationMetrics(readback, n, search, w * n * n * 2, 2);
        const totalDx = m.predicted.dx + peak.dx;
        const totalDy = m.predicted.dy + peak.dy;
        dxArr[m.id] = totalDx;
        dyArr[m.id] = totalDy;
        vectors[m.id] = {
          i: m.id % cols,
          j: Math.floor(m.id / cols),
          x: m.cx, y: m.cy,
          dx: totalDx, dy: totalDy,
          u: totalDx / pxPerMm / (dtUs / 1e6),
          v: totalDy / pxPerMm / (dtUs / 1e6),
          valid: peak.ppr > 1.25 && peak.snr > 1.8,
          ppr: peak.ppr,
          snr: peak.snr,
        };
      }
      resources.staging.unmap();
      onProgress?.((passIndex + (start + count) / totalWindows) / config.passes.length * 0.98, `WebGPU FFT 第 ${passIndex + 1} 轮：${start + count}/${totalWindows}`);
      // Let UI paint between GPU batches.
      await new Promise((r) => setTimeout(r, 0));
    }
    destroyResources(resources);
    prior = { cols, rows, windowSize: n, step, dx: dxArr, dy: dyArr };
  }

  const finalPass = config.passes[config.passes.length - 1];
  const step = Math.max(4, Math.round(finalPass.windowSize * (1 - finalPass.overlap)));
  const cols = Math.floor((imageA.width - finalPass.windowSize) / step) + 1;
  const rows = Math.floor((imageA.height - finalPass.windowSize) / step) + 1;
  const hist = displacementHistogram(vectors);
  const planning = planParameters({ velocityMmS: 0, pxPerMm, dtUs, windowPx: finalPass.windowSize });
  const speeds = vectors.map((v) => Math.hypot(v.dx, v.dy)).sort((a, b) => a - b);
  planning.maxDisplacementPx = speeds[Math.floor(speeds.length * 0.95)] ?? 0;
  planning.displacementRatio = planning.maxDisplacementPx / finalPass.windowSize;

  return {
    pairId, width: imageA.width, height: imageA.height, stepX: step, stepY: step,
    cols, rows, vectors, processedAt: Date.now(), elapsedMs: performance.now() - started,
    engine: 'webgpu-fft', config, planning,
    histogram: hist.counts, histogramEdges: hist.edges, lockIndex: peakLockIndex(vectors),
  };
}
