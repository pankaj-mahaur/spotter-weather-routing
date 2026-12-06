from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from itertools import batched, pairwise
from math import isfinite

import httpx
from django.core.cache import cache

from .checkpoints import Checkpoint, Coordinate
from .providers import (
    CACHE_SECONDS,
    ProviderError,
    cache_key,
    provider_json,
    provider_response,
)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
FIELDS = ("wind_speed_10m", "rain", "showers", "snowfall")
FORECAST_DAYS = 16
LOCATION_BATCH_SIZE = 50


@dataclass(frozen=True)
class Weather:
    wind_mph: float
    rain_in_hr: float
    snow_in_hr: float


type HourlyWeather = dict[int, Weather]


def forecast_location(coordinate: Coordinate) -> Coordinate:
    lng, lat = coordinate
    return round(lng, 4), round(lat, 4)


def forecast_hour(eta: datetime) -> int:
    hour = eta.astimezone(UTC).replace(minute=0, second=0, microsecond=0)
    return int(hour.timestamp())


def _hourly_weather(location) -> HourlyWeather:
    hourly = location["hourly"]
    weather = {}
    rows = zip(hourly["time"], *(hourly[field] for field in FIELDS), strict=True)
    # Wind is instantaneous. The following row's precipitation covers this hour.
    for (hour, wind, *_), (next_hour, _, rain, showers, snow) in pairwise(rows):
        if type(hour) is not int or type(next_hour) is not int:
            raise ValueError("Invalid forecast timestamp")
        if next_hour == hour + 3600 and all(
            type(value) in (int, float) and isfinite(value) and value >= 0
            for value in (wind, rain, showers, snow)
        ):
            # Preserve inclusive and strict band edges through unit conversion.
            weather[hour] = Weather(
                wind, round((rain + showers) / 25.4, 10), round(snow / 2.54, 10)
            )
    return weather


def _forecast_batch(
    client: httpx.Client,
    coordinates: tuple[Coordinate, ...],
    start: date,
    end: date,
) -> list[HourlyWeather]:
    response = provider_response(
        client,
        "Weather forecast",
        "GET",
        FORECAST_URL,
        params={
            "latitude": ",".join(str(lat) for _, lat in coordinates),
            "longitude": ",".join(str(lng) for lng, _ in coordinates),
            "hourly": ",".join(FIELDS),
            "wind_speed_unit": "mph",
            "precipitation_unit": "mm",
            "timeformat": "unixtime",
            "timezone": "GMT",
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
        },
    )
    data = provider_json(response, "Weather forecast")
    locations = data if isinstance(data, list) else [data]
    try:
        if len(locations) != len(coordinates):
            raise ValueError("Forecast location count mismatch")
        return [_hourly_weather(location) for location in locations]
    except (KeyError, TypeError, ValueError, OverflowError):
        raise ProviderError("Weather service returned an invalid forecast.") from None


def fetch_weather(
    client: httpx.Client,
    checkpoints: list[Checkpoint],
    today: date,
) -> dict[Coordinate, HourlyWeather]:
    """Fetch the trip's forecast dates for the unique, in-window checkpoint locations."""
    last_day = today + timedelta(days=FORECAST_DAYS - 1)
    valid = [
        checkpoint
        for checkpoint in checkpoints
        if today <= checkpoint.eta.date() <= last_day
    ]
    if not valid:
        return {}
    days = [checkpoint.eta.date() for checkpoint in valid]
    last_sample = max(checkpoint.eta for checkpoint in valid) + timedelta(hours=1)
    return fetch_hourly_forecasts(
        client,
        (checkpoint.coordinate for checkpoint in valid),
        min(days),
        min(last_sample.date(), last_day),
    )


def fetch_hourly_forecasts(
    client: httpx.Client,
    coordinates: Iterable[Coordinate],
    start: date,
    end: date,
) -> dict[Coordinate, HourlyWeather]:
    keys = {
        coordinate: cache_key("forecast-v2", coordinate, start, end)
        for coordinate in dict.fromkeys(map(forecast_location, coordinates))
    }
    cached = cache.get_many(keys.values())
    result = {
        coordinate: cached[key] for coordinate, key in keys.items() if key in cached
    }

    missing = (coordinate for coordinate in keys if coordinate not in result)
    for batch in batched(missing, LOCATION_BATCH_SIZE):
        forecasts = _forecast_batch(client, batch, start, end)
        fetched = dict(zip(batch, forecasts, strict=True))
        result.update(fetched)
        cache.set_many(
            {keys[coordinate]: hourly for coordinate, hourly in fetched.items()},
            CACHE_SECONDS,
        )
    return result
