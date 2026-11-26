import type { Experiment, ImagePair, VectorField } from '../types';

export function downloadText(filename: string, text: string, type = 'text/plain'): void {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function vectorToAscii(field: VectorField, precision = 5): string {
  const p = precision;
  const head = [
    '# Web-PIV Studio vector export',
    `# width_px=${field.width} height_px=${field.height} cols=${field.cols} rows=${field.rows}`,
    '# x_px y_px dx_px dy_px u_mm_s v_mm_s valid replaced ppr snr',
  ].join('\n');
  const lines = field.vectors.map((v) => [
    v.x.toFixed(2), v.y.toFixed(2),
    v.dx.toFixed(p), v.dy.toFixed(p),
    v.u.toFixed(p), v.v.toFixed(p),
    v.valid ? 1 : 0, v.replaced ? 1 : 0,
    v.ppr.toFixed(3), v.snr.toFixed(3),
  ].join('\t'));
  return `${head}\n${lines.join('\n')}\n`;
}

/** Tecplot ASCII with ZONE structured I/J ordering. */
export function toTecplot(field: VectorField): string {
  const out: string[] = [];
  out.push('TITLE = "Web-PIV vector field"');
  out.push('VARIABLES = "X(px)" "Y(px)" "U(mm/s)" "V(mm/s)" "DX(px)" "DY(px)" "Valid" "Replaced" "PPR" "SNR"');
  out.push(`ZONE I=${field.cols}, J=${field.rows}, DATAPACKING=POINT`);
  // Tecplot J order can be bottom-to-top; image y is top-to-bottom, so write reversed rows.
  for (let j = field.rows - 1; j >= 0; j--) {
    for (let i = 0; i < field.cols; i++) {
      const v = field.vectors[j * field.cols + i];
      out.push([
        v.x.toFixed(3), v.y.toFixed(3), v.u.toFixed(5), v.v.toFixed(5),
        v.dx.toFixed(5), v.dy.toFixed(5), Number(v.valid), Number(!!v.replaced),
        v.ppr.toFixed(3), v.snr.toFixed(3),
      ].join(' '));
    }
  }
  return out.join('\n') + '\n';
}

/** MATLAB-readable plain matrix plus a tiny loader script. */
export function toMatlabText(field: VectorField): { data: string; loader: string } {
  const data = vectorToAscii(field, 8);
  const loader = [
    '% Read Web-PIV Studio ASCII vectors',
    "raw = readmatrix('vectors_matlab.dat', 'CommentStyle', '#');",
    'PIV.x = raw(:,1); PIV.y = raw(:,2);',
    'PIV.dx = raw(:,3); PIV.dy = raw(:,4);',
    'PIV.u = raw(:,5); PIV.v = raw(:,6);',
    'PIV.valid = logical(raw(:,7)); PIV.replaced = logical(raw(:,8));',
    `PIV.cols = ${field.cols}; PIV.rows = ${field.rows};`,
    'X = reshape(PIV.x, [PIV.cols PIV.rows]).\';',
    'Y = reshape(PIV.y, [PIV.cols PIV.rows]).\';',
    'U = reshape(PIV.u, [PIV.cols PIV.rows]).\';',
    'V = reshape(PIV.v, [PIV.cols PIV.rows]).\';',
    'quiver(X, Y, U, V); set(gca, "YDir", "reverse"); axis image;',
  ].join('\n');
  return { data, loader };
}

export function processingReport(experiment: Experiment | undefined, pair: ImagePair | undefined, field: VectorField): string {
  const m = field.metrics;
  return [
    'Web-PIV Studio 处理参数报告',
    '================================',
    `生成时间: ${new Date(field.processedAt).toLocaleString()}`,
    `实验档案: ${experiment?.name ?? '未关联'}`,
    `图像对: ${pair?.name ?? field.pairId} (${field.width}×${field.height}, ${pair?.source ?? 'unknown'})`,
    `计算引擎: ${field.engine}`,
    `处理耗时: ${field.elapsedMs.toFixed(1)} ms`,
    `网格: ${field.cols}×${field.rows}, 步长 ${field.stepX}×${field.stepY} px`,
    '',
    '判读参数',
    '--------',
    ...field.config.passes.map((p, i) => `第${i + 1}轮: window=${p.windowSize}px, overlap=${(p.overlap * 100).toFixed(0)}%, deform=${p.deform}`),
    `最大搜索位移: ±${field.config.maxShiftPx} px`,
    `FFT padding: ${field.config.fftPad}×`,
    '',
    '规划结果',
    '--------',
    `95分位位移: ${field.planning.maxDisplacementPx.toFixed(3)} px`,
    `位移/窗口: ${field.planning.displacementRatio.toFixed(3)}`,
    `推荐跨帧时间: ${field.planning.recommendedDtUs} µs`,
    `推荐窗口: ${field.planning.recommendedWindow} px`,
    `峰锁定指数: ${field.lockIndex.toFixed(3)} (1.0 表示与均匀分数位移一致，显著偏大提示整数锁定)`,
    '',
    '精度评估（仅合成真值可用）',
    '------------------------',
    m ? [
      `参与比较矢量: ${m.compared}`,
      `位移 RMSE: ${m.rmsePx.toFixed(4)} px`,
      `平均误差: ${m.meanErrorPx.toFixed(4)} px`,
      `坏矢量率(>${m.thresholdPx}px): ${(m.badRate * 100).toFixed(2)}% (${m.badCount})`,
    ].join('\n') : '导入图像没有解析真值。',
    '',
    '实验配置',
    '--------',
    experiment ? [
      `设备: ${experiment.facility}`,
      `结构尺寸: ${experiment.lengthMm}×${experiment.widthMm}×${experiment.depthMm} mm`,
      `流速范围: ${experiment.velocityMin}–${experiment.velocityMax} mm/s`,
      `示踪粒子: ${experiment.particleMaterial}, ${experiment.particleDiameterUm} µm`,
      `激光能量: ${experiment.laserEnergyMj} mJ`,
      `像元尺寸: ${experiment.cameraPixelSizeUm} µm; 物方放大: ${experiment.magnification} px/mm`,
    ].join('\n') : '',
  ].join('\n');
}
