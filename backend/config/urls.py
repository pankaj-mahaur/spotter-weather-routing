from django.urls import path

from routing.views import health

urlpatterns = [path("api/health", health, name="health")]
