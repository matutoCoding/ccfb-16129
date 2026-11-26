import { test, expect } from 'vitest';
import { generateSyntheticPair, defaultSynthesis } from './synthesis';
import { defaultFlow } from './flow';
import { processPivCpu } from './piv';
import { evaluateAccuracy } from './accuracy';
import type { ProcessConfig } from '../types';

test('uniform + Rankine synthetic PIV reaches subpixel acceptance', async () => {
  const W = 1024;
  const synth = defaultSynthesis(W, W);
  synth.dtUs = 12000;
  synth.particlesPerPixel = 0.04;
  synth.readNoise = 18;
  synth.hotPixelRate = 0.00001;
  const flow = defaultFlow(W, W, synth.pxPerMm);
  flow.kind = 'rankine';
  flow.circulation = 2 * Math.PI * 30 * 45; // core edge: 45 mm/s => 5.4 px at 12 ms
  // Add uniform component by testing superposition through a custom wrapper is not in kind;
  // first validate Rankine, then uniform separately below.

  const images = generateSyntheticPair(flow, synth);
  const cfg: ProcessConfig = {
    passes: [
      { windowSize: 64, overlap: 0.5, deform: false },
      { windowSize: 32, overlap: 0.5, deform: true },
    ],
    fftPad: 1,
    maxShiftPx: 16,
    useGpu: false,
    savePlanes: false,
  };
  const field = await processPivCpu({ width: W, height: W, data: images.a }, { width: W, height: W, data: images.b }, cfg, 'test', synth.dtUs, synth.pxPerMm);
  const metrics = evaluateAccuracy(field, flow, synth, { thresholdPx: 1 });
  console.log('rankine', metrics, 'elapsed', field.elapsedMs, 'vectors', field.vectors.length);
  const sorted = field.vectors.filter(v=>v.valid).map(v=>Math.hypot(v.dx,v.dy)).sort((a,b)=>a-b);
  console.log('disp p50 p95 max', sorted[Math.floor(sorted.length*.5)], sorted[Math.floor(sorted.length*.95)], sorted.at(-1));
  expect(metrics.compared).toBeGreaterThan(100);
  expect(metrics.rmsePx).toBeLessThan(0.1);
  expect(metrics.badRate).toBeLessThan(0.02);
}, 120000);

test('uniform translation is accurate', async () => {
  const W = 512;
  const synth = defaultSynthesis(W, W);
  synth.dtUs = 10000;
  const flow = defaultFlow(W,W,synth.pxPerMm);
  flow.kind='uniform'; flow.velocity=30; flow.angleDeg=12; // ~3 px translation
  const images=generateSyntheticPair(flow,synth);
  const cfg: ProcessConfig={passes:[{windowSize:64,overlap:.5,deform:false},{windowSize:32,overlap:.5,deform:true}],fftPad:1,maxShiftPx:16,useGpu:false,savePlanes:false};
  const field=await processPivCpu({width:W,height:W,data:images.a},{width:W,height:W,data:images.b},cfg,'u',synth.dtUs,synth.pxPerMm);
  const m=evaluateAccuracy(field,flow,synth,{thresholdPx:.5});
  console.log('uniform',m,field.elapsedMs);
  expect(m.rmsePx).toBeLessThan(.08);
});
