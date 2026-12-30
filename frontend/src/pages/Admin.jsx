import { useState, useEffect, useCallback } from 'react';
import {
  getServiceHealth,
  getSystemSettings,
  getSystemInfo,
  getComputeSettings,
  updateComputeSettings,
  testColabConnection,
} from '../api/client';
import './MockPage.css';

const API_ENDPOINTS = [
  { label: 'API Health', path: '/health', url: 'http://localhost:8000/health', probe: true },
  { label: 'Service Health', path: '/health/services', url: 'http://localhost:8000/health/services', probe: true },
  { label: 'System Settings', path: '/system/settings', url: 'http://localhost:8000/system/settings', probe: true },
  { label: 'System Info', path: '/system/info', url: 'http://localhost:8000/system/info', probe: true },
  { label: 'Compute Settings', path: '/api/v1/admin/compute-settings', url: 'http://localhost:8000/api/v1/admin/compute-settings', probe: true },
  { label: 'Evidence List & Progress', path: '/api/v1/ingest/', url: 'http://localhost:8000/api/v1/ingest/', probe: true },
  { label: 'Ingestion Stats', path: '/api/v1/ingest/stats', url: 'http://localhost:8000/api/v1/ingest/stats', probe: true },
  { label: 'Worker Status & Logs', path: '/api/v1/ingest/worker-status', url: 'http://localhost:8000/api/v1/ingest/worker-status', probe: true },
  { label: 'FastAPI Swagger Docs', path: '/docs', url: 'http://localhost:8000/docs', probe: false },
  { label: 'Neo4j Browser', path: 'bolt://localhost:7687', url: 'http://localhost:7474', probe: false },
  { label: 'Local Ollama API', path: ':11434/api/tags', url: 'http://localhost:11434/api/tags', probe: false },
];

export default function Admin() {
  const [services, setServices] = useState({});
  const [settings, setSettings] = useState(null);
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState(null);
  const [apiChecks, setApiChecks] = useState({});
  const [checkingApis, setCheckingApis] = useState(false);

  // Compute Mode (Colab GPU by default, auto-fallback to local CPU)
  const [computeMode, setComputeMode] = useState('colab');
  const [colabUrl, setColabUrl] = useState('');
  const [colabToken, setColabToken] = useState('');
  const [hasAuthToken, setHasAuthToken] = useState(false);
  const [colabModel, setColabModel] = useState('gemma4:26b');
  const [fallbackToLocal, setFallbackToLocal] = useState(true);
  const [computeLoaded, setComputeLoaded] = useState(false);
  const [savingCompute, setSavingCompute] = useState(false);
  const [testingCompute, setTestingCompute] = useState(false);
  const [computeMessage, setComputeMessage] = useState(null);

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

  const loadComputeSettings = useCallback(async () => {
    try {
      const cs = await getComputeSettings();
      setComputeMode(cs.compute_mode || 'local');
      setColabUrl(cs.colab_url || '');
      setColabModel(cs.colab_ollama_model || 'gemma4:26b');
      setFallbackToLocal(cs.fallback_to_local !== false);
      setHasAuthToken(Boolean(cs.has_auth_token));
      setComputeLoaded(true);
    } catch (err) {
      console.error('Failed to load compute settings:', err);
    }
  }, []);

  const runApiChecks = useCallback(async () => {
    setCheckingApis(true);
    const probeTargets = API_ENDPOINTS.filter((ep) => ep.probe);
    const entries = await Promise.all(
      probeTargets.map(async (ep) => {
        const start = performance.now();
        try {
          const res = await fetch(ep.url);
          const ms = Math.round(performance.now() - start);
          return [ep.path, { ok: res.ok, status: res.status, ms }];
        } catch (err) {
          const ms = Math.round(performance.now() - start);
          return [ep.path, { ok: false, status: 'ERR', ms, error: err.message }];
        }
      })
    );
    setApiChecks(Object.fromEntries(entries));
    setCheckingApis(false);
  }, []);

  useEffect(() => {
    loadData();
    loadComputeSettings();
    runApiChecks();
    const interval = setInterval(loadData, 10000); // Poll every 10s
    return () => clearInterval(interval);
  }, [loadData, loadComputeSettings, runApiChecks]);

  const handleSaveCompute = async (modeOverride, extraPayload = {}) => {
    const targetMode = typeof modeOverride === 'string' ? modeOverride : computeMode;
    setSavingCompute(true);
    setComputeMessage(null);
    try {
      const payload = {
        compute_mode: targetMode,
        colab_url: colabUrl.trim(),
        colab_ollama_model: colabModel.trim() || 'gemma4:26b',
        fallback_to_local: fallbackToLocal,
        ...extraPayload,
      };
      if (!extraPayload.clear_auth_token && colabToken.trim()) {
        payload.colab_auth_token = colabToken.trim();
      }
      const saved = await updateComputeSettings(payload);
      setComputeMode(saved.compute_mode);
      setColabUrl(saved.colab_url);
      setColabModel(saved.colab_ollama_model);
      setFallbackToLocal(Boolean(saved.fallback_to_local));
      setHasAuthToken(Boolean(saved.has_auth_token));
      setColabToken('');
      setComputeMessage({
        type: 'success',
        text: `Saved — active mode is ${saved.compute_mode === 'colab' ? 'Colab (GPU)' : 'Local (CPU)'}.`,
      });
      loadData();
    } catch (err) {
      setComputeMessage({ type: 'error', text: err.message });
    } finally {
      setSavingCompute(false);
    }
  };

  const handleTestColab = async () => {
    setTestingCompute(true);
    setComputeMessage(null);
    try {
      const payload = { colab_url: colabUrl.trim() };
      if (colabToken.trim()) payload.colab_auth_token = colabToken.trim();
      const res = await testColabConnection(payload);
      if (res.ok) {
        const models = res.ollama_models?.length ? res.ollama_models.join(', ') : 'none loaded yet';
        setComputeMessage({
          type: 'success',
          text: `Connected! GPU: ${res.gpu} • Whisper: ${res.whisper_model} • Ollama: ${res.ollama_status} (${models})`,
        });
      } else {
        setComputeMessage({ type: 'error', text: `Connection failed: ${res.error}` });
      }
    } catch (err) {
      setComputeMessage({ type: 'error', text: err.message });
    } finally {
      setTestingCompute(false);
    }
  };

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

          {/* Compute Mode (Local CPU vs Colab GPU) */}
          <div className="card" style={{ marginBottom: 28 }}>
            <div className="flex items-center justify-between" style={{ marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h3 className="detail-section-title" style={{ margin: 0 }}>🚀 Compute Mode</h3>
                <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                  Switch dynamically between local CPU/Ollama and a remote Google Colab GPU tunnel (no Docker restart required)
                </div>
              </div>
              <div className="flex items-center gap-8" style={{ background: 'var(--bg-deep)', padding: 4, borderRadius: 8 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${computeMode === 'local' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => { setComputeMode('local'); handleSaveCompute('local'); }}
                  disabled={savingCompute || !computeLoaded}
                >
                  Local (CPU)
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${computeMode === 'colab' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => { setComputeMode('colab'); handleSaveCompute('colab'); }}
                  disabled={savingCompute || !computeLoaded || !colabUrl.trim()}
                  title={!colabUrl.trim() ? 'Enter your Colab Tunnel URL first' : 'Switch to Colab GPU'}
                >
                  Colab (GPU)
                </button>
              </div>
            </div>

            <div className="grid-2" style={{ gap: 12, marginBottom: 12 }}>
              <label className="flex flex-col" style={{ gap: 6 }}>
                <span className="text-xs text-muted">Colab Tunnel URL (single unified URL)</span>
                <input
                  type="text"
                  value={colabUrl}
                  onChange={(e) => setColabUrl(e.target.value)}
                  placeholder="https://example.trycloudflare.com"
                  style={{
                    background: 'var(--bg-deep)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 6,
                    padding: '8px 12px',
                    color: 'var(--text-primary)',
                    fontFamily: 'monospace',
                    fontSize: '0.85rem',
                  }}
                />
              </label>

              <label className="flex flex-col" style={{ gap: 6 }}>
                <span className="text-xs text-muted">
                  Auth Token {hasAuthToken ? '(saved — leave blank to keep)' : '(from Colab notebook)'}
                </span>
                <input
                  type="password"
                  value={colabToken}
                  onChange={(e) => setColabToken(e.target.value)}
                  placeholder={hasAuthToken ? '••••••••••••' : 'Paste Bearer token'}
                  style={{
                    background: 'var(--bg-deep)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 6,
                    padding: '8px 12px',
                    color: 'var(--text-primary)',
                    fontFamily: 'monospace',
                    fontSize: '0.85rem',
                  }}
                />
              </label>
            </div>

            <div className="flex items-center justify-between" style={{ gap: 12, flexWrap: 'wrap' }}>
              <div className="flex items-center gap-16" style={{ flexWrap: 'wrap' }}>
                <label className="flex items-center gap-8">
                  <span className="text-xs text-muted">Colab LLM Model:</span>
                  <input
                    type="text"
                    value={colabModel}
                    onChange={(e) => setColabModel(e.target.value)}
                    placeholder="gemma4:26b"
                    style={{
                      background: 'var(--bg-deep)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 6,
                      padding: '6px 10px',
                      color: 'var(--text-primary)',
                      fontFamily: 'monospace',
                      fontSize: '0.8rem',
                      width: 170,
                    }}
                  />
                </label>

                <label className="flex items-center gap-8 text-xs text-muted" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={fallbackToLocal}
                    onChange={(e) => setFallbackToLocal(e.target.checked)}
                  />
                  Auto-fallback to local CPU/Ollama if Colab is unreachable
                </label>
              </div>

              <div className="flex items-center gap-8">
                {hasAuthToken && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleSaveCompute(undefined, { clear_auth_token: true })}
                    disabled={savingCompute}
                  >
                    Clear Token
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleTestColab}
                  disabled={testingCompute || !colabUrl.trim()}
                >
                  {testingCompute ? 'Testing...' : 'Test Connection'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleSaveCompute()}
                  disabled={savingCompute}
                >
                  {savingCompute ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </div>

            {computeMessage && (
              <div
                className="text-xs"
                style={{
                  marginTop: 12,
                  padding: '8px 12px',
                  borderRadius: 6,
                  background: 'var(--bg-deep)',
                  color: computeMessage.type === 'success' ? 'var(--status-completed)' : 'var(--status-failed)',
                }}
              >
                {computeMessage.text}
              </div>
            )}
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

          {/* API Endpoints & Live Health Checks */}
          <div className="card" style={{ marginBottom: 28 }}>
            <div className="flex items-center justify-between" style={{ marginBottom: 14 }}>
              <div>
                <h3 className="detail-section-title" style={{ margin: 0 }}>🔌 API Endpoints & Live Checks</h3>
                <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                  Live status & latency for every backend API and external service URL
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={runApiChecks}
                disabled={checkingApis}
              >
                {checkingApis ? 'Checking...' : '↻ Check All APIs'}
              </button>
            </div>
            <div className="flex flex-col" style={{ gap: 8 }}>
              {API_ENDPOINTS.map((ep) => {
                const check = apiChecks[ep.path];
                const badgeColor = !ep.probe
                  ? 'var(--text-secondary)'
                  : !check
                    ? 'var(--text-muted)'
                    : check.ok
                      ? 'var(--status-completed)'
                      : 'var(--status-failed)';
                return (
                  <div
                    key={ep.url}
                    className="flex items-center justify-between text-sm"
                    style={{ background: 'var(--bg-deep)', padding: '8px 12px', borderRadius: 6, gap: 12 }}
                  >
                    <div className="flex items-center gap-12" style={{ minWidth: 0 }}>
                      <span
                        className="health-dot"
                        style={{
                          background: badgeColor,
                          width: 8,
                          height: 8,
                          flexShrink: 0,
                          boxShadow: check?.ok ? `0 0 6px ${badgeColor}` : 'none',
                        }}
                      />
                      <span style={{ fontWeight: 600 }}>{ep.label}</span>
                      <span className="font-mono text-xs text-muted truncate">{ep.path}</span>
                    </div>
                    <div className="flex items-center gap-12" style={{ flexShrink: 0 }}>
                      {ep.probe && check && (
                        <span className="font-mono text-xs" style={{ color: badgeColor }}>
                          {check.ok ? `${check.status} OK` : check.status} • {check.ms}ms
                        </span>
                      )}
                      <a
                        href={ep.url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                      >
                        Open ↗
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid-2" style={{ gap: 20, marginBottom: 28 }}>
            {/* Ollama Models */}
            <div className="card">
              <h3 className="detail-section-title">
                {computeMode === 'colab' && colabUrl ? '🤖 Colab GPU Models' : '🤖 Local LLM Models'}
              </h3>
              {info?.ollama_models?.length > 0 ? (
                <div className="flex flex-col" style={{ gap: 8 }}>
                  {info.ollama_models.map((model) => {
                    const activeLlm = computeMode === 'colab' && colabUrl ? colabModel : settings?.ollama_model;
                    const isActive =
                      (activeLlm && model.name.includes(activeLlm)) ||
                      (settings?.ollama_embedding_model && model.name.includes(settings.ollama_embedding_model));
                    return (
                    <div key={model.name} className="flex justify-between items-center text-sm" style={{ background: 'var(--bg-deep)', padding: '8px 12px', borderRadius: 4, borderLeft: isActive ? '3px solid var(--accent-cyan)' : '3px solid transparent' }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>{model.name}</div>
                        <div className="text-xs text-muted">{model.parameter_size} • {model.quantization}</div>
                      </div>
                      <div className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>{model.size_formatted}</div>
                    </div>
                    );
                  })}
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
