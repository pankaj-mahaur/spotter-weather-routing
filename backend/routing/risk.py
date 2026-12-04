from bisect import bisect_right
from typing import Literal

type RiskLevel = Literal["low", "moderate", "high", "severe", "no_travel"]

LEVELS: tuple[RiskLevel, ...] = ("low", "moderate", "high", "severe", "no_travel")
RISK_SCORES = {level: score for score, level in enumerate(LEVELS)}


def classify_weather(
    wind_mph: float, rain_in_hr: float, snow_in_hr: float
) -> RiskLevel:
    """Return the highest risk level among the three weather conditions."""
    wind = bisect_right((25, 35, 45, 55), wind_mph)
    rain = 4 if rain_in_hr > 1.0 else bisect_right((0.10, 0.25, 0.50), rain_in_hr)
    snow = 4 if snow_in_hr > 3.0 else bisect_right((0.5, 1.0, 2.0), snow_in_hr)
    return LEVELS[max(wind, rain, snow)]


def adjust_for_load(level: RiskLevel, wind_mph: float, load_lb: float) -> RiskLevel:
    """Apply wind and load rules to a checkpoint's weather risk level."""
    if wind_mph >= 55 or (wind_mph >= 45 and load_lb > 30_000):
        return "no_travel"
    if 35 <= wind_mph < 45 and load_lb > 40_000 and RISK_SCORES[level] < 3:
        return "severe"
    return level
