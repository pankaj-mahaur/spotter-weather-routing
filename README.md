# Spotter Weather Routing

> [!IMPORTANT]
> **[Open the live Spotter app](https://srv1471273.hstgr.cloud/)**
>
> **[Watch the project walkthrough](https://drive.google.com/file/d/1gvvyAw__fiEpo600Qq3EZwLkFIcSYpum/view?usp=sharing)** on Google Drive

Weather-aware route planning for truck drivers. The application uses Django for the API and React for the map and trip form.

## What the app does

- **Plan a trip** using a typed address or place suggestion, a departure date and time, and a load in pounds or kilograms. Switching units keeps the same load. The form includes a Chicago-to-Joliet example.
- **Compare routes** by travel time and weather risk. The comparison opens beside the map on desktop and above it on mobile.
- **Inspect checkpoints** every 10, 25, or 50 miles. Select one on the map or in the route list to see its ETA and weather.
- **Explore the forecast** with the 0–48 hour heatmap slider. The app loads all frames in one request and updates the overlay locally. Checkpoint colors reflect weather at their own ETAs.

Departure times and displayed ETAs use the browser's time zone. [Assessment review and implementation details](docs/assessment-review.md)

## Run locally

**Requirements** · Python 3.12 via uv, Node.js 24 or later, npm, and Make.

Run these commands from the repository root.

```sh
cp -n backend/.env.example backend/.env
(cd backend && uv sync --locked)
npm ci --prefix frontend
```

- If Python 3.12 is missing, run `uv python install 3.12` before `uv sync`.
- Add `ORS_API_KEY` to `backend/.env` for geocoding and trip planning. Health checks and tests work without a key. [Get a free ORS key](https://account.heigit.org/)
- Set a persistent `DJANGO_SECRET_KEY` before running with `DEBUG=0`. Django can generate a temporary secret for local debug mode.

Start the servers in separate terminals.

| Command | Opens |
| --- | --- |
| `make dev-backend` | [Django health endpoint](http://localhost:8000/api/health) |
| `make dev-frontend` | [React app](http://localhost:5173) |

The header shows whether `/api/health` responds through the Vite proxy. The basemap requires an internet connection. [OpenFreeMap Positron](https://openfreemap.org/quick_start/)

## Tests and build

```sh
make test
(cd backend && uv run --locked ruff check .)
npm --prefix frontend run lint
npm --prefix frontend run build
```

## API reference

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Check backend availability |
| `GET /api/geocode?q=Chicago` | Return place suggestions with `label`, `lat`, and `lng` |
| `POST /api/plan` | Return ranked routes, checkpoint ETAs and weather, and a recommendation |
| `GET /api/heatmap?corridor_id=<id>` | Return 49 hourly frames for the trip corridor |

### Plan a trip

Use place strings or coordinate objects such as `{ "lat": 41.88, "lng": -87.63 }`. Set `departure_iso` to a time within the forecast window and include a time zone offset.

```json
{
  "origin": "Chicago, IL",
  "destination": "Joliet, IL",
  "departure_iso": "2026-12-05T09:00:00-06:00",
  "load_lb": 32000,
  "interval_miles": 10
}
```

The response includes GeoJSON LineStrings, checkpoint details, route summaries, `recommended_route_id`, `reason`, `warnings`, and a `corridor_id` for the heatmap.

The backend requests three routes using the ORS truck profile. Hosted ORS limits native alternatives to 100 km. The backend can also try faster or shorter routes and routes avoiding tollways or highways. It prioritizes avoidance options on trips beyond the native alternatives limit. It returns up to three distinct geometries and reports any shortfall. Provider responses are cached in memory for ten minutes. [Hosted ORS limits](https://giscience.github.io/openrouteservice/hosted-api-restrictions)

### Read the corridor forecast

- Hour 0 is the departure rounded down to its UTC hour, followed by hours 1 through 48.
- Each frame contains `hour`, `time`, and load-aware `risk` scores aligned to the shared `[longitude, latitude]` grid. Cells with unavailable weather have a `null` score and stay clear on the overlay.
- The grid covers all route geometries with one cell of padding. Longer trips use wider cell spacing to stay within 96 cells.
- A corridor ID stays valid for 30 minutes in the current backend process. The standalone `bbox=west,south,east,north` query starts at the current UTC hour with a zero-pound load.

## Route ranking

Routes with complete forecasts and zero No Travel checkpoints qualify for a recommendation. The planner compares them in this order.

1. Fewest Severe miles
2. Fewest High miles
3. Lowest average risk
4. Shortest travel time

The API risk levels are `low`, `moderate`, `high`, `severe`, and `no_travel`, scored from 0 to 4. The average is weighted by known segment miles. Missing weather and risk fields return `null`.

## Assumptions

- Risk bands use inclusive lower bounds. For example, rain at `0.25 in/hr` is High. The top No Travel bands for rain and snow use strict `>` thresholds as specified.
- Each segment is scored using the checkpoint at its end. The origin adds no miles and can still flag No Travel.
- Any No Travel checkpoint flags its route and ranks it after routes with no such checkpoint.
- Checkpoint positions and ETAs use ORS step distances and durations when available. The fallback uses distances along the route shape and the available step or route durations.
- Wind is sampled at the start of the checkpoint's UTC ETA hour. Rain includes convective showers. Rain and snowfall totals are aligned to that hour using the provider's next timestamp, which contains the preceding hour's precipitation. [Open-Meteo hourly variables](https://open-meteo.com/en/docs)
- Departures beyond the forecast window show a warning.
