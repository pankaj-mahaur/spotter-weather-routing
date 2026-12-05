from dataclasses import asdict
from datetime import datetime
from itertools import chain
from typing import TypedDict

import httpx
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .checkpoints import (
    METERS_PER_MILE,
    Checkpoint,
    Coordinate,
    TruckRoute,
    sample_checkpoints,
)
from .heatmap import register_corridor
from .providers import geocode, truck_routes
from .risk import LEVELS, RISK_SCORES, RiskLevel, adjust_for_load, classify_weather
from .weather import (
    FORECAST_DAYS,
    HourlyWeather,
    fetch_weather,
    forecast_hour,
    forecast_location,
)


class RouteSummary(TypedDict):
    distance_miles: float
    duration_seconds: float
    miles_by_level: dict[RiskLevel, float]
    avg_risk: float | None
    unknown_miles: float
    forecast_complete: bool
    no_travel: bool


def _resolve(client: httpx.Client, field: str, place: str | Coordinate) -> Coordinate:
    if isinstance(place, tuple):
        return place
    matches = geocode(client, place)
    if not matches:
        raise ValidationError({field: ["No location matched this address."]})
    return matches[0].lng, matches[0].lat


def _score_route(
    route: TruckRoute,
    checkpoints: list[Checkpoint],
    forecasts: dict[Coordinate, HourlyWeather],
    load_lb: float,
) -> tuple[list[dict], RouteSummary]:
    miles = dict.fromkeys(LEVELS, 0.0)
    unknown_miles = 0.0
    no_travel = False
    complete = True
    previous_mile = 0.0
    details = []
    for checkpoint in checkpoints:
        lng, lat = checkpoint.coordinate
        weather = forecasts.get(forecast_location(checkpoint.coordinate), {}).get(
            forecast_hour(checkpoint.eta)
        )
        segment_miles = checkpoint.mile - previous_mile
        previous_mile = checkpoint.mile
        level = None
        if weather is None:
            complete = False
            unknown_miles += segment_miles
        else:
            level = classify_weather(
                weather.wind_mph, weather.rain_in_hr, weather.snow_in_hr
            )
            level = adjust_for_load(level, weather.wind_mph, load_lb)
            miles[level] += segment_miles
            no_travel = no_travel or level == "no_travel"
        details.append(
            {
                "lat": lat,
                "lng": lng,
                "mile": checkpoint.mile,
                "eta": checkpoint.eta.isoformat(),
                "level": level,
                **(
                    asdict(weather)
                    if weather
                    else {"wind_mph": None, "rain_in_hr": None, "snow_in_hr": None}
                ),
            }
        )

    known_miles = sum(miles.values())
    avg_risk = (
        sum(RISK_SCORES[level] * distance for level, distance in miles.items())
        / known_miles
        if known_miles
        else None
    )
    return details, {
        "distance_miles": route.distance_meters / METERS_PER_MILE,
        "duration_seconds": route.duration_seconds,
        "miles_by_level": miles,
        "avg_risk": avg_risk,
        "unknown_miles": unknown_miles,
        "forecast_complete": complete,
        "no_travel": no_travel,
    }


def _rank(summary: RouteSummary) -> tuple[bool, bool, float, float, float, float]:
    miles = summary["miles_by_level"]
    avg = summary["avg_risk"]
    return (
        summary["no_travel"],
        not summary["forecast_complete"],
        round(miles["severe"], 8),
        round(miles["high"], 8),
        round(avg, 8) if avg is not None else float("inf"),
        summary["duration_seconds"],
    )


def _recommendation(routes: list[dict]) -> tuple[str | None, str]:
    eligible = [
        route
        for route in routes
        if route["summary"]["forecast_complete"] and not route["summary"]["no_travel"]
    ]
    if not eligible:
        if all(route["summary"]["no_travel"] for route in routes):
            return None, "All available routes have a No Travel checkpoint."
        return (
            None,
            "No route has both complete weather and an absence of No Travel conditions.",
        )
    winner = eligible[0]
    if len(eligible) == 1:
        return winner[
            "id"
        ], "This is the only route with complete weather and no No Travel conditions."

    winner_rank, runner_up = (_rank(route["summary"])[2:] for route in eligible[:2])
    reasons = (
        "Fewest Severe miles.",
        "Fewest High miles.",
        "Lowest average weather risk.",
        "Shortest travel time.",
    )
    reason = next(
        (
            reason
            for a, b, reason in zip(winner_rank, runner_up, reasons, strict=True)
            if a != b
        ),
        None,
    )
    return winner["id"], reason or "Top routes tie on weather risk and travel time."


def plan_trip(
    client: httpx.Client,
    origin: str | Coordinate,
    destination: str | Coordinate,
    departure_iso: datetime,
    load_lb: float,
    interval_miles: int,
) -> dict:
    start = _resolve(client, "origin", origin)
    end = _resolve(client, "destination", destination)
    if start == end:
        raise ValidationError(
            {"destination": ["Choose a destination different from the origin."]}
        )
    candidates = truck_routes(client, start, end)
    samples = [
        sample_checkpoints(route, departure_iso, interval_miles) for route in candidates
    ]
    today = timezone.now().date()
    forecasts = fetch_weather(client, list(chain.from_iterable(samples)), today)
    routes = []
    for index, (route, checkpoints) in enumerate(
        zip(candidates, samples, strict=True), start=1
    ):
        details, summary = _score_route(route, checkpoints, forecasts, load_lb)
        routes.append(
            {
                "id": f"route-{index}",
                "geometry": {"type": "LineString", "coordinates": route.coordinates},
                "checkpoints": details,
                "summary": summary,
            }
        )

    routes.sort(key=lambda route: _rank(route["summary"]))
    recommended_route_id, reason = _recommendation(routes)
    warnings = []
    if len(routes) == 1:
        warnings.append("Truck routing returned one distinct route.")
    elif len(routes) == 2:
        warnings.append("Truck routing returned two distinct routes.")
    if not 0 <= (departure_iso.date() - today).days < FORECAST_DAYS:
        warnings.append("The departure is outside the forecast window.")
    elif any(not route["summary"]["forecast_complete"] for route in routes):
        warnings.append(
            "Weather is missing for some checkpoints. These ETAs may be outside the forecast window."
        )
    return {
        "routes": routes,
        "corridor_id": register_corridor(candidates, departure_iso, load_lb),
        "recommended_route_id": recommended_route_id,
        "reason": reason,
        "warnings": warnings,
    }
