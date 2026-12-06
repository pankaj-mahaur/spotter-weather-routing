from dataclasses import dataclass
from hashlib import sha256
from math import isfinite

import httpx
from django.conf import settings
from django.core.cache import cache
from rest_framework.exceptions import APIException

from .checkpoints import Coordinate, RouteStep, TruckRoute

HEIGIT = "https://api.heigit.org"
DIRECTIONS_URL = f"{HEIGIT}/openrouteservice/v2/directions/driving-hgv/geojson"
CACHE_SECONDS = 600
PROVIDER_TIMEOUT = httpx.Timeout(10.0, connect=3.0)


class ProviderError(APIException):
    status_code = 502

    def __init__(self, detail: str, status_code: int = 502):
        self.status_code = status_code
        super().__init__(detail)


class AlternativesLimit(Exception):
    pass


@dataclass(frozen=True)
class Place:
    label: str
    lng: float
    lat: float


def cache_key(namespace: str, *values: object) -> str:
    return f"{namespace}:{sha256(repr(values).encode()).hexdigest()}"


def provider_response(
    client: httpx.Client, provider: str, method: str, url: str, **kwargs
) -> httpx.Response:
    try:
        return client.request(method, url, **kwargs)
    except httpx.TimeoutException:
        raise ProviderError(f"{provider} timed out.", 504) from None
    except httpx.RequestError:
        raise ProviderError(f"Could not reach {provider}.") from None


def provider_json(response: httpx.Response, provider: str):
    if response.status_code == 429:
        raise ProviderError(f"{provider} rate limit reached. Try again later.", 503)
    if not response.is_success:
        raise ProviderError(f"{provider} could not complete the request.")
    try:
        return response.json()
    except ValueError:
        raise ProviderError(f"{provider} returned an invalid response.") from None


def require_ors_key() -> str:
    api_key = settings.ORS_API_KEY.strip()
    if not api_key:
        raise ProviderError(
            "Routing and geocoding require ORS_API_KEY on the server.", 503
        )
    return api_key


def _coordinate(values: list) -> Coordinate:
    lng, lat = values[:2]
    if not (-180 <= lng <= 180 and -90 <= lat <= 90):
        raise ValueError("Coordinate out of range")
    return float(lng), float(lat)


def geocode(
    client: httpx.Client, query: str, *, autocomplete: bool = False
) -> list[Place]:
    api_key = require_ors_key()
    endpoint = "autocomplete" if autocomplete else "search"
    key = cache_key("geocode", endpoint, query)
    cached = cache.get(key)
    if cached is not None:
        return cached

    response = provider_response(
        client,
        "Geocoding",
        "GET",
        f"{HEIGIT}/pelias/v1/{endpoint}",
        headers={"Authorization": api_key},
        params={"text": query, "size": 5 if autocomplete else 1},
    )
    data = provider_json(response, "Geocoding")
    try:
        places = []
        for feature in data["features"]:
            lng, lat = _coordinate(feature["geometry"]["coordinates"])
            label = feature["properties"]["label"]
            if not isinstance(label, str) or not label.strip():
                raise ValueError("Missing place label")
            places.append(Place(label, lng, lat))
    except (KeyError, TypeError, ValueError):
        raise ProviderError("Geocoding returned an invalid result.") from None

    cache.set(key, places, CACHE_SECONDS)
    return places


def _route(feature: dict) -> TruckRoute:
    geometry = feature["geometry"]
    if geometry["type"] != "LineString":
        raise ValueError("Expected a LineString")
    coordinates = tuple(_coordinate(point) for point in geometry["coordinates"])
    properties = feature["properties"]
    distance = float(properties["summary"]["distance"])
    duration = float(properties["summary"]["duration"])
    if (
        len(set(coordinates)) < 2
        or not isfinite(distance)
        or distance <= 0
        or not isfinite(duration)
        or duration <= 0
    ):
        raise ValueError("Invalid route summary")

    steps = []
    for segment in properties.get("segments", []):
        for step in segment.get("steps", []):
            start, end = step["way_points"]
            seconds = float(step["duration"])
            meters = float(step["distance"]) if "distance" in step else None
            if (
                type(start) is not int
                or type(end) is not int
                or not 0 <= start <= end < len(coordinates)
                or not isfinite(seconds)
                or seconds < 0
                or (meters is not None and (not isfinite(meters) or meters < 0))
            ):
                raise ValueError("Invalid route step")
            steps.append(RouteStep(start, end, seconds, meters))
    return TruckRoute(coordinates, distance, duration, tuple(steps))


def _error_code(response: httpx.Response):
    try:
        return response.json()["error"]["code"]
    except (ValueError, TypeError, KeyError):
        return None


def _directions(
    client: httpx.Client,
    origin: Coordinate,
    destination: Coordinate,
    preference: str | None,
    *,
    avoid_feature: str | None = None,
) -> list[TruckRoute]:
    api_key = require_ors_key()
    key = cache_key("directions", origin, destination, preference, avoid_feature)
    cached = cache.get(key)
    if cached is not None:
        if cached == "alternatives_limit":
            raise AlternativesLimit
        return cached

    body = {"coordinates": [origin, destination], "instructions": True}
    if preference is None:
        body["alternative_routes"] = {"target_count": 3}
    else:
        body["preference"] = preference
    if avoid_feature:
        body["options"] = {"avoid_features": [avoid_feature]}

    response = provider_response(
        client,
        "Truck routing",
        "POST",
        DIRECTIONS_URL,
        headers={"Authorization": api_key},
        json=body,
    )
    if response.status_code in (400, 404, 413):
        code = _error_code(response)
        if code in (2009, 2010):
            cache.set(key, [], CACHE_SECONDS)
            return []
        if code == 2004 and preference is None:
            cache.set(key, "alternatives_limit", CACHE_SECONDS)
            raise AlternativesLimit
        if code == 2004:
            raise ProviderError(
                "This trip exceeds the truck routing service limits.", 422
            )

    data = provider_json(response, "Truck routing")
    try:
        routes = [_route(feature) for feature in data["features"]]
    except (KeyError, TypeError, ValueError, OverflowError):
        raise ProviderError("Truck routing returned an invalid route.") from None

    cache.set(key, routes, CACHE_SECONDS)
    return routes


def truck_routes(
    client: httpx.Client, origin: Coordinate, destination: Coordinate
) -> list[TruckRoute]:
    """Collect up to three distinct ORS geometries, including on longer trips."""
    preferences = (("fastest", None), ("shortest", None))
    avoidance = (("recommended", "tollways"), ("recommended", "highways"))
    try:
        routes = _directions(client, origin, destination, None)
        fallbacks = preferences + avoidance
    except AlternativesLimit:
        routes = _directions(client, origin, destination, "recommended")
        fallbacks = avoidance + preferences

    unique = {}
    for route in routes:
        unique.setdefault(route.coordinates, route)
    if not unique:
        raise ProviderError("No truck route was found between these locations.", 422)

    for preference, avoid_feature in fallbacks:
        if len(unique) >= 3:
            break
        try:
            for route in _directions(
                client, origin, destination, preference, avoid_feature=avoid_feature
            ):
                unique.setdefault(route.coordinates, route)
        except ProviderError as exc:
            if exc.status_code not in (422, 504):
                break  # Keep usable routes if a supplementary request fails.

    return list(unique.values())[:3]
