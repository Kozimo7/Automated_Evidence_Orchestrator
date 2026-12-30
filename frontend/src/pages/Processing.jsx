import { useState, useEffect, useRef, useCallback } from 'react';
import MetricStrip from '../components/MetricStrip';
import { useToast } from '../components/ToastContext';
import {
  FileTypeIcon,
  IconRefresh,
  IconTrash,
  IconTerminal,
  IconAlert,
} from '../components/Icons';
import { getWorkerStatus, clearWorkerLogs } from '../api/client';
import './Processing.css';

function formatMB(bytes) {
  const num = Number(bytes) || 0;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Processing() {
  const { notify } = useToast();
  const [activeTasks, setActiveTasks] = useState([]);
  const [completedToday, setCompletedToday] = useState(0);
  const [processedBytes, setProcessedBytes] = useState(0);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const logContainerRef = useRef(null);

  const fetchData = useCallback(async () => {
    try {
      const data = await getWorkerStatus();
      setActiveTasks(data.active_tasks || []);
      setCompletedToday(data.completed_today || 0);
      setProcessedBytes(data.processed_bytes_today || 0);
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      setError('');
    } catch (err) {
      setError('Unable to reach worker telemetry endpoint at localhost:8000.');
      console.error('Failed to fetch worker status', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 4000);
    return () => clearInterval(interval);
  }, [fetchData]);

  useEffect(() => {
    if (autoScroll && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  function handleLogScroll() {
    const el = logContainerRef.current;
    if (!el) return;
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    setAutoScroll(isAtBottom);
  }

  async function handleClearLogs() {
    try {
      await clearWorkerLogs();
      setLogs([]);
      notify('Worker logs cleared.', 'info', 2500);
    } catch (err) {
      console.error(err);
      notify('Failed to clear worker logs.', 'error');
    }
  }

  return (
    <div className="processing-page">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Processing Queue</h1>
          <p>
            Live Celery ingestion tasks, Whisper/OCR progress tracks, and sequential GraphRAG worker output.
          </p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="btn btn-sm" onClick={fetchData}>
            <IconRefresh size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {error && (
        <div className="notice-banner notice-error" role="alert" style={{ marginBottom: 18 }}>
          <div className="flex items-center gap-8">
            <IconAlert size={16} />
            <span>{error}</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={fetchData}>
            Retry
          </button>
        </div>
      )}

      <MetricStrip
        items={[
          { label: 'Active Tasks', value: String(activeTasks.length).padStart(2, '0'), tone: activeTasks.length > 0 ? 'blue' : 'neutral' },
          { label: 'Completed Today', value: String(completedToday).padStart(2, '0'), tone: 'green' },
          { label: 'Processed Today', value: formatMB(processedBytes), tone: 'neutral' },
        ]}
      />

      {/* Active Tasks Timetable */}
      <section className="panel" style={{ marginBottom: 24 }} aria-label="Active worker tasks">
        <div className="panel-header">
          <h2 className="panel-title">Active Tasks</h2>
          <span className="panel-meta">POLLING 4S</span>
        </div>

        {loading ? (
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="skeleton-line" />
            <div className="skeleton-line" style={{ width: '80%' }} />
          </div>
        ) : activeTasks.length === 0 ? (
          <div className="queue-idle-row">
            <span>Worker idle — no active ingestion or graph-extraction jobs running.</span>
          </div>
        ) : (
          <div className="task-list">
            {activeTasks.map((task) => {
              const pct = Math.max(0, Math.min(100, Number(task.progress) || 0));
              return (
                <div key={task.id} className="task-row">
                  <div className="task-row-top">
                    <div className="task-file-meta">
                      <span className="task-file-icon">
                        <FileTypeIcon type={task.type} size={16} />
                      </span>
                      <div>
                        <div className="task-filename">{task.file}</div>
                        <div className="task-stage">{task.stage}</div>
                      </div>
                    </div>
                    <span className="mono task-pct">{pct}%</span>
                  </div>
                  <div className="task-progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="task-progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Live Worker Logs */}
      <section className="panel" aria-label="Worker log stream">
        <div className="panel-header">
          <h2 className="panel-title">
            <IconTerminal size={15} />
            <span>Worker Log Stream</span>
          </h2>
          <div className="flex items-center gap-12">
            <span className="panel-meta">
              {autoScroll ? 'TAIL: LIVE' : 'TAIL: PAUSED'}
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleClearLogs}>
              <IconTrash size={13} />
              <span>Clear Logs</span>
            </button>
          </div>
        </div>

        <div
          className="log-console mono"
          ref={logContainerRef}
          onScroll={handleLogScroll}
          tabIndex={0}
          role="log"
          aria-live="off"
        >
          {logs.length === 0 ? (
            <div className="log-placeholder">Waiting for Celery worker log output...</div>
          ) : (
            logs.map((line, i) => (
              <div key={i} className="log-line">
                <span className="log-line-num">{String(i + 1).padStart(3, '0')}</span>
                <span className="log-line-text">{line}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
