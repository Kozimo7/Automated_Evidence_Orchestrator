import { useState } from 'react';
import './MockPage.css';

export default function Admin() {
  const [backend, setBackend] = useState('s3');

  return (
    <div className="animate-in">
      <div className="page-header">
        <h1>System Admin</h1>
        <p>Configure storage, credentials, and system settings</p>
      </div>

      <div className="grid-2" style={{ marginBottom: 28 }}>
        {/* Storage config */}
        <div className="card">
          <h3 className="detail-section-title">☁️ Storage Backend</h3>
          <div className="admin-toggle-group">
            <button
              className={`admin-toggle ${backend === 'local' ? 'admin-toggle-active' : ''}`}
              onClick={() => setBackend('local')}
            >
              💾 Local Storage
            </button>
            <button
              className={`admin-toggle ${backend === 's3' ? 'admin-toggle-active' : ''}`}
              onClick={() => setBackend('s3')}
            >
              ☁️ Amazon S3
            </button>
          </div>

          {backend === 's3' && (
            <div className="admin-fields">
              <div className="admin-field">
                <label className="admin-label">S3 Bucket Name</label>
                <input className="input" defaultValue="evidence-orchestrator" readOnly />
              </div>
              <div className="admin-field">
                <label className="admin-label">AWS Region</label>
                <input className="input" defaultValue="eu-north-1" readOnly />
              </div>
              <div className="admin-field">
                <label className="admin-label">Access Key ID</label>
                <input className="input" type="password" defaultValue="AKIAVVY2GZT335••••••" readOnly />
              </div>
              <div className="admin-field">
                <label className="admin-label">Secret Access Key</label>
                <input className="input" type="password" defaultValue="••••••••••••••••••" readOnly />
              </div>
            </div>
          )}

          {backend === 'local' && (
            <div className="admin-fields">
              <div className="admin-field">
                <label className="admin-label">Upload Directory</label>
                <input className="input" defaultValue="/app/storage/uploads" readOnly />
              </div>
              <div className="admin-field">
                <label className="admin-label">Processed Directory</label>
                <input className="input" defaultValue="/app/storage/processed" readOnly />
              </div>
            </div>
          )}
        </div>

        {/* System settings */}
        <div className="card">
          <h3 className="detail-section-title">⚙️ System Settings</h3>
          <div className="admin-fields">
            <div className="admin-field">
              <label className="admin-label">Max Upload Size</label>
              <input className="input" defaultValue="500 MB" readOnly />
            </div>
            <div className="admin-field">
              <label className="admin-label">Whisper Model</label>
              <select className="input" defaultValue="base" disabled>
                <option value="tiny">tiny</option>
                <option value="base">base</option>
                <option value="small">small</option>
                <option value="medium">medium</option>
                <option value="large-v3">large-v3</option>
              </select>
            </div>
            <div className="admin-field">
              <label className="admin-label">OCR Languages</label>
              <input className="input" defaultValue="eng" readOnly />
            </div>
            <div className="admin-field">
              <label className="admin-label">Worker Concurrency</label>
              <input className="input" defaultValue="16 (solo)" readOnly />
            </div>
          </div>
        </div>
      </div>

      {/* API Health */}
      <div className="card" style={{ marginBottom: 28 }}>
        <h3 className="detail-section-title">🩺 Service Health</h3>
        <div className="grid-4">
          <HealthItem name="FastAPI" status="healthy" />
          <HealthItem name="PostgreSQL" status="healthy" />
          <HealthItem name="Redis" status="healthy" />
          <HealthItem name="Celery Worker" status="healthy" />
        </div>
      </div>

      <div className="card">
        <h3 className="detail-section-title">👥 User Management</h3>
        <p className="text-muted" style={{ marginBottom: 16 }}>
          Role-based access control for evidence management.
        </p>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Last Active</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>admin@orchestrator.io</td>
                <td><span className="type-tag">Admin</span></td>
                <td className="text-sm text-muted">Just now</td>
                <td><span style={{ color: 'var(--status-completed)' }}>● Active</span></td>
              </tr>
              <tr>
                <td>analyst@orchestrator.io</td>
                <td><span className="type-tag">Analyst</span></td>
                <td className="text-sm text-muted">2 hours ago</td>
                <td><span style={{ color: 'var(--status-completed)' }}>● Active</span></td>
              </tr>
              <tr>
                <td>viewer@orchestrator.io</td>
                <td><span className="type-tag">Viewer</span></td>
                <td className="text-sm text-muted">3 days ago</td>
                <td><span style={{ color: 'var(--text-muted)' }}>● Inactive</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="mock-banner">
        🎨 This page shows mock data — admin controls will be connected in a future update.
      </div>
    </div>
  );
}

function HealthItem({ name, status }) {
  const color = status === 'healthy' ? 'var(--status-completed)' : 'var(--status-failed)';
  return (
    <div className="health-item card">
      <span className="health-dot" style={{ background: color, boxShadow: `0 0 8px ${color}` }}></span>
      <div>
        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{name}</div>
        <div className="text-xs" style={{ color, textTransform: 'capitalize' }}>{status}</div>
      </div>
    </div>
  );
}
