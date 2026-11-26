import type { AccuracyMetrics, FlowConfig, SynthesisConfig, VectorField } from '../types';
import { pixelDisplacement } from './flow';

export function evaluateAccuracy(
  field: VectorField,
  flow: FlowConfig,
  synth: SynthesisConfig,
  options: { thresholdPx?: number; includeReplaced?: boolean; marginPx?: number } = {},
): AccuracyMetrics {
  const thresholdPx = options.thresholdPx ?? 1.0;
  const margin = options.marginPx ?? 48;
  const dtS = synth.dtUs / 1e6;
  let sumSq = 0;
  let sumAbs = 0;
  let compared = 0;
  let bad = 0;

  for (const v of field.vectors) {
    if (!options.includeReplaced && v.replaced) continue;
    if (!v.valid) continue;
    if (v.x < margin || v.y < margin || v.x > field.width - margin || v.y > field.height - margin) continue;
    const truth = pixelDisplacement(flow, v.x, v.y, synth.pxPerMm, dtS);
    const ex = v.dx - truth.x;
    const ey = v.dy - truth.y;
    const e = Math.hypot(ex, ey);
    sumSq += e * e;
    sumAbs += e;
    compared++;
    if (e > thresholdPx) bad++;
  }

  return {
    rmsePx: compared ? Math.sqrt(sumSq / compared) : Number.NaN,
    meanErrorPx: compared ? sumAbs / compared : Number.NaN,
    badRate: compared ? bad / compared : Number.NaN,
    badCount: bad,
    compared,
    thresholdPx,
  };
}
