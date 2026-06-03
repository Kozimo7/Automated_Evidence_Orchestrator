import './MockPage.css';

const MOCK_TYPE_DATA = [
  { type: 'PDF', count: 23, pct: 38 },
  { type: 'Audio', count: 15, pct: 25 },
  { type: 'Photo', count: 12, pct: 20 },
  { type: 'Video', count: 7, pct: 12 },
  { type: 'Other', count: 3, pct: 5 },
];

const MOCK_TIMELINE = [
  { date: 'May 26', count: 4 },
  { date: 'May 27', count: 8 },
  { date: 'May 28', count: 3 },
  { date: 'May 29', count: 12 },
  { date: 'May 30', count: 6 },
  { date: 'May 31', count: 15 },
  { date: 'Jun 01', count: 9 },
];

export default function Reports() {
  const maxCount = Math.max(...MOCK_TIMELINE.map((d) => d.count));

  return (
    <div className="animate-in">
      <div className="page-header">
        <h1>Analytics & Reports</h1>
        <p>Overview of ingestion metrics and evidence statistics</p>
      </div>

      <div className="grid-2" style={{ marginBottom: 28 }}>
        {/* Distribution */}
        <div className="card">
          <h3 className="detail-section-title">📊 Evidence by Type</h3>
          <div className="bar-chart">
            {MOCK_TYPE_DATA.map((item) => (
              <div key={item.type} className="bar-row">
                <span className="bar-label">{item.type}</span>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${item.pct}%` }}></div>
                </div>
                <span className="bar-count">{item.count}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Summary stats */}
        <div className="card">
          <h3 className="detail-section-title">📈 Summary</h3>
          <div className="metadata-grid">
            <div className="meta-row">
              <span className="meta-label">Total Evidence</span>
              <span className="meta-value" style={{ fontWeight: 700, fontSize: '1.1rem' }}>60</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">Success Rate</span>
              <span className="meta-value" style={{ color: 'var(--status-completed)' }}>96.7%</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">Avg Processing Time</span>
              <span className="meta-value">14.2s</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">Total Data Ingested</span>
              <span className="meta-value">2.4 GB</span>
            </div>
            <div className="meta-row">
              <span className="meta-label">Languages Detected</span>
              <span className="meta-value">3 (en, ro, de)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Timeline */}
      <div className="card" style={{ marginBottom: 28 }}>
        <h3 className="detail-section-title">📅 Ingestion Timeline (Last 7 Days)</h3>
        <div className="timeline-chart">
          {MOCK_TIMELINE.map((day) => (
            <div key={day.date} className="timeline-bar-container">
              <div className="timeline-count">{day.count}</div>
              <div
                className="timeline-bar"
                style={{ height: `${(day.count / maxCount) * 140}px` }}
              ></div>
              <div className="timeline-label">{day.date}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Export */}
      <div className="card">
        <h3 className="detail-section-title">📤 Export Reports</h3>
        <p className="text-muted" style={{ marginBottom: 16 }}>
          Generate and download forensic reports in various formats.
        </p>
        <div className="flex gap-12">
          <button className="btn btn-primary">Export PDF Report</button>
          <button className="btn btn-secondary">Export CSV Data</button>
          <button className="btn btn-secondary">Export JSON Bundle</button>
        </div>
      </div>

      <div className="mock-banner">
        🎨 This page shows mock data — live analytics will be connected in a future update.
      </div>
    </div>
  );
}
