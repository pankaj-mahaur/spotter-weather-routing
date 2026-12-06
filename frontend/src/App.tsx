import { useMutation, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { RouteResults } from './RouteResults';
import { TripForm } from './TripForm';
import { TripMap } from './TripMap';
import { planTrip, type PlottedCheckpoint } from './routing';
import spotterMark from './spotter-mark.webp';

async function checkHealth(signal: AbortSignal) {
  const response = await fetch('/api/health', { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Health request failed');

  const result: { status?: string } | null = await response.json();
  if (result?.status !== 'ok') throw new Error('Unexpected health response');

  return result.status;
}

function HealthStatus() {
  const { status } = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => checkHealth(signal),
    retry: false,
    refetchInterval: 5_000,
  });

  const messages = {
    pending: 'Checking backend…',
    success: 'Backend connected',
    error: 'Backend unavailable',
  };

  return (
    <div className="health" role="status">
      <span className="health-dot" data-status={status} aria-hidden="true" />
      {messages[status]}
    </div>
  );
}

export function App() {
  const [editingTrip, setEditingTrip] = useState(false);
  const trip = useMutation({
    mutationFn: planTrip,
    onSuccess: () => setEditingTrip(false),
  });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<PlottedCheckpoint | null>(null);
  const plan = trip.data;
  const showComparison = Boolean(plan && !editingTrip);
  const currentId = activeId ?? plan?.recommended_route_id ?? plan?.routes[0]?.id ?? '';

  const selectRoute = useCallback((id: string) => {
    setActiveId(id);
    setSelectedPoint(null);
  }, []);

  const selectPoint = useCallback((point: PlottedCheckpoint) => {
    setActiveId(point.routeId);
    setSelectedPoint(point);
  }, []);

  useEffect(() => {
    if (!plan) return;
    const panel = document.getElementById(showComparison ? 'route-comparison' : 'trip-panel');
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    panel?.focus({ preventScroll: mobile });
    if (mobile) panel?.scrollIntoView({ block: 'start' });
  }, [plan, showComparison]);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-brand">
          <img className="brand-mark" src={spotterMark} width={32} height={32} alt="" />
          <h1>Spotter</h1>
          <p>Weather-aware truck routing</p>
        </div>
        <HealthStatus />
      </header>
      <main className="app-layout">
        <div className="trip-sidebar">
          <section id="trip-panel" className="trip-panel" aria-labelledby="trip-title" tabIndex={-1} hidden={showComparison}>
            <div className="panel-heading">
              <h2 id="trip-title" className="page-title">{plan ? 'Edit trip' : 'Plan a trip'}</h2>
              {plan && (
                <button className="panel-action" type="button" onClick={() => setEditingTrip(false)}>Back to routes</button>
              )}
            </div>
            <TripForm pending={trip.isPending} error={trip.error} onPlan={(request) => {
              setActiveId(null);
              setSelectedPoint(null);
              trip.mutate(request);
            }} />
          </section>
          {plan && showComparison && (
            <RouteResults
              plan={plan}
              activeId={currentId}
              selectedPoint={selectedPoint}
              onEditTrip={() => setEditingTrip(true)}
              onSelectRoute={selectRoute}
              onSelectPoint={(point) => {
                selectPoint(point);
                if (window.matchMedia('(max-width: 760px)').matches) {
                  const map = document.getElementById('trip-map');
                  map?.focus({ preventScroll: true });
                  map?.scrollIntoView({ block: 'start' });
                }
              }}
            />
          )}
        </div>
        <TripMap
          plan={plan}
          planning={trip.isPending}
          showComparisonLink={showComparison}
          activeId={currentId}
          selectedPoint={selectedPoint}
          onSelectRoute={selectRoute}
          onSelectPoint={selectPoint}
          onClosePoint={() => setSelectedPoint(null)}
        />
      </main>
    </div>
  );
}
