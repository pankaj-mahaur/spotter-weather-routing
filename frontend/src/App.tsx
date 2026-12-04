import { useQuery } from '@tanstack/react-query';
import { TripMap } from './TripMap';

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
  return (
    <main className="app-layout">
      <aside className="sidebar" aria-labelledby="page-title">
        <div className="sidebar-content">
          <h1 id="page-title" className="text-2xl font-semibold tracking-tight">
            Weather-aware routing
          </h1>
          <form
            className="mt-7 grid gap-4"
            aria-label="Trip details"
            onSubmit={(event) => event.preventDefault()}
          >
            <label className="field">
              Origin
              <input type="text" name="origin" placeholder="e.g. Chicago, IL" />
            </label>
            <label className="field">
              Destination
              <input type="text" name="destination" placeholder="e.g. Denver, CO" />
            </label>
            <label className="field">
              Departure date and time
              <input type="datetime-local" name="departure" />
            </label>
            <label className="field">
              Load weight (lb)
              <input type="number" name="load" min="0" placeholder="e.g. 30,000" />
            </label>
            <label className="field">
              Checkpoint interval
              <select name="interval" defaultValue="25">
                <option value="10">10 miles</option>
                <option value="25">25 miles</option>
                <option value="50">50 miles</option>
              </select>
            </label>
          </form>
        </div>
        <HealthStatus />
      </aside>
      <TripMap />
    </main>
  );
}
