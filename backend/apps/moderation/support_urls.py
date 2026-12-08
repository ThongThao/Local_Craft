from django.urls import path
from .support_views import MySupportRequestListCreateView

urlpatterns = [
    path('', MySupportRequestListCreateView.as_view(), name='my-support-requests'),
]
