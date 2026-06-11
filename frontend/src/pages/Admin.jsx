import { useState, useEffect, useCallback } from 'react';
import { getServiceHealth, getSystemSettings, getSystemInfo } from '../api/client';
import './MockPage.css';

export default function Admin() {
  const [services, setServices] = useState({});
  const [settings, setSettings] = useState(null);
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [healthData, settingsData, infoData] = await Promise.all([
        getServiceHealth(),
        getSystemSettings(),
        getSystemInfo()
      ]);
      setServices(healthData.services || {});
      setSettings(settingsData);
      setInfo(infoData);
      setLastChecked(new Date());
    } catch (err) {
      console.error('Failed to load admin data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 10000); // Poll every 10s
    return () => clearInterval(interval);
  }, [loadData]);

  const serviceCount = Object.keys(services).length;
  const healthyCount = Object.values(services).filter(s => s.status === 'healthy').length;

  return (
    <div className="animate-in">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>System Admin</h1>
          <p>Live service health monitoring and environment details</p>
        </div>
        {info?.uptime && (
          <div className="text-right">
            <div className="text-xs text-muted">API Uptime</div>
            <div className="font-mono text-sm" style={{ color: 'var(--accent-cyan)' }}>{info.uptime.formatted}</div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
        <h3 className="detail-section-title" style={{ margin: 0 }}>🩺 Service Health</h3>
        <div className="flex items-center gap-12">
          {lastChecked && (
            <span className="text-xs text-muted">
              Last checked: {lastChecked.toLocaleTimeString()}
            </span>
          )}
          <button className="btn btn-ghost btn-sm" onClick={loadData}>
            ↻ Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div className="empty-state" style={{ padding: 32, marginBottom: 28 }}>
          <div className="spinner" style={{ width: 24, height: 24, margin: '0 auto' }}></div>
          <p style={{ marginTop: 12 }} className="text-muted">Loading system data...</p>
        </div>
      ) : (
        <>
          {/* Service Health */}
          <div className="card" style={{ marginBottom: 28 }}>
            <div style={{ marginBottom: 16 }}>
              <span className="text-sm" style={{
                color: healthyCount === serviceCount ? 'var(--status-completed)' : 'var(--status-failed)',
                fontWeight: 600,
              }}>
                {healthyCount}/{serviceCount} services operational
              </span>
            </div>
            <div className="grid-3" style={{ gap: 12 }}>
              {Object.entries(services).map(([name, svcInfo]) => (
                <HealthItem 
                  key={name} 
                  name={name} 
                  status={svcInfo.status} 
                  detail={svcInfo.detail} 
                  uptime={info?.uptimes?.[name]}
                />
              ))}
            </div>
          </div>

          <div className="grid-2" style={{ gap: 20, marginBottom: 28 }}>
            {/* System Stats Overview */}
            <div className="card">
              <h3 className="detail-section-title">📊 System Stats</h3>
              {info?.ingestion ? (
                <div className="grid-2" style={{ gap: 12 }}>
                  <StatBox label="Total Documents" value={info.ingestion.total || 0} />
                  <StatBox label="Completed" value={info.ingestion.completed || 0} color="var(--status-completed)" />
                  <StatBox label="Processing" value={info.ingestion.processing || 0} color="var(--accent-cyan)" />
                  <StatBox label="Failed" value={info.ingestion.failed || 0} color="var(--status-failed)" />
                </div>
              ) : (
                <div className="text-muted text-sm">Stats unavailable</div>
              )}
              
              {info?.storage && !info.storage.error && (
                <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border-subtle)' }}>
                  <div className="flex justify-between items-center" style={{ marginBottom: 8 }}>
                    <span className="text-sm text-muted">Total Storage Used</span>
                    <span className="font-mono text-sm font-semibold">{info.storage.formatted}</span>
                  </div>
                  {info.celery_tasks_total !== undefined && (
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted">Celery Tasks Executed</span>
                      <span className="font-mono text-sm font-semibold">{info.celery_tasks_total}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Neo4j Graph Summary */}
            <div className="card">
              <h3 className="detail-section-title">🕸️ Knowledge Graph</h3>
              {info?.graph ? (
                info.graph.error ? (
                  <div className="text-sm" style={{ color: 'var(--status-failed)' }}>{info.graph.error}</div>
                ) : (
                  <>
                    <div className="flex justify-between" style={{ marginBottom: 16 }}>
                      <StatBox label="Total Nodes" value={info.graph.total_nodes || 0} />
                      <StatBox label="Total Edges" value={info.graph.total_edges || 0} />
                    </div>
                    <div className="text-xs text-muted" style={{ marginBottom: 8 }}>Nodes by Label:</div>
                    <div className="flex flex-col" style={{ gap: 8 }}>
                      {Object.entries(info.graph.by_label || {}).map(([label, count]) => (
                        <div key={label} className="flex justify-between items-center text-sm" style={{ background: 'var(--bg-deep)', padding: '6px 10px', borderRadius: 4 }}>
                          <span style={{ color: 'var(--accent-purple)' }}>{label}</span>
                          <span className="font-mono">{count}</span>
                        </div>
                      ))}
                      {Object.keys(info.graph.by_label || {}).length === 0 && (
                        <div className="text-muted text-sm text-center py-2">Graph is empty</div>
                      )}
                    </div>
                  </>
                )
              ) : (
                <div className="text-muted text-sm">Graph data unavailable</div>
              )}
            </div>
          </div>

          <div className="grid-2" style={{ gap: 20, marginBottom: 28 }}>
            {/* Ollama Models */}
            <div className="card">
              <h3 className="detail-section-title">🤖 Local LLM Models</h3>
              {info?.ollama_models?.length > 0 ? (
                <div className="flex flex-col" style={{ gap: 8 }}>
                  {info.ollama_models.map((model) => (
                    <div key={model.name} className="flex justify-between items-center text-sm" style={{ background: 'var(--bg-deep)', padding: '8px 12px', borderRadius: 4, borderLeft: model.name.includes(settings?.ollama_model) || model.name.includes(settings?.ollama_embedding_model) ? '3px solid var(--accent-cyan)' : '3px solid transparent' }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>{model.name}</div>
                        <div className="text-xs text-muted">{model.parameter_size} • {model.quantization}</div>
                      </div>
                      <div className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>{model.size_formatted}</div>
                    </div>
                  ))}
                  <div className="text-xs text-muted mt-2 text-center">Highlighted models are currently active in settings</div>
                </div>
              ) : (
                <div className="text-muted text-sm">No models found or Ollama is offline</div>
              )}
            </div>

            {/* Current Environment */}
            <div className="card">
              <h3 className="detail-section-title">⚙️ Environment Configuration</h3>
              {settings ? (
                <div className="flex flex-col" style={{ gap: 10 }}>
                  <EnvRow label="Storage Backend" value={settings.storage_backend.toUpperCase()} />
                  <EnvRow label="Whisper Model" value={`${settings.whisper_model} (${settings.whisper_device})`} />
                  <EnvRow label="OCR Languages" value={settings.ocr_languages} />
                  <EnvRow label="Entity Extraction Limit" value={`${settings.max_extract_entities} per chunk`} />
                  <EnvRow label="Claim Extraction Limit" value={`${settings.max_extract_claims} per chunk`} />
                  <EnvRow label="Neo4j URI" value={settings.neo4j_uri} />
                </div>
              ) : (
                <div className="text-muted text-sm">Settings unavailable</div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function HealthItem({ name, status, detail, uptime }) {
  const isHealthy = status === 'healthy';
  const color = isHealthy ? 'var(--status-completed)' : 'var(--status-failed)';
  return (
    <div className="health-item card" style={{ borderColor: isHealthy ? 'transparent' : 'var(--status-failed)' }}>
      <span className="health-dot" style={{ background: color, boxShadow: `0 0 8px ${color}` }}></span>
      <div style={{ minWidth: 0, width: '100%' }}>
        <div className="flex justify-between items-center">
          <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{name}</div>
          {uptime && <div className="text-xs font-mono text-muted">{uptime}</div>}
        </div>
        <div className="text-xs" style={{ color, textTransform: 'capitalize' }}>{status}</div>
        <div className="text-xs text-muted truncate" style={{ marginTop: 2 }} title={detail}>{detail}</div>
      </div>
    </div>
  );
}

function StatBox({ label, value, color = 'var(--text-primary)' }) {
  return (
    <div style={{ background: 'var(--bg-deep)', padding: '12px 16px', borderRadius: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span className="text-xs text-muted uppercase tracking-wider font-semibold">{label}</span>
      <span className="font-mono text-xl font-bold" style={{ color }}>{value}</span>
    </div>
  );
}

function EnvRow({ label, value }) {
  return (
    <div className="flex justify-between items-center text-sm" style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: 8 }}>
      <span className="text-muted">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}
