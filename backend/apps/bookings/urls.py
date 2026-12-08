from django.urls import path
from .views import (
    BookingListCreateView,
    BookingDetailView,
    BookingCancelView,
    BookingAttendanceView,
    VillageBookingListView,
    VillageBookingStatusView,
)

urlpatterns = [
    path('', BookingListCreateView.as_view(), name='booking-list-create'),
    path('village/', VillageBookingListView.as_view(), name='village-booking-list'),
    path('<int:pk>/', BookingDetailView.as_view(), name='booking-detail'),
    path('<int:pk>/cancel/', BookingCancelView.as_view(), name='booking-cancel'),
    path('<int:pk>/status/', VillageBookingStatusView.as_view(), name='village-booking-status'),
    path('<int:pk>/attendance/', BookingAttendanceView.as_view(), name='booking-attendance'),
]

