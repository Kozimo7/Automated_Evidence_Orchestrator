import './StatusBadge.css';

const STATUS_CONFIG = {
  PENDING: { label: 'Queued', className: 'status-pending' },
  PROCESSING: { label: 'Processing', className: 'status-processing' },
  COMPLETED: { label: 'Completed', className: 'status-completed' },
  FAILED: { label: 'Failed', className: 'status-failed' },
};

export default function StatusBadge({ status }) {
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.PENDING;
  return (
    <span className={`status-badge mono ${config.className}`}>
      <span className="status-dot" aria-hidden="true" />
      <span>{config.label}</span>
    </span>
  );
}
