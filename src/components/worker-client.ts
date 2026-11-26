// 后台 Worker 单例客户端
import type { WorkerMessage, WorkerProgress } from '../core/processing-worker';

let worker: Worker | null = null;
const listeners = new Set<(m: WorkerMessage | WorkerProgress) => void>();

export function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../core/processing-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<WorkerMessage | WorkerProgress>) => {
      listeners.forEach((l) => l(ev.data));
    };
    worker.onerror = (e) => console.error('处理 Worker 错误', e);
  }
  return worker;
}

export function onWorkerMessage(cb: (m: WorkerMessage | WorkerProgress) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function startJob(jobId: string): void {
  getWorker().postMessage({ type: 'start', jobId });
}
export function pauseJob(jobId: string): void {
  getWorker().postMessage({ type: 'pause', jobId });
}
export function resumeJob(jobId: string): void {
  getWorker().postMessage({ type: 'resume', jobId });
}
export function rescanJobs(): void {
  getWorker().postMessage({ type: 'rescan' });
}
