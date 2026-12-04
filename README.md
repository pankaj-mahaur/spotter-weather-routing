# Spotter Weather Routing

Weather-aware route planning for truck drivers. The application uses Django for the API and React for the map and trip form.

Phase 1 provides a local map, trip form, and backend connection indicator.

## Run locally

Use Python 3.12 via uv, Node.js 24 or later, npm, and Make. From the repository root, install the locked dependencies and create the local backend configuration:

```sh
cp -n backend/.env.example backend/.env
(cd backend && uv sync --locked)
npm ci --prefix frontend
```

If Python 3.12 is missing, run `uv python install 3.12` before `uv sync`. Phase 1 runs with an empty `ORS_API_KEY`. For later routing and geocoding, create a free key in the [HeiGIT dashboard](https://account.heigit.org/) and add it as `ORS_API_KEY` in `backend/.env`. With local debug enabled, Django generates a temporary secret if `DJANGO_SECRET_KEY` is blank. Set a persistent secret before running with `DEBUG=0`.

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

## Assumptions

- Risk bands use inclusive lower bounds. For example, rain at `0.25 in/hr` is High. The top No Travel bands for rain and snow use strict `>` thresholds as specified.
- Each checkpoint's risk level applies to the miles of its segment.
- Any No Travel segment flags its route and ranks it after routes with no such segment.
- Weather is evaluated for each checkpoint's ETA hour.
- Departures beyond the forecast window show a warning.
