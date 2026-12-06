import json
from datetime import UTC, datetime

import httpx
import pytest
from django.core.cache import cache

from routing.checkpoints import METERS_PER_MILE
from routing.planning import _rank, _recommendation

NOW = datetime(2026, 12, 5, 8, 0, tzinfo=UTC)
ORIGIN = [0, 0]
DESTINATION = [2, 0]
PAYLOAD = {
    "origin": "Start city",
    "destination": "End city",
    "departure_iso": "2026-12-05T03:40:00-05:00",
    "load_lb": 40_001,
    "interval_miles": 10,
}


@pytest.fixture
def mock_providers(monkeypatch, settings):
    settings.ORS_API_KEY = "test-key"
    cache.clear()
    monkeypatch.setattr("routing.planning.timezone.now", lambda: NOW)
    original_client = httpx.Client

    def install(handler):
        transport = httpx.MockTransport(handler)
        monkeypatch.setattr(
            "routing.views.httpx.Client",
            lambda **kwargs: original_client(transport=transport, **kwargs),
        )

    yield install
    cache.clear()


def _place(point, label):
    return {"geometry": {"coordinates": point}, "properties": {"label": label}}


def _route(midpoint, first_seconds=4200, total_seconds=4800):
    return {
        "geometry": {
            "type": "LineString",
            "coordinates": [ORIGIN, midpoint, DESTINATION],
        },
        "properties": {
            "summary": {"distance": 20 * METERS_PER_MILE, "duration": total_seconds},
            "segments": [
                {
                    "steps": [
                        {"way_points": [0, 1], "duration": first_seconds},
                        {
                            "way_points": [1, 2],
                            "duration": total_seconds - first_seconds,
                        },
                        {"way_points": [2, 2], "duration": 0},
                    ]
                }
            ],
        },
    }


def _weather(longitude, latitude):
    return {
        "hourly": {
            "time": [int(NOW.timestamp()) + 3600 * hour for hour in range(4)],
            "wind_speed_10m": [
                0,
                37 if longitude == 1 and latitude in (0, 1) else 0,
                0,
                0,
            ],
            "rain": [0, 0, 3.81 if latitude == 0 else 0, 0],
            "showers": [0, 0, 2.54 if latitude == 0 else 0, 0],
            "snowfall": [0, 0, 2.54 if latitude == 0 else 0, 0],
        }
    }


def test_plan_calls_providers_uses_eta_hour_and_reuses_cached_results(
    client, mock_providers
):
    requests = []

    def handler(request):
        requests.append((request.method, request.url.path))
        if request.url.host == "api.heigit.org":
            assert request.headers["Authorization"] == "test-key"
        if request.url.path == "/pelias/v1/search":
            label = request.url.params["text"]
            point = ORIGIN if label == "Start city" else DESTINATION
            return httpx.Response(200, json={"features": [_place(point, label)]})
        if request.url.host == "api.heigit.org":
            assert request.method == "POST"
            assert request.url.path.endswith("/driving-hgv/geojson")
            assert json.loads(request.content) == {
                "coordinates": [ORIGIN, DESTINATION],
                "instructions": True,
                "alternative_routes": {"target_count": 3},
            }
            return httpx.Response(
                200,
                json={
                    "features": [
                        _route([1, 0]),
                        _route([1, 1]),
                        _route([1, 2], 4200, 5000),
                    ]
                },
            )

        assert request.url.host == "api.open-meteo.com"
        assert "Authorization" not in request.headers
        assert request.url.params["wind_speed_unit"] == "mph"
        assert request.url.params["timeformat"] == "unixtime"
        assert "showers" in request.url.params["hourly"].split(",")
        pairs = list(
            zip(
                map(float, request.url.params["longitude"].split(",")),
                map(float, request.url.params["latitude"].split(",")),
                strict=True,
            )
        )
        assert len(pairs) == len(set(pairs)) == 5
        return httpx.Response(200, json=[_weather(*pair) for pair in pairs])

    mock_providers(handler)
    response = client.post("/api/plan", PAYLOAD, content_type="application/json")

    assert response.status_code == 200, response.json()
    result = response.json()
    assert len(result["corridor_id"]) == 64
    assert result["recommended_route_id"] == "route-3"
    assert result["reason"] == "Fewest Severe miles."
    assert result["warnings"] == []
    first = next(route for route in result["routes"] if route["id"] == "route-1")
    assert first["geometry"]["type"] == "LineString"
    assert first["checkpoints"][1] == {
        "lng": 1.0,
        "lat": 0.0,
        "mile": 10.0,
        "eta": "2026-12-05T09:50:00+00:00",
        "wind_mph": 37,
        "rain_in_hr": 0.25,
        "snow_in_hr": 1.0,
        "level": "severe",
    }
    assert first["summary"]["miles_by_level"]["severe"] == 10
    assert first["summary"]["miles_by_level"]["low"] == 10
    assert first["summary"]["avg_risk"] == 1.5
    assert len(requests) == 4
    assert (
        client.post("/api/plan", PAYLOAD, content_type="application/json").json()
        == result
    )
    assert len(requests) == 4


def test_geocode_suggestions_use_autocomplete(client, mock_providers):
    def handler(request):
        assert request.url.path == "/pelias/v1/autocomplete"
        assert request.url.params["text"] == "Chi"
        return httpx.Response(
            200, json={"features": [_place([-87.63, 41.88], "Chicago, Illinois")]}
        )

    mock_providers(handler)
    response = client.get("/api/geocode", {"q": "Chi"})

    assert response.status_code == 200
    assert response.json() == {
        "results": [{"label": "Chicago, Illinois", "lng": -87.63, "lat": 41.88}]
    }


def test_long_trip_fallback_and_out_of_forecast_window(client, mock_providers):
    queries = []

    def handler(request):
        assert request.url.host == "api.heigit.org"
        body = json.loads(request.content)
        avoids = body.get("options", {}).get("avoid_features", [])
        queries.append((body.get("preference"), avoids))
        if "alternative_routes" in body:
            return httpx.Response(400, json={"error": {"code": 2004}})
        assert body["preference"] == "recommended"
        midpoint = {
            (): [1, 0],
            ("tollways",): [1, 1],
            ("highways",): [1, 2],
        }[tuple(avoids)]
        return httpx.Response(200, json={"features": [_route(midpoint)]})

    mock_providers(handler)
    response = client.post(
        "/api/plan",
        {
            **PAYLOAD,
            "origin": {"lng": 0, "lat": 0},
            "destination": {"lng": 2, "lat": 0},
            "departure_iso": "2027-01-05T08:00:00Z",
        },
        content_type="application/json",
    )

    assert response.status_code == 200, response.json()
    result = response.json()
    assert queries == [
        (None, []),
        ("recommended", []),
        ("recommended", ["tollways"]),
        ("recommended", ["highways"]),
    ]
    assert len(result["routes"]) == 3
    assert result["recommended_route_id"] is None
    assert result["routes"][0]["summary"]["unknown_miles"] == pytest.approx(20)
    assert result["routes"][0]["checkpoints"][1]["level"] is None
    assert any("forecast window" in warning for warning in result["warnings"])


def test_supplementary_timeout_does_not_skip_other_route_options(
    client, mock_providers
):
    def handler(request):
        body = json.loads(request.content)
        if body.get("preference") == "fastest":
            raise httpx.ReadTimeout("Supplementary route timed out")
        if body.get("options"):
            return httpx.Response(200, json={"features": [_route([1, 2])]})
        midpoint = [1, 1] if body.get("preference") == "shortest" else [1, 0]
        return httpx.Response(200, json={"features": [_route(midpoint)]})

    mock_providers(handler)
    response = client.post(
        "/api/plan",
        {
            **PAYLOAD,
            "origin": {"lng": 0, "lat": 0},
            "destination": {"lng": 2, "lat": 0},
            "departure_iso": "2027-01-05T08:00:00Z",
        },
        content_type="application/json",
    )
    assert response.status_code == 200, response.json()
    assert len(response.json()["routes"]) == 3


def test_plan_reports_a_shortfall_without_repeating_the_same_route(
    client, mock_providers
):
    mock_providers(
        lambda request: httpx.Response(200, json={"features": [_route([1, 0])]})
    )

    response = client.post(
        "/api/plan",
        {
            **PAYLOAD,
            "origin": {"lng": 0, "lat": 0},
            "destination": {"lng": 2, "lat": 0},
            "departure_iso": "2027-01-05T08:00:00Z",
        },
        content_type="application/json",
    )

    assert response.status_code == 200, response.json()
    assert len(response.json()["routes"]) == 1
    assert "Truck routing returned one distinct route." in response.json()["warnings"]


@pytest.mark.parametrize(
    "invalid",
    [
        {"interval_miles": 15},
        {"load_lb": "nan"},
        {"load_lb": -1},
        {"load_lb": True},
        {"departure_iso": "2026-12-05T08:00:00"},
        {"origin": {"lat": 91, "lng": 4}},
    ],
)
def test_plan_rejects_invalid_input_before_provider_calls(
    client, mock_providers, invalid
):
    mock_providers(
        lambda request: pytest.fail(
            f"Unexpected outbound request to {request.url.host}"
        )
    )
    assert (
        client.post(
            "/api/plan", {**PAYLOAD, **invalid}, content_type="application/json"
        ).status_code
        == 400
    )


def test_no_key_returns_service_unavailable(client, settings):
    settings.ORS_API_KEY = ""
    response = client.get("/api/geocode", {"q": "Chicago"})
    assert response.status_code == 503
    assert "ORS_API_KEY" in response.json()["detail"]


@pytest.mark.parametrize(
    ("winner", "other", "criterion"),
    [
        ((0, 10, 2.0, 900), (1, 0, 0.5, 100), "Fewest Severe miles."),
        ((1, 0, 1.5, 900), (1, 10, 1.0, 100), "Fewest High miles."),
        ((1, 1, 1.0, 900), (1, 1, 1.5, 100), "Lowest average weather risk."),
        ((1, 1, 1.0, 100), (1, 1, 1.0, 900), "Shortest travel time."),
    ],
)
def test_recommendation_uses_first_decisive_criterion(winner, other, criterion):
    routes = []
    for route_id, (severe, high, avg, duration) in (("a", winner), ("b", other)):
        routes.append(
            {
                "id": route_id,
                "summary": {
                    "no_travel": False,
                    "forecast_complete": True,
                    "miles_by_level": {"severe": severe, "high": high},
                    "avg_risk": avg,
                    "duration_seconds": duration,
                },
            }
        )
    routes.sort(key=lambda route: _rank(route["summary"]))
    assert _recommendation(routes) == ("a", criterion)


def test_no_travel_at_origin_blocks_recommendation(client, mock_providers):
    def handler(request):
        if request.url.host == "api.heigit.org":
            return httpx.Response(200, json={"features": [_route([1, 0])]})
        forecasts = [_weather(*pair) for pair in ((0, 0), (1, 0), (2, 0))]
        forecasts[0]["hourly"]["wind_speed_10m"][0] = 55
        return httpx.Response(200, json=forecasts)

    mock_providers(handler)
    response = client.post(
        "/api/plan",
        {
            **PAYLOAD,
            "origin": {"lng": 0, "lat": 0},
            "destination": {"lng": 2, "lat": 0},
        },
        content_type="application/json",
    )

    assert response.status_code == 200
    result = response.json()
    assert result["recommended_route_id"] is None
    assert result["routes"][0]["summary"]["no_travel"] is True
    assert result["routes"][0]["checkpoints"][0]["level"] == "no_travel"
