import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import DropZone from '../components/DropZone';
import MetricStrip from '../components/MetricStrip';
import StatusBadge from '../components/StatusBadge';
import { useInvestigation } from '../components/InvestigationContext';
import { useToast } from '../components/ToastContext';
import {
  FileTypeIcon,
  IconUpload,
  IconOrchestrator,
  IconDossier,
  IconArrowRight,
  IconCopy,
  IconCheck,
  IconVault,
  IconAlert,
  IconRefresh,
  IconFolder,
} from '../components/Icons';
import { uploadFiles, listEvidence, getStats, getSystemInfo, retryEvidence } from '../api/client';
import './Dashboard.css';

function formatTimestamp(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const {
    activeInvestigationId,
    activeInvestigation,
    refreshInvestigations,
  } = useInvestigation();
  const uploadInputRef = useRef(null);

  const [files, setFiles] = useState([]);
  const [stats, setStats] = useState({ total: 0, by_status: {}, by_type: {} });
  const [sysInfo, setSysInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const filters =
        activeInvestigationId && activeInvestigationId !== 'all'
          ? { investigation_id: activeInvestigationId }
          : {};
      const [filesData, statsData, infoData] = await Promise.all([
        listEvidence(filters),
        getStats(activeInvestigationId),
        getSystemInfo(activeInvestigationId).catch(() => null),
      ]);
      setFiles(Array.isArray(filesData) ? filesData : []);
      setStats(statsData || { total: 0, by_status: {}, by_type: {} });
      setSysInfo(infoData);
      setApiError('');
      setLastUpdated(new Date());
    } catch (err) {
      setApiError('Unable to reach the local Evidence Orchestrator API at localhost:8000.');
      console.error('Failed to load dashboard data:', err);
    } finally {
      setLoading(false);
    }
  }, [activeInvestigationId]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, [loadData]);

  async function handleUpload(selectedFiles) {
    setIsUploading(true);
    try {
      const result = await uploadFiles(selectedFiles, activeInvestigationId);
      notify(
        result.summary_message ||
          `Uploaded ${selectedFiles.length} file(s)${activeInvestigation ? ` into ${activeInvestigation.name}` : ''}.`,
        'success'
      );
      await Promise.all([loadData(), refreshInvestigations()]);
    } catch (err) {
      notify('Upload failed. Verify that the FastAPI ingestion service is running.', 'error');
      console.error(err);
    } finally {
      setIsUploading(false);
    }
  }

  async function handleCopyHash(e, file) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(file.file_hash);
      setCopiedId(file.id);
      notify(`Copied SHA-256 hash for ${file.file_name}`, 'info', 2500);
      setTimeout(() => setCopiedId((prev) => (prev === file.id ? null : prev)), 1800);
    } catch {
      notify('Clipboard unavailable in this browser context.', 'error');
    }
  }

  async function handleRetry(e, file) {
    e.stopPropagation();
    try {
      await retryEvidence(file.id);
      notify(`Re-queued "${file.file_name}" for processing.`, 'success');
      await loadData();
    } catch (err) {
      notify(`Retry failed: ${err.message}`, 'error');
    }
  }

  const completedCount = stats.by_status?.COMPLETED || 0;
  const activeCount = (stats.by_status?.PENDING || 0) + (stats.by_status?.PROCESSING || 0);
  const failedCount = stats.by_status?.FAILED || 0;
  const typeEntries = Object.entries(stats.by_type || {}).sort((a, b) => b[1] - a[1]);
  const maxTypeCount = typeEntries.length > 0 ? typeEntries[0][1] : 1;

  const graphSummary = sysInfo?.graph && !sysInfo.graph.error ? sysInfo.graph : null;

  return (
    <div className="overview-page">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Overview &amp; Evidence Dispatch</h1>
          <p>
            Local-first evidence intake, SHA-256 provenance verification, and Neo4j GraphRAG pipeline status
            {activeInvestigation ? ` — scoped to ${activeInvestigation.name}` : ''}.
          </p>
        </div>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn"
            onClick={() => navigate('/dossier')}
          >
            <IconDossier size={15} />
            <span>Case Dossier</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => navigate('/orchestrator')}
          >
            <IconOrchestrator size={15} />
            <span>Orchestrator</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isUploading}
            onClick={() => {
              uploadInputRef.current?.click();
            }}
          >
            <IconUpload size={15} />
            <span>{isUploading ? 'Uploading...' : 'Upload Evidence'}</span>
          </button>
        </div>
      </header>

      {apiError && (
        <div className="notice-banner notice-error" role="alert" style={{ marginBottom: 20 }}>
          <div className="flex items-center gap-8">
            <IconAlert size={16} />
            <span>{apiError}</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={loadData}>
            Retry
          </button>
        </div>
      )}

      <MetricStrip
        items={[
          { label: 'Total Files', value: String(stats.total || 0).padStart(2, '0'), tone: 'neutral' },
          { label: 'Completed', value: String(completedCount).padStart(2, '0'), tone: 'green' },
          { label: 'Active Queue', value: String(activeCount).padStart(2, '0'), tone: 'blue' },
          { label: 'Failed', value: String(failedCount).padStart(2, '0'), tone: failedCount > 0 ? 'red' : 'neutral' },
        ]}
      />

      <div className="overview-split">
        {/* Left: Intake + Recent Docket */}
        <section className="panel overview-docket" aria-label="Evidence intake and recent docket">
          <div className="panel-header">
            <h2 className="panel-title">Recent Evidence Docket</h2>
            <div className="flex items-center gap-12">
              {lastUpdated && (
                <span className="panel-meta">
                  SYNC {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => navigate('/files')}
              >
                <span>All Vault</span>
                <IconArrowRight size={14} />
              </button>
            </div>
          </div>

          <div className="overview-drop-wrap">
            <div className="flex items-center gap-6 mono muted" style={{ fontSize: '0.72rem', marginBottom: 8 }}>
              <IconFolder size={13} />
              <span>
                TARGET PROJECT:{' '}
                <strong style={{ color: 'var(--ink-primary)' }}>
                  {activeInvestigation
                    ? activeInvestigation.name
                    : 'Unassigned (select an investigation in the sidebar to auto-assign)'}
                </strong>
              </span>
            </div>
            <DropZone
              onUpload={handleUpload}
              isUploading={isUploading}
              inputRef={uploadInputRef}
            />
          </div>

          {loading ? (
            <div className="overview-skeleton">
              <div className="skeleton-line" style={{ width: '100%' }} />
              <div className="skeleton-line" style={{ width: '92%' }} />
              <div className="skeleton-line" style={{ width: '96%' }} />
              <div className="skeleton-line" style={{ width: '88%' }} />
            </div>
          ) : files.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <IconVault size={28} />
              </div>
              <h3>No evidence files in this investigation yet</h3>
              <p>
                Drop PDFs, office documents, spreadsheets, emails, photos, or recordings above to begin local normalization and graph extraction.
              </p>
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Recent evidence files"
              className="table-scroll"
            >
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Document</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="col-num">Entities / Claims</th>
                    <th scope="col" className="col-num">SHA-256</th>
                    <th scope="col" className="col-num">Ingested</th>
                  </tr>
                </thead>
                <tbody>
                  {files.slice(0, 10).map((file) => (
                    <tr
                      key={file.id}
                      className="row-interactive"
                      tabIndex={0}
                      onClick={() => navigate(`/files/${file.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          navigate(`/files/${file.id}`);
                        }
                      }}
                    >
                      <td>
                        <div className="docket-filename">
                          <span className="docket-file-icon">
                            <FileTypeIcon type={file.file_type} size={15} />
                          </span>
                          <span className="truncate" title={file.file_name}>
                            {file.file_name}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="flex items-center gap-8">
                          <StatusBadge status={file.status} />
                          {(file.status === 'PROCESSING' || file.status === 'PENDING') &&
                            typeof file.progress === 'number' && (
                              <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--platform-blue)', fontWeight: 600 }}>
                                {file.progress}%
                              </span>
                            )}
                          {file.status === 'FAILED' && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ padding: '2px 7px', fontSize: '0.74rem' }}
                              onClick={(e) => handleRetry(e, file)}
                              title={file.error || 'Retry failed processing'}
                            >
                              <IconRefresh size={12} />
                              <span>Retry</span>
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="col-num">
                        {file.status === 'COMPLETED' ? (
                          <span className="mono" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                            {file.entity_count ?? 0}E · {file.claim_count ?? 0}C
                          </span>
                        ) : (
                          <span className="muted mono">—</span>
                        )}
                      </td>
                      <td className="col-num">
                        <button
                          type="button"
                          className="hash-copy-btn mono"
                          onClick={(e) => handleCopyHash(e, file)}
                          title={`Copy full SHA-256: ${file.file_hash}`}
                          aria-label={`Copy SHA-256 hash for ${file.file_name}`}
                        >
                          <span>{file.file_hash.slice(0, 12)}</span>
                          {copiedId === file.id ? (
                            <IconCheck size={12} />
                          ) : (
                            <IconCopy size={12} />
                          )}
                        </button>
                      </td>
                      <td className="col-num muted" style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                        {formatTimestamp(file.uploaded_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right: Graph & Format Telemetry */}
        <aside className="overview-aside">
          <section className="panel" aria-label="Knowledge graph telemetry">
            <div className="panel-header">
              <h2 className="panel-title">Knowledge Graph Summary</h2>
              <span className="panel-meta">NEO4J</span>
            </div>
            <div className="panel-body">
              {graphSummary ? (
                <>
                  <div className="aside-pair">
                    <div className="aside-stat">
                      <span className="aside-stat-label">Total Nodes</span>
                      <span className="aside-stat-value mono">{graphSummary.total_nodes || 0}</span>
                    </div>
                    <div className="aside-stat">
                      <span className="aside-stat-label">Relationships</span>
                      <span className="aside-stat-value mono">{graphSummary.total_edges || 0}</span>
                    </div>
                  </div>
                  {Object.keys(graphSummary.by_label || {}).length > 0 ? (
                    <ul className="ledger-list">
                      {Object.entries(graphSummary.by_label).map(([label, count]) => (
                        <li key={label} className="ledger-row">
                          <span className="ledger-key">
                            <span
                              className={`node-glyph glyph-${label.toLowerCase()}`}
                              aria-hidden="true"
                            />
                            <span>{label}</span>
                          </span>
                          <span className="mono ledger-val">{count}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted" style={{ fontSize: '0.84rem', marginTop: 10 }}>
                      Graph contains no nodes in this scope yet. Upload and complete a file to populate entities and claims.
                    </p>
                  )}
                </>
              ) : (
                <p className="muted" style={{ fontSize: '0.85rem' }}>
                  Connect to the local API and Neo4j instance to inspect live entity, claim, and document counts.
                </p>
              )}
              <div className="aside-actions">
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  onClick={() => navigate('/dossier')}
                >
                  <span>Case Dossier</span>
                  <IconArrowRight size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => navigate('/orchestrator')}
                >
                  <span>Orchestrator</span>
                </button>
              </div>
            </div>
          </section>

          <section className="panel" aria-label="Evidence by format">
            <div className="panel-header">
              <h2 className="panel-title">Format Breakdown</h2>
              <span className="panel-meta">{typeEntries.length} TYPES</span>
            </div>
            <div className="panel-body">
              {typeEntries.length === 0 ? (
                <p className="muted" style={{ fontSize: '0.85rem' }}>
                  No ingested formats recorded yet.
                </p>
              ) : (
                <ul className="format-bars">
                  {typeEntries.map(([type, count]) => (
                    <li key={type} className="format-bar-row">
                      <div className="format-bar-head">
                        <span className="format-bar-name">
                          <FileTypeIcon type={type} size={14} />
                          <span>{type}</span>
                        </span>
                        <span className="mono format-bar-count">{count}</span>
                      </div>
                      <div className="format-bar-track" aria-hidden="true">
                        <div
                          className="format-bar-fill"
                          style={{ width: `${Math.max((count / maxTypeCount) * 100, 6)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
