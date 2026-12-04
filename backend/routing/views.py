from dataclasses import asdict

import httpx
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .planning import plan_trip
from .providers import PROVIDER_TIMEOUT, geocode
from .serializers import GeocodeRequest, PlanRequest


@api_view(["GET"])
def health(request):
    return Response({"status": "ok"})


@api_view(["GET"])
def geocode_suggestions(request):
    serializer = GeocodeRequest(data=request.query_params)
    serializer.is_valid(raise_exception=True)
    with httpx.Client(timeout=PROVIDER_TIMEOUT) as client:
        places = geocode(client, serializer.validated_data["q"], autocomplete=True)
    return Response({"results": [asdict(place) for place in places]})


@api_view(["POST"])
def plan(request):
    serializer = PlanRequest(data=request.data)
    serializer.is_valid(raise_exception=True)
    with httpx.Client(timeout=PROVIDER_TIMEOUT) as client:
        result = plan_trip(client, **serializer.validated_data)
    return Response(result)
