import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import StatusBadge from '../components/StatusBadge';
import PipelineProgress from '../components/PipelineProgress';
import ConfirmDialog from '../components/ConfirmDialog';
import { useToast } from '../components/ToastContext';
import {
  FileTypeIcon,
  IconArrowLeft,
  IconDownload,
  IconOrchestrator,
  IconTrash,
  IconCopy,
  IconCheck,
  IconAlert,
  IconArrowRight,
  IconRefresh,
} from '../components/Icons';
import {
  getEvidence,
  getEvidenceJson,
  getEvidenceDownloadUrl,
  deleteEvidence,
  triggerGraphIngest,
  retryEvidence,
} from '../api/client';
import './EvidenceDetail.css';

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '—';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export default function EvidenceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();

  const [evidence, setEvidence] = useState(null);
  const [jsonData, setJsonData] = useState(null);
  const [textContent, setTextContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState('transcript');
  const [expandedChunks, setExpandedChunks] = useState(() => new Set());
  const [copiedKey, setCopiedKey] = useState('');

  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isReingesting, setIsReingesting] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);

  const loadEvidence = useCallback(async () => {
    try {
      const data = await getEvidence(id);
      setEvidence(data);
      setError('');

      if (data.status === 'COMPLETED') {
        try {
          const json = await getEvidenceJson(id);
          setJsonData(json);
        } catch {
          /* processed JSON may not be ready yet */
        }
      }

      if (data.file_type === 'text') {
        try {
          const res = await fetch(getEvidenceDownloadUrl(id));
          if (res.ok) {
            const text = await res.text();
            setTextContent(text);
          }
        } catch (e) {
          console.error('Failed to fetch text preview:', e);
        }
      }
    } catch (err) {
      setError('Evidence record not found or API unreachable.');
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadEvidence();
    const interval = setInterval(loadEvidence, 4000);
    return () => clearInterval(interval);
  }, [loadEvidence]);

  async function handleCopy(key, value, label) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      notify(`Copied ${label} to clipboard.`, 'info', 2500);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 1800);
    } catch {
      notify('Clipboard unavailable in this browser context.', 'error');
    }
  }

  async function handleReingestGraph() {
    setIsReingesting(true);
    try {
      await triggerGraphIngest(id);
      notify('Graph ingestion queued — Celery will extract entities and claims into Neo4j.', 'success');
    } catch (err) {
      console.error(err);
      notify('Failed to queue graph ingestion. Check Celery worker status.', 'error');
    } finally {
      setIsReingesting(false);
    }
  }

  async function handleRetry() {
    setIsRetrying(true);
    try {
      await retryEvidence(id);
      notify('Re-queued evidence for pipeline processing.', 'success');
      await loadEvidence();
    } catch (err) {
      console.error(err);
      notify(`Retry failed: ${err.message}`, 'error');
    } finally {
      setIsRetrying(false);
    }
  }

  async function handleConfirmDelete() {
    setIsDeleting(true);
    try {
      await deleteEvidence(id);
      setShowDeleteDialog(false);
      notify(`Deleted ${evidence?.file_name || 'evidence'} across storage, PostgreSQL, and Neo4j.`, 'success');
      navigate('/files');
    } catch (err) {
      console.error(err);
      notify('Failed to delete evidence record.', 'error');
      setIsDeleting(false);
    }
  }

  function toggleChunk(chunkKey) {
    setExpandedChunks((prev) => {
      const next = new Set(prev);
      if (next.has(chunkKey)) next.delete(chunkKey);
      else next.add(chunkKey);
      return next;
    });
  }

  if (loading) {
    return (
      <div className="panel" style={{ padding: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="skeleton-line" style={{ width: '40%', height: 22 }} />
          <div className="skeleton-block" style={{ height: 340 }} />
        </div>
      </div>
    );
  }

  if (error || !evidence) {
    return (
      <div className="panel">
        <div className="empty-state">
          <div className="empty-state-icon">
            <IconAlert size={28} />
          </div>
          <h3>{error || 'Evidence not found'}</h3>
          <button type="button" className="btn btn-sm" onClick={() => navigate('/files')} style={{ marginTop: 8 }}>
            <IconArrowLeft size={14} />
            <span>Back to Evidence Vault</span>
          </button>
        </div>
      </div>
    );
  }

  const content = jsonData?.content || '';
  const chunks = Array.isArray(jsonData?.chunks) ? jsonData.chunks : [];
  const entities = Array.isArray(jsonData?.entities) ? jsonData.entities : [];
  const claims = Array.isArray(jsonData?.claims) ? jsonData.claims : [];
  const downloadUrl = getEvidenceDownloadUrl(id);

  function renderMediaFrame() {
    const type = evidence.file_type;
    const mime = evidence.source_mime_type;

    if (type === 'pdf') {
      return (
        <object data={downloadUrl} type={mime || 'application/pdf'} className="media-viewer">
          <div className="media-fallback">
            <p>Inline PDF preview is not supported in this browser.</p>
            <a href={downloadUrl} className="btn btn-primary btn-sm">
              <IconDownload size={14} />
              <span>Download Original PDF</span>
            </a>
          </div>
        </object>
      );
    }

    if (type === 'text') {
      return (
        <pre className="media-text-preview mono">
          {textContent || 'Loading plain-text preview...'}
        </pre>
      );
    }

    if (type === 'document' || type === 'spreadsheet' || type === 'email') {
      return (
        <div className="media-doc-preview">
          <div className="media-doc-body">
            {content || 'Extracting structured text content...'}
          </div>
        </div>
      );
    }

    if (type === 'photo') {
      return (
        <div className="media-center">
          <img src={downloadUrl} alt={evidence.file_name} className="media-photo" />
        </div>
      );
    }

    if (type === 'audio') {
      return (
        <div className="media-center">
          <audio controls src={downloadUrl} className="media-audio" />
        </div>
      );
    }

    if (type === 'video') {
      return (
        <div className="media-center">
          <video controls src={downloadUrl} className="media-video" />
        </div>
      );
    }

    return (
      <div className="media-fallback">
        <FileTypeIcon type={type} size={28} />
        <p>No inline preview available for this format.</p>
        <a href={downloadUrl} className="btn btn-primary btn-sm">
          <IconDownload size={14} />
          <span>Download Original</span>
        </a>
      </div>
    );
  }

  return (
    <div className="detail-page">
      <header className="page-header detail-header">
        <div className="detail-header-left">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => navigate('/files')}
            aria-label="Back to Evidence Vault"
          >
            <IconArrowLeft size={14} />
            <span>Vault</span>
          </button>
          <div className="detail-title-wrap">
            <h1 className="truncate" title={evidence.file_name}>
              {evidence.file_name}
            </h1>
            <div className="detail-submeta">
              <span className="format-tag">
                <FileTypeIcon type={evidence.file_type} size={13} />
                <span>{evidence.file_type}</span>
              </span>
              <StatusBadge status={evidence.status} />
              <span className="mono muted" style={{ fontSize: '0.75rem' }}>
                ID {evidence.id.slice(0, 8)}
              </span>
            </div>
          </div>
        </div>

        <div className="page-header-actions">
          {evidence.status === 'COMPLETED' && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  navigate(`/orchestrator?q=${encodeURIComponent(evidence.file_name)}`)
                }
              >
                <IconOrchestrator size={14} />
                <span>View in Graph</span>
              </button>
              <button
                type="button"
                className="btn btn-accent btn-sm"
                disabled={isReingesting}
                onClick={handleReingestGraph}
              >
                <span>{isReingesting ? 'Queuing...' : 'Re-ingest Graph'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => setShowDeleteDialog(true)}
            disabled={isDeleting}
          >
            <IconTrash size={14} />
            <span>Delete</span>
          </button>
        </div>
      </header>

      {(evidence.status === 'PROCESSING' || evidence.status === 'PENDING') && (
        <section className="panel detail-pipeline-panel" aria-label="Live pipeline progress">
          <PipelineProgress progress={evidence.progress ?? 0} stage={evidence.stage} />
        </section>
      )}

      {evidence.status === 'FAILED' && (
        <div className="notice-banner notice-error" role="alert" style={{ marginBottom: 18 }}>
          <div className="flex items-center gap-8" style={{ minWidth: 0 }}>
            <IconAlert size={16} />
            <span>
              <strong>Processing failed:</strong>{' '}
              {evidence.error || 'Processing failed (inspect Processing Queue worker logs for details).'}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={isRetrying}
            onClick={handleRetry}
          >
            <IconRefresh size={13} />
            <span>{isRetrying ? 'Retrying...' : 'Retry Processing'}</span>
          </button>
        </div>
      )}

      <div className="detail-split">
        {/* Left Pane: Original Exhibit */}
        <section className="panel detail-pane" aria-label="Original exhibit preview">
          <div className="panel-header">
            <h2 className="panel-title">Original Exhibit</h2>
            <a href={downloadUrl} className="btn btn-ghost btn-sm" download={evidence.file_name}>
              <IconDownload size={14} />
              <span>Download</span>
            </a>
          </div>
          <div className="detail-media-body">{renderMediaFrame()}</div>
        </section>

        {/* Right Pane: Tabbed Analysis */}
        <section className="panel detail-pane" aria-label="Normalized analysis and metadata">
          <div className="detail-tabs" role="tablist" aria-label="Evidence analysis sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'transcript'}
              className={`detail-tab ${activeTab === 'transcript' ? 'detail-tab-active' : ''}`}
              onClick={() => setActiveTab('transcript')}
            >
              Transcript
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'chunks'}
              className={`detail-tab ${activeTab === 'chunks' ? 'detail-tab-active' : ''}`}
              onClick={() => setActiveTab('chunks')}
            >
              <span>Chunks</span>
              <span className="tab-count mono">{chunks.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'extracted'}
              className={`detail-tab ${activeTab === 'extracted' ? 'detail-tab-active' : ''}`}
              onClick={() => setActiveTab('extracted')}
            >
              <span>Entities &amp; Claims</span>
              <span className="tab-count mono">{entities.length + claims.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'metadata'}
              className={`detail-tab ${activeTab === 'metadata' ? 'detail-tab-active' : ''}`}
              onClick={() => setActiveTab('metadata')}
            >
              Metadata
            </button>
          </div>

          <div className="detail-tab-panel" role="tabpanel">
            {activeTab === 'transcript' && (
              <div className="transcript-view">
                {evidence.status !== 'COMPLETED' ? (
                  <p className="muted">Extraction is currently in progress. This view refreshes automatically.</p>
                ) : content ? (
                  <>
                    <div className="transcript-bar">
                      <span className="mono muted" style={{ fontSize: '0.75rem' }}>
                        {content.length.toLocaleString()} CHARS · {content.trim().split(/\s+/).length.toLocaleString()} WORDS
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleCopy('transcript', content, 'transcript text')}
                      >
                        {copiedKey === 'transcript' ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        <span>{copiedKey === 'transcript' ? 'Copied' : 'Copy Text'}</span>
                      </button>
                    </div>
                    <div className="transcript-text">{content}</div>
                  </>
                ) : (
                  <p className="muted">No text or transcription was extracted for this file.</p>
                )}
              </div>
            )}

            {activeTab === 'chunks' && (
              <div className="chunks-view">
                {evidence.status !== 'COMPLETED' ? (
                  <p className="muted">Semantic chunking is in progress.</p>
                ) : chunks.length === 0 ? (
                  <p className="muted">No semantic chunks recorded in the normalized JSON.</p>
                ) : (
                  chunks.map((chunk, idx) => {
                    const key = chunk.chunk_id || `chunk-${idx}`;
                    const text = chunk.text || '';
                    const isLong = text.length > 220;
                    const expanded = expandedChunks.has(key);
                    return (
                      <article key={key} className="chunk-item">
                        <div className="chunk-head">
                          <span className="mono chunk-id">CHUNK {String(idx + 1).padStart(2, '0')}</span>
                          <span className="mono muted" style={{ fontSize: '0.72rem' }}>
                            {text.length} CHARS
                          </span>
                        </div>
                        <p className="chunk-body">
                          {expanded || !isLong ? text : `${text.slice(0, 220)}...`}
                        </p>
                        {isLong && (
                          <button
                            type="button"
                            className="chunk-toggle-btn"
                            onClick={() => toggleChunk(key)}
                          >
                            {expanded ? 'Collapse chunk' : 'Expand full chunk'}
                          </button>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            )}

            {activeTab === 'extracted' && (
              <div className="extracted-view">
                {entities.length === 0 && claims.length === 0 ? (
                  <div className="extracted-empty">
                    <p className="muted">
                      No inline entity or claim list is stored in this file&apos;s normalized JSON. Entities and claims extracted by the local LLM are indexed in Neo4j.
                    </p>
                    {evidence.status === 'COMPLETED' && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          navigate(`/orchestrator?q=${encodeURIComponent(evidence.file_name)}`)
                        }
                        style={{ marginTop: 12 }}
                      >
                        <IconOrchestrator size={14} />
                        <span>Inspect Document Subgraph in Orchestrator</span>
                        <IconArrowRight size={13} />
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {entities.length > 0 && (
                      <div className="extracted-block">
                        <h3 className="extracted-heading">Entities ({entities.length})</h3>
                        <div className="entity-pill-list">
                          {entities.map((ent, idx) => (
                            <button
                              key={`${ent.name || idx}-${idx}`}
                              type="button"
                              className="entity-chip"
                              onClick={() =>
                                navigate(`/orchestrator?q=${encodeURIComponent(ent.name)}`)
                              }
                            >
                              <span>{ent.name}</span>
                              {ent.type && <span className="mono muted">{ent.type}</span>}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {claims.length > 0 && (
                      <div className="extracted-block">
                        <h3 className="extracted-heading">Claims ({claims.length})</h3>
                        <div className="claims-list">
                          {claims.map((claim, idx) => (
                            <div key={idx} className="claim-row">
                              <div className="claim-text">
                                {claim.claim_text ||
                                  `${claim.subject || ''} ${claim.predicate || ''} ${claim.object || ''}`.trim()}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {activeTab === 'metadata' && (
              <div className="metadata-view">
                <dl className="meta-ledger">
                  <div className="meta-item">
                    <dt>Filename</dt>
                    <dd>{evidence.file_name}</dd>
                  </div>
                  <div className="meta-item">
                    <dt>Format / MIME</dt>
                    <dd className="mono">
                      {evidence.file_type} ({evidence.source_mime_type || 'unknown'})
                    </dd>
                  </div>
                  <div className="meta-item">
                    <dt>File Size</dt>
                    <dd className="mono">{formatBytes(jsonData?.file_size_bytes)}</dd>
                  </div>
                  <div className="meta-item">
                    <dt>Ingested At</dt>
                    <dd className="mono">{new Date(evidence.uploaded_at).toLocaleString()}</dd>
                  </div>
                  <div className="meta-item">
                    <dt>Status</dt>
                    <dd>
                      <StatusBadge status={evidence.status} />
                    </dd>
                  </div>
                  <div className="meta-item">
                    <dt>Evidence ID</dt>
                    <dd className="meta-copy-row">
                      <code className="mono">{evidence.id}</code>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label="Copy evidence ID"
                        onClick={() => handleCopy('id', evidence.id, 'evidence ID')}
                      >
                        {copiedKey === 'id' ? <IconCheck size={13} /> : <IconCopy size={13} />}
                      </button>
                    </dd>
                  </div>
                  <div className="meta-item">
                    <dt>SHA-256 Digest</dt>
                    <dd className="meta-copy-row">
                      <code className="mono meta-hash-full">{evidence.file_hash}</code>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label="Copy SHA-256 digest"
                        onClick={() => handleCopy('hash', evidence.file_hash, 'SHA-256 digest')}
                      >
                        {copiedKey === 'hash' ? <IconCheck size={13} /> : <IconCopy size={13} />}
                      </button>
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={showDeleteDialog}
        title="Delete Evidence Permanently"
        description={`Deleting "${evidence.file_name}" cascades across file storage, PostgreSQL metadata, and Neo4j graph nodes. This action cannot be undone.`}
        confirmLabel="Delete Evidence"
        destructive
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setShowDeleteDialog(false)}
      />
    </div>
  );
}
