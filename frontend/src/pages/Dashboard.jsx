import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import DropZone from '../components/DropZone';
import StatCard from '../components/StatCard';
import StatusBadge from '../components/StatusBadge';
import { uploadFiles, listEvidence, getStats } from '../api/client';
import './Dashboard.css';

export default function Dashboard() {
  const navigate = useNavigate();
  const [files, setFiles] = useState([]);
  const [stats, setStats] = useState({ total: 0, by_status: {}, by_type: {} });
  const [isUploading, setIsUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [filesData, statsData] = await Promise.all([
        listEvidence(),
        getStats(),
      ]);
      setFiles(filesData);
      setStats(statsData);
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    }
  }, []);

  useEffect(() => {
    loadData();
    // Poll for updates every 5 seconds
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, [loadData]);

  async function handleUpload(selectedFiles) {
    setIsUploading(true);
    setUploadMessage('');
    try {
      const result = await uploadFiles(selectedFiles);
      setUploadMessage(result.summary_message);
      await loadData();
    } catch (err) {
      setUploadMessage('Upload failed. Is the API running?');
      console.error(err);
    } finally {
      setIsUploading(false);
    }
  }

  const FILE_TYPE_ICONS = {
    pdf: '📄', photo: '🖼️', audio: '🎵', video: '🎬',
    document: '📝', spreadsheet: '📊', text: '📃', email: '✉️',
    unknown: '📎',
  };

  return (
    <div className="animate-in">
      <div className="page-header">
        <h1>Command Center</h1>
        <p>Upload evidence and monitor your ingestion pipeline</p>
      </div>

      {/* Stats row */}
      <div className="grid-4 dashboard-stats">
        <StatCard icon="📁" label="Total Files" value={stats.total} accent="cyan" />
        <StatCard icon="✅" label="Completed" value={stats.by_status?.COMPLETED || 0} accent="green" />
        <StatCard icon="⏳" label="Processing" value={(stats.by_status?.PENDING || 0) + (stats.by_status?.PROCESSING || 0)} accent="yellow" />
        <StatCard icon="📊" label="File Types" value={Object.keys(stats.by_type || {}).length} accent="purple" />
      </div>

      {/* Upload Zone */}
      <section className="dashboard-section">
        <DropZone onUpload={handleUpload} isUploading={isUploading} />
        {uploadMessage && (
          <div className="upload-message animate-in">{uploadMessage}</div>
        )}
      </section>

      {/* Recent Evidence */}
      <section className="dashboard-section">
        <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
          <h2 className="section-title">Recent Evidence</h2>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/files')}>
            View All →
          </button>
        </div>

        {files.length === 0 ? (
          <div className="empty-state">
            <div className="icon">📂</div>
            <h3>No evidence files yet</h3>
            <p className="text-muted">Upload files above to get started</p>
          </div>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>File Name</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Hash (SHA-256)</th>
                  <th>Uploaded</th>
                </tr>
              </thead>
              <tbody>
                {files.slice(0, 10).map((file) => (
                  <tr
                    key={file.id}
                    className="table-row-clickable"
                    onClick={() => navigate(`/files/${file.id}`)}
                  >
                    <td>
                      <div className="flex items-center gap-8">
                        <span className="file-type-icon">
                          {FILE_TYPE_ICONS[file.file_type] || '📎'}
                        </span>
                        <span className="truncate" style={{ maxWidth: 280 }}>
                          {file.file_name}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="type-tag">{file.file_type}</span>
                    </td>
                    <td><StatusBadge status={file.status} /></td>
                    <td>
                      <code className="text-mono text-xs text-muted">
                        {file.file_hash.slice(0, 16)}…
                      </code>
                    </td>
                    <td className="text-sm text-muted">
                      {new Date(file.uploaded_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
