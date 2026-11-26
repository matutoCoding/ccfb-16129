// 全局领域类型定义

export type Vec2 = { x: number; y: number };
export type Vec3 = { x: number; y: number; z: number };

export type FacilityType = 'water-channel' | 'wind-tunnel';

export interface Experiment {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  facility: {
    type: FacilityType;
    /** 试验段尺寸 (m)：宽(流向x) × 高(y) × 展向(z) */
    length: number;
    height: number;
    depth: number;
    velocityRange: { min: number; max: number }; // m/s
  };
  particles: {
    material: string; // 示踪粒子种类
    density: number; // kg/m^3
    diameter: number; // 粒径 (m)
  };
  laser: {
    model: string;
    energyPerPulse: number; // mJ
    wavelength: number; // nm
  };
  camera: {
    model: string;
    pixelSize: number; // 像元尺寸 (m)
    resolution: { w: number; h: number };
    /** 放大倍数 m = 像/物 */
    magnification: number;
    fNumber: number;
    focalLength: number; // mm
  };
  /** 跨帧时间 (s) */
  dt: number;
  notes?: string;
}

export type FlowType = 'uniform' | 'rankine' | 'shear' | 'cylinder';

export interface FlowParams {
  type: FlowType;
  /** 均匀流速度 (px/s 图像单位，合成时由物理量换算) */
  u0: number;
  /** 涡/剪切/圆柱中心，图像像素坐标 */
  center: Vec2;
  /** 兰金涡核半径 (px) */
  coreRadius: number;
  /** 兰金涡最大周向速度 (px/s) */
  vortexStrength: number;
  /** 剪切层：速度梯度 du/dy (1/s) */
  shearRate: number;
  /** 圆柱半径 (px) */
  cylinderRadius: number;
  /** 圆柱绕流环量参数（势流叠加环量），0 = 无环量 */
  circulation: number;
}

export interface LightSheetParams {
  /** 片光厚度 (m)，1/e^2 全宽 */
  thickness: number;
  /** 片光中心在物体空间 z 位置 (m) */
  zCenter: number;
  /** 高斯光强沿 z 的分布，厚度即 1/e^2 全宽 */
  peakIntensity: number;
  /** 片光在三维视景中的倾斜角 (deg)，绕 y 轴 */
  yaw: number;
}

export interface SyntheticConfig {
  width: number;
  height: number;
  dt: number; // s
  /** 粒子数密度 (个/窗口，标准 32px 窗口)，用于换算总粒子数 */
  particlesPerWindow: number;
  /** 粒子图像平均直径 (px)，衍射极限高斯斑 1/e^2 直径 */
  particleImageDiameter: number;
  /** 片光厚度对应像素（由物理厚度×放大倍数/像元换算） */
  sheetThicknessPx: number;
  /** 粒子 z 向分布半厚度 (px)，通常 >= 片光半厚 */
  domainHalfDepthPx: number;
  /** 最大亮度 (0-65535，按 16bit 生成再降位深展示) */
  peakGray: number;
  /** 背景本底灰度 */
  background: number;
  /** 高斯噪声标准差 (gray level) */
  noiseStd: number;
  /** 坏像素比例 (0-1) */
  deadPixelFraction: number;
  /** 坏像素固定值 */
  deadPixelValue: number;
  /** 随机种子（可复现） */
  seed: number;
  bitDepth: 8 | 16;
}

export interface Particle3D {
  x: number;
  y: number;
  z: number;
  /** 粒子固有亮度因子（尺寸/散射差异） */
  brightness: number;
}

export interface ImagePair {
  id: string;
  experimentId: string;
  kind: 'synthetic' | 'imported';
  name: string;
  width: number;
  height: number;
  bitDepth: 8 | 16;
  /** 帧 A / B 的图像数据（IDB 中存 Blob） */
  frameA?: Blob;
  frameB?: Blob;
  /** 合成时的参数快照与真值流场（合成图有） */
  syntheticConfig?: SyntheticConfig;
  flowParams?: FlowParams;
  lightSheet?: LightSheetParams;
  /** 真值速度场（px/s），网格与处理结果对齐时另存采样 */
  groundTruth?: VectorField;
  createdAt: number;
}

export interface CorrelationPass {
  windowSize: number;
  overlap: number; // 0-0.75
}

export interface CorrelationConfig {
  passes: CorrelationPass[];
  /** 亚像素拟合方法 */
  subpixel: 'gaussian3';
  /** 是否启用窗口变形 */
  deformation: boolean;
  /** 相关平面是否保留（用于弹窗 3D 展示，占内存） */
  storeCorrelationPlanes: boolean;
}

export interface VectorGridMeta {
  cols: number;
  rows: number;
  windowSize: number;
  overlap: number;
  /** 网格步长 (px) */
  step: number;
  width: number;
  height: number;
}

export interface VectorField {
  meta: VectorGridMeta;
  /** 窗口左上角坐标 x（px），长度 cols*rows */
  x: Float32Array;
  y: Float32Array;
  /** 位移 (px)，A->B */
  dx: Float32Array;
  dy: Float32Array;
  /** 峰值比：主峰 / 次峰 */
  peakRatio: Float32Array;
  /** 信噪比：主峰 / 相关平面背景均方根 */
  snr: Float32Array;
  /** 相关平面（可选，storeCorrelationPlanes 时存在，每个 ws*ws） */
  planes?: Float32Array[];
  /** 标记：0 有效，1 后处理判废，2 插值补全 */
  flag: Uint8Array;
  /** 合成图真值误差（如可用），位移 RMSE 单点贡献 */
  rmsePerVector?: Float32Array;
}

export interface ProcessingResult {
  id: string;
  imagePairId: string;
  config: CorrelationConfig;
  field: VectorField;
  /** 后处理后的场（同网格，flag 更新） */
  post: PostProcessState;
  stats: ResultStats;
  elapsedMs: number;
  backend: 'webgpu' | 'cpu';
  createdAt: number;
}

export interface PostProcessState {
  /** 归一化中值检测阈值 epsilon */
  epsilon: number;
  /** 检测阈值系数 */
  threshold: number;
  /** 被剔除并插值的索引列表 */
  replaced: number[];
}

export interface ResultStats {
  totalVectors: number;
  validVectors: number;
  outlierFraction: number;
  /** 与真值对比（合成图） */
  rmsePx?: number;
  meanDisplacement: number;
  maxDisplacement: number;
  meanPeakRatio: number;
  meanSnr: number;
  /** 峰锁定指标：小数位移分布的离散度（0=完全锁定整数） */
  peakLockingIndex: number;
}

export interface ProcessingJob {
  id: string;
  experimentId: string;
  imagePairIds: string[];
  config: CorrelationConfig;
  status: 'queued' | 'running' | 'paused' | 'done' | 'error';
  /** 已完成的 pair 数（断点续跑依据） */
  completedPairs: string[];
  resultIds: string[];
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Settings {
  backend: 'auto' | 'webgpu' | 'cpu';
  defaultDt: number;
  defaultWindowSizes: number[];
  defaultOverlap: number;
  maxDisplacementRatio: number; // 默认 0.25
  /** IndexedDB 估算用量缓存 */
  storageQuotaBytes?: number;
}
