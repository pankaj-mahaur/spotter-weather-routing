# Spotter Weather Routing

Weather-aware route planning for truck drivers. The application uses Django for the API and React for the map and trip form.

**[Open the live site](https://srv1471273.hstgr.cloud/)**

[Assessment review and walkthrough](docs/assessment-review.md)

The trip form offers place suggestions, accepts typed addresses, and includes a Chicago-to-Joliet example. Choose a local departure date and time, and enter the load in pounds or kilograms. Switching units converts the displayed weight. After planning, the route comparison opens beside the map on desktop and above it on mobile. Select a checkpoint on the map or in the route list to see its ETA and weather. The corridor forecast loads once and the 0–48 hour timeline updates the weather overlay locally. Checkpoint colors reflect weather at their ETAs. The overlay shows the selected forecast hour. Departure times and displayed ETAs use the browser's timezone.

## Run locally

Use Python 3.12 via uv, Node.js 24 or later, npm, and Make. From the repository root, install the locked dependencies and create the local backend configuration:

```sh
cp -n backend/.env.example backend/.env
(cd backend && uv sync --locked)
npm ci --prefix frontend
```

If Python 3.12 is missing, run `uv python install 3.12` before `uv sync`. Create a free key in the [HeiGIT dashboard](https://account.heigit.org/) and add it as `ORS_API_KEY` in `backend/.env` to enable geocoding and route planning. Health checks and tests work without a key. With local debug enabled, Django generates a temporary secret if `DJANGO_SECRET_KEY` is blank. Set a persistent secret before running with `DEBUG=0`.

Start both servers in separate terminals:

| Command | Opens |
| --- | --- |
| `make dev-backend` | [Django health endpoint](http://localhost:8000/api/health) |
| `make dev-frontend` | [React app](http://localhost:5173) |

The header shows whether `/api/health` responds through the Vite proxy. The [OpenFreeMap Positron](https://openfreemap.org/quick_start/) basemap requires an internet connection.

Run checks from the repository root:

```sh
make test
(cd backend && uv run --locked ruff check .)
npm --prefix frontend run lint
npm --prefix frontend run build
```

## Planning API

`GET /api/geocode?q=Chicago` returns `results` with `label`, `lat`, and `lng`. `POST /api/plan` accepts place strings or `{ "lat": 41.88, "lng": -87.63 }` objects for each endpoint. Set a departure in the forecast window using an ISO 8601 time with a timezone offset.

```json
{
  "origin": "Chicago, IL",
  "destination": "Joliet, IL",
  "departure_iso": "2026-12-05T09:00:00-06:00",
  "load_lb": 32000,
  "interval_miles": 10
}
```

The plan returns ranked `routes` with GeoJSON LineStrings, checkpoint weather and ETAs, and route summaries, plus `recommended_route_id`, `reason`, and `warnings`. Risk values are `low`, `moderate`, `high`, `severe`, and `no_travel`. Missing forecasts yield `null` weather and risk fields. The score averages the values 0–4 weighted by known segment miles. Recommendation is withheld when every route has missing weather or a No Travel checkpoint.

The backend requests three routes using the ORS truck profile. Hosted ORS limits native alternatives to 100 km. The backend can also try faster or shorter routes and routes avoiding tollways or highways. It prioritizes avoidance options on trips beyond the native alternatives limit. It returns up to three distinct geometries and reports any shortfall. Provider responses are cached in memory for ten minutes. [Hosted ORS limits](https://giscience.github.io/openrouteservice/hosted-api-restrictions)

`GET /api/heatmap?corridor_id=<id>` uses the `corridor_id` from the plan response. Hour 0 is the departure rounded down to its UTC hour, followed by offsets 1 through 48. The response has a shared `grid` of `[longitude, latitude]` cells and 49 `frames`. Each frame contains `hour`, `time`, and a `risk` array aligned to the grid. Risk uses the plan's load and the same 0–4 scale as checkpoints. `null` indicates unavailable weather and is omitted from the overlay.

The grid covers all returned route geometries with one cell of padding on either side. Cell spacing increases on longer trips to limit the grid to 96 points. A corridor ID is valid for 30 minutes in the current backend process. `GET /api/heatmap?bbox=west,south,east,north` is also available for standalone forecasts and starts at the current UTC hour with a zero-pound load.

## Assumptions

- Risk bands use inclusive lower bounds. For example, rain at `0.25 in/hr` is High. The top No Travel bands for rain and snow use strict `>` thresholds as specified.
- Each segment is scored using the checkpoint at its end. The origin adds no miles and can still flag No Travel.
- Any No Travel checkpoint flags its route and ranks it after routes with no such checkpoint.
- Checkpoint positions and ETAs use ORS step distances and durations when available. The fallback uses distances along the route shape and the available step or route durations.
- Wind is sampled at the start of the checkpoint's UTC ETA hour. Rain includes convective showers. Rain and snowfall totals are aligned to that hour using the provider's next timestamp, which contains the preceding hour's precipitation. [Open-Meteo hourly variables](https://open-meteo.com/en/docs)
- Departures beyond the forecast window show a warning.
