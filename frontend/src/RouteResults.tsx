import {
  formatDuration, formatEta, formatMiles, riskColors, riskLabels, routeColor, routeLabel,
  type Checkpoint, type Plan, type PlottedCheckpoint,
} from './routing';

interface Props {
  plan: Plan;
  activeId: string;
  selectedPoint: PlottedCheckpoint | null;
  onSelectRoute: (id: string) => void;
  onSelectPoint: (point: PlottedCheckpoint) => void;
}

export function RiskLabel({ level }: { level: Checkpoint['level'] }) {
  const risk = level ?? 'unknown';
  return (
    <span className="risk-label">
      <span className="risk-dot" aria-hidden="true" style={{ backgroundColor: `rgb(${riskColors[risk].join(' ')})` }} />
      {riskLabels[risk]}
    </span>
  );
}

export function RouteResults({ plan, activeId, selectedPoint, onSelectRoute, onSelectPoint }: Props) {
  const activeRoute = plan.routes.find((route) => route.id === activeId);

  return (
    <section className="route-results" aria-labelledby="results-title">
      <div className="results-heading">
        <h2 id="results-title">Route comparison</h2>
        <a href="#trip-map">View map</a>
      </div>
      <p className="route-reason" role="status">{plan.reason}</p>
      {plan.warnings.length > 0 && (
        <ul className="notice notice-warning" aria-label="Planning warnings">
          {plan.warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      )}
      <ul className="route-list" aria-label="Route options">
        {plan.routes.map((route) => {
          const recommended = route.id === plan.recommended_route_id;
          const { summary } = route;
          return (
            <li key={route.id}>
              <button
                className="route-option"
                type="button"
                aria-pressed={activeId === route.id}
                data-recommended={recommended}
                onClick={() => onSelectRoute(route.id)}
              >
                <span className="route-name">
                  <span className="route-swatch" aria-hidden="true" style={{ backgroundColor: `rgb(${routeColor(plan, route.id).join(' ')})` }} />
                  {routeLabel(route.id)}
                  {recommended && <span className="recommended">Recommended</span>}
                </span>
                <span>{formatMiles(summary.distance_miles)} · {formatDuration(summary.duration_seconds)}</span>
                <span className="route-risk-summary">
                  Severe {formatMiles(summary.miles_by_level.severe)} · High {formatMiles(summary.miles_by_level.high)}
                </span>
                {summary.no_travel && <span className="route-caution">No Travel checkpoint</span>}
                {!summary.forecast_complete && <span className="route-caution">Forecast incomplete</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {activeRoute && (
        <details className="checkpoint-list">
          <summary>{routeLabel(activeRoute.id)} checkpoints ({activeRoute.checkpoints.length})</summary>
          <ul>
            {activeRoute.checkpoints.map((checkpoint) => (
              <li key={checkpoint.mile}>
                <button
                  type="button"
                  aria-pressed={selectedPoint?.routeId === activeId && selectedPoint.checkpoint === checkpoint}
                  onClick={() => onSelectPoint({ routeId: activeRoute.id, checkpoint })}
                >
                  <span>{formatMiles(checkpoint.mile)}</span>
                  <RiskLabel level={checkpoint.level} />
                  <time dateTime={checkpoint.eta}>{formatEta(checkpoint.eta)}</time>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
