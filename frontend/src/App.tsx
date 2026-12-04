import { useMutation, useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { RouteResults } from './RouteResults';
import { TripForm } from './TripForm';
import { TripMap } from './TripMap';
import { planTrip, type PlottedCheckpoint } from './routing';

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
    <footer className="health" role="status">
      <span className="health-dot" data-status={status} aria-hidden="true" />
      {messages[status]}
    </footer>
  );
}

export function App() {
  const trip = useMutation({ mutationFn: planTrip });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<PlottedCheckpoint | null>(null);
  const plan = trip.data;
  const currentId = activeId ?? plan?.recommended_route_id ?? plan?.routes[0]?.id ?? '';

  const selectPoint = useCallback((point: PlottedCheckpoint) => {
    setActiveId(point.routeId);
    setSelectedPoint(point);
  }, []);

  return (
    <main className="app-layout">
      <aside className="sidebar" aria-labelledby="page-title">
        <div className="sidebar-content">
          <h1 id="page-title" className="page-title">
            Weather-aware routing
          </h1>
          <TripForm pending={trip.isPending} error={trip.error} onPlan={(request) => {
            setActiveId(null);
            setSelectedPoint(null);
            trip.mutate(request);
          }} />
          {plan && (
            <RouteResults
              plan={plan}
              activeId={currentId}
              selectedPoint={selectedPoint}
              onSelectRoute={(id) => {
                setActiveId(id);
                setSelectedPoint(null);
              }}
              onSelectPoint={(point) => {
                selectPoint(point);
                if (window.matchMedia('(max-width: 700px)').matches) {
                  document.getElementById('trip-map')?.scrollIntoView({ block: 'start' });
                }
              }}
            />
          )}
        </div>
        <HealthStatus />
      </aside>
      <TripMap
        plan={plan}
        planning={trip.isPending}
        activeId={currentId}
        selectedPoint={selectedPoint}
        onSelectPoint={selectPoint}
        onClosePoint={() => setSelectedPoint(null)}
      />
    </main>
  );
}
