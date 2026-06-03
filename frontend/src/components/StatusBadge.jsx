import './StatusBadge.css';

const STATUS_CONFIG = {
  PENDING:    { label: 'Pending',    className: 'badge-pending' },
  PROCESSING: { label: 'Processing', className: 'badge-processing' },
  COMPLETED:  { label: 'Completed',  className: 'badge-completed' },
  FAILED:     { label: 'Failed',     className: 'badge-failed' },
};

export default function StatusBadge({ status }) {
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.PENDING;
  return (
    <span className={`status-badge ${config.className}`}>
      <span className="status-badge-dot"></span>
      {config.label}
    </span>
  );
}
