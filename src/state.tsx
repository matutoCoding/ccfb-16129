import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Experiment, FlowConfig, ImagePair, JobRecord, ProcessConfig, Settings, SynthesisConfig, VectorField } from './types';
import {
  getAllExperiments, saveExperiment, getPairs, getPair as loadPair, savePair, getField, getSettings, saveSettings, uid,
} from './lib/db';
import { defaultFlow } from './lib/flow';
import { defaultSynthesis, generateSyntheticPair } from './lib/synthesis';
import { decodeTiff, pairTiffFiles } from './lib/tiff';
import { defaultProcessConfig, loadProcessConfig, resumeQueueAfterReload, saveProcessConfig, subscribeJobs } from './lib/queue';

export type PageKey = 'experiments' | 'flow' | 'synthesis' | 'processing' | 'postprocess' | 'planning' | 'settings';

interface Toast { id: string; kind?: 'good' | 'bad'; text: string }

interface StudioContextValue {
  page: PageKey;
  setPage: (p: PageKey) => void;
  experiments: Experiment[];
  currentExperimentId: string;
  currentExperiment?: Experiment;
  setCurrentExperimentId: (id: string) => void;
  upsertExperiment: (e: Experiment) => Promise<void>;
  pairs: ImagePair[];
  currentPair?: ImagePair;
  currentPairId?: string;
  selectPair: (id?: string) => void;
  reloadPairs: () => Promise<void>;
  field?: VectorField;
  setField: (f?: VectorField) => void;
  reloadField: (pairId?: string) => Promise<void>;
  flow: FlowConfig;
  setFlow: React.Dispatch<React.SetStateAction<FlowConfig>>;
  synth: SynthesisConfig;
  setSynth: React.Dispatch<React.SetStateAction<SynthesisConfig>>;
  processConfig: ProcessConfig;
  setProcessConfig: React.Dispatch<React.SetStateAction<ProcessConfig>>;
  settings: Settings;
  setSettings: (s: Settings) => Promise<void>;
  jobs: JobRecord[];
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  busy: string | null;
  setBusy: (s: string | null) => void;
  createSyntheticPair: (name?: string, overrides?: { flow?: Partial<FlowConfig>; synth?: Partial<SynthesisConfig> }) => Promise<ImagePair | null>;
  importTiffPairList: (files: File[], dtUs: number, pxPerMm: number) => Promise<string[]>;
}

const Ctx = createContext<StudioContextValue | null>(null);

function defaultExperiment(): Experiment {
  const now = Date.now();
  return {
    id: 'exp_default',
    name: '水槽 PIV 标定实验',
    facility: 'water-tunnel',
    lengthMm: 2000,
    widthMm: 400,
    depthMm: 500,
    velocityMin: 20,
    velocityMax: 300,
    medium: 'water',
    particleMaterial: '镀银空心玻璃微珠',
    particleDiameterUm: 10,
    laserEnergyMj: 120,
    cameraPixelSizeUm: 7.4,
    magnification: 10,
    notes: '默认验收配置：2048²，32/64 px 判读窗，跨帧时间按最大位移 ≤ 1/4 窗口选择。',
    createdAt: now,
    updatedAt: now,
  };
}

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [page, setPage] = useState<PageKey>('experiments');
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [experimentId, setExperimentId] = useState<string>('exp_default');
  const [pairs, setPairs] = useState<ImagePair[]>([]);
  const [currentPairId, setCurrentPairId] = useState<string | undefined>();
  const [currentPairFull, setCurrentPairFull] = useState<ImagePair | undefined>();
  const [field, setField] = useState<VectorField | undefined>();
  const [flow, setFlow] = useState<FlowConfig>(() => {
    const f = defaultFlow(2048, 2048, 10);
    f.kind = 'rankine';
    f.circulation = 2 * Math.PI * 30 * 45;
    return f;
  });
  const [synth, setSynth] = useState<SynthesisConfig>(() => defaultSynthesis(2048, 2048));
  const [processConfig, setProcessConfigState] = useState<ProcessConfig>(() => loadProcessConfig());
  const [settings, setSettingsState] = useState<Settings>({ id: 'app', theme: 'dark', preferredEngine: 'auto', exportPrecision: 5 });
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const toast = useCallback((text: string, kind?: Toast['kind']) => {
    const id = uid('toast');
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  useEffect(() => {
    void (async () => {
      let exps = await getAllExperiments();
      if (!exps.length) {
        const e = defaultExperiment();
        await saveExperiment(e);
        exps = [e];
      }
      setExperiments(exps);
      setExperimentId((id) => exps.some((e) => e.id === id) ? id : (exps[0]?.id ?? 'exp_default'));
      const s = await getSettings();
      setSettingsState(s);
      document.documentElement.dataset.theme = s.theme;
      await resumeQueueAfterReload();
    })();
    const unsub = subscribeJobs(setJobs);
    return unsub;
  }, []);

  const reloadPairs = useCallback(async () => {
    if (!experimentId) return;
    const ps = (await getPairs(experimentId)).sort((a, b) => b.createdAt - a.createdAt);
    setPairs(ps);
    setCurrentPairId((cur) => cur && ps.some((p) => p.id === cur) ? cur : ps[0]?.id);
  }, [experimentId]);

  useEffect(() => { void reloadPairs(); }, [reloadPairs]);

  const reloadField = useCallback(async (pairId?: string) => {
    const id = pairId ?? currentPairId;
    setField(id ? await getField(id) : undefined);
  }, [currentPairId]);

  useEffect(() => {
    let alive = true;
    if (!currentPairId) { setCurrentPairFull(undefined); return; }
    void loadPair(currentPairId).then((p) => { if (alive) setCurrentPairFull(p); });
    return () => { alive = false; };
  }, [currentPairId]);

  useEffect(() => { void reloadField(); }, [currentPairId, reloadField]);

  const currentExperiment = useMemo(() => experiments.find((e) => e.id === experimentId), [experiments, experimentId]);
  const currentPair = currentPairFull?.id === currentPairId ? currentPairFull : undefined;

  const setCurrentExperimentId = useCallback((id: string) => {
    setExperimentId(id);
    setCurrentPairId(undefined);
    setField(undefined);
  }, []);

  const upsertExperiment = useCallback(async (e: Experiment) => {
    const next = { ...e, updatedAt: Date.now() };
    await saveExperiment(next);
    setExperiments(await getAllExperiments());
    setExperimentId(next.id);
    toast('实验档案已保存', 'good');
  }, [toast]);

  const selectPair = useCallback((id?: string) => {
    setCurrentPairId(id);
  }, []);

  const setProcessConfig = useCallback<React.Dispatch<React.SetStateAction<ProcessConfig>>>((value) => {
    setProcessConfigState((prev) => {
      const next = typeof value === 'function' ? (value as any)(prev) : value;
      saveProcessConfig(next);
      return next;
    });
  }, []);

  const setSettings = useCallback(async (s: Settings) => {
    setSettingsState(s);
    document.documentElement.dataset.theme = s.theme;
    await saveSettings(s);
  }, []);

  const createSyntheticPair = useCallback(async (name?: string, overrides?: { flow?: Partial<FlowConfig>; synth?: Partial<SynthesisConfig> }) => {
    if (!currentExperiment) {
      toast('请先建立实验档案', 'bad');
      return null;
    }
    const useFlow = { ...flow, ...overrides?.flow };
    const useSynth = { ...synth, ...overrides?.synth };
    setFlow(useFlow);
    setSynth(useSynth);
    setBusy('正在按三维粒子、高斯片光和衍射斑模型合成 A/B 帧…');
    await new Promise((r) => setTimeout(r, 60));
    try {
      const images = generateSyntheticPair(useFlow, useSynth);
      const now = Date.now();
      const pair: ImagePair = {
        id: uid('pair'),
        experimentId: currentExperiment.id,
        name: name ?? `${flow.kind}-合成-${new Date(now).toLocaleTimeString()}`,
        source: 'synthetic',
        width: useSynth.width,
        height: useSynth.height,
        createdAt: now,
        a: images.a,
        b: images.b,
        truth: { flow: structuredClone(useFlow), synthesis: structuredClone(useSynth) },
        meta: { particleCount: images.particleCount, lostOutsideSheet: images.lostOutsideSheet },
      };
      await savePair(pair);
      await reloadPairs();
      setCurrentPairId(pair.id);
      toast(`合成完成：${images.particleCount.toLocaleString()} 颗粒子，面外损失 ${images.lostOutsideSheet}`, 'good');
      return pair;
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'bad');
      return null;
    } finally {
      setBusy(null);
    }
  }, [currentExperiment, flow, synth, reloadPairs, toast]);

  const importTiffPairList = useCallback(async (files: File[], dtUs: number, pxPerMm: number) => {
    if (!currentExperiment) throw new Error('请先选择实验');
    const grouped = pairTiffFiles(files);
    const importedIds: string[] = [];
    let imported = 0;
    for (let g = 0; g < grouped.length; g++) {
      const group = grouped[g];
      if (!group.a || !group.b) continue;
      setBusy(`批量导入 TIFF ${g + 1}/${grouped.length}：${group.key}`);
      const [abuf, bbuf] = await Promise.all([group.a.arrayBuffer(), group.b.arrayBuffer()]);
      const ai = decodeTiff(abuf);
      const bi = decodeTiff(bbuf);
      if (ai.width !== bi.width || ai.height !== bi.height) throw new Error(`${group.key}: A/B 尺寸不一致`);
      const pair: ImagePair = {
        id: uid('pair'), experimentId: currentExperiment.id, name: group.key,
        source: 'imported', width: ai.width, height: ai.height, createdAt: Date.now(),
        a: ai.data, b: bi.data,
        meta: { dtUs, pxPerMm, bitsPerSample: ai.bitsPerSample, importedFiles: [group.a.name, group.b.name] },
      };
      await savePair(pair);
      importedIds.push(pair.id);
      imported++;
    }
    await reloadPairs();
    setBusy(null);
    toast(`已导入 ${imported} 对 16 位 TIFF，并加入档案`, 'good');
    return importedIds;
  }, [currentExperiment, reloadPairs, toast]);

  const value: StudioContextValue = {
    page, setPage, experiments, currentExperimentId: experimentId, currentExperiment, setCurrentExperimentId, upsertExperiment,
    pairs, currentPair, currentPairId, selectPair, reloadPairs,
    field, setField, reloadField,
    flow, setFlow, synth, setSynth, processConfig, setProcessConfig,
    settings, setSettings, jobs, toasts, toast, busy, setBusy,
    createSyntheticPair, importTiffPairList,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStudio(): StudioContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStudio must be used inside StudioProvider');
  return v;
}

export { defaultProcessConfig };
