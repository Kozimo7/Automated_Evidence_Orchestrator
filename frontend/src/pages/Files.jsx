import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import StatusBadge from '../components/StatusBadge';
import PipelineProgress from '../components/PipelineProgress';
import { useToast } from '../components/ToastContext';
import {
  FileTypeIcon,
  IconSearch,
  IconTable,
  IconGrid,
  IconCopy,
  IconCheck,
  IconUpload,
  IconArrowRight,
  IconVault,
  IconAlert,
  IconRefresh,
} from '../components/Icons';
import { listEvidence, retryEvidence } from '../api/client';
import './Files.css';

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function Files() {
  const navigate = useNavigate();
  const { notify } = useToast();

  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterType, setFilterType] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('date-desc');
  const [viewMode, setViewMode] = useState('table');
  const [copiedId, setCopiedId] = useState(null);

  const loadFiles = useCallback(async () => {
    try {
      const filters = {};
      if (filterStatus) filters.status = filterStatus;
      if (filterType) filters.file_type = filterType;
      const data = await listEvidence(filters);
      setFiles(Array.isArray(data) ? data : []);
      setError('');
    } catch (err) {
      setError('Failed to load evidence vault from localhost:8000.');
      console.error('Failed to load files:', err);
    } finally {
      setLoading(false);
    }
  }, [filterStatus, filterType]);

  useEffect(() => {
    loadFiles();
    const interval = setInterval(loadFiles, 3000);
    return () => clearInterval(interval);
  }, [loadFiles]);

  async function handleRetry(e, file) {
    e.stopPropagation();
    try {
      await retryEvidence(file.id);
      notify(`Re-queued "${file.file_name}" for processing.`, 'success');
      await loadFiles();
    } catch (err) {
      notify(`Retry failed: ${err.message}`, 'error');
    }
  }

  async function handleCopyHash(e, file) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(file.file_hash);
      setCopiedId(file.id);
      notify(`Copied full SHA-256 hash for ${file.file_name}`, 'info', 2500);
      setTimeout(() => setCopiedId((prev) => (prev === file.id ? null : prev)), 1800);
    } catch {
      notify('Clipboard unavailable in this browser context.', 'error');
    }
  }

  function resetFilters() {
    setSearch('');
    setFilterStatus('');
    setFilterType('');
    setSortBy('date-desc');
  }

  const queryLower = search.trim().toLowerCase();
  const processed = files
    .filter((f) => {
      if (!queryLower) return true;
      return (
        f.file_name.toLowerCase().includes(queryLower) ||
        f.file_hash.toLowerCase().includes(queryLower)
      );
    })
    .sort((a, b) => {
      if (sortBy === 'date-desc') return new Date(b.uploaded_at) - new Date(a.uploaded_at);
      if (sortBy === 'date-asc') return new Date(a.uploaded_at) - new Date(b.uploaded_at);
      if (sortBy === 'name-asc') return a.file_name.localeCompare(b.file_name);
      if (sortBy === 'name-desc') return b.file_name.localeCompare(a.file_name);
      return 0;
    });

  const hasActiveFilters = Boolean(search || filterStatus || filterType);

  return (
    <div className="vault-page">
      <header className="page-header">
        <div className="page-header-copy">
          <h1>Evidence Vault</h1>
          <p>Search, filter, and verify SHA-256 provenance across all ingested evidence records.</p>
        </div>
        <div className="page-header-actions">
          <div className="segmented-toggle" role="group" aria-label="Vault layout mode">
            <button
              type="button"
              className={`seg-btn ${viewMode === 'table' ? 'seg-btn-active' : ''}`}
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
            >
              <IconTable size={14} />
              <span>Table</span>
            </button>
            <button
              type="button"
              className={`seg-btn ${viewMode === 'grid' ? 'seg-btn-active' : ''}`}
              onClick={() => setViewMode('grid')}
              aria-pressed={viewMode === 'grid'}
            >
              <IconGrid size={14} />
              <span>Cards</span>
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate('/')}
          >
            <IconUpload size={15} />
            <span>Ingest Files</span>
          </button>
        </div>
      </header>

      {error && (
        <div className="notice-banner notice-error" role="alert" style={{ marginBottom: 16 }}>
          <div className="flex items-center gap-8">
            <IconAlert size={16} />
            <span>{error}</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={loadFiles}>
            Retry
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <section className="panel vault-toolbar" aria-label="Filter evidence">
        <div className="vault-search-wrap">
          <span className="vault-search-icon" aria-hidden="true">
            <IconSearch size={15} />
          </span>
          <input
            type="search"
            className="input vault-search-input"
            placeholder="Filter by filename or SHA-256 hash..."
            aria-label="Filter by filename or SHA-256 hash"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="vault-filters-row">
          <select
            className="select vault-select"
            aria-label="Filter by status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Queued</option>
            <option value="PROCESSING">Processing</option>
            <option value="COMPLETED">Completed</option>
            <option value="FAILED">Failed</option>
          </select>

          <select
            className="select vault-select"
            aria-label="Filter by format"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
          >
            <option value="">All Formats</option>
            <option value="pdf">PDF</option>
            <option value="photo">Photo</option>
            <option value="audio">Audio</option>
            <option value="video">Video</option>
            <option value="document">Document</option>
            <option value="spreadsheet">Spreadsheet</option>
            <option value="text">Text</option>
            <option value="email">Email</option>
          </select>

          <select
            className="select vault-select"
            aria-label="Sort evidence"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="date-desc">Newest First</option>
            <option value="date-asc">Oldest First</option>
            <option value="name-asc">Name (A–Z)</option>
            <option value="name-desc">Name (Z–A)</option>
          </select>

          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>
              Reset
            </button>
          )}
        </div>

        <div className="vault-count mono">
          {processed.length} {processed.length === 1 ? 'RECORD' : 'RECORDS'}
        </div>
      </section>

      {/* Main List / Grid */}
      {loading ? (
        <div className="panel" style={{ padding: 20 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="skeleton-line" />
            <div className="skeleton-line" style={{ width: '90%' }} />
            <div className="skeleton-line" style={{ width: '95%' }} />
            <div className="skeleton-line" style={{ width: '85%' }} />
          </div>
        </div>
      ) : processed.length === 0 ? (
        <div className="panel">
          <div className="empty-state">
            <div className="empty-state-icon">
              <IconVault size={28} />
            </div>
            <h3>{hasActiveFilters ? 'No matching evidence records' : 'Evidence vault is empty'}</h3>
            <p>
              {hasActiveFilters
                ? 'Adjust or clear your search and status filters to see all ingested exhibits.'
                : 'Upload raw documents, audio, video, or images from Overview to populate the vault.'}
            </p>
            {hasActiveFilters ? (
              <button type="button" className="btn btn-sm" onClick={resetFilters} style={{ marginTop: 8 }}>
                Clear Filters
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/')} style={{ marginTop: 8 }}>
                Go to Overview Intake
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'table' ? (
        <div className="panel">
          <div
            tabIndex={0}
            role="region"
            aria-label="Evidence vault table"
            className="table-scroll"
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Exhibit Name</th>
                  <th scope="col">Format</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="col-num">SHA-256 Digest</th>
                  <th scope="col" className="col-num">Ingested</th>
                  <th scope="col" className="col-num">Action</th>
                </tr>
              </thead>
              <tbody>
                {processed.map((file) => (
                  <tr
                    key={file.id}
                    className="row-interactive"
                    onClick={() => navigate(`/files/${file.id}`)}
                  >
                    <td>
                      <div className="vault-name-cell">
                        <span className="vault-type-icon">
                          <FileTypeIcon type={file.file_type} size={15} />
                        </span>
                        <span className="truncate" title={file.file_name}>
                          {file.file_name}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="format-tag">{file.file_type}</span>
                    </td>
                    <td>
                      <div className="vault-status-cell">
                        <StatusBadge status={file.status} />
                        {(file.status === 'PROCESSING' || file.status === 'PENDING') && (
                          <PipelineProgress
                            progress={file.progress ?? 0}
                            stage={file.stage}
                            compact
                          />
                        )}
                        {file.status === 'FAILED' && file.error && (
                          <span className="vault-error-note truncate" title={file.error}>
                            {file.error}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="col-num">
                      <button
                        type="button"
                        className="hash-copy-btn mono"
                        onClick={(e) => handleCopyHash(e, file)}
                        title={`Copy full SHA-256: ${file.file_hash}`}
                        aria-label={`Copy SHA-256 digest for ${file.file_name}`}
                      >
                        <span>{file.file_hash.slice(0, 16)}</span>
                        {copiedId === file.id ? <IconCheck size={12} /> : <IconCopy size={12} />}
                      </button>
                    </td>
                    <td className="col-num muted" style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                      {formatDate(file.uploaded_at)}
                    </td>
                    <td className="col-num">
                      <div className="flex items-center gap-6" style={{ justifyContent: 'flex-end' }}>
                        {file.status === 'FAILED' && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={(e) => handleRetry(e, file)}
                          >
                            <IconRefresh size={12} />
                            <span>Retry</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/files/${file.id}`);
                          }}
                        >
                          <span>Inspect</span>
                          <IconArrowRight size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="vault-grid">
          {processed.map((file) => (
            <article
              key={file.id}
              className="panel vault-card"
              tabIndex={0}
              onClick={() => navigate(`/files/${file.id}`)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigate(`/files/${file.id}`);
                }
              }}
            >
              <div className="vault-card-top">
                <span className="format-tag">
                  <FileTypeIcon type={file.file_type} size={13} />
                  <span>{file.file_type}</span>
                </span>
                <StatusBadge status={file.status} />
              </div>

              <h2 className="vault-card-title truncate" title={file.file_name}>
                {file.file_name}
              </h2>

              {(file.status === 'PROCESSING' || file.status === 'PENDING') && (
                <PipelineProgress
                  progress={file.progress ?? 0}
                  stage={file.stage}
                  compact
                />
              )}

              {file.status === 'FAILED' && (
                <div className="vault-card-error">
                  <span className="vault-error-note truncate" title={file.error || 'Processing failed'}>
                    {file.error || 'Processing failed'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={(e) => handleRetry(e, file)}
                  >
                    <IconRefresh size={12} />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              <div className="vault-card-footer">
                <button
                  type="button"
                  className="hash-copy-btn mono"
                  onClick={(e) => handleCopyHash(e, file)}
                  title={`Copy full SHA-256: ${file.file_hash}`}
                >
                  <span>{file.file_hash.slice(0, 14)}</span>
                  {copiedId === file.id ? <IconCheck size={12} /> : <IconCopy size={12} />}
                </button>
                <span className="mono muted" style={{ fontSize: '0.74rem' }}>
                  {formatDate(file.uploaded_at)}
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
