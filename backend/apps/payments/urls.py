from django.urls import path
from .views import (
    PaymentCreateView,
    PaymentVerifyView,
    VnpayCreateUrlView,
    VnpayReturnView,
    VnpayIpnView,
    VnpaySimulateSignView,
    RefundListCreateView,
    AdminRefundReviewView,
    RefundPolicyListView,
)

urlpatterns = [
    path('create/', PaymentCreateView.as_view(), name='payment-create'),
    path('verify/', PaymentVerifyView.as_view(), name='payment-verify'),
    path('vnpay/create-url/', VnpayCreateUrlView.as_view(), name='vnpay-create-url'),
    path('vnpay/return/', VnpayReturnView.as_view(), name='vnpay-return'),
    path('vnpay/ipn/', VnpayIpnView.as_view(), name='vnpay-ipn'),
    path('vnpay/simulate-sign/', VnpaySimulateSignView.as_view(), name='vnpay-simulate-sign'),
    path('refunds/', RefundListCreateView.as_view(), name='refund-list-create'),
    path('refunds/<int:pk>/review/', AdminRefundReviewView.as_view(), name='admin-refund-review'),
    path('refund-policies/', RefundPolicyListView.as_view(), name='refund-policy-list'),
]
