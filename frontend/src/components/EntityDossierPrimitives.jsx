import { useState, useMemo } from 'react';
import {
  IconPerson,
  IconOrg,
  IconLocation,
  IconAsset,
  IconArrowRight,
  IconChain,
  IconQuote,
  IconExternalLink,
} from './Icons';
import './EntityDossierPrimitives.css';

export const ENTITY_BUCKETS = [
  { key: 'Person', label: 'People', Icon: IconPerson },
  { key: 'Organization', label: 'Institutions & Orgs', Icon: IconOrg },
  { key: 'Location', label: 'Locations', Icon: IconLocation },
  { key: 'Asset', label: 'Assets & Products', Icon: IconAsset },
];

export function EntityTypeBadge({ type }) {
  const norm = (type || 'Other').toLowerCase();
  return <span className={`entity-type-tag mono entity-type-${norm}`}>{type || 'Other'}</span>;
}

/**
 * Grouped buckets of People, Institutions/Orgs, Locations, Assets
 * with cross-file mention counters and one-click pivot to Orchestrator.
 */
export function EntityBucketsGrid({ entitiesByType, onSelectEntity, compact = false }) {
  const bucketsToShow = ENTITY_BUCKETS.map((b) => ({
    ...b,
    items: (entitiesByType && entitiesByType[b.key]) || [],
  }));
  const otherItems = (entitiesByType && entitiesByType.Other) || [];
  if (otherItems.length > 0) {
    bucketsToShow.push({ key: 'Other', label: 'Other', Icon: IconAsset, items: otherItems });
  }

  return (
    <div className={`edp-buckets ${compact ? 'edp-buckets-compact' : ''}`}>
      {bucketsToShow.map(({ key, label, Icon, items }) => (
        <div key={key} className="edp-bucket">
          <div className="edp-bucket-head">
            <span className="edp-bucket-title">
              <Icon size={14} />
              <span>{label}</span>
            </span>
            <span className="mono edp-bucket-count">{items.length}</span>
          </div>
          <div className="edp-bucket-body">
            {items.length === 0 ? (
              <span className="muted edp-empty-mini">None extracted</span>
            ) : (
              <div className="edp-pill-wrap">
                {items.map((ent) => (
                  <button
                    key={ent.id || ent.name}
                    type="button"
                    className={`entity-pill entity-type-${key.toLowerCase()}`}
                    onClick={() => onSelectEntity && onSelectEntity(ent.name)}
                    title={
                      ent.other_doc_count > 0
                        ? `Also appears in ${ent.other_doc_count} other exhibit(s) — click to investigate`
                        : 'Click to investigate in Orchestrator'
                    }
                  >
                    <span className="truncate">{ent.name}</span>
                    {ent.total_doc_count > 1 && (
                      <span className="entity-cross-badge mono">{ent.total_doc_count}f</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Filterable X —[VERB]→ Y relationships ledger + detected X → Y → Z 2-hop chains.
 */
export function RelationsAndChains({
  relations = [],
  chains = [],
  onSelectEntity,
  onSelectDoc,
  showSourceDoc = false,
}) {
  const [verbFilter, setVerbFilter] = useState('');
  const [textFilter, setTextFilter] = useState('');

  const verbs = useMemo(() => {
    const counts = new Map();
    relations.forEach((r) => {
      const p = r.predicate || 'RELATED_TO';
      counts.set(p, (counts.get(p) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [relations]);

  const filteredRelations = useMemo(() => {
    const q = textFilter.trim().toLowerCase();
    return relations.filter((r) => {
      if (verbFilter && r.predicate !== verbFilter) return false;
      if (!q) return true;
      return (
        (r.subject || '').toLowerCase().includes(q) ||
        (r.object || '').toLowerCase().includes(q) ||
        (r.predicate || '').toLowerCase().includes(q)
      );
    });
  }, [relations, verbFilter, textFilter]);

  return (
    <div className="edp-rel-container">
      {chains.length > 0 && (
        <div className="edp-chains-block">
          <div className="edp-subhead">
            <span className="edp-subhead-label">
              <IconChain size={14} />
              <span>Detected X → Y → Z Chains</span>
            </span>
            <span className="mono muted" style={{ fontSize: '0.72rem' }}>
              {chains.length} PATH{chains.length === 1 ? '' : 'S'}
            </span>
          </div>
          <div className="edp-chains-list">
            {chains.map((ch, idx) => (
              <div key={`${ch.x}-${ch.rel1}-${ch.y}-${ch.rel2}-${ch.z}-${idx}`} className="edp-chain-row">
                <button
                  type="button"
                  className={`edp-node-link entity-type-${(ch.x_type || 'other').toLowerCase()}`}
                  onClick={() => onSelectEntity && onSelectEntity(ch.x)}
                >
                  {ch.x}
                </button>
                <span className="edp-verb-pill mono">{ch.rel1}</span>
                <IconArrowRight size={12} />
                <button
                  type="button"
                  className={`edp-node-link entity-type-${(ch.y_type || 'other').toLowerCase()}`}
                  onClick={() => onSelectEntity && onSelectEntity(ch.y)}
                >
                  {ch.y}
                </button>
                <span className="edp-verb-pill mono">{ch.rel2}</span>
                <IconArrowRight size={12} />
                <button
                  type="button"
                  className={`edp-node-link entity-type-${(ch.z_type || 'other').toLowerCase()}`}
                  onClick={() => onSelectEntity && onSelectEntity(ch.z)}
                >
                  {ch.z}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {relations.length === 0 ? (
        <p className="muted" style={{ fontSize: '0.86rem' }}>
          No entity-to-entity relationships recorded.
        </p>
      ) : (
        <>
          <div className="edp-rel-toolbar">
            <input
              type="search"
              className="input edp-rel-search"
              placeholder="Filter connections by entity or verb..."
              aria-label="Filter relationships"
              value={textFilter}
              onChange={(e) => setTextFilter(e.target.value)}
            />
            {verbs.length > 1 && (
              <div className="edp-verb-filters" role="group" aria-label="Filter by verb">
                <button
                  type="button"
                  className={`edp-verb-chip mono ${verbFilter === '' ? 'edp-verb-chip-active' : ''}`}
                  onClick={() => setVerbFilter('')}
                >
                  ALL ({relations.length})
                </button>
                {verbs.slice(0, 8).map(([verb, cnt]) => (
                  <button
                    key={verb}
                    type="button"
                    className={`edp-verb-chip mono ${verbFilter === verb ? 'edp-verb-chip-active' : ''}`}
                    onClick={() => setVerbFilter(verbFilter === verb ? '' : verb)}
                  >
                    {verb} ({cnt})
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="edp-rel-list">
            {filteredRelations.length === 0 ? (
              <p className="muted" style={{ fontSize: '0.84rem', padding: '10px 0' }}>
                No relationships match the current filter.
              </p>
            ) : (
              filteredRelations.map((rel, idx) => (
                <div
                  key={`${rel.subject}-${rel.predicate}-${rel.object}-${rel.source_doc_id || idx}-${idx}`}
                  className="edp-rel-row"
                >
                  <div className="edp-rel-triple">
                    <button
                      type="button"
                      className={`edp-node-link entity-type-${(rel.subject_type || 'other').toLowerCase()}`}
                      onClick={() => onSelectEntity && onSelectEntity(rel.subject)}
                    >
                      {rel.subject}
                    </button>
                    <span className="edp-verb-pill mono">{rel.predicate}</span>
                    <IconArrowRight size={12} />
                    <button
                      type="button"
                      className={`edp-node-link entity-type-${(rel.object_type || 'other').toLowerCase()}`}
                      onClick={() => onSelectEntity && onSelectEntity(rel.object)}
                    >
                      {rel.object}
                    </button>
                  </div>

                  <div className="edp-rel-meta">
                    {(rel.valid_from || rel.valid_to) && (
                      <span className="mono edp-date-range">
                        {rel.valid_from || '…'} → {rel.valid_to || 'present'}
                      </span>
                    )}
                    {showSourceDoc && rel.source_doc_id && (
                      <button
                        type="button"
                        className="edp-doc-chip truncate"
                        title={rel.source_doc_title || rel.source_doc_id}
                        onClick={() => onSelectDoc && onSelectDoc(rel.source_doc_id)}
                      >
                        <span className="truncate">{rel.source_doc_title || 'Source exhibit'}</span>
                        <IconExternalLink size={11} />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Clickable Claims list showing LLM statement, stance, verification status,
 * and source quote preview — clicking any row opens the Claim Provenance Drawer.
 */
export function ClaimsLedger({ claims = [], onSelectClaim }) {
  const [statusFilter, setStatusFilter] = useState('');

  const filtered = useMemo(() => {
    if (!statusFilter) return claims;
    return claims.filter((c) => (c.status || 'UNVERIFIED') === statusFilter);
  }, [claims, statusFilter]);

  if (claims.length === 0) {
    return (
      <p className="muted" style={{ fontSize: '0.86rem' }}>
        No factual claims extracted.
      </p>
    );
  }

  return (
    <div className="edp-claims-wrap">
      <div className="edp-claims-filter-row">
        <div className="edp-verb-filters" role="group" aria-label="Filter claims by verification status">
          {[
            { value: '', label: `All (${claims.length})` },
            { value: 'VERIFIED', label: `Verified (${claims.filter((c) => c.status === 'VERIFIED').length})` },
            { value: 'DISPUTED', label: `Disputed (${claims.filter((c) => c.status === 'DISPUTED').length})` },
            { value: 'UNVERIFIED', label: `Unverified (${claims.filter((c) => (c.status || 'UNVERIFIED') === 'UNVERIFIED').length})` },
          ].map((opt) => (
            <button
              key={opt.value || 'all'}
              type="button"
              className={`edp-verb-chip mono ${statusFilter === opt.value ? 'edp-verb-chip-active' : ''}`}
              onClick={() => setStatusFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="edp-claims-list">
        {filtered.map((claim) => {
          const st = (claim.status || 'UNVERIFIED').toUpperCase();
          const quotePreview = claim.source_preview || claim.source_quote || '';
          return (
            <button
              key={claim.claim_id}
              type="button"
              className="edp-claim-card"
              onClick={() => onSelectClaim && onSelectClaim(claim.claim_id)}
            >
              <div className="edp-claim-top">
                <div className="edp-claim-badges">
                  {claim.relationship && (
                    <span
                      className={`stance-pill mono ${
                        claim.relationship === 'CONTRADICTS' ? 'stance-contradicts' : 'stance-supports'
                      }`}
                    >
                      {claim.relationship}
                    </span>
                  )}
                  <span className={`claim-status-pill mono status-${st.toLowerCase()}`}>{st}</span>
                  {(claim.other_doc_count > 0 || claim.doc_count > 1) && (
                    <span className="mono edp-corrob-tag">
                      {claim.doc_count || claim.other_doc_count + 1} SOURCES
                    </span>
                  )}
                </div>
                <span className="edp-inspect-cue mono">
                  <IconQuote size={12} />
                  <span>Inspect source text</span>
                </span>
              </div>

              <p className="edp-claim-statement">{claim.claim_text}</p>

              {quotePreview && (
                <p className="edp-claim-quote-preview truncate" title={quotePreview}>
                  &ldquo;{quotePreview}&rdquo;
                </p>
              )}

              {claim.primary_doc_title && (
                <div className="edp-claim-doc-foot mono muted truncate">
                  Source: {claim.primary_doc_title}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
