# Spotter Weather Routing

Weather-aware route planning for truck drivers. The application uses Django for the API and React for the map and trip form.

The trip form offers place suggestions and accepts typed addresses. After planning, the map highlights the recommended route and plots risk-colored checkpoints for every route. Select a checkpoint on the map or in the route list to see its ETA and weather. Departure times and displayed ETAs use the browser's timezone.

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

The sidebar footer shows whether `/api/health` responds through the Vite proxy. The [OpenFreeMap Liberty](https://openfreemap.org/quick_start/) basemap requires an internet connection.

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

The backend requests three alternatives from ORS with the truck profile. [Hosted ORS](https://giscience.github.io/openrouteservice/hosted-api-restrictions) limits native alternatives to 100 km. For longer trips or fewer results, the backend also tries standard truck-routing preferences. It returns up to three distinct geometries and warns when fewer are available. Provider responses are cached in memory for ten minutes.

## Assumptions

- Risk bands use inclusive lower bounds. For example, rain at `0.25 in/hr` is High. The top No Travel bands for rain and snow use strict `>` thresholds as specified.
- Each segment is scored using the checkpoint at its end. The origin adds no miles and can still flag No Travel.
- Any No Travel checkpoint flags its route and ranks it after routes with no such checkpoint.
- ETAs use ORS step durations when available and the route duration otherwise. Weather is evaluated at the start of each checkpoint's UTC ETA hour using [Open-Meteo](https://open-meteo.com/en/docs).
- Departures beyond the forecast window show a warning.
