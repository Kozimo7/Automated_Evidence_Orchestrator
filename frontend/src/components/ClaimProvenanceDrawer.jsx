import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getClaimProvenance, updateClaimVerification } from '../api/client';
import { useInvestigation } from './InvestigationContext';
import { useToast } from './ToastContext';
import {
  IconClose,
  IconQuote,
  IconExternalLink,
  IconCheck,
  IconAlert,
  IconClaim,
} from './Icons';
import './ClaimProvenanceDrawer.css';

function renderHighlightedChunk(chunkText, quote) {
  if (!chunkText) return null;
  if (!quote) return <span>{chunkText}</span>;

  // Exact substring match first
  const directIdx = chunkText.toLowerCase().indexOf(quote.toLowerCase());
  if (directIdx !== -1) {
    const before = chunkText.slice(0, directIdx);
    const match = chunkText.slice(directIdx, directIdx + quote.length);
    const after = chunkText.slice(directIdx + quote.length);
    return (
      <>
        {before}
        <mark className="cpd-highlight">{match}</mark>
        {after}
      </>
    );
  }

  // Fallback: match the longest phrase prefix (first 60 chars of quote)
  const prefix = quote.slice(0, 60).trim();
  if (prefix.length >= 16) {
    const idx = chunkText.toLowerCase().indexOf(prefix.toLowerCase());
    if (idx !== -1) {
      const end = Math.min(chunkText.length, idx + quote.length);
      return (
        <>
          {chunkText.slice(0, idx)}
          <mark className="cpd-highlight">{chunkText.slice(idx, end)}</mark>
          {chunkText.slice(end)}
        </>
      );
    }
  }

  return <span>{chunkText}</span>;
}

export default function ClaimProvenanceDrawer({
  claimId,
  onClose,
  onSelectEntity,
  onStatusUpdated,
}) {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { activeInvestigationId } = useInvestigation();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedChunks, setExpandedChunks] = useState(() => new Set());

  const [status, setStatus] = useState('UNVERIFIED');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!claimId) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setExpandedChunks(new Set());

    getClaimProvenance(claimId, activeInvestigationId)
      .then((res) => {
        if (!active) return;
        setData(res);
        setStatus(res.status || 'UNVERIFIED');
        setNote(res.verification_note || '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Failed to load claim provenance.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [claimId, activeInvestigationId]);

  useEffect(() => {
    if (!claimId) return;
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [claimId, onClose]);

  if (!claimId) return null;

  async function handleSaveVerification(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await updateClaimVerification(claimId, {
        status,
        verification_note: note,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              status: updated.status,
              verification_note: updated.verification_note || '',
              verified_at: updated.verified_at,
            }
          : prev
      );
      notify(`Claim marked ${updated.status}.`, 'success', 2400);
      if (onStatusUpdated) onStatusUpdated(updated);
    } catch (err) {
      notify(err.message || 'Failed to save verification.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function toggleChunk(docId) {
    setExpandedChunks((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  }

  const isDirty =
    data && (status !== (data.status || 'UNVERIFIED') || note !== (data.verification_note || ''));

  return (
    <div className="cpd-backdrop" onClick={onClose} role="presentation">
      <aside
        className="cpd-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Claim Provenance Inspector"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cpd-header">
          <div className="cpd-header-title">
            <IconClaim size={15} />
            <h2>Claim Provenance &amp; Source Text</h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close claim inspector"
          >
            <IconClose size={16} />
          </button>
        </div>

        <div className="cpd-body">
          {loading ? (
            <div className="cpd-skeleton">
              <div className="skeleton-line" style={{ width: '92%' }} />
              <div className="skeleton-line" style={{ width: '74%' }} />
              <div className="skeleton-block" style={{ height: 140 }} />
              <div className="skeleton-block" style={{ height: 110 }} />
            </div>
          ) : error ? (
            <div className="notice-banner notice-error" role="alert">
              <div className="flex items-center gap-8">
                <IconAlert size={15} />
                <span>{error}</span>
              </div>
            </div>
          ) : data ? (
            <>
              {/* 1. LLM-Extracted Claim */}
              <section className="cpd-section">
                <div className="cpd-section-head">
                  <span className="cpd-label">LLM-EXTRACTED CLAIM</span>
                  <span className={`claim-status-pill mono status-${(data.status || 'UNVERIFIED').toLowerCase()}`}>
                    {data.status || 'UNVERIFIED'}
                  </span>
                </div>
                <p className="cpd-claim-text">{data.claim_text}</p>

                {data.entities && data.entities.length > 0 && (
                  <div className="cpd-entity-row">
                    {data.entities.map((ent) => (
                      <button
                        key={ent.id || ent.name}
                        type="button"
                        className={`entity-pill entity-type-${(ent.entity_type || 'other').toLowerCase()}`}
                        onClick={() => {
                          if (onSelectEntity) {
                            onSelectEntity(ent.name);
                            onClose();
                          } else {
                            onClose();
                            navigate(`/orchestrator?q=${encodeURIComponent(ent.name)}`);
                          }
                        }}
                      >
                        <span>{ent.name}</span>
                        <span className="entity-pill-type mono">{ent.entity_type}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* 2. Actual Source Text from Original Exhibit(s) */}
              <section className="cpd-section">
                <div className="cpd-section-head">
                  <span className="cpd-label">
                    <IconQuote size={13} />
                    <span>ACTUAL SOURCE TEXT ({data.sources?.length || 0})</span>
                  </span>
                </div>

                {!data.sources || data.sources.length === 0 ? (
                  <p className="muted" style={{ fontSize: '0.86rem' }}>
                    No source document chunks linked to this claim in the active investigation.
                  </p>
                ) : (
                  <div className="cpd-sources-list">
                    {data.sources.map((src) => {
                      const passage = src.passage;
                      const isExpanded = expandedChunks.has(src.doc_id);
                      const isExact = passage?.match_mode === 'EXACT_QUOTE';
                      return (
                        <article key={src.doc_id} className="cpd-source-card">
                          <div className="cpd-source-head">
                            <div className="cpd-source-meta">
                              <span
                                className={`stance-pill mono ${
                                  src.relationship === 'CONTRADICTS'
                                    ? 'stance-contradicts'
                                    : 'stance-supports'
                                }`}
                              >
                                {src.relationship || 'SUPPORTS'}
                              </span>
                              <button
                                type="button"
                                className="cpd-doc-link truncate"
                                title={src.title}
                                onClick={() => {
                                  onClose();
                                  navigate(`/files/${src.doc_id}`);
                                }}
                              >
                                <span>{src.title}</span>
                                <IconExternalLink size={12} />
                              </button>
                            </div>
                            <div className="cpd-source-badges">
                              {src.trust_score != null && (
                                <span className="mono cpd-trust-meta">
                                  T={(src.trust_score * 100).toFixed(0)}%
                                </span>
                              )}
                              {passage && (
                                <span
                                  className={`mono cpd-mode-badge ${
                                    isExact ? 'mode-exact' : 'mode-matched'
                                  }`}
                                  title={
                                    isExact
                                      ? 'Verbatim quote captured directly during LLM extraction'
                                      : 'Closest passage automatically matched inside the source exhibit chunk'
                                  }
                                >
                                  {isExact ? 'EXACT QUOTE' : 'MATCHED PASSAGE'}
                                </span>
                              )}
                            </div>
                          </div>

                          {passage ? (
                            <div className="cpd-passage-box">
                              <blockquote className="cpd-quote-block">
                                &ldquo;{passage.quote}&rdquo;
                              </blockquote>

                              {passage.chunk_text && passage.chunk_text.length > (passage.quote?.length || 0) + 20 && (
                                <div className="cpd-context-wrap">
                                  <button
                                    type="button"
                                    className="cpd-context-toggle"
                                    onClick={() => toggleChunk(src.doc_id)}
                                  >
                                    {isExpanded
                                      ? 'Hide surrounding chunk context'
                                      : `Show full chunk #${(passage.chunk_index ?? 0) + 1} with highlight`}
                                  </button>
                                  {isExpanded && (
                                    <div className="cpd-full-chunk">
                                      {renderHighlightedChunk(passage.chunk_text, passage.quote)}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <p className="muted" style={{ fontSize: '0.82rem', padding: '8px 12px' }}>
                              No text chunks stored for this exhibit.
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 3. Journalist Verification Controls */}
              <section className="cpd-section cpd-verify-section">
                <div className="cpd-section-head">
                  <span className="cpd-label">JOURNALIST VERIFICATION</span>
                  {data.verified_at && (
                    <span className="mono muted" style={{ fontSize: '0.7rem' }}>
                      UPDATED {new Date(data.verified_at).toLocaleDateString()}
                    </span>
                  )}
                </div>

                <form className="cpd-verify-form" onSubmit={handleSaveVerification}>
                  <div className="segmented-toggle cpd-status-toggle" role="group" aria-label="Claim verification status">
                    {['UNVERIFIED', 'VERIFIED', 'DISPUTED'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={`seg-btn ${status === st ? `seg-btn-active cpd-seg-${st.toLowerCase()}` : ''}`}
                        onClick={() => setStatus(st)}
                      >
                        {st}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="field-label" htmlFor="claim-verify-note">
                      Editorial Note / Fact-Check Reference
                    </label>
                    <textarea
                      id="claim-verify-note"
                      className="input cpd-note-input"
                      rows={3}
                      placeholder="Add corroborating source, court filing reference, or reason for dispute..."
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>

                  <div className="cpd-verify-actions">
                    <button
                      type="submit"
                      className="btn btn-accent btn-sm"
                      disabled={saving || !isDirty}
                    >
                      <IconCheck size={13} />
                      <span>{saving ? 'Saving...' : 'Save Verification'}</span>
                    </button>
                  </div>
                </form>
              </section>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
