import { openDB, type IDBPDatabase } from 'idb';
import type { Experiment, ImagePair, JobRecord, Settings, VectorField } from '../types';

const DB_NAME = 'web-piv-studio';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase> | null = null;

export function db(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(d) {
        if (!d.objectStoreNames.contains('experiments')) d.createObjectStore('experiments', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('pairs')) {
          const s = d.createObjectStore('pairs', { keyPath: 'id' });
          s.createIndex('experimentId', 'experimentId');
        }
        // Large Uint16 frames live separately so pair lists stay lightweight.
        if (!d.objectStoreNames.contains('images')) d.createObjectStore('images', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('fields')) d.createObjectStore('fields', { keyPath: 'pairId' });
        if (!d.objectStoreNames.contains('jobs')) {
          const s = d.createObjectStore('jobs', { keyPath: 'id' });
          s.createIndex('pairId', 'pairId');
          s.createIndex('status', 'status');
        }
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'id' });
      },
    });
  }
  return dbPromise;
}

export const uid = (prefix = 'id'): string =>
  `${prefix}_${Date.now().toString(36)}_${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 10)}`;

export async function getAllExperiments(): Promise<Experiment[]> {
  return (await db()).getAll('experiments');
}
export async function getExperiment(id: string): Promise<Experiment | undefined> {
  return (await db()).get('experiments', id);
}
export async function saveExperiment(e: Experiment): Promise<void> {
  await (await db()).put('experiments', e);
}
export async function deleteExperimentCascade(id: string): Promise<void> {
  const d = await db();
  const pairs: ImagePair[] = await d.getAllFromIndex('pairs', 'experimentId', id);
  const tx = d.transaction(['experiments', 'pairs', 'images', 'fields', 'jobs'], 'readwrite');
  await tx.objectStore('experiments').delete(id);
  for (const p of pairs) {
    await tx.objectStore('pairs').delete(p.id);
    await tx.objectStore('images').delete(p.id);
    await tx.objectStore('fields').delete(p.id);
    const jobs: JobRecord[] = await tx.objectStore('jobs').index('pairId').getAll(p.id);
    for (const j of jobs) await tx.objectStore('jobs').delete(j.id);
  }
  await tx.done;
}

export async function getPairs(experimentId?: string): Promise<ImagePair[]> {
  const d = await db();
  // Intentionally return metadata records. New records omit large arrays here;
  // getPair(id) merges the frames on demand. Legacy v1 records may still contain them.
  return experimentId ? d.getAllFromIndex('pairs', 'experimentId', experimentId) : d.getAll('pairs');
}
export async function getPair(id: string): Promise<ImagePair | undefined> {
  const d = await db();
  const meta = await d.get('pairs', id) as ImagePair | undefined;
  if (!meta) return undefined;
  if (meta.a && meta.b) return meta;
  const img = await d.get('images', id) as { a: Uint16Array; b: Uint16Array } | undefined;
  return img ? { ...meta, a: img.a, b: img.b } : meta;
}
export async function savePair(p: ImagePair): Promise<void> {
  const d = await db();
  const { a, b, ...meta } = p;
  const tx = d.transaction(['pairs', 'images'], 'readwrite');
  await tx.objectStore('pairs').put(meta as ImagePair);
  if (a && b) await tx.objectStore('images').put({ id: p.id, width: p.width, height: p.height, a, b });
  await tx.done;
}
export async function deletePair(id: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['pairs', 'fields', 'images'], 'readwrite');
  await tx.objectStore('pairs').delete(id);
  await tx.objectStore('images').delete(id);
  await tx.objectStore('fields').delete(id);
  await tx.done;
}

export async function getField(pairId: string): Promise<VectorField | undefined> {
  return (await db()).get('fields', pairId);
}
export async function saveField(f: VectorField): Promise<void> {
  await (await db()).put('fields', f);
}

export async function getJobs(): Promise<JobRecord[]> {
  return (await db()).getAll('jobs');
}
export async function saveJob(j: JobRecord): Promise<void> {
  await (await db()).put('jobs', j);
}

export async function getSettings(): Promise<Settings> {
  const d = await db();
  return (await d.get('settings', 'app')) ?? {
    id: 'app',
    theme: 'dark',
    preferredEngine: 'auto',
    exportPrecision: 5,
  };
}
export async function saveSettings(s: Settings): Promise<void> {
  await (await db()).put('settings', s);
}
