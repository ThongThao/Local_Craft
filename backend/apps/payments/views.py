from types import SimpleNamespace
import uuid
from decimal import Decimal
from django.conf import settings
from django.utils import timezone
from django.db import transaction
from rest_framework import generics, permissions, status
from rest_framework.response import Response
# pyrefly: ignore [missing-import]
from apps.common.responses import api_success, api_error
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsAdmin, user_has_role
# pyrefly: ignore [missing-import]
from apps.orders.models import Order
# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.bookings.serializers import WorkshopBookingSerializer
# pyrefly: ignore [missing-import]
from apps.notifications.services import NotificationService, notify_user, notify_village_manager
# pyrefly: ignore [missing-import]
from apps.notifications.email_service import (
    send_order_invoice_email,
    send_workshop_ticket_email,
    send_refund_status_email,
)
# pyrefly: ignore [missing-import]
from apps.workshops.models import WorkshopSession
from .models import Payment, Refund, RefundPolicy
from .refund_services import create_or_update_refund_request
from .serializers import (
    PaymentSerializer,
    CreatePaymentSerializer,
    CreateVnpayUrlSerializer,
    RefundSerializer,
    CreateRefundRequestSerializer,
    AdminReviewRefundSerializer,
)
from .vnpay import (
    build_vnpay_payment_url,
    build_simulated_return_params,
    get_vnpay_response_message,
    is_vnpay_configured,
    verify_vnpay_signature,
)


def _mark_payment_succeeded(payment: Payment, provider_txn_id: str) -> dict:
    """
    Idempotently mark Payment as SUCCESS and confirm its linked Order or WorkshopBooking.
    Returns {'refund_required': bool, 'outcome': str}.
    """
    now = timezone.now()
    # Guard against replay after refund: NEVER reset REFUNDED / PARTIALLY_REFUNDED back to SUCCESS
    if payment.status in (
        Payment.PaymentRecordStatus.REFUNDED,
        Payment.PaymentRecordStatus.PARTIALLY_REFUNDED,
    ):
        return {'refund_required': False, 'outcome': 'ALREADY_REFUNDED'}

    already_success = payment.status == Payment.PaymentRecordStatus.SUCCESS
    if not already_success:
        payment.status = Payment.PaymentRecordStatus.SUCCESS
        payment.paid_at = now
        payment.provider_transaction_id = provider_txn_id or f"TXN-{uuid.uuid4().hex[:10].upper()}"
        payment.save(update_fields=['status', 'paid_at', 'provider_transaction_id', 'updated_at'])

    if payment.order:
        if payment.order.status == Order.OrderStatus.CANCELLED:
            create_or_update_refund_request(
                payment=payment,
                requested_by=payment.order.user,
                reason='Giao dịch VNPay thành công sau khi đơn hàng đã bị hủy/hết hạn — chờ hoàn tiền.',
                notify=not already_success,
            )
            return {'refund_required': True, 'outcome': 'REFUND_CANCELLED'}

        has_other_paid = Payment.objects.filter(
            order=payment.order,
            status=Payment.PaymentRecordStatus.SUCCESS,
        ).exclude(pk=payment.pk).exists()
        if not already_success and (payment.order.payment_status == Order.PaymentStatus.PAID or has_other_paid):
            create_or_update_refund_request(
                payment=payment,
                requested_by=payment.order.user,
                reason='Giao dịch thanh toán trùng lặp cho đơn hàng đã thanh toán — chờ hoàn tiền.',
                notify=True,
            )
            return {'refund_required': True, 'outcome': 'REFUND_DUPLICATE'}

        update_fields = []
        if payment.order.payment_status != Order.PaymentStatus.PAID:
            payment.order.payment_status = Order.PaymentStatus.PAID
            update_fields.append('payment_status')
        if payment.order.expires_at is not None:
            payment.order.expires_at = None
            update_fields.append('expires_at')
        if update_fields:
            update_fields.append('updated_at')
            payment.order.save(update_fields=update_fields)

        if not already_success:
            notify_user(
                payment.order.user,
                notification_type='PAYMENT_SUCCESS',
                title=f"Thanh toán thành công đơn {payment.order.order_code}",
                message=(
                    f"Giao dịch {int(payment.amount):,}₫ qua {payment.payment_method} đã hoàn tất. "
                    f"Đơn hàng của bạn đang chờ {payment.order.village.village_name if payment.order.village_id else 'làng nghề'} xác nhận xử lý."
                ),
                target_type='ORDER',
                target_id=payment.order_id,
            )
            if payment.order.village_id:
                notify_village_manager(
                    payment.order.village,
                    notification_type='ORDER_PAID',
                    title=f"Đơn hàng mới đã thanh toán {payment.order.order_code}",
                    message=f"Khách hàng {payment.order.recipient_name} vừa hoàn tất thanh toán {int(payment.amount):,}₫ cho đơn {payment.order.order_code}.",
                    target_type='ORDER',
                    target_id=payment.order_id,
                )
            send_order_invoice_email(payment.order)

    if payment.booking:
        booking = payment.booking
        session = booking.session
        # Catch cancelled/expired bookings OR late callbacks after session already started or was cancelled
        session_invalid = (
            session.status == WorkshopSession.SessionStatus.CANCELLED
            or session.start_at <= now
        )
        if booking.status == WorkshopBooking.BookingStatus.NO_SHOW:
            # NO_SHOW bookings are non-refundable and revenue is retained.
            return {'refund_required': False, 'outcome': 'NO_SHOW_NO_REFUND'}
        if booking.status == WorkshopBooking.BookingStatus.CANCELLED or (not already_success and session_invalid):
            reason = (
                'Giao dịch VNPay hoàn tất sau khi phiên workshop đã bắt đầu hoặc bị hủy — chờ hoàn tiền.'
                if session_invalid
                else 'Giao dịch VNPay thành công sau khi lượt đặt chỗ đã bị hủy/hết hạn — chờ hoàn tiền.'
            )
            create_or_update_refund_request(
                payment=payment,
                requested_by=booking.user,
                reason=reason,
                notify=not already_success,
            )
            return {'refund_required': True, 'outcome': 'REFUND_CANCELLED'}

        has_other_paid = Payment.objects.filter(
            booking=booking,
            status=Payment.PaymentRecordStatus.SUCCESS,
        ).exclude(pk=payment.pk).exists()
        if not already_success and has_other_paid:
            create_or_update_refund_request(
                payment=payment,
                requested_by=booking.user,
                reason='Giao dịch thanh toán trùng lặp cho lượt đặt chỗ đã thanh toán — chờ hoàn tiền.',
                notify=True,
            )
            return {'refund_required': True, 'outcome': 'REFUND_DUPLICATE'}

        # Instant confirmation upon paid VNPay so the tourist immediately receives E-Ticket & QR!
        booking_update_fields = []
        if booking.status == WorkshopBooking.BookingStatus.PENDING:
            booking.status = WorkshopBooking.BookingStatus.CONFIRMED
            booking_update_fields.append('status')
        if booking.expires_at is not None:
            booking.expires_at = None
            booking_update_fields.append('expires_at')
        if booking_update_fields:
            booking_update_fields.append('updated_at')
            booking.save(update_fields=booking_update_fields)

        if not already_success:
            ws_name = session.workshop.workshop_name
            notify_user(
                booking.user,
                notification_type='BOOKING_CONFIRMED',
                title=f"Vé Workshop {booking.booking_code} đã sẵn sàng!",
                message=(
                    f"Thanh toán {int(payment.amount):,}₫ thành công cho workshop \"{ws_name}\". "
                    f"Đặt chỗ đã được xác nhận — bạn có thể xem Vé điện tử & Mã QR Check-in trong Hồ sơ → Workshop."
                ),
                target_type='BOOKING',
                target_id=booking.booking_id,
            )
            notify_village_manager(
                session.workshop.village,
                notification_type='BOOKING_PAID',
                title=f"Có khách đặt workshop {booking.booking_code}",
                message=f"{booking.contact_name or booking.user.full_name} đã thanh toán {booking.participant_count} chỗ cho workshop \"{ws_name}\".",
                target_type='BOOKING',
                target_id=booking.booking_id,
            )
            send_workshop_ticket_email(booking)

    if payment.refunds.exists():
        return {'refund_required': True, 'outcome': 'REFUND_REQUIRED'}

    return {'refund_required': False, 'outcome': 'SUCCESS'}


def _mark_payment_failed_or_cancelled(payment: Payment, response_code: str, provider_txn_id: str = ''):
    """Mark a PENDING payment as CANCELLED (code 24) or FAILED without touching paid/refunded rows."""
    if payment.status in (
        Payment.PaymentRecordStatus.SUCCESS,
        Payment.PaymentRecordStatus.REFUNDED,
        Payment.PaymentRecordStatus.PARTIALLY_REFUNDED,
    ):
        return
    prev_status = payment.status
    payment.status = (
        Payment.PaymentRecordStatus.CANCELLED
        if str(response_code) == '24'
        else Payment.PaymentRecordStatus.FAILED
    )
    if provider_txn_id:
        payment.provider_transaction_id = provider_txn_id
    payment.save(update_fields=['status', 'provider_transaction_id', 'updated_at'])

    if prev_status == Payment.PaymentRecordStatus.PENDING:
        if payment.order_id:
            notify_user(
                payment.order.user,
                notification_type='PAYMENT_FAILED',
                title=f"Thanh toán chưa hoàn tất cho đơn {payment.order.order_code}",
                message=f"{get_vnpay_response_message(response_code)} Bạn có thể thanh toán lại trước khi hết hạn giữ hàng.",
                target_type='ORDER',
                target_id=payment.order_id,
            )
        elif payment.booking_id:
            notify_user(
                payment.booking.user,
                notification_type='PAYMENT_FAILED',
                title=f"Thanh toán chưa hoàn tất cho đặt chỗ {payment.booking.booking_code}",
                message=f"{get_vnpay_response_message(response_code)} Bạn có thể thử thanh toán lại trước khi hết thời gian giữ chỗ.",
                target_type='BOOKING',
                target_id=payment.booking_id,
            )


def _lookup_payments_for_txn_ref(txn_ref: str, lock: bool = False):
    qs = Payment.objects.select_for_update() if lock else Payment.objects
    qs = qs.select_related(
        'order',
        'order__user',
        'order__village',
        'booking',
        'booking__user',
        'booking__session',
        'booking__session__workshop',
        'booking__session__workshop__village',
        'booking__session__workshop__artisan',
        'booking__session__workshop__detail',
    )
    if txn_ref.startswith('PAYGRP-'):
        return list(qs.filter(checkout_group=txn_ref).order_by('payment_id'))
    return list(qs.filter(payment_code=txn_ref))


class PaymentCreateView(generics.GenericAPIView):
    """
    POST /api/v1/payments/create/
    Initiate payment for one or more orders or a workshop booking.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = CreatePaymentSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        created = serializer.save()
        if isinstance(created, list):
            return api_success(
                data=PaymentSerializer(created, many=True).data,
                message="Tạo yêu cầu thanh toán thành công",
                status_code=status.HTTP_201_CREATED,
            )
        return api_success(
            data=PaymentSerializer(created).data,
            message="Tạo yêu cầu thanh toán thành công",
            status_code=status.HTTP_201_CREATED,
        )


class PaymentVerifyView(generics.GenericAPIView):
    """
    POST /api/v1/payments/verify/
    DEBUG-only developer payment completion helper, strictly scoped to the owning user.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        if not getattr(settings, 'DEBUG', False):
            return api_error(
                message="Xác nhận thanh toán trực tiếp không được phép trên môi trường vận hành. Vui lòng thanh toán qua cổng VNPay.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        payment_code = str(request.data.get('payment_code') or '').strip()
        if not payment_code:
            return api_error(message="Cần cung cấp payment_code")

        with transaction.atomic():
            payments = _lookup_payments_for_txn_ref(payment_code, lock=True)
            if not payments:
                return api_error(message="Giao dịch không tồn tại", status_code=404)

            for p in payments:
                owner_id = (
                    p.booking.user_id if p.booking_id
                    else p.order.user_id if p.order_id
                    else None
                )
                if owner_id != request.user.user_id:
                    return api_error(
                        message="Bạn không có quyền xác nhận giao dịch này.",
                        status_code=status.HTTP_403_FORBIDDEN,
                    )

            if all(p.status == Payment.PaymentRecordStatus.SUCCESS for p in payments):
                return api_success(
                    data=PaymentSerializer(payments[0]).data,
                    message="Giao dịch đã hoàn tất trước đó",
                )

            txn_id = f"TXN-{uuid.uuid4().hex[:10].upper()}"
            any_refund = False
            for p in payments:
                if p.status != Payment.PaymentRecordStatus.SUCCESS:
                    res = _mark_payment_succeeded(p, txn_id)
                    if res.get('refund_required'):
                        any_refund = True

        try:
            for p in payments:
                if p.status == Payment.PaymentRecordStatus.SUCCESS:
                    NotificationService.notify_tourist_payment_success(p)
        except Exception:
            pass

        return api_success(
            data={
                **PaymentSerializer(payments[0]).data,
                'refund_required': any_refund,
            },
            message=(
                "Giao dịch đã được ghi nhận yêu cầu hoàn tiền do đơn hàng/đặt chỗ không còn hợp lệ."
                if any_refund
                else "Xác nhận thanh toán thành công!"
            ),
        )


class VnpayCreateUrlView(generics.GenericAPIView):
    """
    POST /api/v1/payments/vnpay/create-url/
    Create Payment record(s) and generate a signed VNPay v2.1.0 redirect URL.
    Supports single booking_id, single order_id, or multiple independent order_ids.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = CreateVnpayUrlSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        created = serializer.save()

        payments_list = created if isinstance(created, list) else [created]
        is_group = len(payments_list) > 1
        txn_ref = payments_list[0].checkout_group if is_group else payments_list[0].payment_code
        total_amount = sum(p.amount for p in payments_list)

        if is_group:
            codes = ', '.join(p.order.order_code for p in payments_list if p.order_id)
            order_info = f"Thanh toan {len(payments_list)} don hang {codes}"
        elif payments_list[0].booking_id:
            booking = WorkshopBooking.objects.select_related('session__workshop').get(pk=payments_list[0].booking_id)
            order_info = f"Thanh toan workshop {booking.booking_code} {booking.session.workshop.workshop_name}"
        elif payments_list[0].order_id:
            order = Order.objects.get(pk=payments_list[0].order_id)
            order_info = f"Thanh toan don hang {order.order_code}"
        else:
            order_info = f"Thanh toan LocalCraft {txn_ref}"

        gateway_target = SimpleNamespace(payment_code=txn_ref, amount=total_amount)
        try:
            url_payload = build_vnpay_payment_url(
                payment=gateway_target,
                request=request,
                bank_code=serializer.validated_data.get('bank_code', ''),
                locale=serializer.validated_data.get('locale', 'vn'),
                return_url=serializer.validated_data.get('return_url', ''),
                order_info=order_info,
            )
        except ValueError as exc:
            for p in payments_list:
                p.delete()
            return api_error(message=str(exc), status_code=status.HTTP_503_SERVICE_UNAVAILABLE)

        return api_success(
            data={
                'payment': PaymentSerializer(payments_list[0]).data,
                'payments': PaymentSerializer(payments_list, many=True).data,
                **url_payload,
            },
            message="Khởi tạo cổng thanh toán VNPay thành công",
            status_code=status.HTTP_201_CREATED,
        )


class VnpayReturnView(generics.GenericAPIView):
    """
    GET /api/v1/payments/vnpay/return/?vnp_...
    Verify VNPay HMAC-SHA512 return callback parameters and finalize Payment(s)/Booking/Order(s).
    """
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        query_params = request.query_params.dict()
        if not verify_vnpay_signature(query_params):
            return api_error(
                message="Chữ ký bảo mật VNPay không hợp lệ (Invalid Checksum).",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        txn_ref = query_params.get('vnp_TxnRef', '').strip()
        response_code = query_params.get('vnp_ResponseCode', '')
        txn_status = query_params.get('vnp_TransactionStatus', response_code)
        vnp_txn_no = query_params.get('vnp_TransactionNo', '')
        vnp_bank_code = query_params.get('vnp_BankCode', '')
        vnp_card_type = query_params.get('vnp_CardType', '')
        vnp_pay_date = query_params.get('vnp_PayDate', '')
        raw_amount = query_params.get('vnp_Amount', '0')

        try:
            vnp_amount_x100 = int(raw_amount)
        except (TypeError, ValueError):
            return api_error(message="Số tiền VNPay không hợp lệ.", status_code=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            payments = _lookup_payments_for_txn_ref(txn_ref, lock=True)
            if not payments:
                return api_error(
                    message=f"Không tìm thấy giao dịch {txn_ref}.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

            total_expected = sum(Decimal(p.amount) for p in payments)
            expected_x100 = int(total_expected * 100)
            if vnp_amount_x100 != expected_x100:
                return api_error(
                    message="Số tiền giao dịch không khớp với đơn hàng.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )

            gateway_success = response_code == '00' and txn_status == '00'
            per_payment_refund: dict[int, bool] = {}
            refund_amount = Decimal('0.00')
            succeeded_amount = Decimal('0.00')
            refund_outcome = 'SUCCESS' if gateway_success else ('CANCELLED' if str(response_code) == '24' else 'FAILED')

            for p in payments:
                if gateway_success:
                    outcome = _mark_payment_succeeded(p, vnp_txn_no or f"VNP-{txn_ref}")
                    is_ref = bool(outcome.get('refund_required'))
                    per_payment_refund[p.payment_id] = is_ref
                    if is_ref:
                        refund_amount += Decimal(p.amount)
                        refund_outcome = outcome.get('outcome') or 'REFUND_REQUIRED'
                    else:
                        succeeded_amount += Decimal(p.amount)
                else:
                    per_payment_refund[p.payment_id] = False
                    _mark_payment_failed_or_cancelled(p, response_code, vnp_txn_no)

            refund_required = refund_amount > 0
            is_success = gateway_success and not refund_required

        primary = payments[0]
        booking_data = None
        if primary.booking:
            booking_data = dict(WorkshopBookingSerializer(primary.booking).data)
            if booking_data.get('contact_phone'):
                raw_p = str(booking_data['contact_phone'])
                booking_data['contact_phone'] = f"{raw_p[:3]}****{raw_p[-3:]}" if len(raw_p) >= 7 else '***'
            if booking_data.get('contact_email') and '@' in str(booking_data['contact_email']):
                local, dom = str(booking_data['contact_email']).split('@', 1)
                booking_data['contact_email'] = f"{local[:2]}***@{dom}"
            booking_data['special_request'] = ''

        orders_data = [
            {
                'order_id': p.order.order_id,
                'order_code': p.order.order_code,
                'village_name': p.order.village.village_name if p.order.village_id else '',
                'total_amount': str(p.order.total_amount),
                'status': p.order.status,
                'payment_status': p.order.payment_status,
                'refund_required': per_payment_refund.get(p.payment_id, False),
            }
            for p in payments
            if p.order_id
        ]

        payment_payload = dict(PaymentSerializer(primary).data)
        if len(payments) > 1:
            payment_payload['payment_code'] = txn_ref
            payment_payload['amount'] = str(total_expected)

        if refund_required and succeeded_amount > 0:
            response_msg = (
                f"Đã xác nhận thanh toán {int(succeeded_amount):,}₫ cho các đơn hợp lệ. "
                f"Phần tiền {int(refund_amount):,}₫ của đơn đã hủy/trùng lặp đã được ghi nhận yêu cầu hoàn tiền gửi Quản trị viên."
            )
        elif refund_required:
            response_msg = (
                f"Giao dịch VNPay ({int(refund_amount):,}₫) đã trừ tiền nhưng đơn hàng/đặt chỗ đã bị hủy hoặc đã thanh toán trước đó. "
                "Hệ thống đã tự động ghi nhận yêu cầu hoàn tiền gửi Quản trị viên (bạn có thể bổ sung tài khoản nhận tiền trong Hồ sơ)."
            )
        elif is_success:
            response_msg = "Thanh toán VNPay thành công!"
        else:
            response_msg = get_vnpay_response_message(response_code)

        return api_success(
            data={
                'is_success': is_success,
                'refund_required': refund_required,
                'refund_amount': str(refund_amount),
                'succeeded_amount': str(succeeded_amount),
                'payment_outcome': 'REFUND_REQUIRED' if refund_required else refund_outcome,
                'response_code': response_code,
                'response_message': response_msg,
                'bank_code': vnp_bank_code,
                'card_type': vnp_card_type,
                'vnp_transaction_no': vnp_txn_no,
                'pay_date': vnp_pay_date,
                'payment': payment_payload,
                'booking': booking_data,
                'order': orders_data[0] if orders_data else None,
                'orders': orders_data,
            },
            message=response_msg,
        )


class VnpayIpnView(generics.GenericAPIView):
    """
    GET /api/v1/payments/vnpay/ipn/?vnp_...
    Server-to-server VNPay IPN webhook returning exact VNPay RspCode contract.
    """
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        query_params = request.query_params.dict()
        if not verify_vnpay_signature(query_params):
            return Response({'RspCode': '97', 'Message': 'Invalid Checksum'})

        txn_ref = query_params.get('vnp_TxnRef', '').strip()
        response_code = query_params.get('vnp_ResponseCode', '')
        txn_status = query_params.get('vnp_TransactionStatus', response_code)
        vnp_txn_no = query_params.get('vnp_TransactionNo', '')

        try:
            vnp_amount_x100 = int(query_params.get('vnp_Amount', '0'))
        except (TypeError, ValueError):
            return Response({'RspCode': '04', 'Message': 'Invalid amount'})

        with transaction.atomic():
            payments = _lookup_payments_for_txn_ref(txn_ref, lock=True)
            if not payments:
                return Response({'RspCode': '01', 'Message': 'Order not found'})

            total_expected = sum(Decimal(p.amount) for p in payments)
            if vnp_amount_x100 != int(total_expected * 100):
                return Response({'RspCode': '04', 'Message': 'Invalid amount'})

            if all(p.status == Payment.PaymentRecordStatus.SUCCESS for p in payments):
                return Response({'RspCode': '02', 'Message': 'Order already confirmed'})

            for p in payments:
                if response_code == '00' and txn_status == '00':
                    if p.status != Payment.PaymentRecordStatus.SUCCESS:
                        _mark_payment_succeeded(p, vnp_txn_no or f"VNP-{txn_ref}")
                else:
                    _mark_payment_failed_or_cancelled(p, response_code, vnp_txn_no)

        return Response({'RspCode': '00', 'Message': 'Confirm Success'})


class VnpaySimulateSignView(generics.GenericAPIView):
    """
    POST /api/v1/payments/vnpay/simulate-sign/
    DEBUG-only helper when VNPay Sandbox credentials are not yet configured in .env.
    """
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def post(self, request):
        if not getattr(settings, 'DEBUG', False) or is_vnpay_configured():
            return api_error(
                message="Chế độ giả lập VNPay chỉ khả dụng trong môi trường phát triển khi chưa cấu hình khóa VNPay.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        payment_code = str(request.data.get('payment_code') or '').strip()
        response_code = str(request.data.get('response_code') or '00').strip()
        bank_code = str(request.data.get('bank_code') or 'NCB').strip()

        if not payment_code:
            return api_error(message="Thiếu mã thanh toán payment_code.")

        payments = _lookup_payments_for_txn_ref(payment_code, lock=False)
        if not payments:
            return api_error(message="Không tìm thấy giao dịch thanh toán.", status_code=404)

        total_amount = sum(Decimal(p.amount) for p in payments)
        gateway_target = SimpleNamespace(payment_code=payment_code, amount=total_amount)
        params = build_simulated_return_params(
            payment=gateway_target,
            response_code=response_code,
            bank_code=bank_code,
        )
        return api_success(
            data={'params': params},
            message="Tạo chữ ký giả lập VNPay thành công",
        )


class RefundListCreateView(generics.GenericAPIView):
    """
    GET /api/v1/payments/refunds/ - List own refund requests (or ALL for Admin).
    POST /api/v1/payments/refunds/ - Tourist submits a refund request with reason & bank account to Admin.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qs = Refund.objects.select_related(
            'payment',
            'payment__order',
            'payment__booking',
            'requested_by',
        ).order_by('-requested_at')
        if not user_has_role(request.user, 'ADMIN'):
            qs = qs.filter(requested_by=request.user)
        else:
            qs = qs.exclude(status=Refund.RefundStatus.DRAFT)
        status_param = (request.query_params.get('status') or '').strip().upper()
        if status_param and status_param in Refund.RefundStatus.values:
            qs = qs.filter(status=status_param)
        return api_success(
            data=RefundSerializer(qs, many=True).data,
            message="Lấy danh sách yêu cầu hoàn tiền thành công",
        )

    def post(self, request):
        serializer = CreateRefundRequestSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data
        with transaction.atomic():
            refund = create_or_update_refund_request(
                payment=vd['payment_obj'],
                requested_by=request.user,
                reason=vd['reason'],
                bank_name=vd['bank_name'],
                bank_account_number=vd['bank_account_number'],
                bank_account_holder=vd['bank_account_holder'],
                amount_requested=vd['amount_requested'],
                refund_policy=vd.get('refund_policy'),
                notify=True,
            )
        return api_success(
            data=RefundSerializer(refund).data,
            message="Đã gửi yêu cầu hoàn tiền tới Quản trị viên thành công!",
            status_code=status.HTTP_201_CREATED,
        )


class AdminRefundReviewView(generics.GenericAPIView):
    """
    PATCH /api/v1/payments/refunds/<id>/review/
    Admin approves, completes, or rejects a refund request and notifies the Tourist in realtime.
    """
    permission_classes = [permissions.IsAuthenticated, IsAdmin]

    def patch(self, request, pk):
        serializer = AdminReviewRefundSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data

        with transaction.atomic():
            try:
                refund = Refund.objects.select_for_update().select_related(
                    'payment',
                    'payment__order',
                    'payment__booking',
                    'requested_by',
                ).get(pk=pk)
            except Refund.DoesNotExist:
                return api_error(message="Không tìm thấy yêu cầu hoàn tiền.", status_code=404)

            new_status = vd['status']
            if refund.status == Refund.RefundStatus.DRAFT:
                return api_error(
                    message="Yêu cầu hoàn tiền đang ở trạng thái Nháp (chờ làng nghề xác nhận hủy đơn), chưa thể duyệt.",
                    status_code=400,
                )
            if refund.status in (Refund.RefundStatus.COMPLETED, Refund.RefundStatus.REJECTED):
                return api_error(message="Yêu cầu hoàn tiền này đã được xử lý hoàn tất trước đó.", status_code=400)

            if refund.status == Refund.RefundStatus.REQUESTED and new_status == Refund.RefundStatus.COMPLETED:
                return api_error(
                    message="Vui lòng chấp nhận duyệt (chuyển sang Đang chuyển khoản) để hiển thị mã QR và gửi ảnh bill xác nhận trước khi đánh dấu hoàn tất.",
                    status_code=400,
                )

            if refund.status == Refund.RefundStatus.PROCESSING and new_status == Refund.RefundStatus.PROCESSING:
                return api_error(
                    message="Yêu cầu hoàn tiền này đang ở trạng thái Đang chuyển khoản rồi.",
                    status_code=400,
                )

            if new_status == Refund.RefundStatus.REJECTED and not vd.get('admin_note', '').strip():
                return api_error(message="Vui lòng nhập lý do từ chối hoàn tiền.", status_code=400)

            transfer_proof_url = (vd.get('transfer_proof_url') or '').strip()
            effective_proof_url = transfer_proof_url or (refund.transfer_proof_url or '').strip()
            if new_status == Refund.RefundStatus.COMPLETED and not effective_proof_url:
                return api_error(
                    message="Vui lòng gửi ảnh bill chuyển khoản xác nhận trước khi đánh dấu hoàn tất.",
                    status_code=400,
                )

            prior_refunded = sum(
                (
                    (r.amount_approved if r.amount_approved is not None else r.amount_requested) or Decimal('0')
                    for r in Refund.objects.filter(
                        payment=refund.payment,
                        status=Refund.RefundStatus.COMPLETED,
                    ).exclude(pk=refund.pk)
                ),
                Decimal('0'),
            )
            amount_approved = vd.get('amount_approved')
            effective_amount = (
                amount_approved
                if amount_approved is not None
                else (refund.amount_approved if refund.amount_approved is not None else refund.amount_requested)
            )
            if new_status in (Refund.RefundStatus.PROCESSING, Refund.RefundStatus.COMPLETED):
                if effective_amount is None or effective_amount <= Decimal('0'):
                    return api_error(message="Số tiền duyệt hoàn phải lớn hơn 0.", status_code=400)
                if prior_refunded + effective_amount > refund.payment.amount:
                    return api_error(
                        message="Tổng số tiền hoàn lũy kế không thể vượt quá số tiền đã thanh toán.",
                        status_code=400,
                    )

            refund.status = new_status
            if vd.get('admin_note'):
                refund.admin_note = vd['admin_note'].strip()
            if vd.get('provider_refund_id'):
                refund.provider_refund_id = vd['provider_refund_id'].strip()
            if transfer_proof_url:
                refund.transfer_proof_url = transfer_proof_url
            if amount_approved is not None:
                refund.amount_approved = amount_approved
            elif new_status in (Refund.RefundStatus.PROCESSING, Refund.RefundStatus.COMPLETED) and refund.amount_approved is None:
                refund.amount_approved = refund.amount_requested
            if new_status in (Refund.RefundStatus.COMPLETED, Refund.RefundStatus.REJECTED):
                refund.processed_at = timezone.now()
            refund.save()

            payment = refund.payment
            if new_status == Refund.RefundStatus.COMPLETED:
                approved_val = refund.amount_approved if refund.amount_approved is not None else refund.amount_requested
                cumulative_refunded = prior_refunded + approved_val
                is_partial = cumulative_refunded < payment.amount
                payment.status = (
                    Payment.PaymentRecordStatus.PARTIALLY_REFUNDED
                    if is_partial
                    else Payment.PaymentRecordStatus.REFUNDED
                )
                payment.save(update_fields=['status', 'updated_at'])
                if payment.order_id:
                    # Do NOT overwrite order.payment_status if another SUCCESS payment still covers this order
                    # (e.g. refunding a duplicate VNPay payment on an active order)
                    has_other_success_pay = Payment.objects.filter(
                        order_id=payment.order_id,
                        status=Payment.PaymentRecordStatus.SUCCESS,
                    ).exclude(pk=payment.pk).exists()
                    if not has_other_success_pay:
                        payment.order.payment_status = (
                            Order.PaymentStatus.PARTIALLY_REFUNDED
                            if is_partial
                            else Order.PaymentStatus.REFUNDED
                        )
                        payment.order.save(update_fields=['payment_status', 'updated_at'])

            target_type = 'ORDER' if payment.order_id else 'BOOKING' if payment.booking_id else 'REFUND'
            target_id = payment.order_id or payment.booking_id or refund.refund_id
            status_labels = {
                Refund.RefundStatus.PROCESSING: 'đang được chuyển khoản hoàn tiền',
                Refund.RefundStatus.COMPLETED: 'đã hoàn tất chuyển khoản',
                Refund.RefundStatus.REJECTED: 'đã bị từ chối',
            }
            note_part = f" Ghi chú Admin: {refund.admin_note}" if refund.admin_note else ""
            notify_user(
                refund.requested_by,
                notification_type=f"REFUND_{new_status}",
                title=f"Cập nhật hoàn tiền {refund.refund_code}",
                message=(
                    f"Yêu cầu hoàn tiền {refund.refund_code} ({int(refund.amount_approved or refund.amount_requested):,}₫) "
                    f"{status_labels.get(new_status, new_status)}.{note_part}"
                ),
                target_type=target_type,
                target_id=target_id,
            )
            if new_status in (Refund.RefundStatus.COMPLETED, Refund.RefundStatus.REJECTED):
                send_refund_status_email(refund)

        return api_success(
            data=RefundSerializer(refund).data,
            message="Cập nhật trạng thái hoàn tiền thành công!",
        )


class RefundPolicyListView(generics.GenericAPIView):
    """
    GET /api/v1/payments/refund-policies/?village_id=<id>&applies_to=PRODUCT|WORKSHOP
    Return active RefundPolicy rules (each craft village has one policy set for its products
    and one policy set for its workshops).
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from .refund_services import get_product_refund_policy_summary, get_workshop_refund_policy_summary
        village_id = request.query_params.get('village_id')
        applies_to = (request.query_params.get('applies_to') or '').strip().upper()
        product_id = request.query_params.get('product_id')
        workshop_id = request.query_params.get('workshop_id')

        if village_id:
            try:
                vid = int(village_id)
            except (TypeError, ValueError):
                return api_error(message="Tham số village_id không hợp lệ.", status_code=400)
            if applies_to == 'PRODUCT':
                return api_success(data=get_product_refund_policy_summary(village_id=vid))
            if applies_to == 'WORKSHOP':
                return api_success(data=get_workshop_refund_policy_summary(vid))
            return api_success(
                data={
                    'village_id': vid,
                    'product_policy': get_product_refund_policy_summary(village_id=vid),
                    'workshop_policy': get_workshop_refund_policy_summary(vid),
                }
            )
        if product_id:
            from apps.products.models import Product
            prod = Product.objects.filter(pk=product_id).first()
            if not prod:
                return api_error(message="Không tìm thấy sản phẩm.", status_code=404)
            return api_success(data=get_product_refund_policy_summary(village_id=prod.village_id))
        if workshop_id:
            from apps.workshops.models import Workshop
            ws = Workshop.objects.filter(pk=workshop_id).first()
            if not ws:
                return api_error(message="Không tìm thấy workshop.", status_code=404)
            return api_success(data=get_workshop_refund_policy_summary(ws.village_id))

        now = timezone.now()
        qs = RefundPolicy.objects.filter(status='ACTIVE', effective_from__lte=now).select_related(
            'village'
        ).order_by('-created_at')
        data = [
            {
                'refund_policy_id': p.refund_policy_id,
                'policy_name': p.policy_name,
                'applies_to': p.applies_to,
                'village_id': p.village_id,
                'village_name': p.village.village_name if p.village_id else 'Mặc định hệ thống',
                'hours_before_start': p.hours_before_start,
                'refund_percentage': float(p.refund_percentage),
                'fixed_fee': str(p.fixed_fee),
                'description': p.description,
            }
            for p in qs
            if not p.effective_to or p.effective_to >= now
        ]
        return api_success(data=data, message="Lấy danh sách chính sách hoàn tiền thành công")
