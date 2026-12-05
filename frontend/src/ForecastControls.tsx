import { useId } from 'react';
import { formatEta, type ForecastFrame } from './routing';

interface Props {
  frame: ForecastFrame | undefined;
  hour: number;
  showHeatmap: boolean;
  loading: boolean;
  error: Error | null;
  onHour: (hour: number) => void;
  onToggle: (visible: boolean) => void;
  onRetry: () => void;
}

export function ForecastControls({ frame, hour, showHeatmap, loading, error, onHour, onToggle, onRetry }: Props) {
  const id = useId();
  return (
    <section className="forecast-controls" aria-labelledby={`${id}-title`}>
      <div className="forecast-heading">
        <h3 id={`${id}-title`}>Corridor forecast</h3>
        {frame && (
          <label className="forecast-toggle">
            <input type="checkbox" checked={showHeatmap} onChange={(event) => onToggle(event.currentTarget.checked)} />
            Show heatmap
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
        <>
          <div className="forecast-time">
            <label htmlFor={`${id}-hour`}>Forecast hour</label>
            <output htmlFor={`${id}-hour`}>{hour} hr</output>
          </div>
          <input
            className="forecast-slider"
            id={`${id}-hour`}
            type="range"
            min={0}
            max={48}
            step={1}
            value={hour}
            aria-valuetext={`${hour} hours · ${formatEta(frame.time)}`}
            onChange={(event) => onHour(event.currentTarget.valueAsNumber)}
          />
          <div className="forecast-ticks" aria-hidden="true"><span>0 hr</span><span>24 hr</span><span>48 hr</span></div>
          <time className="forecast-status" dateTime={frame.time}>{formatEta(frame.time)}</time>
          {frame.risk.every((risk) => risk === null) && (
            <p className="forecast-status" role="status">No forecast for this hour.</p>
          )}
        </>
      )}
    </section>
  );
}
