import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  queryEvidence,
  queryGraph,
  queryNodesByType,
} from '../api/client';
import { useToast } from '../components/ToastContext';
import {
  IconSearch,
  IconZoomIn,
  IconZoomOut,
  IconFit,
  IconArrowLeft,
  IconArrowRight,
  IconCopy,
  IconCheck,
  IconAlert,
  IconOrchestrator,
} from '../components/Icons';
import './Orchestrator.css';

function trustTierClass(score) {
  if (score >= 0.7) return 'trust-high';
  if (score >= 0.4) return 'trust-mid';
  return 'trust-low';
}

export default function Orchestrator() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { notify } = useToast();

  // Query & Filter State
  const initialParam = searchParams.get('q') || '';
  const [searchQuery, setSearchQuery] = useState(initialParam);
  const [investigationDate, setInvestigationDate] = useState(() =>
    new Date().toISOString().split('T')[0]
  );
  const [depth, setDepth] = useState(2);
  const [minTrust, setMinTrust] = useState(0.1);
  const [suggestedEntities, setSuggestedEntities] = useState([]);
  const [activeTypeFilter, setActiveTypeFilter] = useState('');

  // Data State
  const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
  const [evidenceData, setEvidenceData] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedHash, setCopiedHash] = useState(false);

  // Simulation State
  const [nodes, setNodes] = useState([]);
  const [links, setLinks] = useState([]);
  const nodesRef = useRef([]);
  const linksRef = useRef([]);
  const requestRef = useRef(null);
  const draggingNodeRef = useRef(null);
  const didPanRef = useRef(false);
  const svgRef = useRef(null);
  const viewportRef = useRef(null);

  // Zoom / Pan State
  const [transform, setTransform] = useState({ x: 0, y: 0, k: 1 });
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0 });

  // ── 1. Load Suggested Entities (from Neo4j Entity nodes) ────────────────
  useEffect(() => {
    async function loadSuggestions() {
      try {
        const res = await queryNodesByType('Entity');
        const names = (res?.nodes || [])
          .map((n) => n.name)
          .filter(Boolean);
        const extracted = Array.from(new Set(names)).slice(0, 14);
        setSuggestedEntities(extracted);
        if (!initialParam && extracted.length > 0) {
          setSearchQuery((prev) => prev || extracted[0]);
        }
      } catch (err) {
        console.error('Failed to load entity suggestions:', err);
      }
    }
    loadSuggestions();
  }, [initialParam]);

  // ── 2. Run Investigation Search ─────────────────────────────────────────
  const handleSearch = useCallback(
    async (nameOverride) => {
      const target = (nameOverride !== undefined ? nameOverride : searchQuery).trim();
      if (!target) return;

      setLoading(true);
      setError('');
      setSelectedNode(null);
      setActiveTypeFilter('');

      try {
        const [evResult, graphResult] = await Promise.all([
          queryEvidence(target, investigationDate || null, Number(minTrust)),
          queryGraph(target, investigationDate || null, Number(depth)),
        ]);

        setEvidenceData(evResult);

        const docNodes = [];
        const docEdges = [];
        const targetLower = target.toLowerCase();
        const matchedDoc = (evResult.evidence || []).find(
          (doc) => doc.title && doc.title.toLowerCase().includes(targetLower)
        );

        if (matchedDoc) {
          docNodes.push({
            id: matchedDoc.doc_id,
            name: matchedDoc.title || 'Untitled Document',
            type: 'Document',
            trust_score: matchedDoc.trust_score,
            source_type: matchedDoc.source_type,
            file_hash: matchedDoc.file_hash,
          });

          (matchedDoc.relations || []).forEach((rel) => {
            docNodes.push({ id: rel.subject, name: rel.subject, type: 'Entity' });
            docNodes.push({ id: rel.object, name: rel.object, type: 'Entity' });
            docEdges.push({
              source: matchedDoc.doc_id,
              target: rel.subject,
              relation_type: 'EXTRACTED_SUBJ',
              isEvidenceLink: true,
            });
            docEdges.push({
              source: matchedDoc.doc_id,
              target: rel.object,
              relation_type: 'EXTRACTED_OBJ',
              isEvidenceLink: true,
            });
          });

          (matchedDoc.claims || []).forEach((claim) => {
            docNodes.push({
              id: claim.claim_id,
              name:
                claim.claim_text.length > 38
                  ? `${claim.claim_text.substring(0, 38)}...`
                  : claim.claim_text,
              full_text: claim.claim_text,
              type: 'Claim',
              status: claim.status,
              relationship: claim.relationship,
            });
            docEdges.push({
              source: matchedDoc.doc_id,
              target: claim.claim_id,
              relation_type: claim.relationship || 'CLAIMS',
              isEvidenceLink: true,
            });
          });

          (matchedDoc.chunks || []).forEach((chunk, idx) => {
            const chunkId = chunk.chunk_id || `${matchedDoc.doc_id}-chunk-${idx}`;
            docNodes.push({
              id: chunkId,
              name: `Chunk ${idx + 1}`,
              full_text: chunk.text,
              type: 'Chunk',
            });
            docEdges.push({
              source: matchedDoc.doc_id,
              target: chunkId,
              relation_type: 'HAS_CHUNK',
              isEvidenceLink: true,
            });
          });

          const map = new Map();
          docNodes.forEach((d) => map.set(d.id, d));
          setGraphData({ nodes: Array.from(map.values()), edges: docEdges });
        } else {
          const rawNodes = graphResult.nodes || [];
          (evResult.evidence || []).forEach((doc) => {
            docNodes.push({
              id: doc.doc_id,
              name: doc.title || 'Untitled Document',
              type: 'Document',
              trust_score: doc.trust_score,
              source_type: doc.source_type,
              file_hash: doc.file_hash,
            });

            const matchedTargetNode = rawNodes.find((n) =>
              n.name.toLowerCase().includes(targetLower)
            );
            docEdges.push({
              source: doc.doc_id,
              target: matchedTargetNode?.id || target,
              relation_type: 'MENTIONS',
              isEvidenceLink: true,
            });

            (doc.relations || []).forEach((rel) => {
              const matchSubj = rawNodes.find(
                (n) => n.name.toLowerCase() === rel.subject.toLowerCase()
              );
              const matchObj = rawNodes.find(
                (n) => n.name.toLowerCase() === rel.object.toLowerCase()
              );
              if (matchSubj) {
                docEdges.push({
                  source: doc.doc_id,
                  target: matchSubj.id,
                  relation_type: 'ASSERTS',
                  isEvidenceLink: true,
                });
              }
              if (matchObj) {
                docEdges.push({
                  source: doc.doc_id,
                  target: matchObj.id,
                  relation_type: 'ASSERTS',
                  isEvidenceLink: true,
                });
              }
            });

            (doc.claims || []).forEach((claim) => {
              docNodes.push({
                id: claim.claim_id,
                name:
                  claim.claim_text.length > 38
                    ? `${claim.claim_text.substring(0, 38)}...`
                    : claim.claim_text,
                full_text: claim.claim_text,
                type: 'Claim',
                status: claim.status,
                relationship: claim.relationship,
              });
              docEdges.push({
                source: doc.doc_id,
                target: claim.claim_id,
                relation_type: claim.relationship || 'CLAIMS',
                isEvidenceLink: true,
              });
            });

            (doc.chunks || []).forEach((chunk, idx) => {
              const chunkId = chunk.chunk_id || `${doc.doc_id}-chunk-${idx}`;
              docNodes.push({
                id: chunkId,
                name: `Chunk ${idx + 1}`,
                full_text: chunk.text,
                type: 'Chunk',
              });
              docEdges.push({
                source: doc.doc_id,
                target: chunkId,
                relation_type: 'HAS_CHUNK',
                isEvidenceLink: true,
              });
            });
          });

          const allNodesMap = new Map();
          rawNodes.forEach((n) => allNodesMap.set(n.id, n));
          docNodes.forEach((d) => allNodesMap.set(d.id, d));

          setGraphData({
            nodes: Array.from(allNodesMap.values()),
            edges: [...(graphResult.edges || []), ...docEdges],
          });
        }
      } catch (err) {
        console.error(err);
        setError(
          'Graph query failed. Confirm that FastAPI, Neo4j, and Ollama are running and at least one document is ingested.'
        );
      } finally {
        setLoading(false);
      }
    },
    [searchQuery, investigationDate, depth, minTrust]
  );

  const handleTypeQuery = useCallback(async (nodeType) => {
    setLoading(true);
    setError('');
    setSelectedNode(null);
    setActiveTypeFilter(nodeType);
    setGraphData({ nodes: [], edges: [] });

    try {
      const result = await queryNodesByType(nodeType);
      setGraphData(result || { nodes: [], edges: [] });
    } catch (err) {
      console.error(err);
      setError(`Failed to fetch ${nodeType} nodes from Neo4j.`);
    } finally {
      setLoading(false);
    }
  }, []);

  // Re-run active search when initial param or filter controls change
  useEffect(() => {
    if (searchQuery.trim() && !activeTypeFilter) {
      handleSearch(searchQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [investigationDate, depth, minTrust, initialParam]);

  // ── 3. Settled Force-Directed Physics Simulation ────────────────────────
  const runSimulation = useCallback((simNodes, simLinks, maxSteps = 200) => {
    cancelAnimationFrame(requestRef.current);

    const rect = svgRef.current?.getBoundingClientRect();
    const width = rect?.width > 100 ? rect.width : 760;
    const height = rect?.height > 100 ? rect.height : 520;
    const center = { x: width / 2, y: height / 2 };

    const repulsion = 4200;
    const attraction = 0.032;
    const docGravity = 0.012;
    const otherGravity = 0.0008;
    const friction = 0.82;
    let step = 0;

    function tick() {
      let totalEnergy = 0;

      for (let i = 0; i < simNodes.length; i++) {
        const n1 = simNodes[i];
        if (n1.dragging || n1.fixed) continue;

        for (let j = 0; j < simNodes.length; j++) {
          if (i === j) continue;
          const n2 = simNodes[j];
          const dx = n2.x - n1.x;
          const dy = n2.y - n1.y;
          const distSq = dx * dx + dy * dy + 0.5;
          const dist = Math.sqrt(distSq);
          if (dist < 340) {
            const force = repulsion / distSq;
            n1.vx -= (dx / dist) * force;
            n1.vy -= (dy / dist) * force;
          }
        }

        const g = n1.type === 'Document' ? docGravity : otherGravity;
        n1.vx += (center.x - n1.x) * g;
        n1.vy += (center.y - n1.y) * g;
      }

      for (let i = 0; i < simLinks.length; i++) {
        const link = simLinks[i];
        const s = link.sourceNode;
        const t = link.targetNode;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const targetDist = link.isEvidenceLink ? 155 : 230;
        const force = (dist - targetDist) * attraction;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        if (!s.dragging && !s.fixed) {
          s.vx += fx;
          s.vy += fy;
        }
        if (!t.dragging && !t.fixed) {
          t.vx -= fx;
          t.vy -= fy;
        }
      }

      for (let i = 0; i < simNodes.length; i++) {
        const n = simNodes[i];
        if (!n.dragging && !n.fixed) {
          n.x += n.vx;
          n.y += n.vy;
          n.vx *= friction;
          n.vy *= friction;
          totalEnergy += Math.abs(n.vx) + Math.abs(n.vy);
        } else {
          n.vx = 0;
          n.vy = 0;
        }
      }

      setNodes([...simNodes]);
      step += 1;

      if (draggingNodeRef.current || (step < maxSteps && totalEnergy > 0.25)) {
        requestRef.current = requestAnimationFrame(tick);
      }
    }

    requestRef.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    if (!graphData.nodes || graphData.nodes.length === 0) {
      cancelAnimationFrame(requestRef.current);
      nodesRef.current = [];
      linksRef.current = [];
      setNodes([]);
      setLinks([]);
      return;
    }

    const rect = svgRef.current?.getBoundingClientRect();
    const width = rect?.width > 100 ? rect.width : 760;
    const height = rect?.height > 100 ? rect.height : 520;

    const prevMap = new Map(nodesRef.current.map((n) => [n.id, n]));
    const count = graphData.nodes.length;

    const initialNodes = graphData.nodes.map((node, idx) => {
      const existing = prevMap.get(node.id);
      const angle = (idx / Math.max(count, 1)) * Math.PI * 2;
      const radius = 90 + (idx % 3) * 45;
      return {
        ...node,
        x: existing ? existing.x : width / 2 + Math.cos(angle) * radius,
        y: existing ? existing.y : height / 2 + Math.sin(angle) * radius,
        fixed: existing ? existing.fixed : false,
        vx: 0,
        vy: 0,
      };
    });

    const nodeLookup = new Map(initialNodes.map((n) => [n.id, n]));
    const initialLinks = (graphData.edges || [])
      .map((edge) => ({
        ...edge,
        sourceNode: nodeLookup.get(edge.source),
        targetNode: nodeLookup.get(edge.target),
      }))
      .filter((l) => l.sourceNode && l.targetNode);

    nodesRef.current = initialNodes;
    linksRef.current = initialLinks;
    setNodes(initialNodes);
    setLinks(initialLinks);
    setTransform({ x: 0, y: 0, k: 1 });

    runSimulation(initialNodes, initialLinks, 220);

    return () => cancelAnimationFrame(requestRef.current);
  }, [graphData, runSimulation]);

  // ── 4. Canvas Interaction Handlers ──────────────────────────────────────
  function handleNodeMouseDown(e, node) {
    e.stopPropagation();
    node.dragging = true;
    node.fixed = true;
    draggingNodeRef.current = node;
    runSimulation(nodesRef.current, linksRef.current, 120);
  }

  function handleMouseMove(e) {
    if (draggingNodeRef.current && svgRef.current) {
      const svgRect = svgRef.current.getBoundingClientRect();
      const mouseX = (e.clientX - svgRect.left - transform.x) / transform.k;
      const mouseY = (e.clientY - svgRect.top - transform.y) / transform.k;
      draggingNodeRef.current.x = mouseX;
      draggingNodeRef.current.y = mouseY;
      draggingNodeRef.current.vx = 0;
      draggingNodeRef.current.vy = 0;
      setNodes([...nodesRef.current]);
      return;
    }

    if (isPanningRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) didPanRef.current = true;
      setTransform((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
      panStartRef.current = { x: e.clientX, y: e.clientY };
    }
  }

  function handleMouseUp() {
    if (draggingNodeRef.current) {
      draggingNodeRef.current.dragging = false;
      draggingNodeRef.current = null;
    }
    isPanningRef.current = false;
  }

  function handleBgMouseDown(e) {
    isPanningRef.current = true;
    didPanRef.current = false;
    panStartRef.current = { x: e.clientX, y: e.clientY };
  }

  function handleBgClick() {
    if (!didPanRef.current) {
      setSelectedNode(null);
    }
  }

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    function onWheel(e) {
      e.preventDefault();
      const factor = 1.1;
      setTransform((prev) => {
        const nextK = e.deltaY < 0 ? prev.k * factor : prev.k / factor;
        return {
          ...prev,
          k: Math.min(Math.max(nextK, 0.3), 3.0),
        };
      });
    }
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  function zoomBy(multiplier) {
    setTransform((prev) => ({
      ...prev,
      k: Math.min(Math.max(prev.k * multiplier, 0.3), 3.0),
    }));
  }

  function fitToView() {
    const currentNodes = nodesRef.current;
    if (!currentNodes.length || !svgRef.current) {
      setTransform({ x: 0, y: 0, k: 1 });
      return;
    }
    const rect = svgRef.current.getBoundingClientRect();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    currentNodes.forEach((n) => {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    });
    const pad = 80;
    const spanX = Math.max(maxX - minX + pad * 2, 200);
    const spanY = Math.max(maxY - minY + pad * 2, 200);
    const k = Math.min(Math.max(Math.min(rect.width / spanX, rect.height / spanY), 0.35), 1.6);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setTransform({
      x: rect.width / 2 - cx * k,
      y: rect.height / 2 - cy * k,
      k,
    });
  }

  async function handleCopyNodeHash(hash) {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      notify('Copied SHA-256 digest to clipboard.', 'info', 2200);
      setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      notify('Clipboard unavailable.', 'error');
    }
  }

  const trimmedQuery = searchQuery.trim().toLowerCase();

  return (
    <div className="orchestrator-page">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Evidence Orchestrator</h1>
          <p>
            Interrogate bi-temporal entity relationships, inspect source claims, and verify multi-document trust scores.
          </p>
        </div>
        <div className="page-header-actions">
          <span className="panel-meta">
            {nodes.length} NODES · {links.length} EDGES
          </span>
        </div>
      </header>

      {/* Investigation Controls Bar */}
      <section className="panel orch-controls" aria-label="Graph query and bi-temporal filters">
        <form
          className="orch-search-row"
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
        >
          <div className="orch-search-input-wrap">
            <span className="orch-search-icon" aria-hidden="true">
              <IconSearch size={15} />
            </span>
            <input
              type="text"
              className="input orch-search-input"
              placeholder="Search entity or document title (fuzzy matching enabled)..."
              aria-label="Entity or document name"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="orch-param-group">
            <label className="orch-param">
              <span className="orch-param-label">As of Date</span>
              <input
                type="date"
                className="input mono orch-date-input"
                value={investigationDate}
                onChange={(e) => setInvestigationDate(e.target.value)}
              />
            </label>

            <label className="orch-param">
              <span className="orch-param-label">Hop Depth</span>
              <select
                className="select mono orch-compact-select"
                value={depth}
                onChange={(e) => setDepth(Number(e.target.value))}
              >
                <option value={1}>1 hop</option>
                <option value={2}>2 hops</option>
                <option value={3}>3 hops</option>
              </select>
            </label>

            <label className="orch-param">
              <span className="orch-param-label">Min Trust</span>
              <select
                className="select mono orch-compact-select"
                value={minTrust}
                onChange={(e) => setMinTrust(Number(e.target.value))}
              >
                <option value={0}>0.00 (All)</option>
                <option value={0.1}>0.10+</option>
                <option value={0.3}>0.30+</option>
                <option value={0.5}>0.50+</option>
                <option value={0.7}>0.70+</option>
              </select>
            </label>
          </div>

          <button type="submit" className="btn btn-accent" disabled={loading}>
            {loading ? 'Querying...' : 'Investigate'}
          </button>
        </form>

        <div className="orch-subbar">
          <div className="orch-type-filters" role="group" aria-label="Fetch nodes by class">
            <span className="orch-sub-label">Fetch Node Class:</span>
            {[
              { type: 'Entity', label: 'Entities', glyph: 'glyph-entity' },
              { type: 'Document', label: 'Documents', glyph: 'glyph-document' },
              { type: 'Claim', label: 'Claims', glyph: 'glyph-claim' },
              { type: 'Chunk', label: 'Chunks', glyph: 'glyph-chunk' },
            ].map((item) => (
              <button
                key={item.type}
                type="button"
                className={`btn btn-sm type-filter-btn ${activeTypeFilter === item.type ? 'type-filter-active' : ''}`}
                onClick={() => handleTypeQuery(item.type)}
                disabled={loading}
              >
                <span className={`node-glyph ${item.glyph}`} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {suggestedEntities.length > 0 && (
            <div className="orch-suggestions">
              <span className="orch-sub-label">Suggested:</span>
              <div className="orch-suggestion-chips">
                {suggestedEntities.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className={`suggestion-chip ${searchQuery === name ? 'suggestion-chip-active' : ''}`}
                    onClick={() => {
                      setSearchQuery(name);
                      handleSearch(name);
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div className="notice-banner notice-error" role="alert" style={{ marginBottom: 16 }}>
          <div className="flex items-center gap-8">
            <IconAlert size={16} />
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Main Split: Graph Canvas + Dossier Inspector */}
      <div className="orch-workspace">
        <section className="panel orch-canvas-panel" aria-label="Interactive knowledge graph">
          <div className="panel-header">
            <h2 className="panel-title">Graph Canvas</h2>
            <div className="orch-canvas-tools">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => zoomBy(1.2)}
                aria-label="Zoom in"
                title="Zoom in"
              >
                <IconZoomIn size={15} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => zoomBy(1 / 1.2)}
                aria-label="Zoom out"
                title="Zoom out"
              >
                <IconZoomOut size={15} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={fitToView}
                title="Fit graph to viewport"
              >
                <IconFit size={14} />
                <span>Fit</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setGraphData({ nodes: [], edges: [] });
                  setSelectedNode(null);
                  setActiveTypeFilter('');
                }}
              >
                Clear
              </button>
            </div>
          </div>

          <div
            ref={viewportRef}
            className="graph-viewport"
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onMouseDown={handleBgMouseDown}
            onClick={handleBgClick}
          >
            {loading && (
              <div className="graph-loading-overlay">
                <div className="mono graph-loading-pill">QUERYING KNOWLEDGE GRAPH...</div>
              </div>
            )}

            {!loading && nodes.length === 0 && (
              <div className="graph-empty-overlay">
                <IconOrchestrator size={28} />
                <p>Enter an entity or document above, or pick a node class to map connections.</p>
              </div>
            )}

            <svg ref={svgRef} className="graph-svg" role="img" aria-label="Evidence relationship graph">
              <defs>
                <pattern
                  id="graph-coord-dots"
                  width="32"
                  height="32"
                  patternUnits="userSpaceOnUse"
                  patternTransform={`translate(${transform.x % 32}, ${transform.y % 32}) scale(${transform.k})`}
                >
                  <circle cx="1" cy="1" r="1" className="graph-dot-mark" />
                </pattern>
                <marker
                  id="edge-arrow"
                  viewBox="0 0 10 10"
                  refX="20"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-default" />
                </marker>
                <marker
                  id="edge-arrow-ev"
                  viewBox="0 0 10 10"
                  refX="20"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" className="arrow-evidence" />
                </marker>
              </defs>

              <rect width="100%" height="100%" fill="url(#graph-coord-dots)" />

              <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.k})`}>
                {/* Edges */}
                {links.map((link, idx) => {
                  const s = link.sourceNode;
                  const t = link.targetNode;
                  if (!s || !t) return null;
                  const isEvidence = Boolean(link.isEvidenceLink);
                  const midX = (s.x + t.x) / 2;
                  const midY = (s.y + t.y) / 2;

                  return (
                    <g key={`edge-${idx}`}>
                      <line
                        x1={s.x}
                        y1={s.y}
                        x2={t.x}
                        y2={t.y}
                        className={`edge-line ${isEvidence ? 'edge-evidence' : 'edge-relation'}`}
                        markerEnd={isEvidence ? 'url(#edge-arrow-ev)' : 'url(#edge-arrow)'}
                      />
                      {!isEvidence && link.relation_type && (
                        <text x={midX} y={midY - 5} className="edge-label">
                          {link.relation_type}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Nodes */}
                {nodes.map((node) => {
                  const isCentral =
                    Boolean(trimmedQuery) &&
                    node.name.toLowerCase().includes(trimmedQuery);
                  const isSelected = selectedNode?.id === node.id;
                  const isDoc = node.type === 'Document';
                  const isClaim = node.type === 'Claim';
                  const isChunk = node.type === 'Chunk';

                  return (
                    <g
                      key={node.id}
                      className={`node-group ${isSelected ? 'node-selected' : ''}`}
                      transform={`translate(${node.x || 0}, ${node.y || 0})`}
                      onMouseDown={(e) => handleNodeMouseDown(e, node)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedNode(node);
                      }}
                    >
                      {isSelected && (
                        <circle
                          r={isDoc ? 22 : isCentral ? 26 : 19}
                          className="node-selection-ring"
                        />
                      )}

                      {isDoc ? (
                        <rect
                          x={-13}
                          y={-13}
                          width={26}
                          height={26}
                          className="node-shape node-doc"
                        />
                      ) : isClaim ? (
                        <polygon
                          points="0,-15 14,10 -14,10"
                          className="node-shape node-claim"
                        />
                      ) : isChunk ? (
                        <rect
                          x={-7}
                          y={-7}
                          width={14}
                          height={14}
                          className="node-shape node-chunk"
                        />
                      ) : (
                        <circle
                          r={isCentral ? 18 : 12}
                          className={`node-shape ${isCentral ? 'node-entity-focus' : 'node-entity'}`}
                        />
                      )}

                      {!isChunk && (
                        <text y={isDoc ? 28 : isCentral ? 33 : 27} className="node-label">
                          {node.name}
                        </text>
                      )}
                      {!isChunk && !isClaim && (
                        <text y={isDoc ? 39 : isCentral ? 44 : 38} className="node-sublabel">
                          {node.type.toUpperCase()}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </svg>

            {/* Fixed Legend Bar */}
            <div className="graph-legend mono" aria-label="Graph node legend">
              <span className="legend-item">
                <span className="node-glyph glyph-entity" /> Entity
              </span>
              <span className="legend-item">
                <span className="node-glyph glyph-document" /> Document
              </span>
              <span className="legend-item">
                <span className="node-glyph glyph-claim" /> Claim
              </span>
              <span className="legend-item">
                <span className="node-glyph glyph-chunk" /> Chunk
              </span>
              <span className="legend-zoom">{Math.round(transform.k * 100)}%</span>
            </div>
          </div>
        </section>

        {/* Right Inspector Panel */}
        <aside className="panel orch-inspector" aria-label="Investigation inspector">
          <div className="panel-header">
            <h2 className="panel-title">
              {selectedNode ? 'Node Inspector' : 'Investigation Summary'}
            </h2>
            {selectedNode && evidenceData && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedNode(null)}
              >
                <IconArrowLeft size={13} />
                <span>Summary</span>
              </button>
            )}
          </div>

          <div className="orch-inspector-body">
            {selectedNode ? (
              <div className="inspector-section">
                <div className="inspector-head">
                  <div>
                    <h3 className="inspector-title">{selectedNode.name}</h3>
                    <span className="format-tag" style={{ marginTop: 6 }}>
                      {selectedNode.type}
                    </span>
                  </div>
                  {selectedNode.type === 'Document' && selectedNode.trust_score !== undefined && (
                    <span
                      className={`trust-pill mono ${trustTierClass(selectedNode.trust_score)}`}
                    >
                      T={Number(selectedNode.trust_score).toFixed(2)}
                    </span>
                  )}
                </div>

                {selectedNode.type === 'Document' && (
                  <div className="inspector-doc-meta">
                    {selectedNode.file_hash && (
                      <div className="inspector-hash-block">
                        <div className="field-label">SHA-256 Digest</div>
                        <div className="inspector-hash-row">
                          <code className="mono">{selectedNode.file_hash.slice(0, 24)}...</code>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-label="Copy SHA-256 digest"
                            onClick={() => handleCopyNodeHash(selectedNode.file_hash)}
                          >
                            {copiedHash ? <IconCheck size={13} /> : <IconCopy size={13} />}
                          </button>
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      className="btn btn-accent btn-sm"
                      style={{ width: '100%' }}
                      onClick={() => navigate(`/files/${selectedNode.id}`)}
                    >
                      <span>Open Evidence Record</span>
                      <IconArrowRight size={14} />
                    </button>
                  </div>
                )}

                {selectedNode.type === 'Claim' || selectedNode.type === 'Chunk' ? (
                  <div className="inspector-text-block">
                    <div className="field-label">Full Extracted Text</div>
                    <p className="inspector-quote">
                      {selectedNode.full_text || 'No full text stored on this node.'}
                    </p>
                    {selectedNode.type === 'Claim' && selectedNode.status && (
                      <div className="inspector-status-line">
                        <span className="field-label" style={{ marginBottom: 0 }}>
                          Verification Status
                        </span>
                        <span className="mono format-tag">{selectedNode.status}</span>
                      </div>
                    )}
                  </div>
                ) : selectedNode.type === 'Document' ? (
                  <div className="inspector-relations-block">
                    <div className="field-label">Connected Entities &amp; Claims</div>
                    {(() => {
                      const outgoing = links.filter(
                        (l) => l.sourceNode?.id === selectedNode.id && l.targetNode
                      );
                      if (outgoing.length === 0) {
                        return <p className="muted" style={{ fontSize: '0.84rem' }}>No outgoing connections in current subgraph.</p>;
                      }
                      return (
                        <ul className="inspector-edge-list">
                          {outgoing.slice(0, 20).map((l, i) => (
                            <li
                              key={i}
                              className="inspector-edge-item"
                              tabIndex={0}
                              onClick={() => setSelectedNode(l.targetNode)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedNode(l.targetNode);
                                }
                              }}
                            >
                              <span className="mono edge-pred">{l.relation_type}</span>
                              <span className="truncate">{l.targetNode.name}</span>
                            </li>
                          ))}
                        </ul>
                      );
                    })()}
                  </div>
                ) : (
                  <div className="inspector-relations-block">
                    <div className="field-label">Corroborating Documents</div>
                    {(() => {
                      const connectedDocs = links
                        .filter(
                          (l) =>
                            (l.targetNode?.id === selectedNode.id &&
                              l.sourceNode?.type === 'Document') ||
                            (l.sourceNode?.id === selectedNode.id &&
                              l.targetNode?.type === 'Document')
                        )
                        .map((l) =>
                          l.targetNode?.id === selectedNode.id ? l.sourceNode : l.targetNode
                        );
                      const uniqueDocs = Array.from(
                        new Map(connectedDocs.map((d) => [d.id, d])).values()
                      );

                      if (uniqueDocs.length === 0) {
                        return (
                          <p className="muted" style={{ fontSize: '0.84rem' }}>
                            No directly connected evidence documents in the active query context.
                          </p>
                        );
                      }

                      return (
                        <div className="evidence-chain-list">
                          {uniqueDocs.map((doc) => (
                            <article
                              key={doc.id}
                              className="evidence-chain-card clickable"
                              tabIndex={0}
                              onClick={() => setSelectedNode(doc)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedNode(doc);
                                }
                              }}
                            >
                              <div className="chain-card-head">
                                <span className="chain-card-title truncate">{doc.name}</span>
                                {doc.trust_score !== undefined && (
                                  <span
                                    className={`trust-pill mono ${trustTierClass(doc.trust_score)}`}
                                  >
                                    T={Number(doc.trust_score).toFixed(2)}
                                  </span>
                                )}
                              </div>
                              <div className="muted" style={{ fontSize: '0.78rem', textTransform: 'capitalize' }}>
                                Source: {doc.source_type?.replace('_', ' ') || 'unclassified'}
                              </div>
                            </article>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            ) : evidenceData ? (
              <div className="inspector-section">
                <div className="inspector-head">
                  <div>
                    <h3 className="inspector-title">{evidenceData.entity}</h3>
                    <div className="muted" style={{ fontSize: '0.82rem' }}>
                      {evidenceData.evidence_count} corroborating source
                      {evidenceData.evidence_count === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>

                {/* Probabilistic Claim Confidence Meter */}
                <div className="confidence-box">
                  <div className="confidence-head">
                    <span className="field-label" style={{ marginBottom: 0 }}>
                      Claim Confidence
                    </span>
                    <span className="confidence-pct mono">
                      {((evidenceData.claim_confidence || 0) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="confidence-track" aria-hidden="true">
                    <div
                      className="confidence-fill"
                      style={{ width: `${Math.min((evidenceData.claim_confidence || 0) * 100, 100)}%` }}
                    />
                  </div>
                  <div className="mono muted" style={{ fontSize: '0.7rem', marginTop: 8 }}>
                    1 - ∏(1 - T(eᵢ)) across {evidenceData.evidence_count} evidence record(s)
                  </div>
                </div>

                <div className="field-label" style={{ marginTop: 18 }}>
                  Ranked Evidence Chain
                </div>

                {(evidenceData.evidence || []).length === 0 ? (
                  <p className="muted" style={{ fontSize: '0.85rem' }}>
                    No documents met the minimum trust threshold ({Number(minTrust).toFixed(2)}) for this query.
                  </p>
                ) : (
                  <div className="evidence-chain-list">
                    {evidenceData.evidence.map((ev) => (
                      <article key={ev.doc_id} className="evidence-chain-card">
                        <div className="chain-card-head">
                          <h4 className="chain-card-title">{ev.title}</h4>
                          <span className={`trust-pill mono ${trustTierClass(ev.trust_score)}`}>
                            T={Number(ev.trust_score).toFixed(2)}
                          </span>
                        </div>
                        <div className="chain-card-meta">
                          <span>Source: {ev.source_type?.replace('_', ' ') || 'unknown'}</span>
                          <span className="mono">Corroborations: {ev.corroboration_count}</span>
                        </div>
                        {ev.relations && ev.relations.length > 0 && (
                          <div className="chain-relations">
                            {ev.relations.map((rel, idx) => (
                              <div key={idx} className="chain-relation-row">
                                <span className="mono edge-pred">{rel.predicate}</span>
                                <span>{rel.object}</span>
                                {(rel.valid_from || rel.valid_to) && (
                                  <span className="mono muted chain-dates">
                                    {rel.valid_from || '—'} → {rel.valid_to || 'present'}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ marginTop: 8, paddingLeft: 0 }}
                          onClick={() => navigate(`/files/${ev.doc_id}`)}
                        >
                          <span>Inspect Document</span>
                          <IconArrowRight size={13} />
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="empty-state" style={{ padding: '40px 16px' }}>
                <div className="empty-state-icon">
                  <IconSearch size={24} />
                </div>
                <h3>No active query</h3>
                <p>
                  Run an entity or document investigation to compute claim confidence and ranked evidence provenance.
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
