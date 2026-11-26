import type { VectorField } from '../types';

export interface EnsembleStats {
  count: number;
  averageU: Float32Array;
  averageV: Float32Array;
  rmsU: Float32Array;
  rmsV: Float32Array;
  rmsSpeedFluctuation: Float32Array;
  validCount: Uint16Array;
}

/** Accumulate mean and velocity fluctuation RMS on a shared vector grid. */
export function ensembleStatistics(fields: VectorField[]): EnsembleStats {
  const first = fields[0];
  if (!first) throw new Error('至少需要一个矢量场');
  const n = first.cols * first.rows;
  const count = new Uint16Array(n);
  const meanU = new Float64Array(n);
  const meanV = new Float64Array(n);
  const m2U = new Float64Array(n);
  const m2V = new Float64Array(n);

  // Welford accumulation per grid cell.
  for (const f of fields) {
    for (let i = 0; i < n; i++) {
      const v = f.vectors[i];
      if (!v?.valid) continue;
      count[i]++;
      const du = v.u - meanU[i];
      meanU[i] += du / count[i];
      m2U[i] += du * (v.u - meanU[i]);
      const dv = v.v - meanV[i];
      meanV[i] += dv / count[i];
      m2V[i] += dv * (v.v - meanV[i]);
    }
  }

  const rmsU = new Float32Array(n);
  const rmsV = new Float32Array(n);
  const rmsSp = new Float32Array(n);
  const averageU = Float32Array.from(meanU);
  const averageV = Float32Array.from(meanV);
  for (let i = 0; i < n; i++) {
    if (count[i] > 1) {
      rmsU[i] = Math.sqrt(m2U[i] / (count[i] - 1));
      rmsV[i] = Math.sqrt(m2V[i] / (count[i] - 1));
      rmsSp[i] = Math.hypot(rmsU[i], rmsV[i]);
    }
  }
  return {
    count: fields.length,
    averageU,
    averageV,
    rmsU,
    rmsV,
    rmsSpeedFluctuation: rmsSp,
    validCount: count,
  };
}
