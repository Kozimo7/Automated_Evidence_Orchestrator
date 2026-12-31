import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  getDirectory,
  getEntityDossier,
  queryGraph,
} from '../api/client';
import { useInvestigation } from '../components/InvestigationContext';
import ClaimProvenanceDrawer from '../components/ClaimProvenanceDrawer';
import {
  EntityTypeBadge,
  RelationsAndChains,
  ClaimsLedger,
} from '../components/EntityDossierPrimitives';
import {
  IconSearch,
  IconPerson,
  IconOrg,
  IconLocation,
  IconAsset,
  IconClaim,
  IconDossier,
  IconOrchestrator,
  IconZoomIn,
  IconZoomOut,
  IconFit,
  IconExternalLink,
  IconAlert,
  IconArrowRight,
  IconTable,
} from '../components/Icons';
import './Orchestrator.css';

const DIRECTORY_TABS = [
  { key: 'people', label: 'People', Icon: IconPerson },
  { key: 'organizations', label: 'Orgs', Icon: IconOrg },
  { key: 'locations', label: 'Locations', Icon: IconLocation },
  { key: 'assets', label: 'Assets', Icon: IconAsset },
  { key: 'claims', label: 'Claims', Icon: IconClaim },
  { key: 'documents', label: 'Files', Icon: IconDossier },
];

function trustTierClass(score) {
  if (score >= 0.7) return 'trust-high';
  if (score >= 0.4) return 'trust-mid';
  return 'trust-low';
}

/**
 * Compute clean deterministic concentric radial positions for a focused 1–2 hop ego-graph
 * so labels never pile up into an unreadable blob.
 */
function buildRadialLayout(rawNodes = [], rawEdges = [], width = 820, height = 560) {
  if (!rawNodes.length) return { nodes: [], edges: [] };
  const cx = width / 2;
  const cy = height / 2;

  const centerNode = rawNodes.find((n) => n.hop === 0) || rawNodes[0];
  const hop1 = rawNodes.filter((n) => n.id !== centerNode.id && (n.hop === 1 || n.hop == null));
  const hop2 = rawNodes.filter((n) => n.id !== centerNode.id && n.hop >= 2);

  const positioned = new Map();
  positioned.set(centerNode.id, { ...centerNode, x: cx, y: cy });

  const r1 = Math.max(225, Math.min(300, 165 + hop1.length * 14));
  hop1.forEach((node, idx) => {
    const angle = (idx / Math.max(hop1.length, 1)) * Math.PI * 2 - Math.PI / 2;
    positioned.set(node.id, {
      ...node,
      x: cx + Math.cos(angle) * r1,
      y: cy + Math.sin(angle) * r1,
      angle,
    });
  });

  // Group hop-2 nodes near their connected hop-1 parent when possible
  const parentAngle = new Map();
  rawEdges.forEach((e) => {
    const s = positioned.get(e.source);
    const t = positioned.get(e.target);
    if (s && s.hop === 1 && !t) parentAngle.set(e.target, s.angle);
    if (t && t.hop === 1 && !s) parentAngle.set(e.source, t.angle);
  });

  const sortedHop2 = [...hop2].sort(
    (a, b) => (parentAngle.get(a.id) ?? 0) - (parentAngle.get(b.id) ?? 0)
  );
  const r2 = r1 + 210;
  sortedHop2.forEach((node, idx) => {
    const angle = (idx / Math.max(sortedHop2.length, 1)) * Math.PI * 2 - Math.PI / 2 + 0.12;
    positioned.set(node.id, {
      ...node,
      x: cx + Math.cos(angle) * r2,
      y: cy + Math.sin(angle) * r2,
      angle,
    });
  });

  // Merge duplicate/parallel edges between the same unordered node pair so verb pills never stack
  const pairGroups = new Map();
  rawEdges.forEach((e) => {
    const pairKey = [e.source, e.target].sort().join('::');
    if (!pairGroups.has(pairKey)) pairGroups.set(pairKey, []);
    pairGroups.get(pairKey).push(e);
  });

  const mergedEdges = [];
  pairGroups.forEach((group, pairKey) => {
    const first = group[0];
    const uniqueVerbs = Array.from(
      new Set(group.map((g) => g.relation_type || 'RELATED'))
    );
    const label =
      uniqueVerbs.length > 2
        ? `${uniqueVerbs.slice(0, 2).join(' · ')} +${uniqueVerbs.length - 2}`
        : uniqueVerbs.join(' · ');
    const sNode = positioned.get(first.source);
    const tNode = positioned.get(first.target);
    if (!sNode || !tNode) return;
    const isHop1Edge = sNode.hop === 0 || tNode.hop === 0;
    mergedEdges.push({
      ...first,
      id: `${pairKey}-${uniqueVerbs.join('-')}`,
      relation_type: label,
      all_verbs: uniqueVerbs,
      isHop1Edge,
      sourceNode: sNode,
      targetNode: tNode,
    });
  });

  const nodes = Array.from(positioned.values());
  return { nodes, edges: mergedEdges };
}

function FocusedEgoGraph({ graphData, onSelectEntity, onOpenDoc }) {
  const svgRef = useRef(null);
  const viewportRef = useRef(null);
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [selectedNode, setSelectedNode] = useState(null);
  const [hoveredNodeId, setHoveredNodeId] = useState(null);
  const [transform, setTransform] = useState({ x: 0, y: 0, k: 0.85 });

  const draggingRef = useRef(null);
  const panningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0 });
  const didMoveRef = useRef(false);

  const fitView = useCallback((targetNodes) => {
    const list = targetNodes || nodes;
    if (!list.length || !svgRef.current) {
      setTransform({ x: 0, y: 0, k: 1 });
      return;
    }
    const rect = svgRef.current.getBoundingClientRect();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    list.forEach((n) => {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    });
    const pad = 140;
    const spanX = Math.max(maxX - minX + pad * 2, 280);
    const spanY = Math.max(maxY - minY + pad * 2, 260);
    const k = Math.min(Math.max(Math.min(rect.width / spanX, rect.height / spanY), 0.32), 1.25);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setTransform({
      x: rect.width / 2 - cx * k,
      y: rect.height / 2 - cy * k,
      k,
    });
  }, [nodes]);

  useEffect(() => {
    const rect = svgRef.current?.getBoundingClientRect();
    const w = rect?.width > 120 ? rect.width : 820;
    const h = rect?.height > 120 ? rect.height : 560;
    const layout = buildRadialLayout(graphData?.nodes || [], graphData?.edges || [], w, h);
    setNodes(layout.nodes);
    setEdges(layout.edges);
    setSelectedNode(null);
    const timer = setTimeout(() => fitView(layout.nodes), 30);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphData]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    function onWheel(e) {
      e.preventDefault();
      const factor = 1.1;
      setTransform((prev) => ({
        ...prev,
        k: Math.min(Math.max(e.deltaY < 0 ? prev.k * factor : prev.k / factor, 0.3), 2.6),
      }));
    }
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  function handleNodeDown(e, node) {
    e.stopPropagation();
    draggingRef.current = node.id;
    didMoveRef.current = false;
  }

  function handleBgDown(e) {
    panningRef.current = true;
    didMoveRef.current = false;
    panStartRef.current = { x: e.clientX, y: e.clientY };
  }

  function handleMouseMove(e) {
    if (draggingRef.current && svgRef.current) {
      didMoveRef.current = true;
      const rect = svgRef.current.getBoundingClientRect();
      const mx = (e.clientX - rect.left - transform.x) / transform.k;
      const my = (e.clientY - rect.top - transform.y) / transform.k;
      const dragId = draggingRef.current;
      setNodes((prev) => prev.map((n) => (n.id === dragId ? { ...n, x: mx, y: my } : n)));
      return;
    }
    if (panningRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) didMoveRef.current = true;
      setTransform((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
      panStartRef.current = { x: e.clientX, y: e.clientY };
    }
  }

  function handleMouseUp() {
    draggingRef.current = null;
    panningRef.current = false;
  }

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const nodeEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter((e) => e.source === selectedNode.id || e.target === selectedNode.id);
  }, [selectedNode, edges]);

  return (
    <div className="ego-graph-wrap">
      <div className="ego-graph-bar">
        <div className="ego-legend mono">
          <span className="ego-leg-item"><span className="ego-dot dot-focus" />Center</span>
          <span className="ego-leg-item"><span className="ego-dot dot-person" />Person</span>
          <span className="ego-leg-item"><span className="ego-dot dot-org" />Org</span>
          <span className="ego-leg-item"><span className="ego-dot dot-loc" />Location</span>
          <span className="ego-leg-item"><span className="ego-dot dot-asset" />Asset</span>
        </div>
        <div className="ego-tools">
          <span className="mono muted" style={{ fontSize: '0.72rem' }}>
            {nodes.length} NODES · {edges.length} EDGES
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setTransform((p) => ({ ...p, k: Math.min(p.k * 1.2, 2.6) }))}
            aria-label="Zoom in"
          >
            <IconZoomIn size={14} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setTransform((p) => ({ ...p, k: Math.max(p.k / 1.2, 0.3) }))}
            aria-label="Zoom out"
          >
            <IconZoomOut size={14} />
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => fitView()}>
            <IconFit size={13} />
            <span>Fit</span>
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        className="ego-viewport"
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onMouseDown={handleBgDown}
        onClick={() => {
          if (!didMoveRef.current) setSelectedNode(null);
        }}
      >
        {nodes.length === 0 ? (
          <div className="ego-empty">
            <IconOrchestrator size={26} />
            <p>No direct entity-to-entity links found for this actor within the selected filters.</p>
          </div>
        ) : (
          <svg ref={svgRef} className="ego-svg" role="img" aria-label="Focused entity relationship graph">
            <defs>
              <pattern
                id="ego-grid-dots"
                width="30"
                height="30"
                patternUnits="userSpaceOnUse"
                patternTransform={`translate(${transform.x % 30}, ${transform.y % 30}) scale(${transform.k})`}
              >
                <circle cx="1" cy="1" r="1" className="ego-grid-dot" />
              </pattern>
              <marker
                id="ego-arrow"
                viewBox="0 0 10 10"
                refX="22"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" className="ego-arrow-fill" />
              </marker>
            </defs>

            <rect width="100%" height="100%" fill="url(#ego-grid-dots)" />

            <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.k})`}>
              {/* Edges with clean non-overlapping predicate verb pills */}
              {edges.map((ed) => {
                const s = nodeMap.get(ed.source) || ed.sourceNode;
                const t = nodeMap.get(ed.target) || ed.targetNode;
                if (!s || !t) return null;
                // Position pill slightly closer to outer node (0.56 from center) for radial separation
                const frac = s.hop === 0 ? 0.56 : t.hop === 0 ? 0.44 : 0.5;
                const mx = s.x + (t.x - s.x) * frac;
                const my = s.y + (t.y - s.y) * frac;
                const activeFocusId = hoveredNodeId || selectedNode?.id;
                const isHighlighted =
                  activeFocusId && (ed.source === activeFocusId || ed.target === activeFocusId);
                const showVerbPill =
                  ed.isHop1Edge || isHighlighted || edges.length <= 12;
                const label = ed.relation_type || 'RELATED';
                const displayLabel = label.length > 22 ? `${label.slice(0, 21)}…` : label;
                const boxW = Math.min(Math.max(displayLabel.length * 6.2 + 12, 46), 160);

                return (
                  <g
                    key={ed.id}
                    className={`ego-edge-group ${
                      activeFocusId && !isHighlighted ? 'ego-dimmed' : ''
                    }`}
                  >
                    <line
                      x1={s.x}
                      y1={s.y}
                      x2={t.x}
                      y2={t.y}
                      className={`ego-edge-line ${isHighlighted ? 'ego-edge-highlight' : ''}`}
                      markerEnd="url(#ego-arrow)"
                    />
                    {showVerbPill && (
                      <>
                        <rect
                          x={mx - boxW / 2}
                          y={my - 9}
                          width={boxW}
                          height={18}
                          rx={6}
                          className="ego-verb-bg"
                        />
                        <text x={mx} y={my + 3.5} textAnchor="middle" className="ego-verb-text mono">
                          {displayLabel}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}

              {/* Nodes */}
              {nodes.map((node) => {
                const isCenter = node.hop === 0;
                const isSelected = selectedNode?.id === node.id;
                const etype = (node.entity_type || 'other').toLowerCase();
                const displayName =
                  node.name.length > 24 ? `${node.name.slice(0, 23)}…` : node.name;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    className={`ego-node-group ego-type-${etype} ${isCenter ? 'ego-node-center' : ''} ${
                      isSelected ? 'ego-node-selected' : ''
                    }`}
                    onMouseEnter={() => setHoveredNodeId(node.id)}
                    onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                    onMouseDown={(e) => handleNodeDown(e, node)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!didMoveRef.current) setSelectedNode(node);
                    }}
                  >
                    {etype === 'organization' ? (
                      <rect x={-13} y={-13} width={26} height={26} rx={6} className="ego-shape" />
                    ) : etype === 'location' ? (
                      <polygon points="0,-15 15,0 0,15 -15,0" className="ego-shape" />
                    ) : etype === 'asset' ? (
                      <polygon points="0,-14 14,11 -14,11" className="ego-shape" />
                    ) : (
                      <circle r={isCenter ? 16 : 13} className="ego-shape" />
                    )}

                    {isCenter && <circle r={22} className="ego-center-ring" />}

                    <text y={isCenter ? 34 : 28} textAnchor="middle" className="ego-node-label">
                      {displayName}
                    </text>
                    <text y={isCenter ? 46 : 40} textAnchor="middle" className="ego-node-sub mono">
                      {(node.entity_type || 'ENTITY').toUpperCase()}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </div>

      {selectedNode && (
        <div className="ego-inspector-bar">
          <div className="ego-inspector-main">
            <div className="flex items-center gap-8" style={{ flexWrap: 'wrap' }}>
              <strong>{selectedNode.name}</strong>
              <EntityTypeBadge type={selectedNode.entity_type || 'Entity'} />
              <span className="mono muted" style={{ fontSize: '0.73rem' }}>
                {nodeEdges.length} VISIBLE LINK{nodeEdges.length === 1 ? '' : 'S'}
              </span>
            </div>
            {nodeEdges.length > 0 && (
              <div className="ego-inspector-edges">
                {nodeEdges.slice(0, 4).map((ed) => (
                  <span key={ed.id} className="ego-mini-triple">
                    <span>{ed.sourceNode?.name}</span>
                    <span className="edp-verb-pill mono">{ed.relation_type}</span>
                    <span>{ed.targetNode?.name}</span>
                    {ed.source_doc_id && (
                      <button
                        type="button"
                        className="ego-mini-doc"
                        onClick={() => onOpenDoc && onOpenDoc(ed.source_doc_id)}
                        title={ed.source_doc_title || 'Open source exhibit'}
                      >
                        <IconExternalLink size={11} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
          {selectedNode.hop !== 0 && (
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => onSelectEntity && onSelectEntity(selectedNode.name)}
            >
              <span>Pivot to {selectedNode.name}</span>
              <IconArrowRight size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function Orchestrator() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeInvestigationId, activeInvestigation } = useInvestigation();

  // Directory State
  const [directory, setDirectory] = useState(null);
  const [dirTab, setDirTab] = useState('people');
  const [dirFilter, setDirFilter] = useState('');
  const [loadingDir, setLoadingDir] = useState(true);

  // Active Investigation Target & Filters
  const [searchInput, setSearchInput] = useState(() => searchParams.get('q') || '');
  const [activeEntity, setActiveEntity] = useState(() => searchParams.get('q') || '');
  const [investigationDate, setInvestigationDate] = useState(() =>
    new Date().toISOString().split('T')[0]
  );
  const [depth, setDepth] = useState(2);
  const [minTrust, setMinTrust] = useState(0);
  const [viewMode, setViewMode] = useState('dossier'); // 'dossier' | 'graph'

  // Loaded Subject State
  const [entityDossier, setEntityDossier] = useState(null);
  const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
  const [loadingSubject, setLoadingSubject] = useState(false);
  const [error, setError] = useState('');
  const [activeClaimId, setActiveClaimId] = useState(null);
  const [expandedDocIds, setExpandedDocIds] = useState({});
  const initialQueryRef = useRef(searchParams.get('q'));

  // 1. Load Categorized Directory (scoped by active investigation)
  const loadDirectory = useCallback(async () => {
    setLoadingDir(true);
    setError('');
    try {
      const data = await getDirectory(activeInvestigationId);
      setDirectory(data);

      const dirNames = new Set(
        [
          ...(data?.people || []),
          ...(data?.organizations || []),
          ...(data?.locations || []),
          ...(data?.assets || []),
          ...(data?.other || []),
        ].map((e) => (e.name || '').toLowerCase())
      );

      setActiveEntity((prev) => {
        const fromUrl = initialQueryRef.current;
        initialQueryRef.current = null;
        if (fromUrl && (dirNames.size === 0 || dirNames.has(fromUrl.toLowerCase()))) {
          setSearchInput(fromUrl);
          return fromUrl;
        }
        if (prev && dirNames.has(prev.toLowerCase())) return prev;
        const pick = data?.people?.[0]?.name || data?.organizations?.[0]?.name || '';
        setSearchInput(pick);
        return pick;
      });
    } catch (err) {
      setError(err.message || 'Failed to load investigation directory from Neo4j.');
    } finally {
      setLoadingDir(false);
    }
  }, [activeInvestigationId]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  // 2. Load Entity Dossier + Focused Ego-Graph whenever activeEntity or filters change
  const loadEntity = useCallback(
    async (entityName) => {
      const target = (entityName || '').trim();
      if (!target) {
        setEntityDossier(null);
        setGraphData({ nodes: [], edges: [] });
        return;
      }
      setLoadingSubject(true);
      setError('');
      try {
        const [dossierRes, graphRes] = await Promise.all([
          getEntityDossier(target, {
            investigationDate: investigationDate || null,
            minTrust: Number(minTrust),
            investigationId: activeInvestigationId,
          }),
          queryGraph(target, investigationDate || null, Number(depth), activeInvestigationId),
        ]);
        setEntityDossier(dossierRes);
        setGraphData(graphRes || { nodes: [], edges: [] });
      } catch (err) {
        setError(
          err.message ||
            'Failed to interrogate knowledge graph. Verify FastAPI and Neo4j are running.'
        );
      } finally {
        setLoadingSubject(false);
      }
    },
    [investigationDate, minTrust, depth, activeInvestigationId]
  );

  useEffect(() => {
    if (activeEntity) {
      loadEntity(activeEntity);
    } else {
      setEntityDossier(null);
      setGraphData({ nodes: [], edges: [] });
    }
  }, [activeEntity, loadEntity]);

  function handleSelectEntity(name) {
    setSearchInput(name);
    setActiveEntity(name);
    setSearchParams({ q: name }, { replace: true });
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    if (!searchInput.trim()) return;
    handleSelectEntity(searchInput.trim());
  }

  function handleClaimStatusUpdated(updated) {
    setEntityDossier((prev) => {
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
    setDirectory((prev) => {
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

  const activeDirItems = useMemo(() => {
    const raw = (directory && directory[dirTab]) || [];
    const q = dirFilter.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((item) => {
      const label = item.name || item.claim_text || item.title || '';
      return label.toLowerCase().includes(q);
    });
  }, [directory, dirTab, dirFilter]);

  const counts = entityDossier?.counts || { relations: 0, chains: 0, claims: 0, documents: 0 };

  return (
    <div className="orchestrator-page">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Evidence Orchestrator</h1>
          <p>
            Browse People, Institutions, Locations, Assets, and Claims — trace{' '}
            <span className="mono">X → Y → Z</span> connections and verify source quotes
            {activeInvestigation ? ` in ${activeInvestigation.name}` : ''}.
          </p>
        </div>
        <div className="page-header-actions">
          <div className="segmented-toggle" role="group" aria-label="Investigation view mode">
            <button
              type="button"
              className={`seg-btn ${viewMode === 'dossier' ? 'seg-btn-active' : ''}`}
              onClick={() => setViewMode('dossier')}
              aria-pressed={viewMode === 'dossier'}
            >
              <IconTable size={14} />
              <span>Connections &amp; Claims</span>
            </button>
            <button
              type="button"
              className={`seg-btn ${viewMode === 'graph' ? 'seg-btn-active' : ''}`}
              onClick={() => setViewMode('graph')}
              aria-pressed={viewMode === 'graph'}
            >
              <IconOrchestrator size={14} />
              <span>Focused Graph</span>
            </button>
          </div>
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

      <div className="orch-shell">
        {/* Left Rail: Tabbed Investigation Directory */}
        <aside className="panel orch-directory" aria-label="Investigation directory">
          <div className="panel-header">
            <h2 className="panel-title">Directory</h2>
            <span className="panel-meta">
              {directory?.counts?.documents ?? 0} FILES
            </span>
          </div>

          <div className="orch-dir-tabs" role="tablist" aria-label="Directory categories">
            {DIRECTORY_TABS.map(({ key, label, Icon }) => {
              const cnt = directory?.counts?.[key] ?? 0;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={dirTab === key}
                  className={`orch-dir-tab ${dirTab === key ? 'orch-dir-tab-active' : ''}`}
                  onClick={() => {
                    setDirTab(key);
                    setDirFilter('');
                  }}
                >
                  <Icon size={13} />
                  <span>{label}</span>
                  <span className="mono orch-dir-cnt">{cnt}</span>
                </button>
              );
            })}
          </div>

          <div className="orch-dir-search-wrap">
            <span className="orch-dir-search-icon" aria-hidden="true">
              <IconSearch size={14} />
            </span>
            <input
              type="search"
              className="input orch-dir-search"
              placeholder={`Filter ${DIRECTORY_TABS.find((t) => t.key === dirTab)?.label.toLowerCase() || 'items'}...`}
              aria-label="Filter directory items"
              value={dirFilter}
              onChange={(e) => setDirFilter(e.target.value)}
            />
          </div>

          <div className="orch-dir-list">
            {loadingDir ? (
              <div className="orch-dir-skeleton">
                <div className="skeleton-line" />
                <div className="skeleton-line" style={{ width: '82%' }} />
                <div className="skeleton-line" style={{ width: '90%' }} />
                <div className="skeleton-line" style={{ width: '74%' }} />
              </div>
            ) : activeDirItems.length === 0 ? (
              <div className="orch-dir-empty">
                <p className="muted">No items match this category/filter.</p>
              </div>
            ) : dirTab === 'claims' ? (
              activeDirItems.map((claim) => (
                <button
                  key={claim.claim_id}
                  type="button"
                  className="orch-dir-row orch-dir-claim-row"
                  onClick={() => setActiveClaimId(claim.claim_id)}
                >
                  <div className="orch-dir-claim-top">
                    <span className={`claim-status-pill mono status-${(claim.status || 'UNVERIFIED').toLowerCase()}`}>
                      {claim.status || 'UNVERIFIED'}
                    </span>
                    <span className="mono muted" style={{ fontSize: '0.68rem' }}>
                      {claim.doc_count} DOC{claim.doc_count === 1 ? '' : 'S'}
                    </span>
                  </div>
                  <span className="orch-dir-claim-text">{claim.claim_text}</span>
                </button>
              ))
            ) : dirTab === 'documents' ? (
              activeDirItems.map((doc) => (
                <button
                  key={doc.doc_id}
                  type="button"
                  className="orch-dir-row"
                  onClick={() => navigate(`/dossier?doc=${encodeURIComponent(doc.doc_id)}`)}
                >
                  <span className="orch-dir-name truncate" title={doc.title}>
                    {doc.title}
                  </span>
                  <span className="mono orch-dir-meta">
                    {doc.entity_count}E · {doc.claim_count}C
                  </span>
                </button>
              ))
            ) : (
              activeDirItems.map((ent) => {
                const isSelected =
                  activeEntity && ent.name.toLowerCase() === activeEntity.toLowerCase();
                return (
                  <button
                    key={ent.id || ent.name}
                    type="button"
                    className={`orch-dir-row ${isSelected ? 'orch-dir-row-active' : ''}`}
                    onClick={() => handleSelectEntity(ent.name)}
                  >
                    <span className="orch-dir-name truncate" title={ent.name}>
                      {ent.name}
                    </span>
                    <span className="mono orch-dir-meta">
                      {ent.doc_count}f · {ent.relation_count}r
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Stage: Controls + Structured Connections / Focused Graph */}
        <div className="orch-stage">
          <section className="panel orch-query-strip" aria-label="Investigation query and bi-temporal filters">
            <form className="orch-query-form" onSubmit={handleFormSubmit}>
              <div className="orch-query-input-wrap">
                <span className="orch-query-icon" aria-hidden="true">
                  <IconSearch size={15} />
                </span>
                <input
                  type="text"
                  className="input orch-query-input"
                  placeholder="Jump to any person, institution, location, or asset..."
                  aria-label="Entity name"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </div>

              <label className="orch-filter-field">
                <span className="orch-filter-label">As of Date</span>
                <input
                  type="date"
                  className="input mono orch-compact-input"
                  value={investigationDate}
                  onChange={(e) => setInvestigationDate(e.target.value)}
                />
              </label>

              <label className="orch-filter-field">
                <span className="orch-filter-label">Graph Hops</span>
                <select
                  className="select mono orch-compact-select"
                  value={depth}
                  onChange={(e) => setDepth(Number(e.target.value))}
                >
                  <option value={1}>1 hop</option>
                  <option value={2}>2 hops</option>
                </select>
              </label>

              <label className="orch-filter-field">
                <span className="orch-filter-label">Min Trust</span>
                <select
                  className="select mono orch-compact-select"
                  value={minTrust}
                  onChange={(e) => setMinTrust(Number(e.target.value))}
                >
                  <option value={0}>All</option>
                  <option value={0.2}>0.20+</option>
                  <option value={0.4}>0.40+</option>
                  <option value={0.6}>0.60+</option>
                </select>
              </label>

              <button type="submit" className="btn btn-accent btn-sm" disabled={loadingSubject}>
                {loadingSubject ? 'Loading...' : 'Investigate'}
              </button>
            </form>
          </section>

          {!activeEntity ? (
            <section className="panel">
              <div className="empty-state">
                <div className="empty-state-icon">
                  <IconOrchestrator size={28} />
                </div>
                <h3>Select a person, organization, or claim</h3>
                <p>
                  Pick any actor from the directory on the left to inspect all cross-file{' '}
                  <span className="mono">X → Y → Z</span> relationships, claims with verbatim source passages, and a focused relationship graph.
                </p>
              </div>
            </section>
          ) : loadingSubject && !entityDossier ? (
            <section className="panel" style={{ padding: 20 }}>
              <div className="skeleton-line" style={{ width: '45%', height: 22 }} />
              <div className="skeleton-block" style={{ height: 140, marginTop: 14 }} />
              <div className="skeleton-block" style={{ height: 180, marginTop: 14 }} />
            </section>
          ) : (
            <>
              {/* Active Entity Summary Band */}
              {entityDossier && (
                <section className="panel orch-subject-band" aria-label="Selected entity summary">
                  <div className="orch-subject-head">
                    <div className="orch-subject-title-row">
                      <h2>{entityDossier.entity}</h2>
                      <EntityTypeBadge type={entityDossier.entity_type} />
                    </div>
                    <div className="orch-subject-stats mono">
                      <span>{counts.relations} RELATIONS</span>
                      <span>{counts.chains} CHAINS</span>
                      <span>{counts.claims} CLAIMS</span>
                      <span>{counts.documents} EXHIBITS</span>
                      <span
                        className={`orch-conf-pill ${trustTierClass(
                          entityDossier.claim_confidence || 0
                        )}`}
                        title="Aggregated corroboration confidence: 1 - Π(1 - T(eᵢ))"
                      >
                        CONF {((entityDossier.claim_confidence || 0) * 100).toFixed(0)}%
                      </span>
                    </div>
                  </div>
                </section>
              )}

              {viewMode === 'graph' ? (
                <section className="panel" aria-label="Focused entity relationship graph">
                  <FocusedEgoGraph
                    graphData={graphData}
                    onSelectEntity={handleSelectEntity}
                    onOpenDoc={(docId) => navigate(`/files/${docId}`)}
                  />
                </section>
              ) : (
                <div className="orch-dossier-stack">
                  {/* 1. Connections & 2-Hop Chains */}
                  <section className="panel">
                    <div className="panel-header">
                      <h3 className="panel-title">Connections (X —[VERB]→ Y) &amp; Chains</h3>
                      <span className="panel-meta">
                        {counts.relations} LINKS · {counts.chains} CHAINS
                      </span>
                    </div>
                    <div className="panel-body">
                      <RelationsAndChains
                        relations={entityDossier?.relations || []}
                        chains={entityDossier?.chains || []}
                        onSelectEntity={handleSelectEntity}
                        onSelectDoc={(docId) => navigate(`/files/${docId}`)}
                        showSourceDoc
                      />
                    </div>
                  </section>

                  {/* 2. Related Claims (click for actual source text!) */}
                  <section className="panel">
                    <div className="panel-header">
                      <h3 className="panel-title">Related Claims &amp; Source Quotes</h3>
                      <span className="panel-meta">
                        {counts.claims} CLAIM{counts.claims === 1 ? '' : 'S'}
                      </span>
                    </div>
                    <div className="panel-body">
                      <ClaimsLedger
                        claims={entityDossier?.claims || []}
                        onSelectClaim={(cid) => setActiveClaimId(cid)}
                      />
                    </div>
                  </section>

                  {/* 3. Ranked Source Exhibits */}
                  <section className="panel">
                    <div className="panel-header">
                      <h3 className="panel-title">Ranked Source Exhibits</h3>
                      <span className="panel-meta">
                        {counts.documents} DOCUMENT{counts.documents === 1 ? '' : 'S'}
                      </span>
                    </div>
                    <div className="panel-body">
                      {!entityDossier?.documents || entityDossier.documents.length === 0 ? (
                        <p className="muted" style={{ fontSize: '0.86rem' }}>
                          No exhibits match the current trust threshold and date window.
                        </p>
                      ) : (
                        <div className="orch-docs-list">
                          {entityDossier.documents.map((doc) => {
                            const trustPct = Math.round((doc.trust_score || 0) * 100);
                            const tier = trustTierClass(doc.trust_score || 0);
                            const chunks = Array.isArray(doc.chunks) ? doc.chunks : [];
                            const isExpanded = Boolean(expandedDocIds[doc.doc_id]);
                            return (
                              <article key={doc.doc_id} className="orch-doc-card">
                                <div className="orch-doc-head">
                                  <div className="orch-doc-title-wrap">
                                    <button
                                      type="button"
                                      className="orch-doc-title-btn"
                                      onClick={() => navigate(`/files/${doc.doc_id}`)}
                                    >
                                      <span>{doc.title}</span>
                                      <IconExternalLink size={12} />
                                    </button>
                                    <div className="orch-doc-sub mono">
                                      <span className="format-tag">{doc.source_type}</span>
                                      {doc.publication_date && <span>PUB {doc.publication_date}</span>}
                                      <span>CORROBORATED BY {doc.corroboration_count}</span>
                                      {doc.has_conflict && (
                                        <span className="orch-conflict-tag">CONFLICT DETECTED</span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="orch-doc-right">
                                    <div className="orch-trust-bar-wrap" title={`Trust score ${trustPct}%`}>
                                      <div className="orch-trust-track" aria-hidden="true">
                                        <div
                                          className={`orch-trust-fill ${tier}`}
                                          style={{ width: `${Math.min(Math.max(trustPct, 4), 100)}%` }}
                                        />
                                      </div>
                                      <span className={`orch-conf-pill mono ${tier}`}>
                                        {trustPct}%
                                      </span>
                                    </div>
                                    {chunks.length > 0 && (
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        aria-expanded={isExpanded}
                                        onClick={() =>
                                          setExpandedDocIds((prev) => ({
                                            ...prev,
                                            [doc.doc_id]: !prev[doc.doc_id],
                                          }))
                                        }
                                      >
                                        <span>
                                          {isExpanded ? 'Hide Excerpts' : `Excerpts (${chunks.length})`}
                                        </span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      onClick={() => navigate(`/dossier?doc=${encodeURIComponent(doc.doc_id)}`)}
                                    >
                                      <span>Dossier</span>
                                      <IconArrowRight size={12} />
                                    </button>
                                  </div>
                                </div>
                                {isExpanded && chunks.length > 0 && (
                                  <div className="orch-doc-excerpts">
                                    {chunks.map((ch, idx) => (
                                      <blockquote key={ch.chunk_id || idx} className="orch-excerpt-block">
                                        {(ch.text || '').slice(0, 420)}
                                        {(ch.text || '').length > 420 ? '…' : ''}
                                      </blockquote>
                                    ))}
                                  </div>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
        </div>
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
