from datetime import UTC, datetime
from math import isfinite

from rest_framework import serializers


class PlaceField(serializers.Field):
    def to_internal_value(self, value):
        if isinstance(value, str) and 2 <= len(value.strip()) <= 200:
            return value.strip()
        if isinstance(value, dict):
            lat, lng = value.get("lat"), value.get("lng")
            if (
                type(lat) in (int, float)
                and type(lng) in (int, float)
                and -90 <= lat <= 90
                and -180 <= lng <= 180
            ):
                return float(lng), float(lat)
        raise serializers.ValidationError(
            "Enter a place name or valid latitude and longitude."
        )


class PlanRequest(serializers.Serializer):
    origin = PlaceField()
    destination = PlaceField()
    departure_iso = serializers.CharField(max_length=40)
    load_lb = serializers.FloatField(min_value=0)
    interval_miles = serializers.ChoiceField(choices=(10, 25, 50))

    def validate_departure_iso(self, value):
        try:
            departure = datetime.fromisoformat(value)
            if departure.utcoffset() is not None:
                departure = departure.astimezone(UTC)
                # Leave room for route durations when computing arrival times.
                if 2 <= departure.year <= 9998:
                    return departure
        except (ValueError, OverflowError):
            pass
        raise serializers.ValidationError(
            "Use an ISO 8601 date and time with a timezone offset."
        )

    def validate_load_lb(self, value):
        if not isfinite(value) or isinstance(self.initial_data["load_lb"], bool):
            raise serializers.ValidationError("Enter a finite load weight in pounds.")
        return value


class GeocodeRequest(serializers.Serializer):
    q = serializers.CharField(min_length=2, max_length=200)
