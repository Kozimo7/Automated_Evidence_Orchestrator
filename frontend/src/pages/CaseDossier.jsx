import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getDirectory, getDocumentDossier } from '../api/client';
import { useInvestigation } from '../components/InvestigationContext';
import { useToast } from '../components/ToastContext';
import ClaimProvenanceDrawer from '../components/ClaimProvenanceDrawer';
import {
  EntityBucketsGrid,
  RelationsAndChains,
  ClaimsLedger,
} from '../components/EntityDossierPrimitives';
import {
  IconSearch,
  IconExternalLink,
  IconOrchestrator,
  IconCopy,
  IconCheck,
  IconDossier,
  IconAlert,
} from '../components/Icons';
import './CaseDossier.css';

export default function CaseDossier() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { notify } = useToast();
  const { activeInvestigationId, activeInvestigation } = useInvestigation();

  const [documents, setDocuments] = useState([]);
  const [selectedDocId, setSelectedDocId] = useState(() => searchParams.get('doc') || '');
  const [dossier, setDossier] = useState(null);
  const [fileFilter, setFileFilter] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [error, setError] = useState('');
  const [activeClaimId, setActiveClaimId] = useState(null);
  const [copiedHash, setCopiedHash] = useState(false);

  const entitiesRef = useRef(null);
  const relationsRef = useRef(null);
  const claimsRef = useRef(null);
  const initialDocParamRef = useRef(searchParams.get('doc'));

  const loadDirectory = useCallback(async () => {
    setLoadingList(true);
    setError('');
    try {
      const dir = await getDirectory(activeInvestigationId);
      const docs = Array.isArray(dir?.documents) ? dir.documents : [];
      setDocuments(docs);
      setSelectedDocId((prev) => {
        const fromUrl = initialDocParamRef.current;
        initialDocParamRef.current = null;
        if (fromUrl && docs.some((d) => d.doc_id === fromUrl)) return fromUrl;
        if (prev && docs.some((d) => d.doc_id === prev)) return prev;
        return docs.length > 0 ? docs[0].doc_id : '';
      });
    } catch (err) {
      setError(err.message || 'Failed to load case documents from Neo4j.');
    } finally {
      setLoadingList(false);
    }
  }, [activeInvestigationId]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  const loadDossier = useCallback(
    async (docId) => {
      if (!docId) {
        setDossier(null);
        return;
      }
      setLoadingDossier(true);
      setError('');
      try {
        const res = await getDocumentDossier(docId, activeInvestigationId);
        setDossier(res);
      } catch (err) {
        setError(err.message || 'Failed to load document dossier.');
      } finally {
        setLoadingDossier(false);
      }
    },
    [activeInvestigationId]
  );

  useEffect(() => {
    if (selectedDocId) {
      loadDossier(selectedDocId);
    } else {
      setDossier(null);
    }
  }, [selectedDocId, loadDossier]);

  function handleSelectDoc(docId) {
    setSelectedDocId(docId);
    setSearchParams({ doc: docId }, { replace: true });
  }

  function handleSelectEntity(entityName) {
    navigate(`/orchestrator?q=${encodeURIComponent(entityName)}`);
  }

  async function handleCopyHash(hash) {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      notify('Copied SHA-256 digest.', 'info', 2000);
      setTimeout(() => setCopiedHash(false), 1600);
    } catch {
      notify('Clipboard unavailable.', 'error');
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

  const filteredDocs = documents.filter((d) => {
    if (!fileFilter.trim()) return true;
    return (d.title || '').toLowerCase().includes(fileFilter.trim().toLowerCase());
  });

  const doc = dossier?.document;
  const counts = dossier?.counts || { entities: 0, relations: 0, chains: 0, claims: 0, chunks: 0 };

  return (
    <div className="dossier-page">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Case Dossier</h1>
          <p>
            Per-file intelligence breakdown of extracted people, institutions, locations, assets,{' '}
            <span className="mono">X → Y → Z</span> relationships, and source-linked claims
            {activeInvestigation ? ` — scoped to ${activeInvestigation.name}` : ''}.
          </p>
        </div>
        <div className="page-header-actions">
          <span className="panel-meta">
            {documents.length} INDEXED EXHIBIT{documents.length === 1 ? '' : 'S'}
          </span>
        </div>
      </header>

      {error && (
        <div className="notice-banner notice-error" role="alert" style={{ marginBottom: 16 }}>
          <div className="flex items-center gap-8">
            <IconAlert size={16} />
            <span>{error}</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={loadDirectory}>
            Retry
          </button>
        </div>
      )}

      <div className="dossier-layout">
        {/* Left Rail: Exhibit File Index */}
        <aside className="panel dossier-rail" aria-label="Case exhibits">
          <div className="panel-header">
            <h2 className="panel-title">Exhibits</h2>
            <span className="panel-meta">{filteredDocs.length}</span>
          </div>
          <div className="dossier-rail-search">
            <span className="dossier-search-icon" aria-hidden="true">
              <IconSearch size={14} />
            </span>
            <input
              type="search"
              className="input dossier-search-input"
              placeholder="Filter exhibits..."
              aria-label="Filter case exhibits"
              value={fileFilter}
              onChange={(e) => setFileFilter(e.target.value)}
            />
          </div>

          <div className="dossier-file-list" role="listbox" aria-label="Select exhibit">
            {loadingList ? (
              <div className="dossier-rail-skeleton">
                <div className="skeleton-line" />
                <div className="skeleton-line" style={{ width: '85%' }} />
                <div className="skeleton-line" style={{ width: '92%' }} />
              </div>
            ) : filteredDocs.length === 0 ? (
              <div className="dossier-rail-empty">
                <p className="muted">No indexed exhibits in this investigation yet.</p>
              </div>
            ) : (
              filteredDocs.map((item) => {
                const isSelected = item.doc_id === selectedDocId;
                return (
                  <button
                    key={item.doc_id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`dossier-file-item ${isSelected ? 'dossier-file-active' : ''}`}
                    onClick={() => handleSelectDoc(item.doc_id)}
                  >
                    <div className="dossier-file-title truncate" title={item.title}>
                      {item.title}
                    </div>
                    <div className="dossier-file-stats mono">
                      <span className="dossier-file-format">{item.source_type || 'doc'}</span>
                      <span>{item.entity_count}E</span>
                      <span>{item.relation_count}R</span>
                      <span>{item.claim_count}C</span>
                      {item.trust_score != null && (
                        <span className="dossier-file-trust">
                          T={(item.trust_score * 100).toFixed(0)}%
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Pane: Scrollable Per-File Dossier Sheet */}
        <section className="panel dossier-sheet" aria-label="Selected exhibit dossier">
          {loadingDossier ? (
            <div className="dossier-sheet-body">
              <div className="skeleton-line" style={{ width: '55%', height: 22 }} />
              <div className="skeleton-block" style={{ height: 140, marginTop: 14 }} />
              <div className="skeleton-block" style={{ height: 180, marginTop: 14 }} />
            </div>
          ) : !doc ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <IconDossier size={28} />
              </div>
              <h3>Select an exhibit</h3>
              <p>
                Pick a document from the left rail to inspect its People, Institutions, Locations, Assets,{' '}
                <span className="mono">X → Y → Z</span> relationships, and verbatim claim sources.
              </p>
            </div>
          ) : (
            <>
              <div className="dossier-brief-head">
                <div className="dossier-brief-copy">
                  <h2 className="dossier-doc-heading" title={doc.title}>
                    {doc.title}
                  </h2>
                  <div className="dossier-brief-meta mono">
                    <span className="format-tag">{doc.source_type || 'document'}</span>
                    {doc.publication_date && <span>PUB {doc.publication_date}</span>}
                    {doc.trust_score != null && (
                      <span className="dossier-trust-pill">
                        TRUST {(doc.trust_score * 100).toFixed(0)}%
                      </span>
                    )}
                    {doc.file_hash && (
                      <button
                        type="button"
                        className="hash-copy-btn mono"
                        onClick={() => handleCopyHash(doc.file_hash)}
                        title={`Copy SHA-256: ${doc.file_hash}`}
                      >
                        <span>{doc.file_hash.slice(0, 12)}</span>
                        {copiedHash ? <IconCheck size={11} /> : <IconCopy size={11} />}
                      </button>
                    )}
                  </div>
                </div>

                <div className="dossier-brief-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => navigate(`/files/${doc.doc_id}`)}
                  >
                    <IconExternalLink size={13} />
                    <span>Open Original</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-accent btn-sm"
                    onClick={() => {
                      const leadEntity = dossier?.entities?.[0]?.name;
                      navigate(
                        leadEntity
                          ? `/orchestrator?q=${encodeURIComponent(leadEntity)}`
                          : '/orchestrator'
                      );
                    }}
                  >
                    <IconOrchestrator size={13} />
                    <span>Orchestrator</span>
                  </button>
                </div>
              </div>

              {/* Sticky Quick-Jump Bar */}
              <nav className="dossier-jumpbar" aria-label="Jump to dossier section">
                <button
                  type="button"
                  className="dossier-jump-btn"
                  onClick={() => entitiesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  <span>People, Orgs &amp; Entities</span>
                  <span className="mono dossier-jump-count">{counts.entities}</span>
                </button>
                <button
                  type="button"
                  className="dossier-jump-btn"
                  onClick={() => relationsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  <span>Relations (X → Y → Z)</span>
                  <span className="mono dossier-jump-count">{counts.relations}</span>
                </button>
                <button
                  type="button"
                  className="dossier-jump-btn"
                  onClick={() => claimsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  <span>Claims &amp; Source Text</span>
                  <span className="mono dossier-jump-count">{counts.claims}</span>
                </button>
              </nav>

              <div className="dossier-sheet-body">
                {/* 1. Categorized Entity Buckets */}
                <section ref={entitiesRef} className="dossier-section">
                  <div className="dossier-section-head">
                    <h3>Entities Mentioned</h3>
                    <span className="mono muted" style={{ fontSize: '0.73rem' }}>
                      CLICK ANY ENTITY TO PIVOT · BADGE = CROSS-FILE MENTIONS
                    </span>
                  </div>
                  <EntityBucketsGrid
                    entitiesByType={dossier.entities_by_type}
                    onSelectEntity={handleSelectEntity}
                  />
                </section>

                {/* 2. Relationships & X → Y → Z Chains */}
                <section ref={relationsRef} className="dossier-section">
                  <div className="dossier-section-head">
                    <h3>Relationships &amp; Chains</h3>
                    <span className="mono muted" style={{ fontSize: '0.73rem' }}>
                      {counts.relations} TRIPLES · {counts.chains} CHAINS
                    </span>
                  </div>
                  <RelationsAndChains
                    relations={dossier.relations}
                    chains={dossier.chains}
                    onSelectEntity={handleSelectEntity}
                  />
                </section>

                {/* 3. Claims Ledger */}
                <section ref={claimsRef} className="dossier-section">
                  <div className="dossier-section-head">
                    <h3>Extracted Claims</h3>
                    <span className="mono muted" style={{ fontSize: '0.73rem' }}>
                      CLICK ANY CLAIM TO READ ACTUAL SOURCE TEXT &amp; VERIFY
                    </span>
                  </div>
                  <ClaimsLedger
                    claims={dossier.claims}
                    onSelectClaim={(cid) => setActiveClaimId(cid)}
                  />
                </section>
              </div>
            </>
          )}
        </section>
      </div>

      <ClaimProvenanceDrawer
        claimId={activeClaimId}
        onClose={() => setActiveClaimId(null)}
        onSelectEntity={handleSelectEntity}
        onStatusUpdated={handleClaimStatusUpdated}
      />
    </div>
  );
}
