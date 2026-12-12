"""
Admin Transactions Lookup & Refund Approval API Views.
Strictly restricted to authenticated users with the ADMIN role.
Focuses strictly on payment transactions and refund approvals (no order item detail clutter).
"""

from decimal import Decimal

from django.db.models import Q
from django.utils.dateparse import parse_date
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

# pyrefly: ignore [missing-import]
from apps.common.permissions import IsAdmin
# pyrefly: ignore [missing-import]
from apps.common.responses import api_success
# pyrefly: ignore [missing-import]
from apps.payments.models import Payment, Refund


def _serialize_payment(p: Payment) -> dict:
    is_order = p.order_id is not None
    order = p.order if is_order else None
    booking = p.booking if not is_order else None

    if order:
        ref_code = order.order_code or f'ORD-{order.order_id}'
        village_name = order.village.village_name if order.village else ''
        customer_name = order.recipient_name or (order.user.full_name if order.user else '')
        customer_email = order.user.email if order.user else ''
    elif booking:
        ref_code = booking.booking_code or f'BK-{booking.booking_id}'
        ws = booking.session.workshop if booking.session else None
        village_name = ws.village.village_name if ws and ws.village else ''
        customer_name = booking.contact_name or (booking.user.full_name if booking.user else '')
        customer_email = booking.contact_email or (booking.user.email if booking.user else '')
    else:
        ref_code = '—'
        village_name = ''
        customer_name = ''
        customer_email = ''

    refunds = [r for r in p.refunds.all() if r.status != Refund.RefundStatus.DRAFT]
    refunded_amt = sum(
        Decimal(str(r.amount_approved if r.amount_approved is not None else r.amount_requested or 0))
        for r in refunds
        if r.status == Refund.RefundStatus.COMPLETED
    )
    latest_refund = (
        sorted(refunds, key=lambda r: r.created_at, reverse=True)[0]
        if refunds
        else None
    )

    return {
        'payment_id': p.payment_id,
        'payment_code': p.payment_code,
        'provider_transaction_id': p.provider_transaction_id or '',
        'checkout_group': p.checkout_group or '',
        'payment_method': (p.payment_method or '').upper(),
        'amount': float(p.amount or 0),
        'currency': p.currency or 'VND',
        'status': p.status,
        'paid_at': p.paid_at.isoformat() if p.paid_at else None,
        'created_at': p.created_at.isoformat() if p.created_at else None,
        'transaction_type': 'ORDER' if is_order else 'WORKSHOP',
        'reference_code': ref_code,
        'village_name': village_name,
        'customer_name': customer_name or 'Khách hàng',
        'customer_email': customer_email,
        'refund_count': len(refunds),
        'refunded_amount': float(refunded_amt),
        'latest_refund_status': latest_refund.status if latest_refund else None,
        'latest_refund_code': latest_refund.refund_code if latest_refund else None,
    }


def _serialize_refund(r: Refund) -> dict:
    p = r.payment
    is_order = bool(p and p.order_id is not None)
    order = p.order if p and is_order else None
    booking = p.booking if p and not is_order else None

    if order:
        ref_code = order.order_code or f'ORD-{order.order_id}'
        village_name = order.village.village_name if order.village else ''
    elif booking:
        ref_code = booking.booking_code or f'BK-{booking.booking_id}'
        ws = booking.session.workshop if booking.session else None
        village_name = ws.village.village_name if ws and ws.village else ''
    else:
        ref_code = '—'
        village_name = ''

    return {
        'refund_id': r.refund_id,
        'refund_code': r.refund_code,
        'status': r.status,
        'amount_requested': float(r.amount_requested or 0),
        'amount_approved': float(r.amount_approved) if r.amount_approved is not None else None,
        'reason': r.reason or '',
        'bank_name': r.bank_name or '',
        'bank_account_number': r.bank_account_number or '',
        'bank_account_holder': r.bank_account_holder or '',
        'transfer_proof_url': r.transfer_proof_url or '',
        'admin_note': r.admin_note or '',
        'requested_at': r.requested_at.isoformat() if r.requested_at else None,
        'processed_at': r.processed_at.isoformat() if r.processed_at else None,
        'created_at': r.created_at.isoformat() if r.created_at else None,
        'payment_id': p.payment_id if p else None,
        'payment_code': p.payment_code if p else '',
        'payment_method': (p.payment_method or '').upper() if p else '',
        'payment_amount': float(p.amount or 0) if p else 0.0,
        'provider_transaction_id': (p.provider_transaction_id or '') if p else '',
        'transaction_type': 'ORDER' if is_order else 'WORKSHOP',
        'reference_code': ref_code,
        'village_name': village_name,
        'customer_name': r.requested_by.full_name if r.requested_by else 'Khách hàng',
        'customer_email': r.requested_by.email if r.requested_by else '',
        'policy_name': r.refund_policy.policy_name if r.refund_policy else 'Chính sách mặc định',
        'policy_percentage': float(r.refund_policy.refund_percentage) if r.refund_policy else None,
    }


class AdminTransactionListView(APIView):
    """
    GET /api/v1/admin/transactions/
    Returns financial KPI summary, filterable payment transactions, and refund requests.
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        all_payments = list(
            Payment.objects.select_related(
                'order',
                'order__user',
                'order__village',
                'booking',
                'booking__user',
                'booking__session__workshop__village',
            )
            .prefetch_related('refunds')
            .order_by('-created_at')
        )
        all_refunds = list(
            Refund.objects.exclude(status=Refund.RefundStatus.DRAFT)
            .select_related(
                'payment',
                'payment__order',
                'payment__order__village',
                'payment__booking',
                'payment__booking__session__workshop__village',
                'requested_by',
                'refund_policy',
            )
            .order_by('-created_at')
        )

        # Global KPI summary
        gross_revenue = Decimal('0')
        success_cnt = 0
        pending_cnt = 0
        failed_cnt = 0
        refunded_cnt = 0
        for p in all_payments:
            if p.status == Payment.PaymentRecordStatus.SUCCESS:
                success_cnt += 1
                gross_revenue += Decimal(str(p.amount or 0))
            elif p.status in (
                Payment.PaymentRecordStatus.REFUNDED,
                Payment.PaymentRecordStatus.PARTIALLY_REFUNDED,
            ):
                refunded_cnt += 1
                gross_revenue += Decimal(str(p.amount or 0))
            elif p.status == Payment.PaymentRecordStatus.PENDING:
                pending_cnt += 1
            else:
                failed_cnt += 1

        total_refunded_amount = Decimal('0')
        pending_refund_amount = Decimal('0')
        ref_requested = 0
        ref_processing = 0
        ref_completed = 0
        ref_rejected = 0
        for r in all_refunds:
            if r.status == Refund.RefundStatus.REQUESTED:
                ref_requested += 1
                pending_refund_amount += Decimal(str(r.amount_requested or 0))
            elif r.status == Refund.RefundStatus.PROCESSING:
                ref_processing += 1
                pending_refund_amount += Decimal(
                    str(r.amount_approved if r.amount_approved is not None else r.amount_requested or 0)
                )
            elif r.status == Refund.RefundStatus.COMPLETED:
                ref_completed += 1
                total_refunded_amount += Decimal(
                    str(r.amount_approved if r.amount_approved is not None else r.amount_requested or 0)
                )
            elif r.status == Refund.RefundStatus.REJECTED:
                ref_rejected += 1

        summary = {
            'total_payments': len(all_payments),
            'success_payments': success_cnt,
            'pending_payments': pending_cnt,
            'failed_payments': failed_cnt,
            'refunded_payments': refunded_cnt,
            'gross_revenue': float(gross_revenue),
            'total_refunded_amount': float(total_refunded_amount),
            'net_revenue': float(max(Decimal('0'), gross_revenue - total_refunded_amount)),
            'refunds_total': len(all_refunds),
            'refunds_requested': ref_requested,
            'refunds_processing': ref_processing,
            'refunds_completed': ref_completed,
            'refunds_rejected': ref_rejected,
            'pending_refund_amount': float(pending_refund_amount),
        }

        # Filter parameters
        search = (request.query_params.get('search') or '').strip().lower()
        payment_status = (request.query_params.get('payment_status') or 'ALL').strip().upper()
        payment_method = (request.query_params.get('payment_method') or 'ALL').strip().upper()
        tx_type = (request.query_params.get('transaction_type') or 'ALL').strip().upper()
        refund_status = (request.query_params.get('refund_status') or 'ALL').strip().upper()
        from_date = parse_date((request.query_params.get('from_date') or '').strip())
        to_date = parse_date((request.query_params.get('to_date') or '').strip())

        # Serialize & filter payments
        payments_data = []
        for p in all_payments:
            if payment_status != 'ALL' and p.status != payment_status:
                continue
            if payment_method != 'ALL' and (p.payment_method or '').upper() != payment_method:
                continue
            if tx_type == 'ORDER' and p.order_id is None:
                continue
            if tx_type == 'WORKSHOP' and p.booking_id is None:
                continue
            if from_date and p.created_at and p.created_at.date() < from_date:
                continue
            if to_date and p.created_at and p.created_at.date() > to_date:
                continue
            item = _serialize_payment(p)
            if search:
                haystack = ' '.join(
                    [
                        item['payment_code'],
                        item['provider_transaction_id'],
                        item['reference_code'],
                        item['customer_name'],
                        item['customer_email'],
                        item['village_name'],
                    ]
                ).lower()
                if search not in haystack:
                    continue
            payments_data.append(item)

        # Serialize & filter refunds
        refunds_data = []
        for r in all_refunds:
            if refund_status == 'ACTIONABLE':
                if r.status not in (Refund.RefundStatus.REQUESTED, Refund.RefundStatus.PROCESSING):
                    continue
            elif refund_status != 'ALL' and r.status != refund_status:
                continue
            if tx_type == 'ORDER' and (not r.payment or r.payment.order_id is None):
                continue
            if tx_type == 'WORKSHOP' and (not r.payment or r.payment.booking_id is None):
                continue
            if from_date and r.created_at and r.created_at.date() < from_date:
                continue
            if to_date and r.created_at and r.created_at.date() > to_date:
                continue
            item = _serialize_refund(r)
            if search:
                haystack = ' '.join(
                    [
                        item['refund_code'],
                        item['payment_code'],
                        item['reference_code'],
                        item['customer_name'],
                        item['customer_email'],
                        item['village_name'],
                        item['bank_name'],
                        item['bank_account_number'],
                        item['bank_account_holder'],
                    ]
                ).lower()
                if search not in haystack:
                    continue
            refunds_data.append(item)

        return api_success(
            data={
                'summary': summary,
                'payments': payments_data,
                'refunds': refunds_data,
            },
            message='Lấy danh sách giao dịch và yêu cầu hoàn tiền thành công.',
        )
