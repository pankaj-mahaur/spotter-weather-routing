from datetime import UTC, datetime, timedelta

import pytest

from routing.checkpoints import (
    METERS_PER_MILE,
    RouteStep,
    TruckRoute,
    sample_checkpoints,
)

DEPARTURE = datetime(2026, 12, 5, 8, 40, tzinfo=UTC)


@pytest.mark.parametrize(
    ("interval", "expected_miles"),
    [(10, [0, 10, 20, 30, 40, 50, 52]), (25, [0, 25, 50, 52]), (50, [0, 50, 52])],
)
def test_interval_includes_origin_and_short_final_segment(interval, expected_miles):
    route = TruckRoute(((0, 0), (2, 0)), 52 * METERS_PER_MILE, 3600, ())

    samples = sample_checkpoints(route, DEPARTURE, interval)

    assert [point.mile for point in samples] == pytest.approx(expected_miles)
    assert samples[-1].coordinate == (2, 0)
    assert samples[-1].eta == DEPARTURE + timedelta(hours=1)


def test_exact_interval_and_nonuniform_step_times():
    route = TruckRoute(
        ((0, 0), (1, 0), (1, 0), (2, 0)),
        20 * METERS_PER_MILE,
        4800,
        (RouteStep(0, 1, 4200), RouteStep(1, 2, 0), RouteStep(2, 3, 600)),
    )

    samples = sample_checkpoints(route, DEPARTURE, 10)

    assert [point.mile for point in samples] == [0, 10, 20]
    assert samples[1].coordinate == pytest.approx((1, 0))
    assert samples[1].eta == DEPARTURE + timedelta(minutes=70)
    assert samples[2].eta == DEPARTURE + timedelta(minutes=80)


def test_provider_step_distances_choose_the_correct_road_and_time():
    route = TruckRoute(
        ((0, 0), (1, 0), (2, 0)),
        20 * METERS_PER_MILE,
        3600,
        (
            RouteStep(0, 1, 900, 15 * METERS_PER_MILE),
            RouteStep(1, 2, 2700, 5 * METERS_PER_MILE),
        ),
    )

    _, checkpoint, arrival = sample_checkpoints(route, DEPARTURE, 10)

    assert checkpoint.coordinate == pytest.approx((2 / 3, 0))
    assert checkpoint.eta == DEPARTURE + timedelta(minutes=10)
    assert arrival.eta == DEPARTURE + timedelta(hours=1)
