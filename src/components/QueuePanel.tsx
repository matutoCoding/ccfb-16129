import { useStudio } from '../state';
import { cancelJob, retryJob } from '../lib/queue';
import { Badge } from './ui';

const statusText: Record<string, string> = {
  queued: '排队/断点', running: '处理中', done: '完成', error: '失败', cancelled: '已取消',
};

export function QueuePanel({ limit }: { limit?: number }) {
  const { jobs, setPage, selectPair } = useStudio();
  const shown = limit ? jobs.slice(0, limit) : jobs;
  if (!shown.length) return <div className="muted small">暂无后台任务。批量导入 TIFF 后会在这里排队；关闭页面再打开会把“处理中”的任务恢复为排队。</div>;
  return (
    <div className="grid" style={{ gap: 10 }}>
      {shown.map((j) => (
        <div className="queue-item" key={j.id}>
          <div className="queue-head">
            <span className={`pill-dot ${j.status}`} style={{ color: 'currentColor' }} />
            <span className="queue-name" title={j.name}>{j.name}</span>
            <span style={{ marginLeft: 'auto' }}><Badge tone={j.status === 'done' ? 'good' : j.status === 'error' ? 'bad' : j.status === 'running' ? 'accent' : 'warn'}>{statusText[j.status]}</Badge></span>
          </div>
          <div className="progress"><i style={{ width: `${Math.round((j.progress || 0) * 100)}%` }} /></div>
          <div className="queue-msg">{j.message}{j.error ? `：${j.error}` : ''}</div>
          <div className="row-inline">
            {j.status === 'done' && (
              <button className="btn sm" onClick={() => { selectPair(j.pairId); setPage('processing'); }}>查看矢量</button>
            )}
            {(j.status === 'queued' || j.status === 'running') && <button className="btn sm danger" onClick={() => cancelJob(j.id)}>取消</button>}
            {(j.status === 'error' || j.status === 'cancelled') && <button className="btn sm" onClick={() => retryJob(j.id)}>重试</button>}
          </div>
        </div>
      ))}
    </div>
  );
}
