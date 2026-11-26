// IndexedDB 存储：实验档案、图像对（帧以 Blob 存）、处理结果、任务队列、设置
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Experiment, ImagePair, ProcessingJob, ProcessingResult, Settings } from '../types';

interface PivDB extends DBSchema {
  experiments: {
    key: string;
    value: Experiment;
    indexes: { 'by-updatedAt': number };
  };
  imagePairs: {
    key: string;
    value: ImagePair;
    indexes: { 'by-experiment': string };
  };
  results: {
    key: string;
    value: ProcessingResult;
    indexes: { 'by-pair': string };
  };
  jobs: {
    key: string;
    value: ProcessingJob;
  };
  settings: {
    key: string;
    value: Settings;
  };
}

const DB_NAME = 'piv-studio';
const DB_VERSION = 1;
const SETTINGS_KEY = 'app';

export const DEFAULT_SETTINGS: Settings = {
  backend: 'auto',
  defaultDt: 500e-6,
  defaultWindowSizes: [64, 32],
  defaultOverlap: 0.5,
  maxDisplacementRatio: 0.25,
};

let dbPromise: Promise<IDBPDatabase<PivDB>> | null = null;

export function db(): Promise<IDBPDatabase<PivDB>> {
  if (!dbPromise) {
    dbPromise = openDB<PivDB>(DB_NAME, DB_VERSION, {
      upgrade(database) {
        const exp = database.createObjectStore('experiments', { keyPath: 'id' });
        exp.createIndex('by-updatedAt', 'updatedAt');
        const pairs = database.createObjectStore('imagePairs', { keyPath: 'id' });
        pairs.createIndex('by-experiment', 'experimentId');
        const results = database.createObjectStore('results', { keyPath: 'id' });
        results.createIndex('by-pair', 'imagePairId');
        database.createObjectStore('jobs', { keyPath: 'id' });
        database.createObjectStore('settings');
      },
    });
  }
  return dbPromise;
}

// ---- 实验 ----
export async function saveExperiment(exp: Experiment): Promise<void> {
  exp.updatedAt = Date.now();
  await (await db()).put('experiments', exp);
}

export async function listExperiments(): Promise<Experiment[]> {
  return (await db()).getAllFromIndex('experiments', 'by-updatedAt');
}

export async function getExperiment(id: string): Promise<Experiment | undefined> {
  return (await db()).get('experiments', id);
}

export async function deleteExperiment(id: string): Promise<void> {
  const d = await db();
  const pairs = await d.getAllFromIndex('imagePairs', 'by-experiment', id);
  const tx = d.transaction(['imagePairs', 'results', 'experiments'], 'readwrite');
  for (const p of pairs) {
    const results = await tx.objectStore('results').index('by-pair').getAllKeys?.(p.id);
    if (results) for (const r of results) await tx.objectStore('results').delete(r);
    await tx.objectStore('imagePairs').delete(p.id);
  }
  await tx.objectStore('experiments').delete(id);
  await tx.done;
}

// ---- 图像对 ----
export async function saveImagePair(pair: ImagePair): Promise<void> {
  await (await db()).put('imagePairs', pair);
}

export async function listImagePairs(experimentId: string): Promise<ImagePair[]> {
  return (await db()).getAllFromIndex('imagePairs', 'by-experiment', experimentId);
}

export async function getImagePair(id: string): Promise<ImagePair | undefined> {
  return (await db()).get('imagePairs', id);
}

export async function deleteImagePair(id: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['imagePairs', 'results'], 'readwrite');
  const keys = await tx.objectStore('results').index('by-pair').getAllKeys();
  for (const k of keys) {
    const rec = await tx.objectStore('results').get(k);
    if (rec?.imagePairId === id) await tx.objectStore('results').delete(k);
  }
  await tx.objectStore('imagePairs').delete(id);
  await tx.done;
}

/** Uint16 帧 → 16bit 原始 Blob（无头部，尺寸存记录里） */
export function frameToBlob(frame: Uint16Array): Blob {
  const bytes = frame.byteLength;
  const copy = new ArrayBuffer(bytes);
  new Uint8Array(copy).set(new Uint8Array(frame.buffer, frame.byteOffset, bytes));
  return new Blob([copy], { type: 'application/octet-stream' });
}

export async function blobToFrame(blob: Blob): Promise<Uint16Array> {
  const buf = await blob.arrayBuffer();
  return new Uint16Array(buf);
}

// ---- 结果 ----
export async function saveResult(result: ProcessingResult): Promise<void> {
  await (await db()).put('results', result);
}

export async function listResults(pairId: string): Promise<ProcessingResult[]> {
  return (await db()).getAllFromIndex('results', 'by-pair', pairId);
}

export async function getResult(id: string): Promise<ProcessingResult | undefined> {
  return (await db()).get('results', id);
}

export async function deleteResult(id: string): Promise<void> {
  await (await db()).delete('results', id);
}

// ---- 任务队列 ----
export async function saveJob(job: ProcessingJob): Promise<void> {
  job.updatedAt = Date.now();
  await (await db()).put('jobs', job);
}

export async function listJobs(): Promise<ProcessingJob[]> {
  return (await db()).getAll('jobs');
}

export async function deleteJob(id: string): Promise<void> {
  await (await db()).delete('jobs', id);
}

// ---- 设置 ----
export async function loadSettings(): Promise<Settings> {
  const s = await (await db()).get('settings', SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) };
}

export async function saveSettings(s: Settings): Promise<void> {
  await (await db()).put('settings', s, SETTINGS_KEY);
}

export async function storageUsage(): Promise<{ usage: number; quota: number }> {
  if (navigator.storage?.estimate) {
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  }
  return { usage: 0, quota: 0 };
}
