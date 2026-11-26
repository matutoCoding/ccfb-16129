import type { JobRecord, ProcessConfig } from '../types';
import { db, getPair, getJobs, saveJob, uid, getExperiment } from './db';
import { runPairProcessing, resolveOptics } from './runner';

const CONFIG_KEY = 'web-piv-process-config';

export function defaultProcessConfig(): ProcessConfig {
  return {
    passes: [
      { windowSize: 64, overlap: 0.5, deform: false },
      { windowSize: 32, overlap: 0.5, deform: true },
    ],
    fftPad: 1,
    maxShiftPx: 16,
    useGpu: true,
    savePlanes: false,
  };
}

export function loadProcessConfig(): ProcessConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    return raw ? { ...defaultProcessConfig(), ...JSON.parse(raw) } : defaultProcessConfig();
  } catch {
    return defaultProcessConfig();
  }
}

export function saveProcessConfig(c: ProcessConfig): void {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
}

type Listener = (jobs: JobRecord[]) => void;
const listeners = new Set<Listener>();
let running = false;

export function subscribeJobs(fn: Listener): () => void {
  listeners.add(fn);
  void refresh();
  return () => listeners.delete(fn);
}

export async function refresh(): Promise<JobRecord[]> {
  const jobs = (await getJobs()).sort((a, b) => b.updatedAt - a.updatedAt);
  listeners.forEach((fn) => fn(jobs));
  return jobs;
}

export async function enqueuePairIds(pairIds: string[], experimentId: string): Promise<void> {
  const now = Date.now();
  for (const pairId of pairIds) {
    const job: JobRecord = {
      id: uid('job'), pairId, experimentId,
      name: pairId,
      status: 'queued', progress: 0, total: 1,
      message: '排队中；关闭页面后重开将自动续跑',
      createdAt: now, updatedAt: now,
    };
    await saveJob(job);
  }
  await refresh();
  void kickQueue();
}

export async function cancelJob(id: string): Promise<void> {
  const d = await db();
  const job = await d.get('jobs', id) as JobRecord | undefined;
  if (job && (job.status === 'queued' || job.status === 'running')) {
    job.status = 'cancelled';
    job.updatedAt = Date.now();
    job.message = '已取消（当前窗口批次结束后停止）';
    await saveJob(job);
    await refresh();
  }
}

export async function retryJob(id: string): Promise<void> {
  const d = await db();
  const job = await d.get('jobs', id) as JobRecord | undefined;
  if (job) {
    job.status = 'queued';
    job.progress = 0;
    job.error = undefined;
    job.updatedAt = Date.now();
    await saveJob(job);
    await refresh();
    void kickQueue();
  }
}

/** Convert interrupted running jobs back to queued, then continue. */
export async function resumeQueueAfterReload(): Promise<void> {
  const jobs = await getJobs();
  for (const j of jobs) {
    if (j.status === 'running') {
      j.status = 'queued';
      j.message = '检测到上次页面关闭，从该图像对断点继续';
      j.updatedAt = Date.now();
      await saveJob(j);
    }
  }
  await refresh();
  void kickQueue();
}

async function kickQueue(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (true) {
      const jobs = await getJobs();
      const next = jobs
        .filter((j) => j.status === 'queued')
        .sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!next) break;
      const current = (await (await db()).get('jobs', next.id)) as JobRecord | undefined;
      if (!current || current.status === 'cancelled') continue;

      current.status = 'running';
      current.progress = 0.02;
      current.message = '载入图像对…';
      current.updatedAt = Date.now();
      await saveJob(current);
      await refresh();

      try {
        const pair = await getPair(current.pairId);
        if (!pair) throw new Error('IndexedDB 中找不到图像对');
        if (current.name === current.pairId) current.name = pair.name;
        const experiment = await getExperiment(current.experimentId);
        const optics = resolveOptics(pair, experiment);
        const config = loadProcessConfig();
        let lastProgressSave = 0;
        await runPairProcessing(pair, config, {
          ...optics,
          experiment,
          persist: true,
          onProgress: async (p, message) => {
            const now = Date.now();
            const shouldSave = p >= 0.99 || now - lastProgressSave > 700;
            current.progress = p;
            current.message = message;
            current.updatedAt = now;
            if (!shouldSave) return;
            lastProgressSave = now;
            await saveJob(current);
            await refresh();
          },
        });
        const check = await (await db()).get('jobs', current.id) as JobRecord | undefined;
        if (check?.status === 'cancelled') continue;
        current.status = 'done';
        current.progress = 1;
        current.message = '处理完成，矢量场已存入 IndexedDB';
        current.updatedAt = Date.now();
        await saveJob(current);
        await refresh();
      } catch (err) {
        current.status = 'error';
        current.error = err instanceof Error ? err.message : String(err);
        current.message = '处理失败';
        current.updatedAt = Date.now();
        await saveJob(current);
        await refresh();
      }
    }
  } finally {
    running = false;
  }
}
