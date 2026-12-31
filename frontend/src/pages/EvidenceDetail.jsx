import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import StatusBadge from '../components/StatusBadge';
import PipelineProgress from '../components/PipelineProgress';
import ConfirmDialog from '../components/ConfirmDialog';
import ClaimProvenanceDrawer from '../components/ClaimProvenanceDrawer';
import {
  EntityBucketsGrid,
  RelationsAndChains,
  ClaimsLedger,
} from '../components/EntityDossierPrimitives';
import { useInvestigation } from '../components/InvestigationContext';
import { useToast } from '../components/ToastContext';
import {
  FileTypeIcon,
  IconArrowLeft,
  IconDownload,
  IconOrchestrator,
  IconDossier,
  IconTrash,
  IconCopy,
  IconCheck,
  IconAlert,
  IconRefresh,
  IconFolder,
} from '../components/Icons';
import {
  getEvidence,
  getEvidenceJson,
  getEvidenceDownloadUrl,
  getDocumentDossier,
  moveEvidenceInvestigation,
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
  const { investigations, activeInvestigationId, refreshInvestigations } = useInvestigation();

  const [evidence, setEvidence] = useState(null);
  const [jsonData, setJsonData] = useState(null);
  const [dossier, setDossier] = useState(null);
  const [textContent, setTextContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState('transcript');
  const [expandedChunks, setExpandedChunks] = useState(() => new Set());
  const [copiedKey, setCopiedKey] = useState('');
  const [activeClaimId, setActiveClaimId] = useState(null);

  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isReingesting, setIsReingesting] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isMoving, setIsMoving] = useState(false);

  const loadEvidence = useCallback(async () => {
    try {
      const data = await getEvidence(id);
      setEvidence(data);
      setError('');

      if (data.status === 'COMPLETED') {
        const [jsonRes, dossierRes] = await Promise.all([
          getEvidenceJson(id).catch(() => null),
          getDocumentDossier(id, activeInvestigationId).catch(() => null),
        ]);
        if (jsonRes) setJsonData(jsonRes);
        if (dossierRes) setDossier(dossierRes);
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
  }, [id, activeInvestigationId]);

  useEffect(() => {
    loadEvidence();
    const interval = setInterval(loadEvidence, 5000);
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

  async function handleMoveInvestigation(nextInvId) {
    setIsMoving(true);
    try {
      const updated = await moveEvidenceInvestigation(id, nextInvId || null);
      setEvidence(updated);
      await refreshInvestigations();
      notify(
        updated.investigation_name
          ? `Moved exhibit to "${updated.investigation_name}".`
          : 'Moved exhibit to Unassigned.',
        'success'
      );
    } catch (err) {
      notify(err.message || 'Failed to move exhibit.', 'error');
    } finally {
      setIsMoving(false);
    }
  }

  async function handleReingestGraph() {
    setIsReingesting(true);
    try {
      await triggerGraphIngest(id);
      notify('Graph ingestion queued — Celery will extract entities, relations, and claims into Neo4j.', 'success');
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
      await refreshInvestigations();
      notify(`Deleted ${evidence?.file_name || 'evidence'} across storage, PostgreSQL, and Neo4j.`, 'success');
      navigate('/files');
    } catch (err) {
      console.error(err);
      notify('Failed to delete evidence record.', 'error');
      setIsDeleting(false);
    }
  }

  function handleClaimStatusUpdated(updated) {
    setDossier((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        claims: (prev.claims || []).map((c) =>
          c.claim_id === updated.claim_id
            ? { ...c, status: updated.status, verification_note: updated.verification_note }
            : c
        ),
      };
    });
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
  const downloadUrl = getEvidenceDownloadUrl(id);

  // Live Neo4j intelligence counts (never rely on empty Module 1 JSON arrays!)
  const neoEntitiesCount = dossier?.counts?.entities ?? evidence.entity_count ?? 0;
  const neoRelationsCount = dossier?.counts?.relations ?? 0;
  const neoClaimsCount = dossier?.counts?.claims ?? evidence.claim_count ?? 0;
  const totalIntelCount = neoEntitiesCount + neoClaimsCount;

  function renderMediaFrame() {
    const type = evidence.file_type;
    const mime = evidence.source_mime_type;

    if (type === 'pdf') {
      return (
        <iframe
          src={downloadUrl}
          title={evidence.file_name}
          className="media-viewer"
        />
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
              <label className="detail-inv-inline" title="Assign exhibit to investigation">
                <IconFolder size={13} />
                <select
                  className="select detail-inv-select"
                  aria-label="Assigned investigation"
                  value={evidence.investigation_id || ''}
                  disabled={isMoving}
                  onChange={(e) => handleMoveInvestigation(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {investigations.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.name}
                    </option>
                  ))}
                </select>
              </label>
              <span className="mono muted" style={{ fontSize: '0.74rem' }}>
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
                onClick={() => navigate(`/dossier?doc=${encodeURIComponent(evidence.id)}`)}
              >
                <IconDossier size={14} />
                <span>Case Dossier</span>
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
        <section className="panel detail-pane" aria-label="Normalized analysis and Neo4j intelligence">
          <div className="detail-tabs" role="tablist" aria-label="Evidence analysis sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'transcript'}
              className={`detail-tab ${activeTab === 'transcript' ? 'detail-tab-active' : ''}`}
              onClick={() => setActiveTab('transcript')}
            >
              <span>Transcript</span>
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
              <span className="tab-count mono">{totalIntelCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'metadata'}
              className={`detail-tab ${activeTab === 'metadata' ? 'detail-tab-active' : ''}`}
              onClick={() => setActiveTab('metadata')}
            >
              <span>Metadata</span>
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
                {evidence.status !== 'COMPLETED' ? (
                  <p className="muted">Waiting for ingestion and Neo4j graph extraction to finish.</p>
                ) : totalIntelCount === 0 && neoRelationsCount === 0 ? (
                  <div className="extracted-empty">
                    <p className="muted">
                      No named entities, relationships, or verifiable claims were extracted into Neo4j from this exhibit&apos;s transcript yet.
                    </p>
                    <div className="flex items-center gap-8" style={{ marginTop: 12, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-accent btn-sm"
                        disabled={isReingesting}
                        onClick={handleReingestGraph}
                      >
                        <IconRefresh size={13} />
                        <span>{isReingesting ? 'Queuing...' : 'Re-run LLM Extraction'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => navigate(`/dossier?doc=${encodeURIComponent(evidence.id)}`)}
                      >
                        <IconOrchestrator size={13} />
                        <span>Open in Case Dossier</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="detail-intel-stack">
                    <div className="detail-intel-block">
                      <h3 className="extracted-heading">
                        Entities ({neoEntitiesCount})
                      </h3>
                      <EntityBucketsGrid
                        entitiesByType={dossier?.entities_by_type}
                        onSelectEntity={(name) =>
                          navigate(`/orchestrator?q=${encodeURIComponent(name)}`)
                        }
                        compact
                      />
                    </div>

                    {neoRelationsCount > 0 && (
                      <div className="detail-intel-block">
                        <h3 className="extracted-heading">
                          Relationships &amp; X → Y → Z Chains ({neoRelationsCount})
                        </h3>
                        <RelationsAndChains
                          relations={dossier?.relations || []}
                          chains={dossier?.chains || []}
                          onSelectEntity={(name) =>
                            navigate(`/orchestrator?q=${encodeURIComponent(name)}`)
                          }
                        />
                      </div>
                    )}

                    <div className="detail-intel-block">
                      <h3 className="extracted-heading">
                        Claims ({neoClaimsCount}) — Click any claim to see actual source text
                      </h3>
                      <ClaimsLedger
                        claims={dossier?.claims || []}
                        onSelectClaim={(cid) => setActiveClaimId(cid)}
                      />
                    </div>
                  </div>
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
                    <dt>Investigation</dt>
                    <dd>{evidence.investigation_name || 'Unassigned'}</dd>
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
                    <dt>Neo4j Index</dt>
                    <dd className="mono">
                      {neoEntitiesCount} Entities · {neoRelationsCount} Relations · {neoClaimsCount} Claims
                    </dd>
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

      <ClaimProvenanceDrawer
        claimId={activeClaimId}
        onClose={() => setActiveClaimId(null)}
        onSelectEntity={(name) => navigate(`/orchestrator?q=${encodeURIComponent(name)}`)}
        onStatusUpdated={handleClaimStatusUpdated}
      />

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
