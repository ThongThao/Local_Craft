import uuid
from urllib.parse import urlparse
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from .models import Payment, Refund
# pyrefly: ignore [missing-import]
from apps.orders.models import Order
# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.workshops.models import WorkshopSession


class RefundSerializer(serializers.ModelSerializer):
    payment_code = serializers.CharField(source='payment.payment_code', read_only=True)
    payment_method = serializers.CharField(source='payment.payment_method', read_only=True)
    order_id = serializers.IntegerField(source='payment.order_id', read_only=True)
    order_code = serializers.SerializerMethodField()
    booking_id = serializers.IntegerField(source='payment.booking_id', read_only=True)
    booking_code = serializers.SerializerMethodField()
    requester_name = serializers.CharField(source='requested_by.full_name', read_only=True)
    requester_email = serializers.EmailField(source='requested_by.email', read_only=True)

    class Meta:
        model = Refund
        fields = [
            'refund_id',
            'refund_code',
            'payment',
            'payment_code',
            'payment_method',
            'order_id',
            'order_code',
            'booking_id',
            'booking_code',
            'requester_name',
            'requester_email',
            'amount_requested',
            'amount_approved',
            'reason',
            'bank_name',
            'bank_account_number',
            'bank_account_holder',
            'transfer_proof_url',
            'admin_note',
            'status',
            'requested_at',
            'processed_at',
            'created_at',
            'updated_at',
        ]
        read_only_fields = fields

    def get_order_code(self, obj):
        return obj.payment.order.order_code if obj.payment_id and obj.payment.order_id else None

    def get_booking_code(self, obj):
        return obj.payment.booking.booking_code if obj.payment_id and obj.payment.booking_id else None


class CreateRefundRequestSerializer(serializers.Serializer):
    order_id = serializers.IntegerField(required=False, allow_null=True)
    booking_id = serializers.IntegerField(required=False, allow_null=True)
    reason = serializers.CharField(min_length=5, max_length=1000)
    bank_name = serializers.CharField(min_length=2, max_length=150)
    bank_account_number = serializers.CharField(min_length=6, max_length=60)
    bank_account_holder = serializers.CharField(min_length=2, max_length=150)

    def validate_bank_account_number(self, value):
        cleaned = value.strip().replace(' ', '')
        if not cleaned.isalnum() or len(cleaned) < 6:
            raise serializers.ValidationError('Số tài khoản ngân hàng không hợp lệ (tối thiểu 6 ký tự).')
        return cleaned

    def validate(self, attrs):
        order_id = attrs.get('order_id')
        booking_id = attrs.get('booking_id')
        user = self.context['request'].user

        if bool(order_id) == bool(booking_id):
            raise serializers.ValidationError('Vui lòng chọn chính xác một đơn hàng HOẶC một đơn đặt workshop để yêu cầu hoàn tiền.')

        if order_id:
            order = Order.objects.filter(pk=order_id, user=user).first()
            if not order:
                raise serializers.ValidationError({'order_id': 'Đơn hàng không tồn tại.'})
            # Check if an existing system-generated REQUESTED refund (e.g. village-cancelled 100% or duplicate payment)
            # is waiting for bank details — preserve its amount_requested instead of slashing via customer policy!
            existing_req_refund = (
                Refund.objects.select_related('payment', 'refund_policy')
                .filter(
                    payment__order=order,
                    status__in=[Refund.RefundStatus.REQUESTED, Refund.RefundStatus.DRAFT],
                )
                .order_by('-created_at')
                .first()
            )
            if existing_req_refund:
                attrs['payment_obj'] = existing_req_refund.payment
                attrs['amount_requested'] = existing_req_refund.amount_requested
                attrs['refund_policy'] = existing_req_refund.refund_policy
                return attrs

            paid_payment = (
                Payment.objects.filter(order=order, status=Payment.PaymentRecordStatus.SUCCESS)
                .order_by('-paid_at', '-created_at')
                .first()
            )
            if not paid_payment:
                raise serializers.ValidationError('Đơn hàng này chưa có giao dịch thanh toán hợp lệ để hoàn tiền.')
            if order.status != Order.OrderStatus.CANCELLED:
                raise serializers.ValidationError('Chỉ có thể gửi yêu cầu hoàn tiền cho đơn hàng đã hủy (đã thanh toán).')
            from .refund_services import calculate_order_refund_amount
            calc_amount, matched_policy, _, _ = calculate_order_refund_amount(order, paid_payment.amount)
            attrs['payment_obj'] = paid_payment
            attrs['amount_requested'] = calc_amount
            attrs['refund_policy'] = matched_policy
        else:
            booking = WorkshopBooking.objects.select_related('session__workshop').filter(pk=booking_id, user=user).first()
            if not booking:
                raise serializers.ValidationError({'booking_id': 'Đơn đặt chỗ workshop không tồn tại.'})
            existing_req_refund = (
                Refund.objects.select_related('payment', 'refund_policy')
                .filter(
                    payment__booking=booking,
                    status__in=[Refund.RefundStatus.REQUESTED, Refund.RefundStatus.DRAFT],
                )
                .order_by('-created_at')
                .first()
            )
            if existing_req_refund:
                attrs['payment_obj'] = existing_req_refund.payment
                attrs['amount_requested'] = existing_req_refund.amount_requested
                attrs['refund_policy'] = existing_req_refund.refund_policy
                return attrs

            paid_payment = (
                Payment.objects.filter(booking=booking, status=Payment.PaymentRecordStatus.SUCCESS)
                .order_by('-paid_at', '-created_at')
                .first()
            )
            if not paid_payment:
                raise serializers.ValidationError('Đơn đặt chỗ này chưa được thanh toán để yêu cầu hoàn tiền.')
            if booking.status == WorkshopBooking.BookingStatus.NO_SHOW:
                raise serializers.ValidationError('Đơn đặt chỗ ở trạng thái Không tham gia không đủ điều kiện hoàn tiền.')
            if booking.status != WorkshopBooking.BookingStatus.CANCELLED:
                raise serializers.ValidationError('Vui lòng hủy đặt chỗ trước khi gửi yêu cầu hoàn tiền.')
            from .refund_services import calculate_workshop_refund_amount
            calc_amount, matched_policy, _ = calculate_workshop_refund_amount(booking, paid_payment.amount)
            attrs['payment_obj'] = paid_payment
            attrs['amount_requested'] = calc_amount
            attrs['refund_policy'] = matched_policy

        existing_completed = Refund.objects.filter(
            payment=attrs['payment_obj'],
            status__in=[Refund.RefundStatus.PROCESSING, Refund.RefundStatus.COMPLETED],
        ).exists()
        if existing_completed:
            raise serializers.ValidationError('Giao dịch này đã được duyệt hoặc đã hoàn tiền trước đó.')

        return attrs


class AdminReviewRefundSerializer(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=[
            Refund.RefundStatus.PROCESSING,
            Refund.RefundStatus.COMPLETED,
            Refund.RefundStatus.REJECTED,
        ]
    )
    amount_approved = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    admin_note = serializers.CharField(required=False, allow_blank=True, default='', max_length=1000)
    provider_refund_id = serializers.CharField(required=False, allow_blank=True, default='', max_length=150)
    transfer_proof_url = serializers.URLField(required=False, allow_blank=True, default='', max_length=500)


class PaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payment
        fields = [
            'payment_id',
            'payment_code',
            'order',
            'booking',
            'checkout_group',
            'payment_method',
            'amount',
            'currency',
            'status',
            'provider_transaction_id',
            'paid_at',
            'created_at',
        ]
        read_only_fields = ['payment_code', 'checkout_group', 'status', 'provider_transaction_id', 'paid_at', 'created_at']


class CreatePaymentSerializer(serializers.Serializer):
    order_id = serializers.IntegerField(required=False, allow_null=True)
    order_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        required=False,
        allow_empty=False,
    )
    booking_id = serializers.IntegerField(required=False, allow_null=True)
    payment_method = serializers.ChoiceField(
        choices=['VNPAY', 'COD', 'MOMO', 'VIETQR'],
        default='VNPAY',
    )

    def validate(self, attrs):
        order_id = attrs.get('order_id')
        order_ids = attrs.get('order_ids')
        booking_id = attrs.get('booking_id')
        user = self.context['request'].user

        has_orders = bool(order_id or order_ids)
        if not has_orders and not booking_id:
            raise serializers.ValidationError("Cần chọn đơn hàng hoặc đơn đăng ký workshop để thanh toán.")
        if has_orders and booking_id:
            raise serializers.ValidationError("Chỉ thanh toán cho đơn hàng HOẶC đơn workshop tại một thời điểm.")

        if has_orders:
            target_ids = list(dict.fromkeys(order_ids if order_ids else [order_id]))
            orders = list(Order.objects.filter(pk__in=target_ids, user=user).order_by('order_id'))
            if len(orders) != len(target_ids):
                raise serializers.ValidationError({"order_id": "Một hoặc nhiều đơn hàng không tồn tại."})
            for order in orders:
                if order.status == Order.OrderStatus.CANCELLED:
                    raise serializers.ValidationError(f"Đơn hàng {order.order_code} đã bị hủy, không thể thanh toán.")
                if (order.payment_method or '').upper() == 'COD' and attrs.get('payment_method', 'VNPAY').upper() != 'COD':
                    raise serializers.ValidationError(
                        f"Đơn hàng {order.order_code} chọn thanh toán khi nhận hàng (COD), không thể thanh toán qua cổng trực tuyến."
                    )
                if order.payment_status == Order.PaymentStatus.PAID:
                    raise serializers.ValidationError(f"Đơn hàng {order.order_code} đã được thanh toán.")
                if order.expires_at and order.expires_at <= timezone.now():
                    raise serializers.ValidationError(f"Đơn hàng {order.order_code} đã hết thời hạn giữ hàng. Vui lòng đặt lại.")
            attrs['order_objs'] = orders
            attrs['order_obj'] = orders[0]
            attrs['amount'] = sum(o.total_amount for o in orders)

        if booking_id:
            try:
                booking = WorkshopBooking.objects.select_related('session').get(pk=booking_id, user=user)
                if booking.status in [
                    WorkshopBooking.BookingStatus.CANCELLED,
                    WorkshopBooking.BookingStatus.CHECKED_IN,
                    WorkshopBooking.BookingStatus.NO_SHOW,
                ]:
                    raise serializers.ValidationError("Đơn đặt chỗ này không ở trạng thái có thể thanh toán.")
                if booking.expires_at and booking.expires_at <= timezone.now():
                    raise serializers.ValidationError("Đơn đặt chỗ này đã hết thời hạn giữ chỗ. Vui lòng đặt lại ca khác.")
                if Payment.objects.filter(
                    booking=booking,
                    status=Payment.PaymentRecordStatus.SUCCESS,
                ).exists():
                    raise serializers.ValidationError("Đơn đặt chỗ này đã được thanh toán trước đó.")
                if booking.session.status == WorkshopSession.SessionStatus.CANCELLED:
                    raise serializers.ValidationError("Phiên trải nghiệm đã bị hủy.")
                if booking.session.start_at <= timezone.now():
                    raise serializers.ValidationError("Phiên trải nghiệm đã bắt đầu hoặc đã kết thúc, không thể thanh toán.")
                attrs['booking_obj'] = booking
                attrs['amount'] = booking.total_amount
            except WorkshopBooking.DoesNotExist:
                raise serializers.ValidationError({"booking_id": "Đơn booking không tồn tại."})

        return attrs

    def create(self, validated_data):
        order_objs = validated_data.get('order_objs')
        if order_objs and len(order_objs) > 1:
            group_code = f"PAYGRP-{uuid.uuid4().hex[:8].upper()}"
            payments = []
            with transaction.atomic():
                # Invalidate older PENDING payment sessions for these orders to prevent double-charge races
                Payment.objects.filter(
                    order_id__in=[o.order_id for o in order_objs],
                    status=Payment.PaymentRecordStatus.PENDING,
                ).update(status=Payment.PaymentRecordStatus.CANCELLED)
                for o in order_objs:
                    payments.append(
                        Payment.objects.create(
                            payment_code=f"PAY-{uuid.uuid4().hex[:8].upper()}",
                            order=o,
                            checkout_group=group_code,
                            payment_method=validated_data.get('payment_method', 'VNPAY'),
                            amount=o.total_amount,
                            status=Payment.PaymentRecordStatus.PENDING,
                        )
                    )
            return payments

        with transaction.atomic():
            order_obj = validated_data.get('order_obj')
            booking_obj = validated_data.get('booking_obj')
            if order_obj:
                Payment.objects.filter(
                    order=order_obj,
                    status=Payment.PaymentRecordStatus.PENDING,
                ).update(status=Payment.PaymentRecordStatus.CANCELLED)
            if booking_obj:
                Payment.objects.filter(
                    booking=booking_obj,
                    status=Payment.PaymentRecordStatus.PENDING,
                ).update(status=Payment.PaymentRecordStatus.CANCELLED)
            payment_code = f"PAY-{uuid.uuid4().hex[:8].upper()}"
            return Payment.objects.create(
                payment_code=payment_code,
                order=order_obj,
                booking=booking_obj,
                payment_method=validated_data.get('payment_method', 'VNPAY'),
                amount=validated_data['amount'],
                status=Payment.PaymentRecordStatus.PENDING,
            )


def _get_allowed_return_hosts() -> set[str]:
    hosts = {'localhost', '127.0.0.1'}
    default_ret = getattr(settings, 'VNPAY_RETURN_URL', '')
    if default_ret:
        h = urlparse(default_ret).hostname
        if h:
            hosts.add(h.lower())
    for origin in getattr(settings, 'CORS_ALLOWED_ORIGINS', []):
        h = urlparse(origin).hostname
        if h:
            hosts.add(h.lower())
    return hosts


class CreateVnpayUrlSerializer(CreatePaymentSerializer):
    payment_method = serializers.CharField(max_length=30, default='VNPAY', required=False)
    bank_code = serializers.CharField(max_length=30, required=False, allow_blank=True, default='')
    locale = serializers.ChoiceField(choices=['vn', 'en'], required=False, default='vn')
    return_url = serializers.URLField(required=False, allow_blank=True, default='')

    def validate_return_url(self, value):
        cleaned = (value or '').strip()
        if not cleaned:
            return ''
        parsed = urlparse(cleaned)
        if parsed.scheme not in ('http', 'https') or not parsed.hostname:
            raise serializers.ValidationError('return_url không hợp lệ.')
        if parsed.hostname.lower() not in _get_allowed_return_hosts():
            raise serializers.ValidationError('Tên miền return_url không nằm trong danh sách được phép.')
        return cleaned

    def create(self, validated_data):
        validated_data['payment_method'] = 'VNPAY'
        return super().create(validated_data)
