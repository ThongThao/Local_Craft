from django.urls import path
from .views import (
    CartView,
    CartItemAddView,
    CartItemUpdateDeleteView,
    OrderListCreateView,
    OrderDetailView,
    OrderCancelView,
    OrderConfirmReceivedView,
    VillageOrderListView,
    OrderStatusUpdateView,
    VendorOrderListView,
    VendorOrderSummaryView,
    VendorOrderDetailView,
    VendorOrderStatusUpdateView,
)

urlpatterns = [
    # Cart
    path('cart/', CartView.as_view(), name='cart-view'),
    path('cart/items/', CartItemAddView.as_view(), name='cart-item-add'),
    path('cart/items/<int:pk>/', CartItemUpdateDeleteView.as_view(), name='cart-item-manage'),

    # Orders (Customer & Craft Village Manager)
    path('orders/', OrderListCreateView.as_view(), name='order-list-create'),
    path('orders/village/', VillageOrderListView.as_view(), name='village-order-list'),
    path('orders/<int:pk>/', OrderDetailView.as_view(), name='order-detail'),
    path('orders/<int:pk>/cancel/', OrderCancelView.as_view(), name='order-cancel'),
    path('orders/<int:pk>/confirm-received/', OrderConfirmReceivedView.as_view(), name='order-confirm-received'),
    path('orders/<int:pk>/status/', OrderStatusUpdateView.as_view(), name='order-status-update'),

    # Vendor Orders (Craft Village Manager / Admin)
    path('vendor-orders/', VendorOrderListView.as_view(), name='vendor-order-list'),
    path('vendor-orders/summary/', VendorOrderSummaryView.as_view(), name='vendor-order-summary'),
    path('vendor-orders/<int:pk>/', VendorOrderDetailView.as_view(), name='vendor-order-detail'),
    path('vendor-orders/<int:pk>/status/', VendorOrderStatusUpdateView.as_view(), name='vendor-order-status-update'),
]
