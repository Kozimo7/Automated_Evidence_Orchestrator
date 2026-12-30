import './MetricStrip.css';

/**
 * Signal Timetable unified metric strip.
 * Replaces disparate card-style counters with one flush hairline-ruled strip
 * and right-aligned tabular monospace values.
 */
export default function MetricStrip({ items }) {
  return (
    <section
      className="metric-strip"
      style={{ '--metric-cols': items.length }}
      aria-label="Key metrics"
    >
      {items.map((item) => (
        <div key={item.label} className="metric-cell">
          <div className="metric-meta">
            <span className="metric-label">{item.label}</span>
            {item.note && <span className="metric-note">{item.note}</span>}
          </div>
          <span className={`metric-value mono metric-tone-${item.tone || 'neutral'}`}>
            {item.value}
          </span>
        </div>
      ))}
    </section>
  );
}
