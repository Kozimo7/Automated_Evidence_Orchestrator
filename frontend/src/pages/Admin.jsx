import { useState, useEffect, useCallback } from 'react';
import MetricStrip from '../components/MetricStrip';
import ConfirmDialog from '../components/ConfirmDialog';
import { useToast } from '../components/ToastContext';
import {
  IconRefresh,
  IconAlert,
  IconCpu,
  IconAdmin,
  IconOrchestrator,
  IconTrash,
  IconPlug,
  IconExternalLink,
} from '../components/Icons';
import {
  getServiceHealth,
  getSystemSettings,
  getSystemInfo,
  getComputeSettings,
  updateComputeSettings,
  testColabConnection,
  nukeSystem,
} from '../api/client';
import './Admin.css';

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
  const { notify } = useToast();

  const [services, setServices] = useState({});
  const [settings, setSettings] = useState(null);
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastChecked, setLastChecked] = useState(null);

  // API Endpoint Checks
  const [apiChecks, setApiChecks] = useState({});
  const [checkingApis, setCheckingApis] = useState(false);

  // Dynamic Compute Mode (Local CPU vs Colab GPU)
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

  // Danger Zone System Wipe State
  const [showWipeDialog, setShowWipeDialog] = useState(false);
  const [isWiping, setIsWiping] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [healthData, settingsData, infoData] = await Promise.all([
        getServiceHealth(),
        getSystemSettings(),
        getSystemInfo(),
      ]);
      setServices(healthData.services || {});
      setSettings(settingsData);
      setInfo(infoData);
      setLastChecked(new Date());
      setError('');
    } catch (err) {
      setError('Unable to fetch infrastructure health from localhost:8000.');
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
    const interval = setInterval(loadData, 10000);
    return () => clearInterval(interval);
  }, [loadData, loadComputeSettings, runApiChecks]);

  async function handleSaveCompute(modeOverride, extraPayload = {}) {
    const previousMode = computeMode;
    const targetMode = typeof modeOverride === 'string' ? modeOverride : computeMode;
    if (typeof modeOverride === 'string') {
      setComputeMode(modeOverride);
    }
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
      const msg = `Saved — active compute mode is ${saved.compute_mode === 'colab' ? 'Colab (GPU)' : 'Local (CPU)'}.`;
      setComputeMessage({ type: 'success', text: msg });
      notify(msg, 'success');
      loadData();
    } catch (err) {
      setComputeMode(previousMode);
      setComputeMessage({ type: 'error', text: err.message });
      notify(`Failed to save compute settings: ${err.message}`, 'error');
    } finally {
      setSavingCompute(false);
    }
  }

  async function handleTestColab() {
    setTestingCompute(true);
    setComputeMessage(null);
    try {
      const payload = { colab_url: colabUrl.trim() };
      if (colabToken.trim()) payload.colab_auth_token = colabToken.trim();
      const res = await testColabConnection(payload);
      if (res.ok) {
        const models = res.ollama_models?.length ? res.ollama_models.join(', ') : 'none loaded yet';
        const msg = `Connected — GPU: ${res.gpu} · Whisper: ${res.whisper_model} · Ollama: ${res.ollama_status} (${models})`;
        setComputeMessage({ type: 'success', text: msg });
        notify('Colab GPU tunnel connection verified.', 'success');
      } else {
        const msg = `Connection failed: ${res.error}`;
        setComputeMessage({ type: 'error', text: msg });
        notify(msg, 'error');
      }
    } catch (err) {
      setComputeMessage({ type: 'error', text: err.message });
      notify(`Test connection failed: ${err.message}`, 'error');
    } finally {
      setTestingCompute(false);
    }
  }

  async function handleConfirmWipe() {
    setIsWiping(true);
    try {
      await nukeSystem();
      setShowWipeDialog(false);
      notify('System wipe complete — Neo4j, PostgreSQL, Storage, and Celery queues cleared.', 'success');
      await loadData();
    } catch (err) {
      console.error(err);
      notify(`System wipe failed: ${err.message}`, 'error');
    } finally {
      setIsWiping(false);
    }
  }

  const serviceEntries = Object.entries(services);
  const serviceCount = serviceEntries.length;
  const healthyCount = serviceEntries.filter(([, s]) => s.status === 'healthy').length;
  const apiUptime = info?.uptimes?.FastAPI || null;

  return (
    <div className="admin-page">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>System Admin</h1>
          <p>
            Live infrastructure health, Colab GPU compute routing, API endpoint latency, Ollama models, and environment settings.
          </p>
        </div>
        <div className="page-header-actions">
          {apiUptime && (
            <span className="uptime-chip mono">
              API UPTIME: {apiUptime}
            </span>
          )}
          {lastChecked && (
            <span className="panel-meta">
              CHECKED {lastChecked.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}
          <button type="button" className="btn btn-sm" onClick={loadData}>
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
          <button type="button" className="btn btn-sm" onClick={loadData}>
            Retry
          </button>
        </div>
      )}

      <MetricStrip
        items={[
          {
            label: 'Services Up',
            value: serviceCount ? `${healthyCount}/${serviceCount}` : '—',
            tone: serviceCount > 0 && healthyCount === serviceCount ? 'green' : serviceCount > 0 ? 'red' : 'neutral',
          },
          {
            label: 'Indexed Docs',
            value: info?.ingestion?.total !== undefined ? String(info.ingestion.total).padStart(2, '0') : '—',
            tone: 'neutral',
          },
          {
            label: 'Storage Used',
            value: info?.storage?.formatted || '—',
            tone: 'blue',
          },
          {
            label: 'Compute Target',
            value: computeLoaded ? (computeMode === 'colab' ? 'COLAB' : 'LOCAL') : '—',
            tone: computeLoaded && computeMode === 'colab' ? 'blue' : 'neutral',
          },
        ]}
      />

      {/* Service Health Timetable */}
      <section className="panel" style={{ marginBottom: 24 }} aria-label="Backing service health">
        <div className="panel-header">
          <h2 className="panel-title">
            <IconAdmin size={15} />
            <span>Infrastructure Service Health</span>
          </h2>
          <span className="panel-meta">
            {serviceCount > 0 ? `${healthyCount} OF ${serviceCount} OPERATIONAL` : 'AWAITING PROBE'}
          </span>
        </div>

        {loading ? (
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="skeleton-line" />
            <div className="skeleton-line" style={{ width: '85%' }} />
          </div>
        ) : serviceEntries.length === 0 ? (
          <div className="panel-body muted">No service telemetry returned.</div>
        ) : (
          <div className="health-grid">
            {serviceEntries.map(([name, svc]) => {
              const isHealthy = svc.status === 'healthy';
              const uptime = info?.uptimes?.[name];
              return (
                <div
                  key={name}
                  className={`health-cell ${isHealthy ? '' : 'health-cell-down'}`}
                >
                  <div className="health-cell-top">
                    <div className="health-name-wrap">
                      <span
                        className={`health-dot ${isHealthy ? 'dot-ok' : 'dot-fail'}`}
                        aria-hidden="true"
                      />
                      <span className="health-name">{name}</span>
                    </div>
                    <span className="mono health-uptime">{uptime || '—'}</span>
                  </div>
                  <div className="health-cell-bottom">
                    <span className={`mono health-state ${isHealthy ? 'state-ok' : 'state-fail'}`}>
                      {svc.status.toUpperCase()}
                    </span>
                    <span className="health-detail truncate" title={svc.detail}>
                      {svc.detail}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Dynamic Compute Mode (Local CPU vs Colab GPU) */}
      <section className="panel" style={{ marginBottom: 24 }} aria-label="Compute mode routing">
        <div className="panel-header compute-header">
          <h2 className="panel-title">
            <IconCpu size={15} />
            <span>Compute Mode — Local CPU vs. Colab GPU</span>
          </h2>
          <div className="segmented-toggle" role="group" aria-label="Select compute target">
            <button
              type="button"
              className={`seg-btn ${computeMode === 'local' ? 'seg-btn-active' : ''}`}
              onClick={() => handleSaveCompute('local')}
              disabled={savingCompute || !computeLoaded}
              aria-pressed={computeMode === 'local'}
            >
              Local (CPU)
            </button>
            <button
              type="button"
              className={`seg-btn ${computeMode === 'colab' ? 'seg-btn-active' : ''}`}
              onClick={() => handleSaveCompute('colab')}
              disabled={savingCompute || !computeLoaded || !colabUrl.trim()}
              title={!colabUrl.trim() ? 'Enter your Colab Tunnel URL first' : 'Switch to Colab GPU'}
              aria-pressed={computeMode === 'colab'}
            >
              Colab (GPU)
            </button>
          </div>
        </div>

        <div className="panel-body compute-body">
          <p className="muted" style={{ fontSize: '0.86rem' }}>
            Switch inference, OCR, and Whisper transcription dynamically between local hardware and a remote Google Colab GPU tunnel via Redis (takes effect immediately, no restart).
          </p>

          <div className="grid-2 compute-fields">
            <div>
              <label htmlFor="colab-url-input" className="field-label">
                Colab Tunnel URL (unified endpoint)
              </label>
              <input
                id="colab-url-input"
                type="url"
                className="input mono"
                value={colabUrl}
                onChange={(e) => setColabUrl(e.target.value)}
                placeholder="https://example.trycloudflare.com"
              />
            </div>

            <div>
              <label htmlFor="colab-token-input" className="field-label">
                Auth Token {hasAuthToken ? '(saved — blank keeps current)' : '(from Colab notebook)'}
              </label>
              <input
                id="colab-token-input"
                type="password"
                className="input mono"
                value={colabToken}
                onChange={(e) => setColabToken(e.target.value)}
                placeholder={hasAuthToken ? '••••••••••••' : 'Paste Bearer token'}
                autoComplete="off"
              />
            </div>
          </div>

          <div className="compute-footer-row">
            <div className="compute-options">
              <div className="compute-model-field">
                <label htmlFor="colab-model-input" className="field-label" style={{ marginBottom: 0 }}>
                  Colab LLM Model
                </label>
                <input
                  id="colab-model-input"
                  type="text"
                  className="input mono compute-model-input"
                  value={colabModel}
                  onChange={(e) => setColabModel(e.target.value)}
                  placeholder="gemma4:26b"
                />
              </div>

              <label className="compute-checkbox-label">
                <input
                  type="checkbox"
                  checked={fallbackToLocal}
                  onChange={(e) => setFallbackToLocal(e.target.checked)}
                />
                <span>Auto-fallback to local CPU/Ollama if Colab is unreachable</span>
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
                className="btn btn-sm"
                onClick={handleTestColab}
                disabled={testingCompute || !colabUrl.trim()}
              >
                {testingCompute ? 'Testing...' : 'Test Connection'}
              </button>
              <button
                type="button"
                className="btn btn-accent btn-sm"
                onClick={() => handleSaveCompute()}
                disabled={savingCompute}
              >
                {savingCompute ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </div>

          {computeMessage && (
            <div
              className={`notice-banner ${computeMessage.type === 'success' ? 'notice-success' : 'notice-error'}`}
              role="status"
            >
              <span>{computeMessage.text}</span>
            </div>
          )}
        </div>
      </section>

      {/* API Endpoints & Live Health Checks */}
      <section className="panel" style={{ marginBottom: 24 }} aria-label="API endpoints and live probes">
        <div className="panel-header">
          <h2 className="panel-title">
            <IconPlug size={15} />
            <span>API Endpoints &amp; Live Latency</span>
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={runApiChecks}
            disabled={checkingApis}
          >
            <IconRefresh size={13} />
            <span>{checkingApis ? 'Probing...' : 'Check All APIs'}</span>
          </button>
        </div>

        <div tabIndex={0} role="region" aria-label="API endpoint status table" className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Endpoint</th>
                <th scope="col">Path</th>
                <th scope="col" className="col-num">Status &amp; Latency</th>
                <th scope="col" className="col-num">Link</th>
              </tr>
            </thead>
            <tbody>
              {API_ENDPOINTS.map((ep) => {
                const check = apiChecks[ep.path];
                const stateTone = !ep.probe
                  ? 'neutral'
                  : !check
                    ? 'neutral'
                    : check.ok
                      ? 'ok'
                      : 'fail';
                return (
                  <tr key={ep.url}>
                    <td>
                      <div className="flex items-center gap-8">
                        <span
                          className={`health-dot ${
                            stateTone === 'ok'
                              ? 'dot-ok'
                              : stateTone === 'fail'
                                ? 'dot-fail'
                                : 'dot-idle'
                          }`}
                          aria-hidden="true"
                        />
                        <span style={{ fontWeight: 600 }}>{ep.label}</span>
                      </div>
                    </td>
                    <td className="mono muted" style={{ fontSize: '0.78rem' }}>
                      {ep.path}
                    </td>
                    <td className="col-num" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                      {ep.probe ? (
                        check ? (
                          <span className={check.ok ? 'state-ok' : 'state-fail'}>
                            {check.ok ? `${check.status} OK` : check.status} · {check.ms}ms
                          </span>
                        ) : (
                          <span className="muted">Pending...</span>
                        )
                      ) : (
                        <span className="muted">External UI</span>
                      )}
                    </td>
                    <td className="col-num">
                      <a
                        href={ep.url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-ghost btn-sm"
                      >
                        <span>Open</span>
                        <IconExternalLink size={12} />
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Telemetry & Configuration Grid */}
      <div className="grid-2" style={{ marginBottom: 24 }}>
        {/* Left Column: Knowledge Graph + Ollama Models */}
        <div className="admin-col">
          <section className="panel" aria-label="Neo4j knowledge graph telemetry">
            <div className="panel-header">
              <h2 className="panel-title">
                <IconOrchestrator size={15} />
                <span>Knowledge Graph (Neo4j)</span>
              </h2>
              {info?.graph && !info.graph.error && (
                <span className="panel-meta">
                  {info.graph.total_nodes || 0} NODES · {info.graph.total_edges || 0} EDGES
                </span>
              )}
            </div>
            <div className="panel-body">
              {info?.graph ? (
                info.graph.error ? (
                  <p style={{ color: 'var(--signal-red)', fontSize: '0.86rem' }}>{info.graph.error}</p>
                ) : (
                  <ul className="ledger-list" style={{ borderTop: 'none' }}>
                    {Object.entries(info.graph.by_label || {}).map(([label, count]) => (
                      <li key={label} className="ledger-row">
                        <span className="ledger-key">
                          <span className={`node-glyph glyph-${label.toLowerCase()}`} aria-hidden="true" />
                          <span>{label}</span>
                        </span>
                        <span className="mono ledger-val">{count}</span>
                      </li>
                    ))}
                    {Object.keys(info.graph.by_label || {}).length === 0 && (
                      <li className="muted" style={{ fontSize: '0.85rem', padding: '8px 0' }}>
                        Knowledge graph is currently empty.
                      </li>
                    )}
                  </ul>
                )
              ) : (
                <p className="muted" style={{ fontSize: '0.85rem' }}>Graph metrics unavailable.</p>
              )}
            </div>
          </section>

          <section className="panel" aria-label="Ollama LLM models">
            <div className="panel-header">
              <h2 className="panel-title">
                <IconCpu size={15} />
                <span>LLM Models (Ollama)</span>
              </h2>
              <span className="panel-meta">
                {info?.ollama_models?.length || 0} LOADED
              </span>
            </div>
            <div className="panel-body">
              {info?.ollama_models && info.ollama_models.length > 0 ? (
                <ul className="model-list">
                  {info.ollama_models.map((model) => {
                    const activeLlm = computeMode === 'colab' && colabUrl ? colabModel : settings?.ollama_model;
                    const isActive =
                      (activeLlm && model.name.includes(activeLlm)) ||
                      (settings?.ollama_embedding_model &&
                        model.name.includes(settings.ollama_embedding_model));
                    return (
                      <li key={model.name} className="model-row">
                        <div className="model-info">
                          <div className="model-name-row">
                            <span className="model-name">{model.name}</span>
                            {isActive && <span className="active-tag mono">ACTIVE</span>}
                          </div>
                          <span className="mono muted" style={{ fontSize: '0.73rem' }}>
                            {model.parameter_size} · {model.quantization}
                          </span>
                        </div>
                        <span className="mono model-size">{model.size_formatted}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="muted" style={{ fontSize: '0.85rem' }}>
                  No Ollama models detected on the active target or Ollama service is offline.
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Environment Configuration */}
        <section className="panel" aria-label="Runtime environment configuration">
          <div className="panel-header">
            <h2 className="panel-title">Runtime Environment</h2>
            <span className="panel-meta">READ-ONLY</span>
          </div>
          <div className="panel-body">
            {settings ? (
              <dl className="env-ledger">
                <EnvRow label="Storage Backend" value={settings.storage_backend?.toUpperCase()} />
                <EnvRow label="Max Upload Size" value={settings.max_upload_size_mb ? `${settings.max_upload_size_mb} MB` : '—'} />
                <EnvRow label="Whisper Model" value={`${settings.whisper_model} (${settings.whisper_device})`} />
                <EnvRow label="OCR Languages" value={settings.ocr_languages} />
                <EnvRow label="Local LLM Model" value={settings.ollama_model} />
                <EnvRow label="Embedding Model" value={settings.ollama_embedding_model} />
                <EnvRow label="Entity Limit" value={`${settings.max_extract_entities} / chunk`} />
                <EnvRow label="Claim Limit" value={`${settings.max_extract_claims} / chunk`} />
                <EnvRow label="Neo4j URI" value={settings.neo4j_uri} />
                {info?.celery_tasks_total !== undefined && (
                  <EnvRow label="Celery Tasks Executed" value={String(info.celery_tasks_total)} />
                )}
              </dl>
            ) : (
              <p className="muted" style={{ fontSize: '0.85rem' }}>Settings unavailable.</p>
            )}
          </div>
        </section>
      </div>

      {/* Danger Zone — Guarded System Wipe */}
      <section className="panel danger-panel" aria-label="Danger zone">
        <div className="panel-header danger-header">
          <h2 className="panel-title danger-title">
            <IconAlert size={15} />
            <span>Danger Zone — Full System Sanitization</span>
          </h2>
          <span className="panel-meta">IRREVERSIBLE</span>
        </div>
        <div className="panel-body danger-body">
          <div className="danger-copy">
            <h3>Wipe All Evidence, Databases &amp; Graph Topologies</h3>
            <p>
              Permanently purges every uploaded exhibit from storage, drops all PostgreSQL ingestion records, clears Neo4j graph nodes and relationships, and flushes pending Celery tasks.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => setShowWipeDialog(true)}
            disabled={isWiping}
          >
            <IconTrash size={15} />
            <span>Wipe Entire System</span>
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={showWipeDialog}
        title="Confirm Full System Wipe"
        description="This permanently destroys ALL evidence files in storage, all PostgreSQL ingestion rows, all Neo4j entities/claims/documents, and all active Celery queues. There is no undo."
        confirmLabel="Execute System Wipe"
        confirmPhrase="permanently delete"
        destructive
        busy={isWiping}
        onConfirm={handleConfirmWipe}
        onCancel={() => setShowWipeDialog(false)}
      />
    </div>
  );
}

function EnvRow({ label, value }) {
  return (
    <div className="env-row">
      <dt>{label}</dt>
      <dd className="mono">{value || '—'}</dd>
    </div>
  );
}
