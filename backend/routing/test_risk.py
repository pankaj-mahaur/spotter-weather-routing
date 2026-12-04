import pytest

from routing.risk import adjust_for_load, classify_weather


@pytest.mark.parametrize(
    ("wind", "rain", "snow", "expected"),
    [
        (24.99, 0, 0, "low"),
        (25, 0, 0, "moderate"),
        (34.99, 0, 0, "moderate"),
        (35, 0, 0, "high"),
        (44.99, 0, 0, "high"),
        (45, 0, 0, "severe"),
        (54.99, 0, 0, "severe"),
        (55, 0, 0, "no_travel"),
        (0, 0.099, 0, "low"),
        (0, 0.10, 0, "moderate"),
        (0, 0.25, 0, "high"),
        (0, 0.50, 0, "severe"),
        (0, 1.00, 0, "severe"),
        (0, 1.001, 0, "no_travel"),
        (0, 0, 0.499, "low"),
        (0, 0, 0.5, "moderate"),
        (0, 0, 1.0, "high"),
        (0, 0, 2.0, "severe"),
        (0, 0, 3.0, "severe"),
        (0, 0, 3.001, "no_travel"),
        (35, 1.1, 0.5, "no_travel"),
        (25, 0.25, 2.0, "severe"),
    ],
)
def test_weather_bands(wind, rain, snow, expected):
    assert classify_weather(wind, rain, snow) == expected


@pytest.mark.parametrize(
    ("level", "wind", "load", "expected"),
    [
        ("no_travel", 55, 0, "no_travel"),
        ("severe", 45, 30_000, "severe"),
        ("severe", 45, 30_001, "no_travel"),
        ("high", 35, 40_000, "high"),
        ("high", 35, 40_001, "severe"),
        ("high", 44.99, 40_001, "severe"),
        ("moderate", 34.99, 50_000, "moderate"),
        ("no_travel", 40, 50_000, "no_travel"),
    ],
)
def test_load_rules(level, wind, load, expected):
    assert adjust_for_load(level, wind, load) == expected
