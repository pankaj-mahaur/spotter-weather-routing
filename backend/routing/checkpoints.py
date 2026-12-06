from bisect import bisect_right
from dataclasses import dataclass
from datetime import datetime, timedelta
from itertools import accumulate, pairwise
from math import asin, cos, radians, sin, sqrt

METERS_PER_MILE = 1609.344

type Coordinate = tuple[float, float]  # longitude, latitude


@dataclass(frozen=True)
class RouteStep:
    start: int
    end: int
    duration_seconds: float
    distance_meters: float | None = None


@dataclass(frozen=True)
class TruckRoute:
    coordinates: tuple[Coordinate, ...]
    distance_meters: float
    duration_seconds: float
    steps: tuple[RouteStep, ...]


@dataclass(frozen=True)
class Checkpoint:
    coordinate: Coordinate
    mile: float
    eta: datetime


def _arc_distance(start: Coordinate, end: Coordinate) -> float:
    lng1, lat1 = map(radians, start)
    lng2, lat2 = map(radians, end)
    a = (
        sin((lat2 - lat1) / 2) ** 2
        + cos(lat1) * cos(lat2) * sin((lng2 - lng1) / 2) ** 2
    )
    return 2 * asin(min(1.0, sqrt(a)))


def _interpolate(start: Coordinate, end: Coordinate, fraction: float) -> Coordinate:
    lng1, lat1 = start
    lng2, lat2 = end
    delta_lng = (lng2 - lng1 + 180) % 360 - 180
    return (lng1 + delta_lng * fraction + 180) % 360 - 180, lat1 + (
        lat2 - lat1
    ) * fraction


def _travel_timeline(
    route: TruckRoute, shape: list[float]
) -> tuple[list[float], list[float], list[float]]:
    fallback = [0, route.distance_meters], [0, shape[-1]], [0, route.duration_seconds]
    end = len(shape) - 1
    steps = [
        step
        for step in route.steps
        if step.start != step.end or step.duration_seconds > 0
    ]
    if not steps or steps[0].start != 0 or steps[-1].end != end:
        return fallback
    if any(previous.end != current.start for previous, current in pairwise(steps)):
        return fallback

    times = list(accumulate((step.duration_seconds for step in steps), initial=0.0))
    if times[-1] == 0:
        return fallback
    shape_steps = [0, *(shape[step.end] for step in steps)]
    reported = [step.distance_meters for step in steps]
    # Older or partial responses can still interpolate crossings by geometry length.
    if all(
        distance is not None and (distance > 0 or end == start)
        for distance, (start, end) in zip(reported, pairwise(shape_steps), strict=True)
    ):
        route_steps = list(
            accumulate((meters or 0 for meters in reported), initial=0.0)
        )
    else:
        route_steps = shape_steps
    meters = [
        distance / route_steps[-1] * route.distance_meters for distance in route_steps
    ]
    seconds = [elapsed / times[-1] * route.duration_seconds for elapsed in times]
    return meters, shape_steps, seconds


def sample_checkpoints(
    route: TruckRoute,
    departure: datetime,
    interval_miles: int,
) -> list[Checkpoint]:
    """Sample along the returned geometry and interpolate travel time within ORS steps."""
    shape = list(
        accumulate(
            (_arc_distance(a, b) for a, b in pairwise(route.coordinates)), initial=0.0
        )
    )
    total_miles = route.distance_meters / METERS_PER_MILE
    if shape[-1] <= 0 or total_miles <= 0:
        return [Checkpoint(route.coordinates[0], 0.0, departure)]

    step_meters, step_shape, step_times = _travel_timeline(route, shape)
    checkpoints = [Checkpoint(route.coordinates[0], 0.0, departure)]
    for mile in range(interval_miles, int(total_miles) + 1, interval_miles):
        if mile >= total_miles - 1e-8:
            break
        distance = mile * METERS_PER_MILE
        step = bisect_right(step_meters, distance) - 1
        progress = (distance - step_meters[step]) / (
            step_meters[step + 1] - step_meters[step]
        )
        shape_distance = step_shape[step] + progress * (
            step_shape[step + 1] - step_shape[step]
        )
        edge = bisect_right(shape, shape_distance) - 1
        coordinate = route.coordinates[edge]
        if edge + 1 < len(shape):
            fraction = (shape_distance - shape[edge]) / (shape[edge + 1] - shape[edge])
            coordinate = _interpolate(coordinate, route.coordinates[edge + 1], fraction)
        seconds = step_times[step] + progress * (
            step_times[step + 1] - step_times[step]
        )
        checkpoints.append(
            Checkpoint(coordinate, float(mile), departure + timedelta(seconds=seconds))
        )

    checkpoints.append(
        Checkpoint(
            route.coordinates[-1],
            total_miles,
            departure + timedelta(seconds=route.duration_seconds),
        ),
    )
    return checkpoints
