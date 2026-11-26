# Web-PIV Studio

面向水槽 / 小风洞二维 PIV 实验的网页版规划、合成、处理与数据管理系统。技术栈为 TypeScript + React + Vite + IndexedDB，互相关 FFT 优先使用手写 WGSL Compute Shader / WebGPU，WebGPU 不可用或初始化失败时自动回退到 TypeScript Radix-2 FFT。

## 启动

```powershell
npm install
npm run dev
```

打开终端输出的 `http://127.0.0.1:5173/`。建议使用最新版 Chrome / Edge，并确认浏览器开启硬件加速和 WebGPU。

生产构建：

```powershell
npm run build
npm run preview
```

精度验收测试：

```powershell
npm test
```

仅运行 1024² 快速验收：

```powershell
npm run bench
```

## 已实现页面

1. **实验档案**：水槽/风洞尺寸、流速范围、介质、示踪粒子材料/粒径、激光能量、相机像元尺寸和物方比例；每个实验下挂多组合成或 TIFF 图像对。
2. **流场与片光**：均匀流、Rankine 涡、剪切层、圆柱势流/粒子 RK4 轨迹；片光法向位置、FWHM 厚度、高斯光强和面外速度可调；Canvas 2D 投影的三维视图可旋转查看片光切过流场。
3. **合成图像**：三维粒子、高斯片光亮度、衍射极限高斯斑、光子/读出噪声、本底、热/死像素、激光不均和粒子穿出片光损失；生成 16-bit Uint16 A/B 帧。
4. **互相关处理**：
   - 64 px 大窗口到 32 px 小窗口的多轮迭代；
   - 重叠率 0–75%；
   - 后几级按上一轮位移场做对称窗口变形；
   - WebGPU WGSL 批量二维 FFT、`conj(A)*B` 和逆 FFT；
   - 自动 CPU FFT 回退。
5. **相关峰诊断**：三点对数高斯亚像素拟合；保存 PPR（主峰/第二峰）和 SNR（峰/RMS）；位移分量直方图和整数峰锁定指数。点击矢量窗口可弹出该窗口相关平面的可旋转三维线框面。
6. **矢量后处理**：归一化中值检测、反距离邻域插值、原始/替换矢量分色、平滑、涡量、散度、速度模、流线和速度剖面。
7. **叠图交互**：矢量叠在 A/B 原始图上，箭头长度和颜色按速度映射，可切换质量/后处理配色，点击窗口检查相关平面。
8. **参数规划**：按 `Δx = U Δt M` 计算最大位移占窗口比例；超过 1/4 红色提示；推荐 Δt、32/64 px 窗口和 ppp；支持一键采用推荐参数合成并处理。
9. **TIFF 批处理与断点**：支持常见无压缩 / PackBits / LZW 的 8/16/32-bit 灰度 TIFF；按 `A/B`、`_A/_B` 文件名自动配对。任务入 IndexedDB 队列，逐对处理并落盘；刷新或重开后，上次处于 running 的任务恢复为 queued。多对结果可用 Welford 累积平均流场和脉动 RMS。
10. **导出与报告**：Tecplot ASCII `.tec`、MATLAB `readmatrix` 文本 `.dat` 与 `.m` 绘图脚本、普通 ASCII 矢量表，以及含处理参数、规划结果和精度指标的文本报告。

## IndexedDB 设计

数据库：`web-piv-studio`，版本 2。

- `experiments`：实验档案。
- `pairs`：图像对元数据和真值参数；列表读取时不携带大数组。
- `images`：独立保存 A/B `Uint16Array`，选中或队列处理时按需读取，避免几百对 TIFF 列表一次性占用内存。
- `fields`：每个图像对最近一次矢量场。
- `jobs`：后台队列、进度、状态和错误，用于刷新/重开恢复。
- `settings`：主题、默认引擎和导出精度。

## 精度验收

核心目标不是“看起来像矢量”，而是合成真值可追溯。`src/lib/flow.ts` 为均匀流、Rankine 涡和剪切层提供有限跨帧时间的精确/Lagrangian 位移；圆柱使用细分 RK4。`src/lib/accuracy.ts` 将处理结果与像素位移真值逐点比较。

本机 Node/Vitest 实测：

- 1024² Rankine 涡 + 64→32 px / 50% 重叠 / 变形：
  - 有效矢量 RMSE ≈ **0.041 px**
  - 坏矢量率（误差 > 1 px）= **0%**
- 512² 均匀流：
  - RMSE ≈ **0.030 px**
- 2048² 均匀流叠加 Rankine 涡，127×127 矢量网格、15129 个边缘内可比较点：
  - RMSE ≈ **0.030 px**
  - 坏矢量率 = **0%**

运行：

```text
npx vitest run src/lib/full-acceptance.test.ts
```

> 注：Vitest 的 CPU 全网格计时不等同浏览器 WebGPU 性能验收；上面的 RMSE/坏矢量率是算法精度结果。

## 性能状态和 2 秒目标

处理页会显示真实引擎（`webgpu-fft` 或 `cpu-fft`）和 `performance.now()` 端到端耗时。WebGPU 路径已经在 Chrome 中通过合成高斯斑和完整合成图验证，且与 CPU 路径得到相同量级的 RMSE。

当前 WebGPU 实现把窗口归一化/变形和峰质量统计保留在 TypeScript 侧，FFT/复数乘/逆 FFT 在 GPU 上执行；在无独立 GPU / 使用软件 WebGPU 后端的虚拟机中，2048²、127×127 网格的计时会明显高于 2 秒。在带独显的工作站 Chrome/Edge 上，若仍需进一步压到 2 秒内，优先优化项是：

1. 用 WGSL kernel 做窗口抽取、均值/方差归一化和变形重采样，只上传整图一次；
2. 用 GPU reduction 直接输出亚像素邻域、PPR/SNR，避免回读完整相关平面；
3. 将同一 batch 的二维 FFT 合并为每窗口一个 workgroup；
4. 对稳定的 50% 重叠网格使用固定常量和纹理/swizzle 合并行列 FFT。

系统保留了 CPU FFT 回退，因此无 WebGPU 的环境仍可完整运行，只是 2048² 全网格会更慢。

## 目录

```text
src/
  components/        Canvas 叠图、三维相关面、直方图、队列等 UI
  lib/
    accuracy.ts      与解析真值比较 RMSE/坏矢量率
    db.ts            IndexedDB v2
    export.ts        Tecplot / MATLAB / ASCII / 报告
    flow.ts          解析流场和精确位移
    fft.ts           CPU Radix-2 FFT
    gpu/pivGpu.ts    WGSL WebGPU 批量 FFT PIV
    peak.ts          高斯亚像素峰和 PPR/SNR
    piv.ts           多轮/变形 CPU PIV
    planning.ts      Δt、浓度、窗口规划
    postprocess.ts   归一化中值、插值、涡量、流线、剖面
    stats.ts         平均流场和脉动 RMS
    synthesis.ts     三维粒子和 16-bit 合成
    tiff.ts          TIFF 解码和 A/B 配对
  pages/             七个主页面
scripts/             可选 CDP 浏览器冒烟/基准脚本
```

## 浏览器自动化脚本（可选）

仓库附带了无额外依赖的 Chrome DevTools Protocol 脚本，便于在已开启远程调试端口的 Chrome 中做页面巡检：

```powershell
# Chrome 启动时附加 --remote-debugging-port=9222
node scripts/cdp-pages.mjs
```

这些脚本不是应用运行依赖。
