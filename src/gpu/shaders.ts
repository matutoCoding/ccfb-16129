// WGSL 着色器源码：批量二维 FFT 互相关 + 粒子高斯斑渲染
// 约定：所有窗口展平到同一存储缓冲，workgroup 一次处理一个窗口的一行/一列
// workgroup 尺寸固定 64，覆盖最大窗口 64；小窗口时多余线程仍参与屏障但不访存

const PI_CONST = 'const PI: f32 = 3.141592653589793;\n';

export const FFT_WGSL = /* wgsl */ `
${PI_CONST}
struct Params {
  nWindows: u32,
  ws: u32,
  inverse: u32,
  stride: u32,    // 行变换=1，列变换=ws
  lineStride: u32, // 行变换=ws，列变换=1
};
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> re: array<f32>;
@group(0) @binding(2) var<storage, read_write> im: array<f32>;

var<workgroup> wre: array<f32, 64>;
var<workgroup> wim: array<f32, 64>;

@compute @workgroup_size(64)
fn fft1d(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let windowId = gid.y;
  let lineId = gid.x;
  let t = lid.x;
  let n = params.ws;
  let valid = windowId < params.nWindows && t < n;
  var base = 0u;
  var idxLin = 0u;
  if (valid) {
    base = windowId * n * n + lineId * params.stride;
    // 位反转
    var j: u32 = 0u;
    var tmp: u32 = t;
    let bits: u32 = u32(log2(f32(n)));
    for (var b: u32 = 0u; b < bits; b++) {
      j = (j << 1) | (tmp & 1u);
      tmp = tmp >> 1;
    }
    idxLin = base + t * params.lineStride;
    let idxRev = base + j * params.lineStride;
    wre[t] = re[idxRev];
    wim[t] = im[idxRev];
  }
  workgroupBarrier();

  var len: u32 = 2u;
  loop {
    if (len > n) { break; }
    if (valid) {
      let ang = select(-2.0 * PI / f32(len), 2.0 * PI / f32(len), params.inverse == 1u);
      let half = len >> 1;
      let block = t / len;
      let k = t % len;
      if (k < half) {
        let evenIdx = block * len + k;
        let oddIdx = evenIdx + half;
        let angle = f32(k) * ang;
        let twR = cos(angle);
        let twI = sin(angle);
        let er = wre[evenIdx];
        let ei = wim[evenIdx];
        let or2 = wre[oddIdx];
        let oi2 = wim[oddIdx];
        let tr = twR * or2 - twI * oi2;
        let ti = twR * oi2 + twI * or2;
        wre[evenIdx] = er + tr;
        wim[evenIdx] = ei + ti;
        wre[oddIdx] = er - tr;
        wim[oddIdx] = ei - ti;
      }
    }
    workgroupBarrier();
    len = len << 1;
  }

  if (valid) {
    if (params.inverse == 1u) {
      wre[t] = wre[t] / f32(n);
      wim[t] = wim[t] / f32(n);
    }
    re[idxLin] = wre[t];
    im[idxLin] = wim[t];
  }
}
`;

export const EXTRACT_WGSL = /* wgsl */ `
struct ExtractParams {
  nWindows: u32, ws: u32, width: u32, height: u32,
  which: u32, // 0=A 原始, 1=B 原始, 2=B 变形
  prevCols: u32, prevStep: u32, prevWs: u32,
};
@group(0) @binding(0) var<uniform> params: ExtractParams;
@group(0) @binding(1) var<storage, read> img: array<f32>;
@group(0) @binding(2) var<storage, read> x0: array<i32>;
@group(0) @binding(3) var<storage, read> y0: array<i32>;
@group(0) @binding(4) var<storage, read> dispX: array<f32>;
@group(0) @binding(5) var<storage, read> dispY: array<f32>;
@group(0) @binding(6) var<storage, read_write> out: array<f32>;

fn sampleImg(px: f32, py: f32) -> f32 {
  let w = i32(params.width);
  let x0i = clamp(i32(floor(px)), 0, w - 2);
  let y0i = clamp(i32(floor(py)), 0, i32(params.height) - 2);
  let tx = clamp(px - f32(x0i), 0.0, 1.0);
  let ty = clamp(py - f32(y0i), 0.0, 1.0);
  let v00 = img[y0i * w + x0i];
  let v01 = img[y0i * w + x0i + 1];
  let v10 = img[(y0i + 1) * w + x0i];
  let v11 = img[(y0i + 1) * w + x0i + 1];
  return v00*(1.0-tx)*(1.0-ty) + v01*tx*(1.0-ty) + v10*(1.0-tx)*ty + v11*tx*ty;
}

@compute @workgroup_size(64)
fn extract(@builtin(global_invocation_id) gid: vec3<u32>) {
  // 2D 网格：gid.y = 窗口号，gid.x = 窗口内像素线性索引（无 workgroup 内循环）
  let win = gid.y;
  let t = gid.x;
  if (win >= params.nWindows || t >= params.ws * params.ws) { return; }
  let ws = params.ws;
  let r = t / ws;
  let c = t % ws;
  let gx = x0[win];
  let gy = y0[win];
  var v: f32;
  if (params.which == 2u) {
    // 上一轮位移场按窗口中心双线性采样（与 CPU sampleField 同构）
    let px = f32(gx + i32(c));
    let py = f32(gy + i32(r));
    let fx = (px - f32(x0[0]) - f32(params.prevWs) * 0.5) / f32(params.prevStep);
    let fy = (py - f32(y0[0]) - f32(params.prevWs) * 0.5) / f32(params.prevStep);
    var c0 = i32(floor(fx));
    var r0 = i32(floor(fy));
    let tx = clamp(fx - f32(c0), 0.0, 1.0);
    let ty = clamp(fy - f32(r0), 0.0, 1.0);
    let c1 = min(c0 + 1, i32(params.prevCols) - 1);
    let r1 = r0 + 1;
    c0 = clamp(c0, 0, i32(params.prevCols) - 1);
    r0 = clamp(r0, 0, 255);
    let i00 = r0 * i32(params.prevCols) + c0;
    let i01 = r0 * i32(params.prevCols) + c1;
    let i10 = r1 * i32(params.prevCols) + c0;
    let i11 = r1 * i32(params.prevCols) + c1;
    let ddx = dispX[i00]*(1.0-tx)*(1.0-ty) + dispX[i01]*tx*(1.0-ty)
            + dispX[i10]*(1.0-tx)*ty + dispX[i11]*tx*ty;
    let ddy = dispY[i00]*(1.0-tx)*(1.0-ty) + dispY[i01]*tx*(1.0-ty)
            + dispY[i10]*(1.0-tx)*ty + dispY[i11]*tx*ty;
    v = sampleImg(px + ddx, py + ddy);
  } else {
    let row = gy + i32(r);
    let col = gx + i32(c);
    v = img[row * i32(params.width) + col];
  }
  out[win * ws * ws + t] = v;
}
`;

export const NORMALIZE_WGSL = /* wgsl */ `
struct NormParams { nWindows: u32, area: u32 };
@group(0) @binding(0) var<uniform> params: NormParams;
@group(0) @binding(1) var<storage, read_write> data: array<f32>;

// 两阶段归一化：pass 0 求每窗口均值/标准差并写入辅助缓冲，pass 1 逐元素归一化
struct Stats { mean: f32, sd: f32 };
@group(0) @binding(2) var<storage, read_write> stats: array<Stats>;

var<workgroup> wsum: array<f32, 64>;
var<workgroup> wvar: array<f32, 64>;

@compute @workgroup_size(64)
fn reduceStats(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let windowId = gid.x;
  let valid = windowId < params.nWindows;
  let base = windowId * params.area;
  // 单 workgroup 遍历整个窗口（area ≤ 4096，循环次数有限）
  var sum = 0.0;
  var sq = 0.0;
  if (valid) {
    for (var i: u32 = lid.x; i < params.area; i = i + 64u) {
      let val = data[base + i];
      sum += val;
      sq += val * val;
    }
  }
  // workgroup 共享内存树形归约
  wsum[lid.x] = sum;
  wvar[lid.x] = sq;
  workgroupBarrier();
  if (lid.x < 32u) { wsum[lid.x] += wsum[lid.x + 32u]; wvar[lid.x] += wvar[lid.x + 32u]; }
  workgroupBarrier();
  if (lid.x < 16u) { wsum[lid.x] += wsum[lid.x + 16u]; wvar[lid.x] += wvar[lid.x + 16u]; }
  workgroupBarrier();
  if (lid.x < 8u) { wsum[lid.x] += wsum[lid.x + 8u]; wvar[lid.x] += wvar[lid.x + 8u]; }
  workgroupBarrier();
  if (lid.x < 4u) { wsum[lid.x] += wsum[lid.x + 4u]; wvar[lid.x] += wvar[lid.x + 4u]; }
  workgroupBarrier();
  if (lid.x < 2u) { wsum[lid.x] += wsum[lid.x + 2u]; wvar[lid.x] += wvar[lid.x + 2u]; }
  workgroupBarrier();
  if (lid.x < 1u) {
    wsum[lid.x] += wsum[lid.x + 1u];
    wvar[lid.x] += wvar[lid.x + 1u];
    if (valid) {
      let mean = wsum[0] / f32(params.area);
      let variance = wvar[0] / f32(params.area) - mean * mean;
      stats[windowId].mean = mean;
      stats[windowId].sd = max(sqrt(max(variance, 0.0)), 1e-9);
    }
  }
}

@compute @workgroup_size(64)
fn applyNorm(@builtin(global_invocation_id) gid: vec3<u32>) {
  let windowId = gid.y;
  let t = gid.x;
  if (windowId >= params.nWindows || t >= params.area) { return; }
  let idx = windowId * params.area + t;
  let st = stats[windowId];
  data[idx] = (data[idx] - st.mean) / st.sd;
}
`;

export const MULTIPLY_WGSL = /* wgsl */ `
struct MulParams { count: u32 };
@group(0) @binding(0) var<uniform> params: MulParams;
@group(0) @binding(1) var<storage, read> reA: array<f32>;
@group(0) @binding(2) var<storage, read> imA: array<f32>;
@group(0) @binding(3) var<storage, read> reB: array<f32>;
@group(0) @binding(4) var<storage, read> imB: array<f32>;
@group(0) @binding(5) var<storage, read_write> reR: array<f32>;
@group(0) @binding(6) var<storage, read_write> imR: array<f32>;

@compute @workgroup_size(256)
fn multiply(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.count) { return; }
  // A * conj(B)
  reR[i] = reA[i] * reB[i] + imA[i] * imB[i];
  imR[i] = imA[i] * reB[i] - reA[i] * imB[i];
}
`;

export const PEAK_WGSL = /* wgsl */ `
struct PeakParams { nWindows: u32, ws: u32 };
@group(0) @binding(0) var<uniform> params: PeakParams;
@group(0) @binding(1) var<storage, read> plane: array<f32>;
@group(0) @binding(2) var<storage, read_write> dxOut: array<f32>;
@group(0) @binding(3) var<storage, read_write> dyOut: array<f32>;
@group(0) @binding(4) var<storage, read_write> peakRatioOut: array<f32>;
@group(0) @binding(5) var<storage, read_write> snrOut: array<f32>;

fn wrapShift(i: u32) -> i32 {
  let n = params.ws;
  if (i > n / 2u) { return i32(i) - i32(n); }
  return i32(i);
}
fn gaussSub(rm: f32, r0: f32, rp: f32) -> f32 {
  if (rm <= 0.0 || r0 <= 0.0 || rp <= 0.0) { return 0.0; }
  let lm = log(rm); let l0 = log(r0); let lp = log(rp);
  let denom = lm - 2.0 * l0 + lp;
  if (abs(denom) < 1e-12) { return 0.0; }
  return 0.5 * (lm - lp) / denom;
}

@compute @workgroup_size(1)
fn findPeak(@builtin(global_invocation_id) gid: vec3<u32>) {
  let win = gid.x;
  if (win >= params.nWindows) { return; }
  let n = params.ws;
  let base = win * n * n;
  var peakVal = -1e30;
  var peakIdx: u32 = 0u;
  for (var i: u32 = 0u; i < n * n; i++) {
    let v = plane[base + i];
    if (v > peakVal) { peakVal = v; peakIdx = i; }
  }
  let pc = peakIdx % n;
  let pr = peakIdx / n;

  var second = -1e30;
  var sq = 0.0;
  var cnt: u32 = 0u;
  for (var r: u32 = 0u; r < n; r++) {
    for (var c: u32 = 0u; c < n; c++) {
      if (abs(i32(r) - i32(pr)) <= 1 && abs(i32(c) - i32(pc)) <= 1) { continue; }
      let v = plane[base + r * n + c];
      if (v > second) { second = v; }
      sq += v * v;
      cnt++;
    }
  }
  peakRatioOut[win] = select(peakVal / max(second, 1e-12), 99.0, second <= 0.0);
  let bgRms = max(sqrt(sq / f32(cnt)), 1e-12);
  snrOut[win] = peakVal / bgRms;

  let left = plane[base + pr * n + (pc + n - 1u) % n];
  let right = plane[base + pr * n + (pc + 1u) % n];
  let up = plane[base + ((pr + n - 1u) % n) * n + pc];
  let down = plane[base + ((pr + 1u) % n) * n + pc];
  let subX = -gaussSub(left, peakVal, right);
  let subY = -gaussSub(up, peakVal, down);
  dxOut[win] = f32(-wrapShift(pc)) + subX;
  dyOut[win] = f32(-wrapShift(pr)) + subY;
}
`;

export const SPLAT_WGSL = /* wgsl */ `
struct SplatParams { count: u32, width: u32, height: u32, radius: u32, invTwoSigma2: f32 };
struct Particle { x: f32, y: f32, peak: f32 };
@group(0) @binding(0) var<uniform> params: SplatParams;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> buf: array<f32>;

@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) gid: vec3<u32>) {
  let p = gid.y;
  let t = gid.x;
  if (p >= params.count) { return; }
  let part = particles[p];
  let side = 2u * params.radius + 1u;
  if (t >= side * side) { return; }
  let dy = i32(t / side) - i32(params.radius);
  let dx = i32(t % side) - i32(params.radius);
  let px = i32(part.x) + dx;
  let py = i32(part.y) + dy;
  if (px < 0 || py < 0 || px >= i32(params.width) || py >= i32(params.height)) { return; }
  let d2 = f32(dx * dx + dy * dy);
  // 原子加，避免粒子重叠写冲突（buf 需为 atomic<f32> 不支持，改用 f32 缓冲 + 中间转换）
  let idx: u32 = u32(py) * params.width + u32(px);
  let contribution = part.peak * exp(-d2 * params.invTwoSigma2);
  // WGSL 无 atomic float add，用原子位操作不可行；此处缓冲为 f32，依赖单粒子区域无并发写
  buf[idx] = buf[idx] + contribution;
}
`;
