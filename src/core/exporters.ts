// 矢量场导出：Tecplot ASCII、MATLAB 脚本、处理参数报告
import type { CorrelationConfig, ProcessingResult, VectorField } from '../types';

export function toTecplot(field: VectorField, title = 'PIV'): string {
  const { cols, rows } = field.meta;
  const lines: string[] = [
    `TITLE = "${title}"`,
    'VARIABLES = "X" "Y" "DX" "DY" "FLAG" "PEAKRATIO" "SNR"',
    `ZONE I=${cols}, J=${rows}, F=POINT`,
  ];
  for (let i = 0; i < field.x.length; i++) {
    lines.push(
      [
        field.x[i].toFixed(3),
        field.y[i].toFixed(3),
        field.dx[i].toFixed(5),
        field.dy[i].toFixed(5),
        field.flag[i],
        field.peakRatio[i].toFixed(4),
        field.snr[i].toFixed(4),
      ].join(' '),
    );
  }
  return lines.join('\n');
}

export function toMatlabScript(field: VectorField, varName = 'piv'): string {
  const { cols, rows } = field.meta;
  const rowsText: string[][] = [[], [], [], [], [], [], []];
  for (let r = 0; r < rows; r++) {
    const parts: string[][] = [[], [], [], [], [], [], []];
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      parts[0].push(field.x[i].toFixed(3));
      parts[1].push(field.y[i].toFixed(3));
      parts[2].push(field.dx[i].toFixed(5));
      parts[3].push(field.dy[i].toFixed(5));
      parts[4].push(String(field.flag[i]));
      parts[5].push(field.peakRatio[i].toFixed(4));
      parts[6].push(field.snr[i].toFixed(4));
    }
    parts.forEach((p, k) => rowsText[k].push(p.join(' ')));
  }
  const vars = ['X', 'Y', 'U', 'V', 'flag', 'peakRatio', 'snr'];
  const out: string[] = [`% PIV Studio 导出，网格 ${cols} x ${rows}`, `${varName}.cols = ${cols};`, `${varName}.rows = ${rows};`];
  vars.forEach((v, k) => {
    out.push(`${varName}.${v} = [`);
    out.push(rowsText[k].join(';\n'));
    out.push('];');
  });
  return out.join('\n');
}

export function toParameterReport(result: ProcessingResult): string {
  const { config, stats, meta } = {
    config: result.config,
    stats: result.stats,
    meta: result.field.meta,
  };
  const lines = [
    '# PIV 处理参数报告',
    '',
    `生成时间: ${new Date(result.createdAt).toLocaleString()}`,
    `计算后端: ${result.backend}`,
    `耗时: ${result.elapsedMs.toFixed(0)} ms`,
    '',
    '## 互相关参数',
    '',
    '| 轮次 | 窗口(px) | 重叠率 |',
    '| ---- | -------- | ------ |',
    ...config.passes.map((p, i) => `| ${i + 1} | ${p.windowSize} | ${(p.overlap * 100).toFixed(0)}% |`),
    '',
    `- 亚像素拟合: 三点高斯`,
    `- 窗口变形: ${config.deformation ? '开启' : '关闭'}`,
    '',
    '## 网格',
    '',
    `- 矢量数: ${meta.cols} × ${meta.rows} = ${meta.cols * meta.rows}`,
    `- 步长: ${meta.step} px`,
    '',
    '## 质量统计',
    '',
    `- 有效矢量: ${stats.validVectors}/${stats.totalVectors}`,
    `- 坏矢量比例: ${(stats.outlierFraction * 100).toFixed(2)}%`,
    `- 平均位移: ${stats.meanDisplacement.toFixed(3)} px`,
    `- 最大位移: ${stats.maxDisplacement.toFixed(3)} px`,
    `- 平均峰值比: ${stats.meanPeakRatio.toFixed(2)}`,
    `- 平均信噪比: ${stats.meanSnr.toFixed(2)}`,
    `- 峰锁定指数: ${stats.peakLockingIndex.toFixed(3)} (0=无锁定)`,
    stats.rmsePx !== undefined ? `- 真值位移 RMSE: ${stats.rmsePx.toFixed(4)} px` : '- 真值位移 RMSE: 无真值（实拍图像）',
    '',
  ];
  return lines.join('\n');
}

export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadAll(result: ProcessingResult, baseName: string): void {
  downloadText(`${baseName}_tecplot.dat`, toTecplot(result.field));
  downloadText(`${baseName}_matlab.m`, toMatlabScript(result.field));
  downloadText(`${baseName}_report.md`, toParameterReport(result), 'text/markdown');
}
