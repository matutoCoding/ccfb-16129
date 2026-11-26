// 后台处理 Worker：从 IDB 取任务，逐对处理并写断点；
// 关闭页面后重开，未完成的 queued/running 任务可从 completedPairs 续跑
import type { CorrelationConfig, ProcessingJob } from '../types';
import { blobToFrame, getImagePair, listJobs, saveJob, saveResult } from './storage';
import { processPair } from './engine';

export interface WorkerCommand {
  type: 'start' | 'pause' | 'resume' | 'rescan';
  jobId?: string;
}

export interface WorkerProgress {
  type: 'progress';
  jobId: string;
  done: number;
  total: number;
  currentPair?: string;
  backend?: string;
}

export interface WorkerMessage {
  type: 'done' | 'error' | 'progress' | 'log';
  jobId?: string;
  message?: string;
}

const paused = new Set<string>();

async function runJob(job: ProcessingJob): Promise<void> {
  const remaining = job.imagePairIds.filter((id) => !job.completedPairs.includes(id));
  for (const pairId of remaining) {
    if (paused.has(job.id)) {
      job.status = 'paused';
      await saveJob(job);
      return;
    }
    const pair = await getImagePair(pairId);
    if (!pair || !pair.frameA || !pair.frameB) continue;
    const [a, b] = await Promise.all([blobToFrame(pair.frameA), blobToFrame(pair.frameB)]);
    const config: CorrelationConfig = job.config;
    const result = await processPair(a, b, pair.width, pair.height, config, pair.id, {
      backend: 'auto',
      storePlanes: false,
      flow: pair.flowParams,
      dt: pair.syntheticConfig?.dt,
    });
    await saveResult(result);
    job.completedPairs.push(pairId);
    job.resultIds.push(result.id);
    job.status = 'running';
    await saveJob(job);
    const msg: WorkerProgress = {
      type: 'progress',
      jobId: job.id,
      done: job.completedPairs.length,
      total: job.imagePairIds.length,
      currentPair: pair.name,
      backend: result.backend,
    };
    self.postMessage(msg);
  }
  job.status = 'done';
  await saveJob(job);
  self.postMessage({ type: 'done', jobId: job.id });
}

self.onmessage = async (ev: MessageEvent<WorkerCommand>) => {
  const cmd = ev.data;
  try {
    if (cmd.type === 'pause' && cmd.jobId) {
      paused.add(cmd.jobId);
      return;
    }
    if (cmd.type === 'resume' && cmd.jobId) {
      paused.delete(cmd.jobId);
      const jobs = await listJobs();
      const job = jobs.find((j) => j.id === cmd.jobId);
      if (job && job.status === 'paused') {
        job.status = 'running';
        await saveJob(job);
        await runJob(job);
      }
      return;
    }
    if (cmd.type === 'start' && cmd.jobId) {
      paused.delete(cmd.jobId);
      const jobs = await listJobs();
      const job = jobs.find((j) => j.id === cmd.jobId);
      if (job) await runJob(job);
      return;
    }
    if (cmd.type === 'rescan') {
      // 页面重开后恢复：running 视为中断，queued/running 且未完成的继续跑
      const jobs = await listJobs();
      for (const job of jobs) {
        if ((job.status === 'queued' || job.status === 'running') && job.completedPairs.length < job.imagePairIds.length) {
          job.status = 'running';
          await saveJob(job);
          await runJob(job);
        }
      }
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (cmd.jobId) {
      const jobs = await listJobs();
      const job = jobs.find((j) => j.id === cmd.jobId);
      if (job) {
        job.status = 'error';
        job.error = message;
        await saveJob(job);
      }
    }
    self.postMessage({ type: 'error', jobId: cmd.jobId, message });
  }
};
