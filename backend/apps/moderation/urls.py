from django.urls import path
from .views import (
    AdminDashboardView,
    AdminUserDetailUpdateView,
    AdminUserListView,
)
from .support_views import (
    AdminSupportRequestListView,
    AdminSupportRequestUpdateView,
)
from .village_views import (
    AdminVillageDetailStatusView,
    AdminVillageListView,
)

urlpatterns = [
    path('dashboard/', AdminDashboardView.as_view(), name='admin-dashboard'),
    path('users/', AdminUserListView.as_view(), name='admin-users-list'),
    path('users/<int:user_id>/', AdminUserDetailUpdateView.as_view(), name='admin-users-detail'),
    path('villages/', AdminVillageListView.as_view(), name='admin-villages-list'),
    path('villages/<int:village_id>/', AdminVillageDetailStatusView.as_view(), name='admin-villages-detail'),
    path('support-requests/', AdminSupportRequestListView.as_view(), name='admin-support-requests-list'),
    path(
        'support-requests/<int:request_id>/',
        AdminSupportRequestUpdateView.as_view(),
        name='admin-support-requests-update',
    ),
]
