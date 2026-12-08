from django.urls import path
from .views import (
    NotificationListView,
    NotificationUnreadCountView,
    NotificationDetailView,
    NotificationMarkReadView,
    NotificationMarkAllReadView,
    notification_stream_view,
)

urlpatterns = [
    path('', NotificationListView.as_view(), name='notification-list'),
    path('stream/', notification_stream_view, name='notification-stream'),
    path('unread-count/', NotificationUnreadCountView.as_view(), name='notification-unread-count'),
    path('read-all/', NotificationMarkAllReadView.as_view(), name='notification-mark-all-read'),
    path('<int:pk>/read/', NotificationMarkReadView.as_view(), name='notification-mark-read'),
    path('<int:pk>/', NotificationDetailView.as_view(), name='notification-detail'),
]
