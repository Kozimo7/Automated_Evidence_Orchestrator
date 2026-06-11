import { useState, useEffect, useRef } from 'react';
import { getWorkerStatus } from '../api/client';
import './MockPage.css';

export default function Processing() {
  const [activeTasks, setActiveTasks] = useState([]);
  const [completedToday, setCompletedToday] = useState(0);
  const [processedBytes, setProcessedBytes] = useState(0);
  const [logs, setLogs] = useState(["Waiting for worker logs..."]);
  const logContainerRef = useRef(null);

  const [autoScroll, setAutoScroll] = useState(true);

  useEffect(() => {
    let isMounted = true;
    
    async function fetchData() {
      try {
        const data = await getWorkerStatus();
        if (isMounted) {
          setActiveTasks(data.active_tasks || []);
          setCompletedToday(data.completed_today || 0);
          setProcessedBytes(data.processed_bytes_today || 0);
          
          if (data.logs && data.logs.length > 0) {
            setLogs(data.logs);
          }
        }
      } catch (err) {
        console.error("Failed to fetch worker status", err);
      }
    }

    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  // Auto-scroll logs
  useEffect(() => {
    if (autoScroll && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const handleScroll = () => {
    if (logContainerRef.current) {
      const { scrollHeight, scrollTop, clientHeight } = logContainerRef.current;
      const isAtBottom = scrollHeight - scrollTop - clientHeight < 50;
      setAutoScroll(isAtBottom);
    }
  };

  // Format bytes for display
  const formatMB = (bytes) => (bytes / (1024 * 1024)).toFixed(1) + ' MB';

  return (
    <div className="animate-in">
      <div className="page-header">
        <h1>Processing Queue</h1>
        <p>Monitor active ingestion tasks and worker performance</p>
      </div>

      {/* Stats bar */}
      <div className="grid-3" style={{ marginBottom: 28 }}>
        <div className="card mock-stat">
          <div className="mock-stat-value text-cyan">{activeTasks.length}</div>
          <div className="mock-stat-label">Active Tasks</div>
        </div>
        <div className="card mock-stat">
          <div className="mock-stat-value" style={{ color: 'var(--status-completed)' }}>{completedToday}</div>
          <div className="mock-stat-label">Completed Today</div>
        </div>
        <div className="card mock-stat">
          <div className="mock-stat-value" style={{ color: 'var(--accent-purple)' }}>{formatMB(processedBytes)}</div>
          <div className="mock-stat-label">Processed Today</div>
        </div>
      </div>

      {/* Active tasks */}
      <section style={{ marginBottom: 28 }}>
        <h2 className="section-title" style={{ marginBottom: 16 }}>Active Tasks</h2>
        <div className="flex flex-col gap-12">
          {activeTasks.length === 0 ? (
            <div className="card task-card text-center text-muted" style={{ padding: '30px' }}>
              No tasks currently processing.
            </div>
          ) : (
            activeTasks.map((task) => (
              <div key={task.id} className="card task-card">
                <div className="flex items-center justify-between" style={{ marginBottom: 12 }}>
                  <div className="flex items-center gap-12">
                    <span className="file-type-icon">
                      {task.type === 'pdf' ? '📄' : task.type === 'video' ? '🎬' : task.type === 'audio' ? '🔊' : task.type === 'photo' ? '🖼️' : '📊'}
                    </span>
                    <div>
                      <div style={{ fontWeight: 600 }}>{task.file}</div>
                      <div className="text-sm text-muted">{task.stage}</div>
                    </div>
                  </div>
                  <span className="text-sm text-cyan">{task.progress}%</span>
                </div>
                <div className="progress-bar">
                  <div className="progress-fill" style={{ width: `${task.progress}%`, transition: 'width 0.3s ease-in-out' }}></div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Log window */}
      <section>
        <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
          <h2 className="section-title" style={{ margin: 0 }}>Worker Logs</h2>
          <button 
            className="btn btn-sm" 
            style={{ background: 'var(--bg-hover)', borderColor: 'var(--border-subtle)' }}
            onClick={async () => {
              try {
                await import('../api/client').then(m => m.clearWorkerLogs());
                setLogs(["Waiting for worker logs..."]);
              } catch (e) {
                console.error("Failed to clear logs", e);
              }
            }}
          >
            Clear Logs
          </button>
        </div>
        <div className="log-window" ref={logContainerRef} onScroll={handleScroll}>
          {logs.map((line, i) => (
            <div key={i} className="log-line">{line}</div>
          ))}
          <div className="log-cursor">▊</div>
        </div>
      </section>
    </div>
  );
}
