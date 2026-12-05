from django.urls import path

from routing.views import geocode_suggestions, health, heatmap, plan

urlpatterns = [
    path("api/health", health, name="health"),
    path("api/geocode", geocode_suggestions, name="geocode"),
    path("api/plan", plan, name="plan"),
    path("api/heatmap", heatmap, name="heatmap"),
]
