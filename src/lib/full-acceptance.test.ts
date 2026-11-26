import { test, expect } from 'vitest';
import { generateSyntheticPair, defaultSynthesis } from './synthesis';
import { defaultFlow } from './flow';
import { processPivCpu } from './piv';
import { evaluateAccuracy } from './accuracy';
import type { ProcessConfig } from '../types';

test('2048² uniform+Rankine meets acceptance metrics', async () => {
  const W = 2048;
  const synth = defaultSynthesis(W, W);
  synth.dtUs = 12000;
  synth.particlesPerPixel = 0.04;
  synth.readNoise = 20;
  synth.seed = 20261127;
  const flow = defaultFlow(W, W, synth.pxPerMm);
  flow.kind = 'rankine';
  flow.coreRadiusMm = 34;
  flow.circulation = 2 * Math.PI * 34 * 38;
  flow.uniformOverlay = { enabled: true, velocity: 18, angleDeg: 8 };

  const t0 = performance.now();
  const images = generateSyntheticPair(flow, synth);
  const synthMs = performance.now() - t0;
  const cfg: ProcessConfig = {
    passes: [
      { windowSize: 64, overlap: 0.5, deform: false },
      { windowSize: 32, overlap: 0.5, deform: true },
    ],
    fftPad: 1, maxShiftPx: 16, useGpu: false, savePlanes: false,
  };
  const field = await processPivCpu(
    { width: W, height: W, data: images.a },
    { width: W, height: W, data: images.b },
    cfg, 'full', synth.dtUs, synth.pxPerMm,
  );
  const metrics = evaluateAccuracy(field, flow, synth, { thresholdPx: 1 });
  console.log({ synthMs, pivMs: field.elapsedMs, totalCpuMs: performance.now() - t0, metrics, vectors: field.vectors.length, lock: field.lockIndex });
  expect(metrics.compared).toBeGreaterThan(10000);
  expect(metrics.rmsePx).toBeLessThan(0.1);
  expect(metrics.badRate).toBeLessThan(0.02);
}, 300000);
