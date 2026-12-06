import { useId, useState } from 'react';
import { Icon } from './Icon';
import { formatEta, riskColors, riskLabels, riskLevels, type ForecastFrame } from './routing';

interface Props {
  frame: ForecastFrame | undefined;
  hour: number;
  showHeatmap: boolean;
  loading: boolean;
  error: Error | null;
  checkpointOpen: boolean;
  onExpand: () => void;
  onHour: (hour: number) => void;
  onToggle: (visible: boolean) => void;
  onRetry: () => void;
}

export function ForecastControls({
  frame, hour, showHeatmap, loading, error, checkpointOpen, onExpand, onHour, onToggle, onRetry,
}: Props) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const showTimeline = expanded && !checkpointOpen;
  const uncovered = frame?.risk.filter((risk) => risk === null).length ?? 0;
  return (
    <section className="forecast-controls" aria-labelledby={`${id}-title`} data-expanded={showTimeline}>
      <div className="forecast-heading">
        <h3 id={`${id}-title`}><Icon name="forecast" />Corridor forecast</h3>
        {frame && (
          <button className="forecast-disclosure" type="button" aria-controls={`${id}-timeline`}
            aria-expanded={showTimeline} aria-label="Forecast timeline" onClick={() => {
              if (!showTimeline) onExpand();
              setExpanded(!showTimeline);
            }}>
            <Icon name="forecast" />
            Forecast <span className="forecast-disclosure-hour">+{hour} hr</span>
            <Icon name="next" />
          </button>
        )}
        {frame && (
          <label className="forecast-toggle">
            <input type="checkbox" checked={showHeatmap} onChange={(event) => onToggle(event.currentTarget.checked)} />
            Heatmap
          </label>
        )}
      </div>
      {loading && <p className="forecast-status" role="status">Loading 49 forecast hours…</p>}
      {error && (
        <div className="forecast-status">
          <p role="alert">{error.message}</p>
          <button className="forecast-retry" type="button" onClick={onRetry}>Retry forecast</button>
        </div>
      )}
      {frame && (
        <div id={`${id}-timeline`} className="forecast-details">
          <div className="forecast-time">
            <time dateTime={frame.time}>{formatEta(frame.time)}</time>
            <output htmlFor={`${id}-hour`}>+{hour} hr</output>
          </div>
          <div className="forecast-timeline">
            <button type="button" aria-label="Previous forecast hour" disabled={hour === 0}
              onClick={() => onHour(hour - 1)}><Icon name="previous" /></button>
            <div className="forecast-track">
              <label className="sr-only" htmlFor={`${id}-hour`}>Forecast hour</label>
              <input className="forecast-slider" id={`${id}-hour`} type="range" min={0} max={48} step={1}
                value={hour} aria-valuetext={`${hour} hours · ${formatEta(frame.time)}`}
                onChange={(event) => onHour(event.currentTarget.valueAsNumber)} />
              <div className="forecast-ticks" aria-hidden="true">
                <span>+0 hr</span><span>+24 hr</span><span>+48 hr</span>
              </div>
            </div>
            <button type="button" aria-label="Next forecast hour" disabled={hour === 48}
              onClick={() => onHour(hour + 1)}><Icon name="next" /></button>
          </div>
          <ul className="forecast-legend" aria-label="Weather risk scale">
            {riskLevels.map((risk) => (
              <li key={risk}>
                <span aria-hidden="true" style={{ backgroundColor: `rgb(${riskColors[risk].join(' ')})` }} />
                {riskLabels[risk]}
              </li>
            ))}
          </ul>
          <p className="forecast-note">Checkpoint dots show weather at their ETAs.</p>
        </div>
      )}
      {frame && uncovered > 0 && <p className="forecast-status" role="status">
        {uncovered === frame.risk.length ? 'No forecast for this hour.' : 'Forecast unavailable in parts of the corridor.'}
      </p>}
    </section>
  );
}
