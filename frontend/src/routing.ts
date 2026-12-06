export interface Place {
  label: string;
  lng: number;
  lat: number;
}

export interface PlaceInput {
  text: string;
  place?: Place;
}

export interface PlanRequest {
  origin: string | Pick<Place, 'lng' | 'lat'>;
  destination: string | Pick<Place, 'lng' | 'lat'>;
  departure_iso: string;
  load_lb: number;
  interval_miles: 10 | 25 | 50;
}

export type Risk = 'low' | 'moderate' | 'high' | 'severe' | 'no_travel';

export interface Checkpoint {
  lng: number;
  lat: number;
  mile: number;
  eta: string;
  level: Risk | null;
  wind_mph: number | null;
  rain_in_hr: number | null;
  snow_in_hr: number | null;
}

export interface Route {
  id: string;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  checkpoints: Checkpoint[];
  summary: {
    distance_miles: number;
    duration_seconds: number;
    miles_by_level: Record<Risk, number>;
    avg_risk: number | null;
    unknown_miles: number;
    forecast_complete: boolean;
    no_travel: boolean;
  };
}

export interface Plan {
  routes: Route[];
  corridor_id: string;
  recommended_route_id: string | null;
  reason: string;
  warnings: string[];
}

export interface ForecastFrame {
  hour: number;
  time: string;
  risk: (number | null)[];
}

export interface CorridorForecast {
  grid: [number, number][];
  frames: ForecastFrame[];
}

export interface PlottedCheckpoint {
  routeId: string;
  checkpoint: Checkpoint;
}

export const riskLabels = {
  low: 'Low', moderate: 'Moderate', high: 'High', severe: 'Severe',
  no_travel: 'No Travel', unknown: 'No forecast',
};

export const riskColors: Record<keyof typeof riskLabels, [number, number, number]> = {
  low: [37, 139, 182], moderate: [211, 152, 30], high: [219, 96, 33],
  severe: [190, 44, 74], no_travel: [117, 55, 145], unknown: [107, 117, 133],
};

export const riskLevels: Risk[] = ['low', 'moderate', 'high', 'severe', 'no_travel'];

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const timeFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

export const formatMiles = (miles: number) => `${numberFormat.format(miles)} mi`;
export const formatEta = (eta: string) => timeFormat.format(new Date(eta));
export const routeLabel = (id: string) => `Route ${id.replace(/^route-/, '')}`;

const alternateColors: [number, number, number][] = [[135, 63, 126], [66, 81, 164], [165, 80, 41]];

export function routeColor(plan: Plan, id: string): [number, number, number] {
  if (id === plan.recommended_route_id) return [5, 101, 83];
  const index = plan.routes.findIndex((route) => route.id === id);
  return alternateColors[index] ?? alternateColors[0];
}

export function formatDuration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} hr ${minutes % 60} min` : `${minutes} min`;
}

async function readApi<T>(response: Response, fallback: string): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    if (response.ok) return body as T;
    for (const [field, value] of Object.entries(body)) {
      if (field === 'detail' && typeof value === 'string') throw new Error(value);
      if (Array.isArray(value) && typeof value[0] === 'string') throw new Error(value[0]);
    }
  }
  throw new Error(fallback);
}

export async function suggestPlaces(query: string, signal: AbortSignal) {
  const params = new URLSearchParams({ q: query });
  const response = await fetch(`/api/geocode?${params}`, { signal });
  const result = await readApi<{ results: Place[] }>(response, 'Place suggestions are unavailable.');
  return result.results;
}

export async function planTrip(request: PlanRequest) {
  const response = await fetch('/api/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  return readApi<Plan>(response, 'Route planning is unavailable. Try again.');
}

export async function getCorridorForecast(id: string, signal: AbortSignal) {
  const params = new URLSearchParams({ corridor_id: id });
  const response = await fetch(`/api/heatmap?${params}`, { signal });
  return readApi<CorridorForecast>(response, 'The corridor forecast is unavailable.');
}
