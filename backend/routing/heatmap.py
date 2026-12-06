from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from itertools import pairwise, product
from math import ceil, floor

import httpx
from django.core.cache import cache
from rest_framework.exceptions import NotFound

from .checkpoints import Coordinate, TruckRoute
from .providers import cache_key
from .risk import RISK_SCORES, adjust_for_load, classify_weather
from .weather import FORECAST_DAYS, Weather, fetch_hourly_forecasts, forecast_hour

HORIZON_HOURS = 48
MAX_GRID_POINTS = 96
INITIAL_SPACING = 0.0625
CORRIDOR_TTL = 30 * 60
type Bounds = tuple[float, float, float, float]


@dataclass(frozen=True)
class ForecastArea:
    grid: tuple[Coordinate, ...]
    start_hour: int
    load_lb: float


def _wrap_longitude(lng: float) -> float:
    return (lng + 180) % 360 - 180


def _sample_corridor(
    routes: list[TruckRoute],
    spacing: float,
) -> tuple[Coordinate, ...] | None:
    """Sample intersecting grid cells plus one cell of padding around each path."""
    visited = set()
    padded = set()
    columns = round(360 / spacing)
    rows = ceil(180 / spacing)
    for route in routes:
        for (lng, lat), (end_lng, end_lat) in pairwise(route.coordinates):
            dx = _wrap_longitude(end_lng - lng)
            dy = end_lat - lat
            samples = max(1, ceil(max(abs(dx), abs(dy)) / spacing * 2))
            for index in range(samples + 1):
                x = floor((_wrap_longitude(lng + dx * index / samples) + 180) / spacing)
                y = min(rows - 1, floor((lat + dy * index / samples + 90) / spacing))
                if (x, y) in visited:
                    continue
                visited.add((x, y))
                padded.update(
                    ((x + ox) % columns, y + oy)
                    for ox, oy in product((-1, 0, 1), repeat=2)
                    if 0 <= y + oy < rows
                )
                if len(padded) > MAX_GRID_POINTS:
                    return None

    return tuple(
        (
            round((x + 0.5) * spacing - 180, 4),
            round(min(90, (y + 0.5) * spacing - 90), 4),
        )
        for x, y in sorted(padded)
    )


def _corridor_grid(routes: list[TruckRoute]) -> tuple[Coordinate, ...]:
    spacing = INITIAL_SPACING
    while (grid := _sample_corridor(routes, spacing)) is None:
        # Increment in longitude divisors so the outer columns meet at the date line.
        spacing = 360 / max(1, round(360 / spacing / 2))
    return grid


def register_corridor(
    routes: list[TruckRoute], departure: datetime, load_lb: float
) -> str:
    area = ForecastArea(_corridor_grid(routes), forecast_hour(departure), load_lb)
    corridor_id = cache_key("corridor", area.grid, area.start_hour, area.load_lb).split(
        ":"
    )[1]
    cache.set(f"heatmap-area:{corridor_id}", area, CORRIDOR_TTL)
    return corridor_id


def get_corridor(corridor_id: str) -> ForecastArea:
    area = cache.get(f"heatmap-area:{corridor_id}")
    if area is None:
        raise NotFound("This forecast corridor has expired. Plan the trip again.")
    return area


def bbox_area(bounds: Bounds, start: datetime) -> ForecastArea:
    west, south, east, north = bounds
    width, height = east - west, north - south
    spacing = INITIAL_SPACING
    columns, rows = ceil(width / spacing), ceil(height / spacing)
    while columns * rows > MAX_GRID_POINTS:
        spacing *= 2
        columns, rows = ceil(width / spacing), ceil(height / spacing)
    grid = tuple(
        (
            round(west + width * (x + 0.5) / columns, 4),
            round(south + height * (y + 0.5) / rows, 4),
        )
        for x, y in product(range(columns), range(rows))
    )
    return ForecastArea(tuple(dict.fromkeys(grid)), forecast_hour(start), 0.0)


def _risk_score(weather: Weather | None, load_lb: float) -> int | None:
    if weather is None:
        return None
    level = classify_weather(weather.wind_mph, weather.rain_in_hr, weather.snow_in_hr)
    return RISK_SCORES[adjust_for_load(level, weather.wind_mph, load_lb)]


def forecast_frames(client: httpx.Client, area: ForecastArea, today: date) -> dict:
    start = datetime.fromtimestamp(area.start_hour, UTC)
    end = start + timedelta(hours=HORIZON_HOURS)
    first_day = max(start.date(), today)
    last_day = min(
        (end + timedelta(hours=1)).date(), today + timedelta(days=FORECAST_DAYS - 1)
    )
    forecasts = (
        fetch_hourly_forecasts(client, area.grid, first_day, last_day)
        if first_day <= last_day
        else {}
    )
    hourly_by_cell = [forecasts.get(coordinate, {}) for coordinate in area.grid]
    frames = [
        {
            "hour": hour,
            "time": (start + timedelta(hours=hour)).isoformat(),
            "risk": [
                _risk_score(hourly.get(area.start_hour + 3600 * hour), area.load_lb)
                for hourly in hourly_by_cell
            ],
        }
        for hour in range(HORIZON_HOURS + 1)
    ]
    return {"grid": area.grid, "frames": frames}
