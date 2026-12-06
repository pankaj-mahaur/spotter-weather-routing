import { Icon } from './Icon';
import {
  formatDuration, formatEta, formatMiles, riskColors, riskLabels, riskLevels, routeColor, routeLabel,
  type Checkpoint, type Plan, type PlottedCheckpoint,
} from './routing';

interface Props {
  plan: Plan;
  activeId: string;
  selectedPoint: PlottedCheckpoint | null;
  onEditTrip: () => void;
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

export function RouteResults({ plan, activeId, selectedPoint, onEditTrip, onSelectRoute, onSelectPoint }: Props) {
  const activeRoute = plan.routes.find((route) => route.id === activeId);

  return (
    <section id="route-comparison" className="route-results" aria-labelledby="results-title" tabIndex={-1}>
      <div className="panel-heading">
        <h2 id="results-title">Route comparison</h2>
        <button className="panel-action" type="button" onClick={onEditTrip}>Edit trip</button>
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
          const riskMiles = { ...summary.miles_by_level, unknown: summary.unknown_miles };
          const shownRisks = [...riskLevels, 'unknown' as const].filter((risk) => riskMiles[risk] > 0);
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
                <span className="route-metrics">
                  <strong>{formatDuration(summary.duration_seconds)}</strong>
                  <span>{formatMiles(summary.distance_miles)}</span>
                </span>
                <span className="risk-bar" role="img" aria-label={shownRisks.map((risk) =>
                  `${riskLabels[risk]} ${formatMiles(riskMiles[risk])}`).join(', ')}>
                  {shownRisks.map((risk) => <span key={risk} style={{
                    flexGrow: riskMiles[risk], backgroundColor: `rgb(${riskColors[risk].join(' ')})`,
                  }} />)}
                </span>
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
          <summary><Icon name="next" />{routeLabel(activeRoute.id)} checkpoints ({activeRoute.checkpoints.length})</summary>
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
      <p className="route-sources">
        Routes by <a href="https://openrouteservice.org/">openrouteservice</a>
        {' · '}Weather by <a href="https://open-meteo.com/">Open-Meteo</a>
      </p>
    </section>
  );
}
