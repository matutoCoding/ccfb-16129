// WebGPU 后端：编排 FFT/提取/归一化/复数乘/峰检测 管线
// 仅支持 32/64 窗口（WGSL workgroup 上限 64）；其他窗口或无设备时由调用方回退 CPU
import type { CorrelationConfig, VectorField, VectorGridMeta } from '../types';
import { buildGrid } from '../core/cpu-correlation';
import {
  EXTRACT_WGSL,
  FFT_WGSL,
  MULTIPLY_WGSL,
  NORMALIZE_WGSL,
  PEAK_WGSL,
  SPLAT_WGSL,
} from './shaders';

export async function isWebGpuAvailable(): Promise<boolean> {
  return typeof navigator !== 'undefined' && !!navigator.gpu && (await navigator.gpu.requestAdapter()) != null;
}

interface FftUniforms {
  nWindows: number;
  ws: number;
  inverse: number;
  stride: number;
  lineStride: number;
}

export class GpuBackend {
  device: GPUDevice;

  private constructor(device: GPUDevice) {
    this.device = device;
  }

  static async create(): Promise<GpuBackend | null> {
    if (typeof navigator === 'undefined' || !navigator.gpu) return null;
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return null;
    try {
      const device = await adapter.requestDevice();
      const backend = new GpuBackend(device);
      // 运行时自检：部分虚拟化/软件后端的多 workgroup 调度不可靠，
      // 探针失败则返回 null，让上层回退到 CPU 参考实现
      const ok = await backend.dispatchSelfTest();
      if (!ok) {
        console.warn('WebGPU 多 workgroup 调度自检失败，回退 CPU 后端');
        return null;
      }
      return backend;
    } catch (e) {
      console.warn('WebGPU 初始化失败，回退 CPU：', e);
      return null;
    }
  }

  /** 自检：16 个 workgroup × 64 线程，验证所有 workgroup 都被调度且能正确写存储 */
  private async dispatchSelfTest(): Promise<boolean> {
    try {
      const nGroups = 16;
      const perGroup = 64;
      const n = nGroups * perGroup;
      const code = /* wgsl */ `
@group(0) @binding(0) var<storage, read_write> out: array<u32>;
@compute @workgroup_size(64)
fn probe(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  out[gid.x * 64u + lid.x] = gid.x * 64u + lid.x + 1u;
}`;
      const mod = this.device.createShaderModule({ code });
      const info = await mod.getCompilationInfo();
      if (info.messages.some((m) => m.type === 'error')) return false;
      const pipe = this.device.createComputePipeline({
        layout: 'auto',
        compute: { module: mod, entryPoint: 'probe' },
      });
      const buf = this.device.createBuffer({
        size: Math.max(16, n * 4),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      });
      const bind = this.device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: buf } }],
      });
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0, bind);
      pass.dispatchWorkgroups(nGroups);
      pass.end();
      this.device.queue.submit([enc.finish()]);
      await this.device.queue.onSubmittedWorkDone();
      const copy = this.device.createBuffer({
        size: buf.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const e2 = this.device.createCommandEncoder();
      e2.copyBufferToBuffer(buf, 0, copy, 0, buf.size);
      this.device.queue.submit([e2.finish()]);
      await copy.mapAsync(GPUMapMode.READ);
      const got = new Uint32Array(copy.getMappedRange().slice(0, n * 4));
      copy.unmap();
      for (let i = 0; i < n; i++) if (got[i] !== i + 1) return false;
      return true;
    } catch {
      return false;
    }
  }

  private moduleCache = new Map<string, GPUShaderModule>();
  private module(code: string): GPUShaderModule {
    let m = this.moduleCache.get(code);
    if (!m) {
      m = this.device.createShaderModule({ code });
      this.moduleCache.set(code, m);
    }
    return m;
  }

  private uniformBuffer(data: ArrayBuffer): GPUBuffer {
    const buf = this.device.createBuffer({
      size: Math.max(16, data.byteLength),
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(buf, 0, data);
    return buf;
  }

  private storage(data: Float32Array | Int32Array | Uint32Array, usage = GPUBufferUsage.STORAGE): GPUBuffer {
    const buf = this.device.createBuffer({
      size: Math.max(16, data.byteLength),
      usage: usage | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.device.queue.writeBuffer(
      buf,
      0,
      data.buffer as ArrayBuffer,
      data.byteOffset,
      data.byteLength,
    );
    return buf;
  }

  private emptyStorage(bytes: number): GPUBuffer {
    return this.device.createBuffer({
      size: Math.max(16, bytes),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
  }

  /** 对缓冲中的全部窗口做一次二维 FFT（正/逆） */
  private fft2d(
    reBuf: GPUBuffer,
    imBuf: GPUBuffer,
    nWindows: number,
    ws: number,
    inverse: 0 | 1,
  ): void {
    const mod = this.module(FFT_WGSL);
    const pipeline = this.device.createComputePipeline({
      layout: 'auto',
      compute: { module: mod, entryPoint: 'fft1d' },
    });
    // 行变换：workgroup(行号 r, 窗口)；列变换：workgroup(列号 c, 窗口)
    // 两种情况下每个 workgroup 都是 64 线程处理一条长度 ws 的线
    for (const [stride, lineStride] of [
      [1, ws],
      [ws, 1],
    ] as const) {
      const u = this.uniformBuffer(
        new Uint32Array([nWindows, ws, inverse, stride, lineStride]).buffer,
      );
      const bind = this.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: u } },
          { binding: 1, resource: { buffer: reBuf } },
          { binding: 2, resource: { buffer: imBuf } },
        ],
      });
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind);
      pass.dispatchWorkgroups(ws, nWindows);
      pass.end();
      this.device.queue.submit([enc.finish()]);
    }
  }

  private extract(
    imgBuf: GPUBuffer,
    x0Buf: GPUBuffer,
    y0Buf: GPUBuffer,
    dispBufs: [GPUBuffer, GPUBuffer] | null,
    which: number,
    nWindows: number,
    ws: number,
    width: number,
    height: number,
    prev: { cols: number; step: number; ws: number } | null,
  ): GPUBuffer {
    const mod = this.module(EXTRACT_WGSL);
    const pipeline = this.device.createComputePipeline({
      layout: 'auto',
      compute: { module: mod, entryPoint: 'extract' },
    });
    const u = this.uniformBuffer(
      new Uint32Array([
        nWindows, ws, width, height, which,
        prev?.cols ?? 0, prev?.step ?? 0, prev?.ws ?? 0,
      ]).buffer,
    );
    const zero = this.emptyStorage(16);
    const out = this.emptyStorage(nWindows * ws * ws * 4);
    const bind = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u } },
        { binding: 1, resource: { buffer: imgBuf } },
        { binding: 2, resource: { buffer: x0Buf } },
        { binding: 3, resource: { buffer: y0Buf } },
        { binding: 4, resource: { buffer: dispBufs ? dispBufs[0] : zero } },
        { binding: 5, resource: { buffer: dispBufs ? dispBufs[1] : zero } },
        { binding: 6, resource: { buffer: out } },
      ],
    });
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind);
    // 2D 网格：x 维覆盖窗口内 ws² 像素（每 workgroup 64 线程），y 维覆盖窗口
    pass.dispatchWorkgroups(Math.ceil((ws * ws) / 64), nWindows);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    return out;
  }

  private normalize(buf: GPUBuffer, nWindows: number, area: number): void {
    const mod = this.module(NORMALIZE_WGSL);
    const u = this.uniformBuffer(new Uint32Array([nWindows, area]).buffer);
    const statsBuf = this.emptyStorage(Math.max(16, nWindows * 8));

    // pass 0：每窗口一个 workgroup，树形归约求均值/标准差
    const pipeReduce = this.device.createComputePipeline({
      layout: 'auto',
      compute: { module: mod, entryPoint: 'reduceStats' },
    });
    const bindReduce = this.device.createBindGroup({
      layout: pipeReduce.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u } },
        { binding: 1, resource: { buffer: buf } },
        { binding: 2, resource: { buffer: statsBuf } },
      ],
    });
    // pass 1：2D 网格逐元素归一化（无 workgroup 内循环）
    const pipeApply = this.device.createComputePipeline({
      layout: 'auto',
      compute: { module: mod, entryPoint: 'applyNorm' },
    });
    const bindApply = this.device.createBindGroup({
      layout: pipeApply.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u } },
        { binding: 1, resource: { buffer: buf } },
        { binding: 2, resource: { buffer: statsBuf } },
      ],
    });
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeReduce);
    pass.setBindGroup(0, bindReduce);
    pass.dispatchWorkgroups(nWindows);
    pass.setPipeline(pipeApply);
    pass.setBindGroup(0, bindApply);
    pass.dispatchWorkgroups(Math.ceil(area / 64), nWindows);
    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  private correlate(reA: GPUBuffer, imA: GPUBuffer, reB: GPUBuffer, imB: GPUBuffer, count: number): [GPUBuffer, GPUBuffer] {
    const mod = this.module(MULTIPLY_WGSL);
    const pipeline = this.device.createComputePipeline({
      layout: 'auto',
      compute: { module: mod, entryPoint: 'multiply' },
    });
    const reR = this.emptyStorage(count * 4);
    const imR = this.emptyStorage(count * 4);
    const u = this.uniformBuffer(new Uint32Array([count]).buffer);
    const bind = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u } },
        { binding: 1, resource: { buffer: reA } },
        { binding: 2, resource: { buffer: imA } },
        { binding: 3, resource: { buffer: reB } },
        { binding: 4, resource: { buffer: imB } },
        { binding: 5, resource: { buffer: reR } },
        { binding: 6, resource: { buffer: imR } },
      ],
    });
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind);
    pass.dispatchWorkgroups(Math.ceil(count / 256));
    pass.end();
    this.device.queue.submit([enc.finish()]);
    return [reR, imR];
  }

  private async readBuffer(buf: GPUBuffer, floats: number): Promise<Float32Array> {
    const enc = this.device.createCommandEncoder();
    const out = this.device.createBuffer({
      size: buf.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    enc.copyBufferToBuffer(buf, 0, out, 0, buf.size);
    this.device.queue.submit([enc.finish()]);
    await out.mapAsync(GPUMapMode.READ);
    const data = new Float32Array(out.getMappedRange().slice(0, floats * 4));
    out.unmap();
    out.destroy();
    return data;
  }

  async runCorrelation(
    imgA: Uint16Array | Float32Array,
    imgB: Uint16Array | Float32Array,
    width: number,
    height: number,
    config: CorrelationConfig,
    storePlanes: boolean,
  ): Promise<{ field: VectorField; elapsedMs: number }> {
    const t0 = performance.now();
    const toF = (img: Uint16Array | Float32Array) =>
      img instanceof Float32Array ? img : Float32Array.from(img, (v) => v / 65535);
    const aBuf = this.storage(toF(imgA));
    const bBuf = this.storage(toF(imgB));

    let prev: { grid: ReturnType<typeof buildGrid>; dx: GPUBuffer; dy: GPUBuffer; dxCpu: Float32Array; dyCpu: Float32Array } | null = null;
    let field: VectorField | null = null;
    let planesOut: Float32Array[] | undefined;

    for (let pass = 0; pass < config.passes.length; pass++) {
      const { windowSize: ws, overlap } = config.passes[pass];
      const grid = buildGrid(width, height, ws, overlap);
      const n = grid.cols * grid.rows;
      const x0Buf = this.storage(grid.x0);
      const y0Buf = this.storage(grid.y0);

      const winA = this.extract(aBuf, x0Buf, y0Buf, null, 0, n, ws, width, height, null);
      let winB: GPUBuffer;
      if (config.deformation && prev) {
        winB = this.extract(
          bBuf, x0Buf, y0Buf, [prev.dx, prev.dy], 2, n, ws, width, height,
          { cols: prev.grid.cols, step: prev.grid.step, ws: prev.grid.ws },
        );
      } else {
        winB = this.extract(bBuf, x0Buf, y0Buf, null, 1, n, ws, width, height, null);
      }
      this.normalize(winA, n, ws * ws);
      this.normalize(winB, n, ws * ws);

      const total = n * ws * ws;
      const imA = this.emptyStorage(total * 4);
      const imB = this.emptyStorage(total * 4);
      this.fft2d(winA, imA, n, ws, 0);
      this.fft2d(winB, imB, n, ws, 0);
      const [reR, imR] = this.correlate(winA, imA, winB, imB, total);
      // 逆变换必须实部虚部一起传入，否则虚部被当 0，相关平面全错
      this.fft2d(reR, imR, n, ws, 1);

      // 峰检测
      const mod = this.module(PEAK_WGSL);
      const pipeline = this.device.createComputePipeline({
        layout: 'auto',
        compute: { module: mod, entryPoint: 'findPeak' },
      });
      const dxBuf = this.emptyStorage(n * 4);
      const dyBuf = this.emptyStorage(n * 4);
      const prBuf = this.emptyStorage(n * 4);
      const snrBuf = this.emptyStorage(n * 4);
      const u = this.uniformBuffer(new Uint32Array([n, ws]).buffer);
      const bind = this.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: u } },
          { binding: 1, resource: { buffer: reR } },
          { binding: 2, resource: { buffer: dxBuf } },
          { binding: 3, resource: { buffer: dyBuf } },
          { binding: 4, resource: { buffer: prBuf } },
          { binding: 5, resource: { buffer: snrBuf } },
        ],
      });
      const enc = this.device.createCommandEncoder();
      const cp = enc.beginComputePass();
      cp.setPipeline(pipeline);
      cp.setBindGroup(0, bind);
      cp.dispatchWorkgroups(n);
      cp.end();
      this.device.queue.submit([enc.finish()]);

      let dxCpu = await this.readBuffer(dxBuf, n);
      let dyCpu = await this.readBuffer(dyBuf, n);
      const peakRatio = await this.readBuffer(prBuf, n);
      const snr = await this.readBuffer(snrBuf, n);

      if (config.deformation && prev) {
        // 残差叠加（CPU 端采样上一轮场，量小）
        const sample = (f: Float32Array, px: number, py: number) => {
          const g = prev!.grid;
          const fx = (px - g.cx[0]) / g.step;
          const fy = (py - g.cy[0]) / g.step;
          const c0 = Math.max(0, Math.floor(fx));
          const r0 = Math.max(0, Math.floor(fy));
          const c1 = Math.min(g.cols - 1, c0 + 1);
          const r1 = Math.min(g.rows - 1, r0 + 1);
          const tx = fx - c0;
          const ty = fy - r0;
          return (
            f[r0 * g.cols + c0] * (1 - tx) * (1 - ty) +
            f[r0 * g.cols + c1] * tx * (1 - ty) +
            f[r1 * g.cols + c0] * (1 - tx) * ty +
            f[r1 * g.cols + c1] * tx * ty
          );
        };
        for (let k = 0; k < n; k++) {
          dxCpu[k] += sample(prev.dxCpu, grid.cx[k], grid.cy[k]);
          dyCpu[k] += sample(prev.dyCpu, grid.cx[k], grid.cy[k]);
        }
      }

      if (storePlanes) {
        const flat = await this.readBuffer(reR, total);
        planesOut = new Array(n);
        for (let k = 0; k < n; k++) planesOut[k] = flat.slice(k * ws * ws, (k + 1) * ws * ws);
      }

      const meta: VectorGridMeta = {
        cols: grid.cols, rows: grid.rows, windowSize: ws, overlap, step: grid.step, width, height,
      };
      field = {
        meta,
        x: Float32Array.from(grid.cx),
        y: Float32Array.from(grid.cy),
        dx: dxCpu,
        dy: dyCpu,
        peakRatio,
        snr,
        planes: planesOut,
        flag: new Uint8Array(n),
      };
      prev = { grid, dx: this.storage(dxCpu), dy: this.storage(dyCpu), dxCpu, dyCpu };
    }
    await this.device.queue.onSubmittedWorkDone();
    return { field: field!, elapsedMs: performance.now() - t0 };
  }

  /** GPU 粒子斑叠加（可选加速；失败时调用方用 CPU 合成） */
  async splatParticles(
    width: number,
    height: number,
    particles: { x: number; y: number; peak: number }[],
    diameter: number,
  ): Promise<Float32Array> {
    const mod = this.module(SPLAT_WGSL);
    const pipeline = this.device.createComputePipeline({
      layout: 'auto',
      compute: { module: mod, entryPoint: 'splat' },
    });
    const radius = Math.max(1, Math.ceil(diameter * 1.25));
    const sigma = diameter / (2 * Math.SQRT2);
    const pArray = new Float32Array(particles.length * 3);
    particles.forEach((p, i) => {
      pArray[i * 3] = p.x;
      pArray[i * 3 + 1] = p.y;
      pArray[i * 3 + 2] = p.peak;
    });
    const pBuf = this.storage(pArray);
    const imgBuf = this.emptyStorage(width * height * 4);
    const u = this.uniformBuffer(
      new Float32Array([particles.length, width, height, radius, 1 / (2 * sigma * sigma)]).buffer,
    );
    const bind = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: u } },
        { binding: 1, resource: { buffer: pBuf } },
        { binding: 2, resource: { buffer: imgBuf } },
      ],
    });
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind);
    pass.dispatchWorkgroups(Math.ceil((2 * radius + 1) ** 2 / 64), particles.length);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    return this.readBuffer(imgBuf, width * height);
  }
}
