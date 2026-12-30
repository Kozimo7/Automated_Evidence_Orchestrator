import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import StatusBadge from '../components/StatusBadge';
import { getEvidence, getEvidenceJson, getEvidenceDownloadUrl, deleteEvidence, triggerGraphIngest, retryEvidence } from '../api/client';
import './EvidenceDetail.css';

export default function EvidenceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [evidence, setEvidence] = useState(null);
  const [jsonData, setJsonData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [textContent, setTextContent] = useState('');

  useEffect(() => {
    loadEvidence();
    const interval = setInterval(loadEvidence, 4000);
    return () => clearInterval(interval);
  }, [id]);

  async function loadEvidence() {
    try {
      const data = await getEvidence(id);
      setEvidence(data);

      if (data.status === 'COMPLETED') {
        try {
          const json = await getEvidenceJson(id);
          setJsonData(json);
        } catch {
          /* JSON not available yet */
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
          console.error("Failed to fetch text content for preview", e);
        }
      }

    } catch (err) {
      setError('Evidence not found');
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="empty-state">
        <div className="spinner" style={{ width: 32, height: 32, margin: '0 auto' }}></div>
        <p style={{ marginTop: 16 }}>Loading evidence...</p>
      </div>
    );
  }

  if (error || !evidence) {
    return (
      <div className="empty-state">
        <div className="icon">⚠️</div>
        <h3>{error || 'Evidence not found'}</h3>
        <button className="btn btn-secondary" onClick={() => navigate('/files')}>
          ← Back to Files
        </button>
      </div>
    );
  }

  const content = jsonData?.content || '';
  const downloadUrl = getEvidenceDownloadUrl(id);

  async function handleDelete() {
    if (!window.confirm("Are you sure you want to permanently delete this evidence? This action cannot be undone.")) return;
    
    setIsDeleting(true);
    try {
      await deleteEvidence(id);
      navigate('/files');
    } catch (err) {
      console.error(err);
      alert('Failed to delete evidence');
      setIsDeleting(false);
    }
  }

  async function handleReingestGraph() {
    try {
      await triggerGraphIngest(id);
      alert('Graph ingestion task enqueued successfully! Celery is building the knowledge graph connections.');
    } catch (err) {
      console.error(err);
      alert('Failed to trigger graph ingestion.');
    }
  }

  const renderMediaFrame = () => {
    const type = evidence.file_type;
    const mime = evidence.source_mime_type;

    if (type === 'pdf') {
      return (
        <object data={downloadUrl} type={mime} className="media-viewer">
          <div className="media-viewer-center flex-col">
            <p>Your browser does not support viewing this file inline.</p>
            <a href={downloadUrl} className="btn btn-primary" style={{ marginTop: 16 }}>
              Download File
            </a>
          </div>
        </object>
      );
    }
    if (type === 'text') {
      return (
        <div className="media-text-preview" style={{ padding: '20px', width: '100%', height: '100%', overflowY: 'auto', background: 'var(--bg-default)', color: 'var(--text-primary)', whiteSpace: 'pre-wrap', fontSize: '0.85rem', fontFamily: 'var(--font-mono)' }}>
          {textContent || 'Loading text preview...'}
        </div>
      );
    }
    if (type === 'document' || type === 'spreadsheet') {
      return (
        <div className="media-text-preview" style={{ padding: '20px', width: '100%', height: '100%', overflowY: 'auto', background: 'var(--bg-default)', color: 'var(--text-primary)' }}>
          <div style={{ marginBottom: '16px', paddingBottom: '12px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Document Extracted Preview</span>
            <a href={downloadUrl} className="btn btn-primary btn-sm">Download Original</a>
          </div>
          <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.85rem', lineHeight: '1.6' }}>
            {content || 'Extracting document content...'}
          </div>
        </div>
      );
    }
    if (type === 'photo') {
      return (
        <div className="media-viewer-center">
          <img src={downloadUrl} alt={evidence.file_name} className="media-photo" />
        </div>
      );
    }
    if (type === 'audio') {
      return (
        <div className="media-viewer-center">
          <audio controls src={downloadUrl} className="media-audio" />
        </div>
      );
    }
    if (type === 'video') {
      return (
        <div className="media-viewer-center">
          <video controls src={downloadUrl} className="media-video" />
        </div>
      );
    }

    // Default fallback
    return (
      <div className="media-viewer-center flex-col">
        <div className="icon" style={{ fontSize: '3rem', marginBottom: 16 }}>📎</div>
        <p>No preview available for this file type.</p>
        <a href={downloadUrl} className="btn btn-primary" style={{ marginTop: 16 }}>
          Download Original File
        </a>
      </div>
    );
  };

  return (
    <div className="animate-in detail-page-wrapper">
      <div className="detail-header-compact">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-16">
            <button className="btn btn-ghost btn-icon" onClick={() => navigate('/files')}>
              ←
            </button>
            <div>
              <h1 className="detail-title">{evidence.file_name}</h1>
              <div className="flex items-center gap-12 mt-4">
                <span className="type-tag">{evidence.file_type}</span>
                <StatusBadge status={evidence.status} />
                <span className="text-xs text-muted">ID: {evidence.id}</span>
              </div>
            </div>
          </div>
          <div className="flex gap-12">
            {evidence.status === 'COMPLETED' && (
              <button
                className="btn btn-sm"
                onClick={handleReingestGraph}
                style={{
                  background: 'var(--accent-cyan-dim)',
                  color: 'var(--accent-cyan)',
                  border: '1px solid var(--border-default)',
                }}
              >
                Re-ingest Graph
              </button>
            )}
            <button 
              className="btn btn-sm" 
              onClick={handleDelete}
              disabled={isDeleting}
              style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.2)' }}
            >
              {isDeleting ? 'Deleting...' : 'Delete Evidence'}
            </button>
          </div>
        </div>
        {(evidence.status === 'PROCESSING' || evidence.status === 'PENDING') && (
          <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
            <div className="flex items-center justify-between text-xs" style={{ marginBottom: 6 }}>
              <span style={{ color: 'var(--accent-cyan)' }}>{evidence.stage || 'Processing...'}</span>
              <span className="font-mono" style={{ color: 'var(--accent-cyan)' }}>{evidence.progress ?? 0}%</span>
            </div>
            <div style={{ height: 6, background: 'var(--bg-deep)', borderRadius: 4, overflow: 'hidden' }}>
              <div
                style={{
                  width: `${Math.max(evidence.progress ?? 5, 5)}%`,
                  height: '100%',
                  background: 'var(--accent-cyan)',
                  transition: 'width 0.3s ease',
                }}
              />
            </div>
            <div className="flex items-center gap-8" style={{ marginTop: 6 }}>
              {[
                { label: 'Parse', min: 1, done: 50 },
                { label: 'LLM', min: 51, done: 85 },
                { label: 'Embed', min: 86, done: 94 },
                { label: 'Neo4j', min: 95, done: 100 },
              ].map((s, i, arr) => {
                const p = evidence.progress ?? 0;
                const isDone = p >= s.done;
                const isActive = !isDone && p >= s.min;
                const color = isDone ? 'var(--status-completed)' : isActive ? 'var(--accent-cyan)' : 'var(--text-muted)';
                return (
                  <span key={s.label} className="text-xs font-mono" style={{ color, opacity: isDone || isActive ? 1 : 0.45 }}>
                    {isDone ? '✓' : isActive ? '●' : '○'} {s.label}{i < arr.length - 1 ? ' →' : ''}
                  </span>
                );
              })}
            </div>
          </div>
        )}
        {evidence.status === 'FAILED' && (
          <div
            className="flex items-center justify-between gap-12 text-xs"
            style={{
              marginTop: 10,
              padding: '8px 12px',
              borderRadius: 6,
              background: 'rgba(239, 68, 68, 0.1)',
              color: 'var(--status-failed)',
            }}
          >
            <div><strong>Error:</strong> {evidence.error || 'Processing failed (see worker logs)'}</div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ flexShrink: 0 }}
              onClick={async () => {
                try {
                  await retryEvidence(id);
                  loadEvidence();
                } catch (err) {
                  alert('Retry failed: ' + err.message);
                }
              }}
            >
              ↻ Retry
            </button>
          </div>
        )}
      </div>

      <div className="detail-split-layout">
        {/* Left Pane - Media Frame */}
        <div className="media-pane">
          <div className="pane-header">
            <h3>MEDIA FRAME</h3>
          </div>
          <div className="media-content">
            {renderMediaFrame()}
          </div>
        </div>

        {/* Right Pane - Analysis & Metadata */}
        <div className="analysis-pane">
          <div className="pane-header">
            <h3>ANALYSIS RESULTS & METADATA</h3>
          </div>
          <div className="analysis-content">
            
            {/* Semantic Chunks */}
            <div className="analysis-section">
              <h4 className="section-label">SEMANTIC CHUNKS</h4>
              {evidence.status === 'COMPLETED' ? (
                jsonData?.chunks && jsonData.chunks.length > 0 ? (
                  <div className="mock-chunks" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {jsonData.chunks.map((chunk, idx) => (
                      <div key={chunk.chunk_id || idx} className="mock-chunk" style={{ padding: '8px 12px', background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: '6px' }}>
                        <div style={{ marginBottom: '4px', fontSize: '0.8rem', color: 'var(--accent-cyan)', fontWeight: 600 }}>
                          Chunk {idx + 1}
                        </div>
                        <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                          {chunk.text ? (chunk.text.length > 100 ? chunk.text.substring(0, 100) + '...' : chunk.text) : 'Empty chunk'}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-muted text-sm italic">No semantic chunks extracted.</p>
                )
              ) : (
                <p className="text-muted text-sm italic">Processing semantic chunks...</p>
              )}
            </div>

            {/* Transcribed Text */}
            <div className="analysis-section">
              <h4 className="section-label">TRANSCRIBED TEXT</h4>
              <div className="transcribed-box">
                {evidence.status === 'COMPLETED' ? (
                  content ? (
                    <div className="content-body text-sm">{content}</div>
                  ) : (
                    <p className="text-muted text-sm italic">No text extracted.</p>
                  )
                ) : (
                  <p className="text-muted text-sm italic">Extraction in progress...</p>
                )}
              </div>
            </div>

            {/* Document Metadata */}
            <div className="analysis-section">
              <h4 className="section-label">DOCUMENT METADATA</h4>
              <div className="metadata-box">
                <MetaRow label="Filename" value={evidence.file_name} />
                <MetaRow label="File Size" value={formatBytes(jsonData?.file_size_bytes)} />
                <MetaRow label="Uploaded" value={new Date(evidence.uploaded_at).toLocaleString()} />
                <MetaRow label="SHA-256 Hash" value={evidence.file_hash.slice(0, 16) + '...'} mono />
                <MetaRow label="Analysis Status" value={<StatusBadge status={evidence.status} />} raw />
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}

function MetaRow({ label, value, mono = false, raw = false }) {
  return (
    <div className="meta-row">
      <span className="meta-label">{label}</span>
      <span className={`meta-value ${mono ? 'text-mono' : ''}`}>
        {raw ? value : (value ?? '—')}
      </span>
    </div>
  );
}

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '—';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}
