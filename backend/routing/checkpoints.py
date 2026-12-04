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
) -> tuple[list[float], list[float]]:
    end = len(shape) - 1
    steps = [
        step
        for step in route.steps
        if step.start != step.end or step.duration_seconds > 0
    ]
    if not steps or steps[0].start != 0 or steps[-1].end != end:
        return [0, shape[-1]], [0, route.duration_seconds]
    if any(previous.end != current.start for previous, current in pairwise(steps)):
        return [0, shape[-1]], [0, route.duration_seconds]

    times = list(accumulate((step.duration_seconds for step in steps), initial=0.0))
    if times[-1] == 0:
        return [0, shape[-1]], [0, route.duration_seconds]
    scale = route.duration_seconds / times[-1]
    return [0, *(shape[step.end] for step in steps)], [
        seconds * scale for seconds in times
    ]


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

    step_distances, step_times = _travel_timeline(route, shape)
    checkpoints = [Checkpoint(route.coordinates[0], 0.0, departure)]
    for mile in range(interval_miles, int(total_miles) + 1, interval_miles):
        if mile >= total_miles - 1e-8:
            break
        distance = mile / total_miles * shape[-1]
        edge = bisect_right(shape, distance) - 1
        fraction = (distance - shape[edge]) / (shape[edge + 1] - shape[edge])
        coordinate = _interpolate(
            route.coordinates[edge], route.coordinates[edge + 1], fraction
        )
        step = bisect_right(step_distances, distance) - 1
        progress = (distance - step_distances[step]) / (
            step_distances[step + 1] - step_distances[step]
        )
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
