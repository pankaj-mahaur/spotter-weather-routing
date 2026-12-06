from datetime import UTC, datetime, timedelta

import httpx
import pytest
from django.core.cache import cache

from routing.checkpoints import TruckRoute
from routing.heatmap import MAX_GRID_POINTS, get_corridor, register_corridor

NOW = datetime(2026, 12, 5, 8, tzinfo=UTC)
ROUTE = TruckRoute(
    ((-87.65, 41.89), (-87.88, 41.77), (-88.10, 41.54)), 70_000, 3000, ()
)


@pytest.fixture
def mock_forecast(monkeypatch):
    cache.clear()
    monkeypatch.setattr("routing.views.timezone.now", lambda: NOW)
    client_type = httpx.Client

    def install(handler):
        transport = httpx.MockTransport(handler)
        monkeypatch.setattr(
            "routing.views.httpx.Client",
            lambda **kwargs: client_type(transport=transport, **kwargs),
        )

    yield install
    cache.clear()


def test_corridor_returns_49_aligned_load_aware_frames_and_reuses_forecast(
    client, mock_forecast
):
    departure = NOW + timedelta(hours=2, minutes=35)
    start = departure.replace(minute=0)
    corridor_id = register_corridor([ROUTE], departure, 40_001)
    requested = []

    def handler(request):
        assert request.url.host == "api.open-meteo.com"
        assert request.url.params["start_date"] == "2026-12-05"
        assert request.url.params["end_date"] == "2026-12-07"
        locations = list(
            zip(
                map(float, request.url.params["longitude"].split(",")),
                map(float, request.url.params["latitude"].split(",")),
                strict=True,
            )
        )
        assert len(locations) <= 50
        requested.extend(locations)
        return httpx.Response(
            200,
            json=[
                {
                    "hourly": {
                        "time": [
                            int(start.timestamp()) + delta
                            for delta in (0, 3600, 7200, 48 * 3600, 49 * 3600)
                        ],
                        "wind_speed_10m": [37, None if lng < -88 else 55, 0, 0, 0],
                        "rain": [0, 0, 0, 0, 0],
                        "showers": [0, 0, 0, 0, 3.048],
                        "snowfall": [0, 0, 0, 0, 0],
                    }
                }
                for lng, _ in locations
            ],
        )

    mock_forecast(handler)
    response = client.get("/api/heatmap", {"corridor_id": corridor_id})
    assert response.status_code == 200, response.json()
    result = response.json()
    grid, frames = result["grid"], result["frames"]
    assert 0 < len(grid) <= MAX_GRID_POINTS
    assert sorted(requested) == sorted(map(tuple, grid))
    assert len(set(requested)) == len(grid)
    assert [frame["hour"] for frame in frames] == list(range(49))
    assert [frame["time"] for frame in frames] == [
        (start + timedelta(hours=hour)).isoformat() for hour in range(49)
    ]
    assert all(len(frame["risk"]) == len(grid) for frame in frames)
    assert frames[0]["risk"] == [3] * len(grid)
    assert frames[1]["risk"] == [None if lng < -88 else 4 for lng, _ in grid]
    assert frames[2]["risk"] == [None] * len(grid)
    assert frames[48]["risk"] == [1] * len(grid)

    assert client.get("/api/heatmap", {"corridor_id": corridor_id}).json() == result
    assert len(requested) == len(grid)


def test_outside_forecast_window_returns_empty_frames_without_weather_calls(
    client, mock_forecast
):
    mock_forecast(lambda request: pytest.fail("Unexpected outbound forecast request"))
    corridor_id = register_corridor([ROUTE], NOW + timedelta(days=20), 0)

    response = client.get("/api/heatmap", {"corridor_id": corridor_id})
    assert response.status_code == 200
    result = response.json()
    assert len(result["frames"]) == 49
    assert all(
        frame["risk"] == [None] * len(result["grid"]) for frame in result["frames"]
    )


def test_grid_adapts_and_follows_the_short_path_across_the_date_line(mock_forecast):
    transpacific = TruckRoute(
        ((151.20, 33), (-173.4, 57), (-123.12, 49)), 8_000_000, 400_000, ()
    )
    corridor_id = register_corridor([transpacific], NOW, 0)

    grid = get_corridor(corridor_id).grid
    assert 0 < len(grid) <= MAX_GRID_POINTS
    assert any(lng > 170 for lng, _ in grid)
    assert any(lng < -170 for lng, _ in grid)
    assert all(abs(lng) > 100 for lng, _ in grid)


@pytest.mark.parametrize(
    ("wind", "rain", "showers", "risk"),
    [(37, 0, 0, 2), (0, 0.1, 25.3, 3)],
)
def test_bbox_returns_current_hour_for_cells_inside_bounds(
    client, mock_forecast, wind, rain, showers, risk
):
    def handler(request):
        assert request.url.host == "api.open-meteo.com"
        assert request.url.params["start_date"] == "2026-12-05"
        return httpx.Response(
            200,
            json={
                "hourly": {
                    "time": [int(NOW.timestamp()), int(NOW.timestamp()) + 3600],
                    "wind_speed_10m": [wind, 0],
                    "rain": [0, rain],
                    "showers": [0, showers],
                    "snowfall": [0, 0],
                }
            },
        )

    mock_forecast(handler)
    response = client.get("/api/heatmap", {"bbox": "-87.65,41.87,-87.63,41.89"})

    assert response.status_code == 200
    assert response.json()["grid"] == [[-87.64, 41.88]]
    assert response.json()["frames"][0] == {
        "hour": 0,
        "time": NOW.isoformat(),
        "risk": [risk],
    }


def test_last_forecast_frame_uses_precipitation_ending_at_next_midnight(
    client, mock_forecast
):
    start = datetime(2026, 12, 5, 23, tzinfo=UTC)
    corridor_id = register_corridor(
        [TruckRoute(((-87.62, 41.89), (-87.62, 41.90)), 1200, 120, ())],
        start,
        0,
    )
    last_hour = int(start.timestamp()) + 48 * 3600

    def handler(request):
        assert request.url.params["end_date"] == "2026-12-08"
        return httpx.Response(
            200,
            json=[
                {
                    "hourly": {
                        "time": [last_hour, last_hour + 3600],
                        "wind_speed_10m": [0, 0],
                        "rain": [0, 0],
                        "showers": [0, 26],
                        "snowfall": [0, 0],
                    }
                }
                for _ in request.url.params["latitude"].split(",")
            ],
        )

    mock_forecast(handler)
    response = client.get("/api/heatmap", {"corridor_id": corridor_id})
    assert response.status_code == 200
    result = response.json()
    assert result["frames"][48]["risk"] == [4] * len(result["grid"])


@pytest.mark.parametrize(
    ("query", "status"),
    [
        ({}, 400),
        ({"bbox": "0,0,0,2"}, 400),
        ({"bbox": "nan,0,2,2"}, 400),
        ({"corridor_id": "a" * 64, "bbox": "0,0,2,2"}, 400),
        ({"corridor_id": "a" * 64}, 404),
    ],
)
def test_invalid_or_expired_heatmap_query(client, mock_forecast, query, status):
    mock_forecast(lambda request: pytest.fail("Unexpected outbound forecast request"))
    assert client.get("/api/heatmap", query).status_code == status
