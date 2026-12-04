from typing import Literal

type RiskLevel = Literal["low", "moderate", "high", "severe", "no_travel"]


def classify_weather(wind_mph: float, rain_in_hr: float, snow_in_hr: float) -> RiskLevel:
    """Return the highest risk level among the three weather conditions."""
    ...


def adjust_for_load(level: RiskLevel, wind_mph: float, load_lb: float) -> RiskLevel:
    """Apply wind and load rules to a checkpoint's weather risk level."""
    ...
