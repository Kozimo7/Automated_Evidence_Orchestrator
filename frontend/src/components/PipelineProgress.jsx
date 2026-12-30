import { IconCheck } from './Icons';
import './PipelineProgress.css';

const PIPELINE_STEPS = [
  { key: 'parse', label: 'Parse', min: 1, done: 50 },
  { key: 'llm', label: 'LLM', min: 51, done: 85 },
  { key: 'embed', label: 'Embed', min: 86, done: 94 },
  { key: 'graph', label: 'Neo4j', min: 95, done: 100 },
];

export default function PipelineProgress({ progress = 0, stage = '', compact = false }) {
  const pct = Math.max(0, Math.min(100, Number(progress) || 0));

  return (
    <div className={`pipeline-progress ${compact ? 'pipeline-progress-compact' : ''}`}>
      <div className="pipeline-progress-head">
        <span className="pipeline-stage truncate" title={stage || 'Processing...'}>
          {stage || 'Processing...'}
        </span>
        <span className="pipeline-pct mono">{pct}%</span>
      </div>

      <div
        className="pipeline-bar-track"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={stage || 'Pipeline progress'}
      >
        <div
          className="pipeline-bar-fill"
          style={{ width: `${Math.max(pct, 4)}%` }}
        />
      </div>

      <ol className="pipeline-steps mono" aria-label="Pipeline stages">
        {PIPELINE_STEPS.map((step) => {
          const isDone = pct >= step.done;
          const isActive = !isDone && pct >= step.min;
          const stateClass = isDone
            ? 'step-done'
            : isActive
              ? 'step-active'
              : 'step-idle';
          return (
            <li key={step.key} className={`pipeline-step ${stateClass}`}>
              <span className="pipeline-step-mark" aria-hidden="true">
                {isDone ? <IconCheck size={10} /> : <span className="pipeline-step-dot" />}
              </span>
              <span>{step.label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
