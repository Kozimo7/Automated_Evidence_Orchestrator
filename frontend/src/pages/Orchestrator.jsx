import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { queryEvidence, queryGraph, listEvidence, queryNodesByType } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import './Orchestrator.css';

export default function Orchestrator() {
  const navigate = useNavigate();

  // Search & Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [investigationDate, setInvestigationDate] = useState(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [depth, setDepth] = useState(2);
  const [suggestedEntities, setSuggestedEntities] = useState([]);


  // Data State
  const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
  const [evidenceData, setEvidenceData] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Graph Simulation State
  const [nodes, setNodes] = useState([]);
  const [links, setLinks] = useState([]);
  const requestRef = useRef();
  const draggingNodeRef = useRef(null);
  const svgRef = useRef(null);

  // Zoom / Pan State
  const [transform, setTransform] = useState({ x: 0, y: 0, k: 1 });
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0 });

  // ── 1. Fetch available files/entities for suggestions ───────────────────
  useEffect(() => {
    async function loadSuggestions() {
      try {
        const files = await listEvidence();
        // Extract unique entities mentioned in complete documents
        const entitiesSet = new Set();
        files.forEach((f) => {
          if (f.status === 'COMPLETED' && f.normalised_json) {
            try {
              const data = JSON.parse(f.normalised_json);
              // Extract from entities block
              if (data.entities && Array.isArray(data.entities)) {
                data.entities.forEach((ent) => {
                  if (ent.name) entitiesSet.add(ent.name);
                });
              }
              // Extract from claims block
              if (data.claims && Array.isArray(data.claims)) {
                data.claims.forEach((c) => {
                  if (c.subject) entitiesSet.add(c.subject);
                  if (c.object) entitiesSet.add(c.object);
                });
              }
            } catch (err) {
              console.error('Error parsing file JSON for suggestion:', err);
            }
          }
        });

        const extracted = Array.from(entitiesSet);
        if (extracted.length > 0) {
          setSuggestedEntities(extracted);
          // Set initial search to the first entity if empty
          setSearchQuery(extracted[0]);
        } else {
          setSuggestedEntities([]);
          setSearchQuery('');
        }
      } catch (err) {
        console.error('Failed to load suggestions:', err);
      }
    }
    loadSuggestions();
  }, []);

  // ── 2. Run graph search query ──────────────────────────────────────────
  const handleSearch = useCallback(async (nameToSearch) => {
    const target = (nameToSearch || searchQuery).trim();
    if (!target) return;

    setLoading(true);
    setError('');
    setSelectedNode(null);

    try {
      // Fetch both query evidence (trust scoring) and graph nodes (visual graph)
      const [evResult, graphResult] = await Promise.all([
        queryEvidence(target, investigationDate),
        queryGraph(target, investigationDate, depth),
      ]);

      setEvidenceData(evResult);

      // We want to merge Document nodes directly into the graph so that
      // entities are connected to documents. This visualises "where evidence came from".
      const docNodes = [];
      const docEdges = [];

      const targetLower = target.toLowerCase();
      const matchedDoc = evResult.evidence.find(doc =>
        doc.title && doc.title.toLowerCase().includes(targetLower)
      );

      if (matchedDoc) {
        // Document Search Mode: Keep only this Document and its children
        docNodes.push({
          id: matchedDoc.doc_id,
          name: matchedDoc.title || 'Untitled Document',
          type: 'Document',
          trust_score: matchedDoc.trust_score,
          source_type: matchedDoc.source_type,
          file_hash: matchedDoc.file_hash,
        });

        // Add Entities extracted from THIS document
        matchedDoc.relations.forEach((rel) => {
          docNodes.push({ id: rel.subject, name: rel.subject, type: 'Entity' });
          docNodes.push({ id: rel.object, name: rel.object, type: 'Entity' });
          
          docEdges.push({ source: matchedDoc.doc_id, target: rel.subject, relation_type: 'EXTRACTED_SUBJ', isEvidenceLink: true });
          docEdges.push({ source: matchedDoc.doc_id, target: rel.object, relation_type: 'EXTRACTED_OBJ', isEvidenceLink: true });
        });

        // Add Claims from THIS document
        matchedDoc.claims?.forEach((claim) => {
          docNodes.push({
            id: claim.claim_id,
            name: claim.claim_text.length > 40 ? claim.claim_text.substring(0, 40) + '...' : claim.claim_text,
            full_text: claim.claim_text,
            type: 'Claim',
            status: claim.status,
            relationship: claim.relationship
          });
          docEdges.push({
            source: matchedDoc.doc_id,
            target: claim.claim_id,
            relation_type: claim.relationship || 'CLAIMS',
            isEvidenceLink: true,
          });
        });

        // Add Chunks from THIS document
        matchedDoc.chunks?.forEach((chunk, idx) => {
          const chunkId = chunk.chunk_id || `${matchedDoc.doc_id}-chunk-${idx}`;
          docNodes.push({
            id: chunkId,
            name: `Chunk ${idx + 1}`,
            full_text: chunk.text,
            type: 'Chunk'
          });
          docEdges.push({
            source: matchedDoc.doc_id,
            target: chunkId,
            relation_type: 'HAS_CHUNK',
            isEvidenceLink: true,
          });
        });

        const allNodesMap = new Map();
        docNodes.forEach((d) => allNodesMap.set(d.id, d));
        setGraphData({ nodes: Array.from(allNodesMap.values()), edges: docEdges });

      } else {
        // Entity Search Mode: Show Entity graph and connect back to Document nodes
        evResult.evidence.forEach((doc) => {
          // Document node
          docNodes.push({
            id: doc.doc_id,
            name: doc.title || 'Untitled Document',
            type: 'Document',
            trust_score: doc.trust_score,
            source_type: doc.source_type,
            file_hash: doc.file_hash,
          });

          // Edges connecting Document to the searched Entity
          docEdges.push({
            source: doc.doc_id,
            target: graphResult.nodes.find((n) => n.name.toLowerCase().includes(targetLower))?.id || target,
            relation_type: 'MENTIONS',
            isEvidenceLink: true,
          });

          // Edges connecting Document to other entities involved in its relations
          doc.relations.forEach((rel) => {
            const matchSubj = graphResult.nodes.find((n) => n.name.toLowerCase() === rel.subject.toLowerCase());
            const matchObj = graphResult.nodes.find((n) => n.name.toLowerCase() === rel.object.toLowerCase());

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

          // Add Claims
          doc.claims?.forEach((claim) => {
            docNodes.push({
              id: claim.claim_id,
              name: claim.claim_text.length > 40 ? claim.claim_text.substring(0, 40) + '...' : claim.claim_text,
              full_text: claim.claim_text,
              type: 'Claim',
              status: claim.status,
              relationship: claim.relationship
            });
            docEdges.push({
              source: doc.doc_id,
              target: claim.claim_id,
              relation_type: claim.relationship || 'CLAIMS',
              isEvidenceLink: true,
            });
          });

          // Add Chunks
          doc.chunks?.forEach((chunk, idx) => {
            docNodes.push({
              id: chunk.chunk_id || `${doc.doc_id}-chunk-${idx}`,
              name: `Chunk ${idx + 1}`,
              full_text: chunk.text,
              type: 'Chunk'
            });
            docEdges.push({
              source: doc.doc_id,
              target: chunk.chunk_id || `${doc.doc_id}-chunk-${idx}`,
              relation_type: 'HAS_CHUNK',
              isEvidenceLink: true,
            });
          });
        });

        // Combine raw entity graph nodes with document nodes
        const allNodesMap = new Map();
        graphResult.nodes.forEach((n) => allNodesMap.set(n.id, n));
        docNodes.forEach((d) => allNodesMap.set(d.id, d));

        const mergedNodes = Array.from(allNodesMap.values());
        const mergedEdges = [...graphResult.edges, ...docEdges];

        setGraphData({ nodes: mergedNodes, edges: mergedEdges });
      }
    } catch (err) {
      console.error(err);
      setError('Graph search failed. Ensure Ollama is running and documents are ingested.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, investigationDate, depth]);

  const handleTypeQuery = useCallback(async (nodeType) => {
    setLoading(true);
    setError('');
    setSelectedNode(null);
    setGraphData({ nodes: [], edges: [] }); // Clear the box first

    try {
      const result = await queryNodesByType(nodeType);
      setGraphData(result);
    } catch (err) {
      console.error(err);
      setError(`Failed to fetch ${nodeType} nodes.`);
    } finally {
      setLoading(false);
    }
  }, []);

  // Run search on initial load when searchQuery or date changes
  useEffect(() => {
    if (searchQuery) {
      handleSearch(searchQuery);
    }
  }, [investigationDate, depth]);

  // ── 3. Force-Directed Physics Simulation ───────────────────────────────
  useEffect(() => {
    if (graphData.nodes.length === 0) {
      setNodes([]);
      setLinks([]);
      return;
    }

    const width = 750;
    const height = 480;

    // Initialise node position coordinates (spread out randomly from center)
    const initialNodes = graphData.nodes.map((node) => {
      const existing = nodes.find((n) => n.id === node.id);
      return {
        ...node,
        x: existing ? existing.x : width / 2 + (Math.random() - 0.5) * 200,
        y: existing ? existing.y : height / 2 + (Math.random() - 0.5) * 200,
        fixed: existing ? existing.fixed : false,
        vx: 0,
        vy: 0,
      };
    });

    // Map edges to node references
    const initialLinks = graphData.edges
      .map((edge) => {
        const sourceNode = initialNodes.find((n) => n.id === edge.source);
        const targetNode = initialNodes.find((n) => n.id === edge.target);
        return {
          ...edge,
          sourceNode,
          targetNode,
        };
      })
      .filter((l) => l.sourceNode && l.targetNode);

    setNodes(initialNodes);
    setLinks(initialLinks);

    // Physics constants
    const repulsion = 4500;
    const attraction = 0.03;
    const gravity = 0.01;
    const friction = 0.82;
    const center = { x: width / 2, y: height / 2 };

    function tick() {
      initialNodes.forEach((n1, i) => {
        if (n1.dragging) return;

        // Repulsion between nodes
        initialNodes.forEach((n2, j) => {
          if (i === j) return;
          const dx = n2.x - n1.x;
          const dy = n2.y - n1.y;
          const distSq = dx * dx + dy * dy + 0.1;
          const dist = Math.sqrt(distSq);
          if (dist < 350) {
            const force = repulsion / distSq;
            n1.vx -= (dx / dist) * force;
            n1.vy -= (dy / dist) * force;
          }
        });

        // Gravity/Pull to center
        // Documents are pulled to the center. Other nodes are not pulled to the center,
        // allowing the spring forces to naturally cluster them around their parent Document.
        let nodeGravity = n1.type === 'Document' ? gravity : 0.0005;
        
        const dx = center.x - n1.x;
        const dy = center.y - n1.y;
        n1.vx += dx * nodeGravity;
        n1.vy += dy * nodeGravity;
      });

      // Attraction along springs/links
      initialLinks.forEach((link) => {
        const s = link.sourceNode;
        const t = link.targetNode;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const targetDist = link.isEvidenceLink ? 160 : 250;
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
      });

      // Update positions
      initialNodes.forEach((n) => {
        if (!n.dragging && !n.fixed) {
          n.x += n.vx;
          n.y += n.vy;
          n.vx *= friction;
          n.vy *= friction;
        } else {
          n.vx = 0;
          n.vy = 0;
        }
      });

      // Force React state update
      setNodes([...initialNodes]);
      requestRef.current = requestAnimationFrame(tick);
    }

    requestRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(requestRef.current);
  }, [graphData]);

  // ── 4. Mouse Dragging & Pan Handlers ────────────────────────────────────

  const handleNodeMouseDown = (e, node) => {
    e.stopPropagation();
    node.dragging = true;
    node.fixed = true; // Pin node in place once interacted with
    draggingNodeRef.current = node;
  };

  const handleMouseMove = (e) => {
    // 1. Drag Node
    if (draggingNodeRef.current && svgRef.current) {
      const svgRect = svgRef.current.getBoundingClientRect();
      // Translate raw client mouse coordinates into SVG layout space
      const mouseX = (e.clientX - svgRect.left - transform.x) / transform.k;
      const mouseY = (e.clientY - svgRect.top - transform.y) / transform.k;

      draggingNodeRef.current.x = mouseX;
      draggingNodeRef.current.y = mouseY;
      draggingNodeRef.current.vx = 0;
      draggingNodeRef.current.vy = 0;
      return;
    }

    // 2. Pan Canvas
    if (isPanningRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      setTransform((prev) => ({
        ...prev,
        x: prev.x + dx,
        y: prev.y + dy,
      }));
      panStartRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleMouseUp = () => {
    if (draggingNodeRef.current) {
      draggingNodeRef.current.dragging = false;
      draggingNodeRef.current = null;
    }
    isPanningRef.current = false;
  };

  const handleBgMouseDown = (e) => {
    isPanningRef.current = true;
    panStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const zoomFactor = 1.1;
    const nextScale = e.deltaY < 0 ? transform.k * zoomFactor : transform.k / zoomFactor;
    setTransform((prev) => ({
      ...prev,
      k: Math.min(Math.max(nextScale, 0.3), 3.0), // Bound scale between 0.3x and 3.0x
    }));
  };

  const resetZoom = () => {
    setTransform({ x: 0, y: 0, k: 1 });
  };

  return (
    <div className="animate-in">
      <div className="page-header">
        <h1>Evidence Orchestration Center</h1>
        <p>Explore bi-temporal relationships, claims, and compute probabilistic trust scores</p>
      </div>

      {/* Suggested Entities Tags */}
      {suggestedEntities.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <span className="text-muted" style={{ marginRight: 10, fontSize: '0.85rem' }}>Suggested Entities:</span>
          {suggestedEntities.map((name) => (
            <button
              key={name}
              className={`btn btn-secondary btn-sm`}
              style={{
                marginRight: 8,
                borderColor: searchQuery === name ? 'var(--accent-cyan)' : 'var(--border-subtle)',
                background: searchQuery === name ? 'var(--accent-cyan-dim)' : 'var(--bg-hover)',
              }}
              onClick={() => {
                setSearchQuery(name);
                handleSearch(name);
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}

      {/* Controls row */}
      <div className="graph-controls card" style={{ marginBottom: 24 }}>
        <form
          className="search-box"
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
        >
          <input
            type="text"
            className="input"
            placeholder="Search Entity (e.g. John Doe)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Searching...' : 'Investigate'}
          </button>
        </form>

        <div className="flex gap-16 items-center">
          <div className="flex items-center gap-8">
            <span className="text-sm text-muted">Fetch Type:</span>
            <button className={`btn btn-sm`} style={{ background: 'var(--bg-hover)', borderColor: 'var(--border-subtle)', color: 'var(--accent-cyan)' }} onClick={() => handleTypeQuery('Entity')}>Entities</button>
            <button className={`btn btn-sm`} style={{ background: 'var(--bg-hover)', borderColor: 'var(--border-subtle)', color: 'var(--status-completed)' }} onClick={() => handleTypeQuery('Document')}>Docs</button>
            <button className={`btn btn-sm`} style={{ background: 'var(--bg-hover)', borderColor: 'var(--border-subtle)', color: '#facc15' }} onClick={() => handleTypeQuery('Claim')}>Claims</button>
            <button className={`btn btn-sm`} style={{ background: 'var(--bg-hover)', borderColor: 'var(--border-subtle)', color: '#9ca3af' }} onClick={() => handleTypeQuery('Chunk')}>Chunks</button>
          </div>

          <div className="flex items-center gap-4" style={{ marginLeft: 'auto' }}>
            <button className="btn btn-secondary" onClick={() => { setGraphData({ nodes: [], edges: [] }); setSelectedNode(null); }}>
              Clear Board
            </button>
            <button className="btn btn-secondary" onClick={resetZoom}>
              Reset Zoom
            </button>
          </div>
        </div>
      </div>

      {error && <div className="upload-message animate-in" style={{ background: '#ef444415', color: '#ef4444', border: '1px solid #ef444430', padding: 12, borderRadius: 8, marginBottom: 20 }}>{error}</div>}

      <div className="orchestrator-layout">
        {/* Visual Graph Area */}
        <div className="graph-view-card card">
          <div
            className="graph-viewport"
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onMouseDown={handleBgMouseDown}
            onWheel={handleWheel}
          >
            {loading && (
              <div style={{ position: 'absolute', inset: 0, background: 'rgba(8, 8, 12, 0.7)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 10 }}>
                <div className="spinner" style={{ width: 40, height: 40, marginBottom: 16 }}></div>
                <div className="text-cyan text-mono">ORCHESTRATING EVIDENCE...</div>
              </div>
            )}

            <svg ref={svgRef} className="graph-svg">
              <defs>
                <marker
                  id="arrow"
                  viewBox="0 0 10 10"
                  refX="20"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(255,255,255,0.2)" />
                </marker>
                <marker
                  id="arrow-cyan"
                  viewBox="0 0 10 10"
                  refX="22"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--accent-cyan)" />
                </marker>
              </defs>

              <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.k})`}>
                {/* 1. Draw Edges */}
                {links.filter((link) => {
                  const s = link.sourceNode;
                  const t = link.targetNode;
                  return s && t;
                }).map((link, index) => {
                  const s = link.sourceNode;
                  const t = link.targetNode;
                  const isEvidence = link.isEvidenceLink;
                  const midX = (s.x + t.x) / 2;
                  const midY = (s.y + t.y) / 2;

                  return (
                    <g key={`edge-${index}`}>
                      <line
                        x1={s.x}
                        y1={s.y}
                        x2={t.x}
                        y2={t.y}
                        className={`edge-path ${isEvidence ? 'highlighted' : ''}`}
                        style={{
                          stroke: isEvidence ? 'rgba(16, 185, 129, 0.4)' : 'rgba(255, 255, 255, 0.15)',
                          strokeDasharray: isEvidence ? '4,4' : 'none',
                        }}
                        markerEnd={isEvidence ? 'url(#arrow)' : 'url(#arrow-cyan)'}
                      />
                      {!isEvidence && (
                        <text
                          x={midX}
                          y={midY - 4}
                          className="edge-text"
                        >
                          {link.relation_type}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* 2. Draw Nodes */}
                {nodes.map((node) => {
                  const isCentral = searchQuery.trim() && node.name.toLowerCase().includes(searchQuery.trim().toLowerCase());
                  const isDoc = node.type === 'Document';
                  const isClaim = node.type === 'Claim';
                  const isChunk = node.type === 'Chunk';

                  return (
                    <g
                      key={node.id}
                      className="node-group"
                      transform={`translate(${node.x || 0}, ${node.y || 0})`}
                      onMouseDown={(e) => handleNodeMouseDown(e, node)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedNode(node);
                      }}
                    >
                      {isDoc ? (
                        /* Document Node: Square */
                        <rect
                          x={-12}
                          y={-12}
                          width={24}
                          height={24}
                          rx={4}
                          className="node-document-rect"
                          style={{
                            stroke: selectedNode?.id === node.id ? 'var(--accent-cyan)' : 'var(--status-completed)',
                            filter: selectedNode?.id === node.id ? 'drop-shadow(0 0 6px rgba(0, 229, 255, 0.4))' : 'none',
                          }}
                        />
                      ) : isClaim ? (
                        /* Claim Node: Triangle */
                        <polygon
                          points="0,-14 12,8 -12,8"
                          style={{
                            stroke: selectedNode?.id === node.id ? 'var(--accent-cyan)' : '#facc15',
                            fill: 'rgba(250, 204, 21, 0.1)',
                            strokeWidth: 2,
                            filter: selectedNode?.id === node.id ? 'drop-shadow(0 0 6px rgba(0, 229, 255, 0.4))' : 'none',
                          }}
                        />
                      ) : isChunk ? (
                        /* Chunk Node: Small Square */
                        <rect
                          x={-6}
                          y={-6}
                          width={12}
                          height={12}
                          rx={2}
                          style={{
                            stroke: selectedNode?.id === node.id ? 'var(--accent-cyan)' : '#9ca3af',
                            fill: 'rgba(156, 163, 175, 0.1)',
                            strokeWidth: 1.5,
                          }}
                        />
                      ) : (
                        /* Entity Node: Circle */
                        <circle
                          r={isCentral ? 18 : 12}
                          className="node-entity-circle"
                          style={{
                            stroke: isCentral ? 'var(--accent-purple)' : 'var(--accent-cyan)',
                            fill: isCentral ? 'var(--bg-hover)' : 'var(--bg-surface)',
                            filter: selectedNode?.id === node.id ? 'drop-shadow(0 0 10px rgba(0, 229, 255, 0.5))' : 'none',
                          }}
                        />
                      )}

                      {/* Labels */}
                      {(!isChunk) && (
                        <text y={isDoc ? 24 : isCentral ? 30 : 24} className="node-label">
                          {node.name}
                        </text>
                      )}
                      {(!isChunk && !isClaim) && (
                        <text y={isDoc ? 34 : isCentral ? 40 : 34} className="node-sublabel">
                          {node.type}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </svg>

            {/* Subgraph Legend */}
            <div style={{ position: 'absolute', bottom: 12, left: 12, background: 'var(--bg-card)', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', fontSize: '0.75rem', pointerEvents: 'none' }}>
              <div className="flex items-center gap-8" style={{ marginBottom: 4 }}>
                <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: 'var(--bg-surface)', border: '2px solid var(--accent-cyan)' }}></span>
                <span>Entity</span>
              </div>
              <div className="flex items-center gap-8" style={{ marginBottom: 4 }}>
                <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: '#1a1a24', border: '2px solid var(--status-completed)' }}></span>
                <span>Evidence Document</span>
              </div>
              <div className="flex items-center gap-8" style={{ marginBottom: 4 }}>
                <svg width="12" height="12" style={{ overflow: 'visible' }}>
                  <polygon points="6,0 12,10 0,10" style={{ fill: 'rgba(250, 204, 21, 0.1)', stroke: '#facc15', strokeWidth: 1.5 }} />
                </svg>
                <span>Claim</span>
              </div>
              <div className="flex items-center gap-8">
                <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: 'rgba(156, 163, 175, 0.1)', border: '1.5px solid #9ca3af' }}></span>
                <span>Text Chunk</span>
              </div>
            </div>
          </div>
        </div>

        {/* Side Details Inspector */}
        <div className="graph-details-panel">
          {selectedNode ? (
            <div className="animate-in">
              <div className="details-header">
                <div className="details-title-row">
                  <div>
                    <h3 className="details-title">{selectedNode.name}</h3>
                    <div className="details-subtitle">{selectedNode.type}</div>
                  </div>
                  {selectedNode.type === 'Document' && (
                    <span
                      className="evidence-trust"
                      style={{
                        background: selectedNode.trust_score > 0.7 ? '#10b98120' : selectedNode.trust_score > 0.4 ? '#f59e0b20' : '#ef444420',
                        color: selectedNode.trust_score > 0.7 ? '#10b981' : selectedNode.trust_score > 0.4 ? '#f59e0b' : '#ef4444',
                        border: `1px solid ${selectedNode.trust_score > 0.7 ? '#10b98130' : selectedNode.trust_score > 0.4 ? '#f59e0b30' : '#ef444430'}`,
                      }}
                    >
                      T={selectedNode.trust_score}
                    </span>
                  )}
                </div>

                {selectedNode.type === 'Document' && (
                  <div style={{ marginTop: 12 }}>
                    <div className="text-xs text-muted" style={{ marginBottom: 4 }}>SHA-256 Hash</div>
                    <code className="text-mono text-xs" style={{ background: 'var(--bg-deep)', padding: '2px 6px', borderRadius: 4, display: 'block', wordBreak: 'break-all' }}>
                      {selectedNode.file_hash}
                    </code>
                    <button
                      className="btn btn-secondary btn-sm source-link-btn"
                      onClick={() => navigate(`/files/${selectedNode.id}`)}
                    >
                      View Ingestion Details ➔
                    </button>
                  </div>
                )}
              </div>

              {/* Node context / claims */}
              {selectedNode.type === 'Document' ? (
                <div>
                  <h4 className="text-sm text-muted" style={{ marginBottom: 12 }}>Extracted Relationships</h4>
                  {links.filter((l) => l.sourceNode?.id === selectedNode.id && !l.isEvidenceLink).length === 0 ? (
                    <p className="text-sm text-muted">No specific relation extracted.</p>
                  ) : (
                    <div className="flex flex-col gap-8">
                      {links
                        .filter((l) => l.sourceNode?.id === selectedNode.id && !l.isEvidenceLink)
                        .map((l, i) => (
                          <div key={i} className="relation-chip" style={{ display: 'block', marginRight: 0 }}>
                            <span className="text-mono" style={{ fontWeight: 600 }}>{l.sourceNode.name}</span>{' '}
                            <span className="relation-pred">{l.relation_type}</span>{' '}
                            <span className="text-mono" style={{ fontWeight: 600 }}>{l.targetNode.name}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              ) : selectedNode.type === 'Claim' || selectedNode.type === 'Chunk' ? (
                <div>
                  <h4 className="text-sm text-muted" style={{ marginBottom: 12 }}>Full Text</h4>
                  <p className="text-sm" style={{ padding: 12, background: 'var(--bg-deep)', borderRadius: 6 }}>
                    {selectedNode.full_text || 'No text available.'}
                  </p>
                  {selectedNode.type === 'Claim' && selectedNode.status && (
                    <div style={{ marginTop: 12 }}>
                      <span className="text-xs text-muted">Status: </span>
                      <span className="text-sm text-mono" style={{ color: selectedNode.status === 'TRUE' ? '#10b981' : selectedNode.status === 'FALSE' ? '#ef4444' : '#f59e0b' }}>
                        {selectedNode.status}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                /* Entity relations inspection */
                <div>
                  <h4 className="text-sm text-muted" style={{ marginBottom: 12 }}>Associated Evidence Sources</h4>
                  {(() => {
                    const connectedDocs = links
                      .filter(l => (l.targetNode?.id === selectedNode.id && l.sourceNode?.type === 'Document') || 
                                   (l.sourceNode?.id === selectedNode.id && l.targetNode?.type === 'Document'))
                      .map(l => l.targetNode?.id === selectedNode.id ? l.sourceNode : l.targetNode);
                    const uniqueDocs = Array.from(new Map(connectedDocs.map(d => [d.id, d])).values());

                    if (uniqueDocs.length === 0) {
                      return <p className="text-sm text-muted">No directly connected evidence document found in current query context.</p>;
                    }

                    return (
                      <div className="flex flex-col gap-8">
                        {uniqueDocs.map((doc, i) => (
                          <div
                            key={i}
                            className="evidence-item"
                            style={{ cursor: 'pointer' }}
                            onClick={() => setSelectedNode(doc)}
                          >
                            <div className="evidence-header">
                              <div className="evidence-title">{doc.name}</div>
                              <span className="text-mono text-xs text-cyan">T={doc.trust_score}</span>
                            </div>
                            <span className="text-xs text-muted" style={{ textTransform: 'capitalize' }}>
                              Source type: {doc.source_type?.replace('_', ' ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          ) : (
            /* Main Query / Overall Inspector stats when no node is clicked */
            <div>
              {evidenceData ? (
                <div className="animate-in">
                  <div className="details-header">
                    <h3 className="details-title">{evidenceData.entity}</h3>
                    <div className="details-subtitle">Investigation Summary</div>
                  </div>

                  <div className="confidence-gauge">
                    <div className="gauge-header">
                      <span className="text-sm font-semibold">Claim Confidence</span>
                      <span className="text-cyan font-bold text-mono">
                        {(evidenceData.claim_confidence * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="gauge-bar-bg">
                      <div
                        className="gauge-bar-fill"
                        style={{ width: `${evidenceData.claim_confidence * 100}%` }}
                      ></div>
                    </div>
                    <div className="text-xs text-muted" style={{ marginTop: 8 }}>
                      Formula: 1 - ∏(1 - T(eᵢ)) across all {evidenceData.evidence_count} corroborating pieces of evidence.
                    </div>
                  </div>

                  <h4 className="text-sm text-muted" style={{ marginBottom: 12 }}>Ranked Evidence Chain</h4>
                  <div className="evidence-list">
                    {evidenceData.evidence.map((ev) => (
                      <div key={ev.doc_id} className="evidence-item">
                        <div className="evidence-header">
                          <h5 className="evidence-title">{ev.title}</h5>
                          <span
                            className="evidence-trust"
                            style={{
                              background: ev.trust_score > 0.7 ? '#10b98115' : ev.trust_score > 0.4 ? '#f59e0b15' : '#ef444415',
                              color: ev.trust_score > 0.7 ? '#10b981' : ev.trust_score > 0.4 ? '#f59e0b' : '#ef4444',
                            }}
                          >
                            T={ev.trust_score}
                          </span>
                        </div>
                        <div className="text-xs text-muted" style={{ marginBottom: 6 }}>
                          Source: <strong style={{ textTransform: 'capitalize' }}>{ev.source_type?.replace('_', ' ')}</strong> | Corroboration: {ev.corroboration_count} docs
                        </div>
                        {ev.relations.length > 0 && (
                          <div className="evidence-relations">
                            {ev.relations.map((rel, rIdx) => (
                              <div key={rIdx} className="relation-chip">
                                <span className="relation-pred">{rel.predicate}</span>{' '}
                                <span className="text-primary">{rel.object}</span>
                                {(rel.valid_from || rel.valid_to) && (
                                  <span className="relation-dates">
                                    {rel.valid_from || '???'} to {rel.valid_to || 'ongoing'}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        <button
                          className="btn btn-ghost btn-sm source-link-btn"
                          style={{ marginTop: 8, padding: '4px 8px', width: 'auto' }}
                          onClick={() => navigate(`/files/${ev.doc_id}`)}
                        >
                          Inspect Document ➔
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="empty-state">
                  <div className="icon">🔍</div>
                  <h3>Select an Entity</h3>
                  <p className="text-muted">Enter a search query or click a suggested entity to load the evidence graph.</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
