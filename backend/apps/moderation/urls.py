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
from .product_views import (
    AdminProductDetailModerationView,
    AdminProductListView,
)
from .workshop_views import (
    AdminWorkshopDetailModerationView,
    AdminWorkshopListView,
)
from .transaction_views import AdminTransactionListView

urlpatterns = [
    path('dashboard/', AdminDashboardView.as_view(), name='admin-dashboard'),
    path('users/', AdminUserListView.as_view(), name='admin-users-list'),
    path('users/<int:user_id>/', AdminUserDetailUpdateView.as_view(), name='admin-users-detail'),
    path('villages/', AdminVillageListView.as_view(), name='admin-villages-list'),
    path('villages/<int:village_id>/', AdminVillageDetailStatusView.as_view(), name='admin-villages-detail'),
    path('products/', AdminProductListView.as_view(), name='admin-products-list'),
    path('products/<int:product_id>/', AdminProductDetailModerationView.as_view(), name='admin-products-detail'),
    path('workshops/', AdminWorkshopListView.as_view(), name='admin-workshops-list'),
    path('workshops/<int:workshop_id>/', AdminWorkshopDetailModerationView.as_view(), name='admin-workshops-detail'),
    path('transactions/', AdminTransactionListView.as_view(), name='admin-transactions-list'),
    path('support-requests/', AdminSupportRequestListView.as_view(), name='admin-support-requests-list'),
    path(
        'support-requests/<int:request_id>/',
        AdminSupportRequestUpdateView.as_view(),
        name='admin-support-requests-update',
    ),
]
