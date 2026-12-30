import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import StatusBadge from '../components/StatusBadge';
import { listEvidence, nukeSystem, retryEvidence } from '../api/client';
import './Files.css';

const FILE_TYPE_ICONS = {
  pdf: '📄', photo: '🖼️', audio: '🎵', video: '🎬',
  document: '📝', spreadsheet: '📊', text: '📃', email: '✉️',
  unknown: '📎',
};

const PIPELINE_STEPS = [
  { key: 'parse', label: 'Parse', min: 1, done: 50 },
  { key: 'llm', label: 'LLM', min: 51, done: 85 },
  { key: 'embed', label: 'Embed', min: 86, done: 94 },
  { key: 'graph', label: 'Neo4j', min: 95, done: 100 },
];

function PipelineSteps({ progress = 0 }) {
  return (
    <div className="flex items-center gap-4" style={{ marginTop: 6, flexWrap: 'wrap' }}>
      {PIPELINE_STEPS.map((s, i) => {
        const isDone = progress >= s.done;
        const isActive = !isDone && progress >= s.min;
        const color = isDone ? 'var(--status-completed)' : isActive ? 'var(--accent-cyan)' : 'var(--text-muted)';
        return (
          <span key={s.key} className="text-xs font-mono" style={{ color, opacity: isDone || isActive ? 1 : 0.45 }}>
            {isDone ? '✓' : isActive ? '●' : '○'} {s.label}{i < PIPELINE_STEPS.length - 1 ? ' →' : ''}
          </span>
        );
      })}
    </div>
  );
}

export default function Files() {
  const navigate = useNavigate();
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('');
  const [filterType, setFilterType] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('date-desc');
  
  // Nuke System State
  const [showNukeModal, setShowNukeModal] = useState(false);
  const [nukeText, setNukeText] = useState('');

  useEffect(() => {
    loadFiles();
    const interval = setInterval(loadFiles, 3000);
    return () => clearInterval(interval);
  }, [filterStatus, filterType]);

  async function loadFiles() {
    try {
      const filters = {};
      if (filterStatus) filters.status = filterStatus;
      if (filterType) filters.file_type = filterType;
      const data = await listEvidence(filters);
      setFiles(data);
    } catch (err) {
      console.error('Failed to load files:', err);
    } finally {
      setLoading(false);
    }
  }

  let processed = files.filter((f) =>
    f.file_name.toLowerCase().includes(search.toLowerCase())
  );

  processed.sort((a, b) => {
    if (sortBy === 'date-desc') return new Date(b.uploaded_at) - new Date(a.uploaded_at);
    if (sortBy === 'date-asc') return new Date(a.uploaded_at) - new Date(b.uploaded_at);
    if (sortBy === 'name-asc') return a.file_name.localeCompare(b.file_name);
    if (sortBy === 'name-desc') return b.file_name.localeCompare(a.file_name);
    return 0;
  });

  return (
    <div className="animate-in">
      <div className="page-header">
        <h1>Evidence Vault</h1>
        <p>Browse and search through all ingested evidence files</p>
      </div>

      {/* Filters */}
      <div className="files-toolbar">
        <input
          className="input"
          type="text"
          placeholder="Search files by name..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ maxWidth: 320 }}
        />
        <div className="flex gap-12">
          <select
            className="input"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            style={{ maxWidth: 180 }}
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="PROCESSING">Processing</option>
            <option value="COMPLETED">Completed</option>
            <option value="FAILED">Failed</option>
          </select>
          <select
            className="input"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            style={{ maxWidth: 180 }}
          >
            <option value="">All Types</option>
            <option value="pdf">PDF</option>
            <option value="photo">Photo</option>
            <option value="audio">Audio</option>
            <option value="video">Video</option>
            <option value="document">Document</option>
            <option value="spreadsheet">Spreadsheet</option>
          </select>
          <select
            className="input"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            style={{ maxWidth: 180 }}
          >
            <option value="date-desc">Newest First</option>
            <option value="date-asc">Oldest First</option>
            <option value="name-asc">Name (A-Z)</option>
            <option value="name-desc">Name (Z-A)</option>
          </select>
          <button 
            className="btn btn-primary" 
            style={{ background: '#ef4444', borderColor: '#b91c1c', marginLeft: 'auto' }}
            onClick={() => setShowNukeModal(true)}
          >
            Files Wipe
          </button>
        </div>
      </div>

      {/* Nuke System Modal */}
      {showNukeModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
          <div className="card" style={{ width: 400, border: '1px solid #ef4444' }}>
            <h2 style={{ color: '#ef4444', marginTop: 0 }}>System Wipe</h2>
            <p className="text-muted" style={{ marginBottom: 20 }}>
              This will permanently destroy ALL evidence in Neo4j, PostgreSQL, and Storage.
              <br/><br/>
              Type <strong style={{ color: '#fff' }}>permanently delete</strong> to confirm.
            </p>
            <input 
              type="text" 
              className="input" 
              value={nukeText} 
              onChange={(e) => setNukeText(e.target.value)} 
              placeholder="permanently delete"
              style={{ width: '100%', marginBottom: 20 }}
            />
            <div className="flex gap-8 justify-end">
              <button className="btn btn-secondary" onClick={() => { setShowNukeModal(false); setNukeText(''); }}>Cancel</button>
              <button 
                className="btn btn-primary" 
                style={{ background: '#ef4444', borderColor: '#b91c1c' }}
                disabled={nukeText !== 'permanently delete'}
                onClick={async () => {
                  try {
                    await nukeSystem();
                    setShowNukeModal(false);
                    setNukeText('');
                    loadFiles();
                    alert("System completely wiped.");
                  } catch (err) {
                    alert("Nuke failed: " + err);
                  }
                }}
              >
                Execute
              </button>
            </div>
          </div>
        </div>
      )}

      {/* File grid */}
      {loading ? (
        <div className="empty-state">
          <div className="spinner" style={{ width: 32, height: 32, margin: '0 auto' }}></div>
          <p style={{ marginTop: 16 }}>Loading evidence files...</p>
        </div>
      ) : processed.length === 0 ? (
        <div className="empty-state">
          <div className="icon">🔍</div>
          <h3>No files found</h3>
          <p className="text-muted">
            {search ? 'Try a different search term' : 'Upload evidence from the Dashboard'}
          </p>
        </div>
      ) : (
        <div className="files-grid">
          {processed.map((file) => (
            <div
              key={file.id}
              className="file-card card"
              onClick={() => navigate(`/files/${file.id}`)}
            >
              <div className="file-card-icon">
                {FILE_TYPE_ICONS[file.file_type] || '📎'}
              </div>
              <div className="file-card-body">
                <div className="file-card-name truncate">{file.file_name}</div>
                <div className="file-card-meta">
                  <span className="type-tag">{file.file_type}</span>
                  <StatusBadge status={file.status} />
                  {(file.status === 'PROCESSING' || file.status === 'PENDING') && typeof file.progress === 'number' && (
                    <span className="font-mono text-xs" style={{ color: 'var(--accent-cyan)', marginLeft: 'auto' }}>
                      {file.progress}%
                    </span>
                  )}
                </div>
                {(file.status === 'PROCESSING' || file.status === 'PENDING') && (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ height: 6, background: 'var(--bg-deep)', borderRadius: 4, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.max(file.progress ?? 5, 5)}%`,
                          height: '100%',
                          background: 'var(--accent-cyan)',
                          transition: 'width 0.3s ease',
                        }}
                      />
                    </div>
                    <div className="text-xs text-muted truncate" style={{ marginTop: 4 }} title={file.stage || ''}>
                      {file.stage || 'Processing...'}
                    </div>
                    <PipelineSteps progress={file.progress ?? 0} />
                  </div>
                )}
                {file.status === 'FAILED' && (
                  <div className="flex items-center justify-between gap-8" style={{ marginTop: 6 }}>
                    <div
                      className="text-xs truncate"
                      style={{ color: 'var(--status-failed)' }}
                      title={file.error || 'Processing failed'}
                    >
                      {file.error || 'Processing failed'}
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 8px', fontSize: '0.75rem', flexShrink: 0 }}
                      onClick={async (e) => {
                        e.stopPropagation();
                        try {
                          await retryEvidence(file.id);
                          loadFiles();
                        } catch (err) {
                          alert('Retry failed: ' + err.message);
                        }
                      }}
                    >
                      ↻ Retry
                    </button>
                  </div>
                )}
                <div className="file-card-hash text-mono text-xs text-muted">
                  SHA-256: {file.file_hash.slice(0, 20)}…
                </div>
                <div className="text-xs text-muted" style={{ marginTop: 4 }}>
                  {new Date(file.uploaded_at).toLocaleString()}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
