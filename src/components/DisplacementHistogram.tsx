// 位移小数部分直方图：峰锁定诊断（锁定时整数像素 bin 异常凸起）
import { useMemo } from 'react';
import type { VectorField } from '../types';

export function DisplacementHistogram({ field }: { field: VectorField }) {
  const { bins, width } = useMemo(() => {
    const nBins = 20;
    const bins = new Array(nBins).fill(0);
    let n = 0;
    for (let i = 0; i < field.dx.length; i++) {
      if (field.flag[i] === 1) continue;
      for (const d of [field.dx[i], field.dy[i]]) {
        const frac = d - Math.floor(d);
        bins[Math.min(nBins - 1, Math.floor(frac * nBins))]++;
        n++;
      }
    }
    const max = Math.max(1, ...bins);
    return { bins: bins.map((b) => b / max), width: n };
  }, [field]);

  return (
    <div>
      <div className="flex-between mb">
        <h3 style={{ margin: 0 }}>位移小数部分直方图（峰锁定诊断）</h3>
        <span className="muted">样本 {width}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 140 }}>
        {bins.map((v, i) => (
          <div
            key={i}
            className="hist-bar"
            style={{ flex: 1, height: `${v * 100}%`, opacity: i % 5 === 0 ? 1 : 0.65 }}
            title={`${(i / bins.length).toFixed(2)}–${((i + 1) / bins.length).toFixed(2)}`}
          />
        ))}
      </div>
      <div className="flex-between muted" style={{ fontSize: 11, marginTop: 4 }}>
        <span>0.0（整数像素）</span>
        <span>0.5</span>
        <span>1.0</span>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
        正常应接近均匀；若 0.0 / 0.5 / 1.0 附近明显凸起，说明亚像素拟合发生峰锁定。
      </p>
    </div>
  );
}
