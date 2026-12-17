"""
Unified Revenue Calculation Service (Single Source of Truth) for LocalCraft.

Ensures 100% identical financial calculations across:
  1. Admin Dashboard (KPIs & transaction series)
  2. Admin Craft Villages Management (per-village financials)
  3. Admin Transactions Management (summary KPIs across VNPay + COD)
  4. Craft Village Activity Analytics (Screen V17 KPIs & charts)
  5. Workshop Statistics Summary (Screen F05-11)

Business Rules by Transaction Type & Payment Method:
  A. Product Orders (`Order`):
     - COD:
       * PENDING / CONFIRMED / SHIPPED + UNPAID  -> 0 VND
       * CANCELLED                               -> 0 VND
       * COMPLETED (or PAID) and not CANCELLED   -> 100% total_amount
     - Online (VNPay / others):
       * UNPAID / FAILED / CANCELLED without pay -> 0 VND
       * PAID (no active/completed refund)       -> 100% gross
       * CANCELLED + Refund REQUESTED/PROCESSING -> gross counted in Gross Collected,
         pending refund deducted into `pending_refund_amount`, Net = gross - refunded - pending
       * PARTIALLY_REFUNDED + Refund COMPLETED   -> Net = max(0, gross - completed_refund)
       * REFUNDED + Refund COMPLETED             -> Net = 0 VND

  B. Workshop Bookings (`WorkshopBooking`, online VNPay):
     - PENDING / CANCELLED without payment       -> 0 VND
     - CONFIRMED / CHECKED_IN                    -> 100% gross
     - NO_SHOW (non-refundable)                  -> 100% gross
     - CANCELLED + PARTIALLY_REFUNDED (<24h 50%) -> Net = max(0, gross - completed_refund)
     - CANCELLED + REFUNDED (>=24h 100%)         -> Net = 0 VND
     - CANCELLED + Refund REQUESTED/PROCESSING   -> pending refund deducted into `pending_refund_amount`
"""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal
from typing import Iterable, Optional

from django.utils import timezone

# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.orders.models import Order
# pyrefly: ignore [missing-import]
from apps.payments.models import Payment, Refund

ZERO = Decimal('0')

PAID_PAYMENT_STATUSES = frozenset({
    Payment.PaymentRecordStatus.SUCCESS,
    Payment.PaymentRecordStatus.PARTIALLY_REFUNDED,
    Payment.PaymentRecordStatus.REFUNDED,
})

PAID_ORDER_PAYMENT_STATUSES = frozenset({
    Order.PaymentStatus.PAID,
    Order.PaymentStatus.PARTIALLY_REFUNDED,
    Order.PaymentStatus.REFUNDED,
})

REALIZED_BOOKING_STATUSES = frozenset({
    WorkshopBooking.BookingStatus.CONFIRMED,
    WorkshopBooking.BookingStatus.CHECKED_IN,
    WorkshopBooking.BookingStatus.NO_SHOW,
})

PENDING_REFUND_STATUSES = frozenset({
    Refund.RefundStatus.REQUESTED,
    Refund.RefundStatus.PROCESSING,
})


def _to_decimal(val) -> Decimal:
    if val is None:
        return ZERO
    if isinstance(val, Decimal):
        return val
    return Decimal(str(val))


def _refund_effective_amount(rf: Refund) -> Decimal:
    if rf.amount_approved is not None:
        return _to_decimal(rf.amount_approved)
    return _to_decimal(rf.amount_requested)


def evaluate_order_revenue(order: Order) -> dict:
    """
    Evaluate exact revenue figures for a single Order (requires `payments__refunds` prefetched
    for optimal performance).
    """
    method_raw = (order.payment_method or 'VNPAY').strip().upper()
    is_cod = method_raw == 'COD'
    order_payments = list(order.payments.all())

    has_paid_payment = any(p.status in PAID_PAYMENT_STATUSES for p in order_payments)

    if is_cod:
        was_paid = (
            order.status != Order.OrderStatus.CANCELLED
            and (
                order.status == Order.OrderStatus.COMPLETED
                or order.payment_status == Order.PaymentStatus.PAID
            )
        )
    else:
        was_paid = (
            has_paid_payment
            or order.payment_status in PAID_ORDER_PAYMENT_STATUSES
            or order.status == Order.OrderStatus.COMPLETED
        )

    if not was_paid:
        return {
            'is_paid': False,
            'is_cod': is_cod,
            'gross': ZERO,
            'subtotal': ZERO,
            'shipping_fee': ZERO,
            'refunded': ZERO,
            'pending_refund': ZERO,
            'net': ZERO,
        }

    gross = _to_decimal(order.total_amount)
    subtotal = _to_decimal(order.subtotal)
    shipping_fee = _to_decimal(order.shipping_fee)

    completed_refund = ZERO
    pending_refund = ZERO
    has_rejected_refund = False
    has_full_refund_payment = False
    has_active_success_payment = any(p.status == Payment.PaymentRecordStatus.SUCCESS for p in order_payments)

    for p in order_payments:
        # If another SUCCESS payment still covers this order, ignore refunded duplicate payments
        if has_active_success_payment and p.status == Payment.PaymentRecordStatus.REFUNDED:
            continue
        if p.status == Payment.PaymentRecordStatus.REFUNDED:
            has_full_refund_payment = True
        for rf in p.refunds.all():
            if rf.status == Refund.RefundStatus.COMPLETED:
                completed_refund += _refund_effective_amount(rf)
            elif rf.status in PENDING_REFUND_STATUSES:
                pending_refund += _refund_effective_amount(rf)
            elif rf.status == Refund.RefundStatus.REJECTED:
                has_rejected_refund = True

    # Fallback when order/payment is marked REFUNDED without a COMPLETED Refund row
    if (order.payment_status == Order.PaymentStatus.REFUNDED or has_full_refund_payment) and completed_refund <= ZERO:
        completed_refund = gross

    # Cancelled paid order without any Refund row yet -> treat full amount as pending refund (net = 0)
    # (Skip if Admin explicitly REJECTED the refund)
    if (
        order.status == Order.OrderStatus.CANCELLED
        and completed_refund <= ZERO
        and pending_refund <= ZERO
        and not has_rejected_refund
    ):
        pending_refund = gross

    capped_refunded = min(gross, completed_refund)
    remaining_after_refund = max(ZERO, gross - capped_refunded)
    capped_pending = min(remaining_after_refund, pending_refund)
    net = max(ZERO, gross - capped_refunded - capped_pending)

    return {
        'is_paid': True,
        'is_cod': is_cod,
        'gross': gross,
        'subtotal': subtotal,
        'shipping_fee': shipping_fee,
        'refunded': capped_refunded,
        'pending_refund': capped_pending,
        'net': net,
    }


def evaluate_booking_revenue(booking: WorkshopBooking) -> dict:
    """
    Evaluate exact revenue figures for a single WorkshopBooking (requires `payments__refunds`
    prefetched for optimal performance).
    """
    b_payments = list(booking.payments.all())
    paid_payments = [p for p in b_payments if p.status in PAID_PAYMENT_STATUSES]
    has_paid_payment = len(paid_payments) > 0

    if b_payments:
        # When Payment records exist, they are the authoritative record of whether money was collected
        was_paid = has_paid_payment
    else:
        # Legacy/seeded fallback when no Payment record was created
        was_paid = booking.status in REALIZED_BOOKING_STATUSES

    if not was_paid:
        return {
            'is_paid': False,
            'gross': ZERO,
            'refunded': ZERO,
            'pending_refund': ZERO,
            'net': ZERO,
        }

    gross = _to_decimal(booking.total_amount)
    if gross <= ZERO and paid_payments:
        gross = sum((_to_decimal(p.amount) for p in paid_payments), ZERO)

    completed_refund = ZERO
    pending_refund = ZERO
    has_rejected_refund = False
    has_full_refund_payment = False
    has_active_success_payment = any(p.status == Payment.PaymentRecordStatus.SUCCESS for p in b_payments)

    for p in b_payments:
        if has_active_success_payment and p.status == Payment.PaymentRecordStatus.REFUNDED:
            continue
        if p.status == Payment.PaymentRecordStatus.REFUNDED:
            has_full_refund_payment = True
        for rf in p.refunds.all():
            if rf.status == Refund.RefundStatus.COMPLETED:
                completed_refund += _refund_effective_amount(rf)
            elif rf.status in PENDING_REFUND_STATUSES:
                pending_refund += _refund_effective_amount(rf)
            elif rf.status == Refund.RefundStatus.REJECTED:
                has_rejected_refund = True

    if has_full_refund_payment and completed_refund <= ZERO:
        completed_refund = gross

    # Cancelled paid booking without any Refund row yet -> treat as pending refund (net = 0)
    if (
        booking.status == WorkshopBooking.BookingStatus.CANCELLED
        and completed_refund <= ZERO
        and pending_refund <= ZERO
        and not has_rejected_refund
    ):
        pending_refund = gross

    capped_refunded = min(gross, completed_refund)
    remaining_after_refund = max(ZERO, gross - capped_refunded)
    capped_pending = min(remaining_after_refund, pending_refund)
    net = max(ZERO, gross - capped_refunded - capped_pending)

    return {
        'is_paid': True,
        'gross': gross,
        'refunded': capped_refunded,
        'pending_refund': capped_pending,
        'net': net,
    }


def compute_revenue_summary(
    *,
    village=None,
    workshop_ids: Optional[Iterable[int]] = None,
    start_dt: Optional[datetime] = None,
    end_dt: Optional[datetime] = None,
    end_exclusive: bool = False,
    include_orders: bool = True,
    include_bookings: bool = True,
    prefetched_orders: Optional[list[Order]] = None,
    prefetched_bookings: Optional[list[WorkshopBooking]] = None,
) -> dict:
    """
    Compute unified financial KPIs across Orders and WorkshopBookings.
    All 5 Admin and Village endpoints delegate here so every figure matches to the exact VND.
    """
    gross_order = ZERO
    order_subtotal = ZERO
    order_shipping_fee = ZERO
    refunded_order = ZERO
    pending_refund_order = ZERO
    net_order = ZERO
    cod_gross = ZERO
    cod_net = ZERO
    vnpay_order_gross = ZERO
    vnpay_order_net = ZERO
    paid_order_count = 0

    if include_orders:
        if prefetched_orders is not None:
            orders = prefetched_orders
        else:
            o_qs = Order.objects.prefetch_related('payments__refunds')
            if village is not None:
                o_qs = o_qs.filter(village=village)
            if start_dt is not None:
                o_qs = o_qs.filter(created_at__gte=start_dt)
            if end_dt is not None:
                o_qs = o_qs.filter(created_at__lt=end_dt) if end_exclusive else o_qs.filter(created_at__lte=end_dt)
            orders = list(o_qs)

        for o in orders:
            ev = evaluate_order_revenue(o)
            if not ev['is_paid']:
                continue
            paid_order_count += 1
            gross_order += ev['gross']
            order_subtotal += ev['subtotal']
            order_shipping_fee += ev['shipping_fee']
            refunded_order += ev['refunded']
            pending_refund_order += ev['pending_refund']
            net_order += ev['net']
            if ev['is_cod']:
                cod_gross += ev['gross']
                cod_net += ev['net']
            else:
                vnpay_order_gross += ev['gross']
                vnpay_order_net += ev['net']

    gross_workshop = ZERO
    refunded_workshop = ZERO
    pending_refund_workshop = ZERO
    net_workshop = ZERO
    paid_booking_count = 0

    if include_bookings:
        if prefetched_bookings is not None:
            bookings = prefetched_bookings
        else:
            b_qs = WorkshopBooking.objects.prefetch_related('payments__refunds')
            if village is not None:
                b_qs = b_qs.filter(session__workshop__village=village)
            if workshop_ids is not None:
                b_qs = b_qs.filter(session__workshop_id__in=list(workshop_ids))
            if start_dt is not None:
                b_qs = b_qs.filter(created_at__gte=start_dt)
            if end_dt is not None:
                b_qs = b_qs.filter(created_at__lt=end_dt) if end_exclusive else b_qs.filter(created_at__lte=end_dt)
            bookings = list(b_qs)

        for b in bookings:
            ev = evaluate_booking_revenue(b)
            if not ev['is_paid']:
                continue
            paid_booking_count += 1
            gross_workshop += ev['gross']
            refunded_workshop += ev['refunded']
            pending_refund_workshop += ev['pending_refund']
            net_workshop += ev['net']

    total_gross = gross_order + gross_workshop
    total_refunded = refunded_order + refunded_workshop
    total_pending_refund = pending_refund_order + pending_refund_workshop
    total_net = net_order + net_workshop

    return {
        'gross_order_revenue': gross_order,
        'order_subtotal': order_subtotal,
        'order_shipping_fee': order_shipping_fee,
        'refunded_order_amount': refunded_order,
        'pending_refund_order_amount': pending_refund_order,
        'net_order_revenue': net_order,
        'cod_gross_revenue': cod_gross,
        'cod_net_revenue': cod_net,
        'vnpay_order_gross_revenue': vnpay_order_gross,
        'vnpay_order_net_revenue': vnpay_order_net,
        'paid_order_count': paid_order_count,
        'gross_workshop_revenue': gross_workshop,
        'refunded_workshop_amount': refunded_workshop,
        'pending_refund_workshop_amount': pending_refund_workshop,
        'net_workshop_revenue': net_workshop,
        'paid_booking_count': paid_booking_count,
        'gross_total_revenue': total_gross,
        'total_refunded_amount': total_refunded,
        'pending_refund_amount': total_pending_refund,
        'net_total_revenue': total_net,
        'vnpay_total_net_revenue': vnpay_order_net + net_workshop,
    }


def compute_admin_transaction_series(range_key: str, now: Optional[datetime] = None) -> list[dict]:
    """
    Build unified Order + WorkshopBooking volume & net revenue series for Admin Dashboard
    (7d, 30d, or 12m). Uses Python-level localtime bucketing to avoid MySQL CONVERT_TZ NULL bugs.
    """
    now = now or timezone.now()
    local_now = timezone.localtime(now)
    series: list[dict] = []

    def _fetch_records(start_dt: datetime):
        orders = list(
            Order.objects.filter(created_at__gte=start_dt)
            .prefetch_related('payments__refunds')
        )
        bookings = list(
            WorkshopBooking.objects.filter(created_at__gte=start_dt)
            .prefetch_related('payments__refunds')
        )
        order_entries = [
            (timezone.localtime(o.created_at), evaluate_order_revenue(o)['net'])
            for o in orders
            if o.created_at
        ]
        booking_entries = [
            (timezone.localtime(b.created_at), evaluate_booking_revenue(b)['net'])
            for b in bookings
            if b.created_at
        ]
        return order_entries, booking_entries

    if range_key == '7d':
        start_day = local_now.date() - timedelta(days=6)
        start_dt = local_now.replace(
            year=start_day.year, month=start_day.month, day=start_day.day,
            hour=0, minute=0, second=0, microsecond=0,
        )
        order_entries, booking_entries = _fetch_records(start_dt)
        for i in range(7):
            day = start_day + timedelta(days=i)
            o_bucket = [net for dt, net in order_entries if dt.date() == day]
            b_bucket = [net for dt, net in booking_entries if dt.date() == day]
            rev = sum(o_bucket, ZERO) + sum(b_bucket, ZERO)
            series.append({
                'label': day.strftime('%d/%m'),
                'orders': len(o_bucket),
                'bookings': len(b_bucket),
                'total': len(o_bucket) + len(b_bucket),
                'revenue': float(rev),
            })
        return series

    if range_key == '12m':
        months: list[tuple[int, int]] = []
        y, m = local_now.year, local_now.month
        for _ in range(12):
            months.append((y, m))
            m -= 1
            if m == 0:
                m = 12
                y -= 1
        months.reverse()
        first_y, first_m = months[0]
        start_dt = local_now.replace(
            year=first_y, month=first_m, day=1,
            hour=0, minute=0, second=0, microsecond=0,
        )
        order_entries, booking_entries = _fetch_records(start_dt)
        for yr, mo in months:
            o_bucket = [net for dt, net in order_entries if dt.year == yr and dt.month == mo]
            b_bucket = [net for dt, net in booking_entries if dt.year == yr and dt.month == mo]
            rev = sum(o_bucket, ZERO) + sum(b_bucket, ZERO)
            series.append({
                'label': f'T{mo:02d}/{str(yr)[2:]}',
                'orders': len(o_bucket),
                'bookings': len(b_bucket),
                'total': len(o_bucket) + len(b_bucket),
                'revenue': float(rev),
            })
        return series

    # Default: 30d grouped into 7 chronological checkpoints (~4-5 day buckets)
    start_day = local_now.date() - timedelta(days=29)
    start_dt = local_now.replace(
        year=start_day.year, month=start_day.month, day=start_day.day,
        hour=0, minute=0, second=0, microsecond=0,
    )
    order_entries, booking_entries = _fetch_records(start_dt)
    bucket_edges = [0, 4, 8, 12, 16, 20, 25, 30]
    for idx in range(7):
        b_start = start_day + timedelta(days=bucket_edges[idx])
        b_end = start_day + timedelta(days=bucket_edges[idx + 1] - 1)
        o_bucket = [net for dt, net in order_entries if b_start <= dt.date() <= b_end]
        b_bucket = [net for dt, net in booking_entries if b_start <= dt.date() <= b_end]
        rev = sum(o_bucket, ZERO) + sum(b_bucket, ZERO)
        series.append({
            'label': b_end.strftime('%d/%m'),
            'orders': len(o_bucket),
            'bookings': len(b_bucket),
            'total': len(o_bucket) + len(b_bucket),
            'revenue': float(rev),
        })
    return series


def compute_village_settleable_revenue(village, now: Optional[datetime] = None) -> dict:
    """
    Compute exact settleable (withdrawable) revenue for a CraftVillage.

    STRICT ELIGIBILITY RULE (includes BOTH completed VNPay & completed COD):
      - Product Orders (VNPay / online):
        * status == COMPLETED (and no pending refund), OR
        * status == CANCELLED with finalized partial refund (refunded > 0, pending_refund == 0, net > 0),
          so retained cancellation/restocking fee is never stuck forever.
      - Product Orders (COD):
        * status == COMPLETED (village already collected cash, platform deducts 10% fee from VNPay payout).
      - Workshop Bookings:
        * Auto-syncs ended WorkshopSessions first so past sessions become COMPLETED and un-checked-in
          bookings become NO_SHOW.
        * ONLY paid bookings whose WorkshopSession has COMPLETED (session.status == COMPLETED or
          session.end_at <= now) AND booking.status in (CHECKED_IN, NO_SHOW) or finalized partial refund.
      - Orders in PENDING/CONFIRMED/SHIPPED/CANCEL_REQUESTED and upcoming Workshop bookings are NOT eligible.
    """
    # pyrefly: ignore [missing-import]
    from apps.workshops.models import WorkshopSession
    # pyrefly: ignore [missing-import]
    from apps.workshops.services import sync_workshop_session_statuses

    try:
        sync_workshop_session_statuses()
    except Exception:
        pass

    now = now or timezone.now()

    orders = list(
        Order.objects.filter(village=village)
        .prefetch_related('payments__refunds')
    )
    completed_order_vnpay = ZERO
    pending_completion_order_vnpay = ZERO
    completed_order_cod = ZERO
    completed_orders_count = 0
    completed_cod_orders_count = 0

    for o in orders:
        ev = evaluate_order_revenue(o)
        if not ev['is_paid'] or ev['net'] <= ZERO:
            continue
        if ev['is_cod']:
            if o.status == Order.OrderStatus.COMPLETED:
                completed_order_cod += ev['net']
                completed_cod_orders_count += 1
            continue

        is_finalized_partial_refund = (
            o.status == Order.OrderStatus.CANCELLED
            and ev['refunded'] > ZERO
            and ev['pending_refund'] <= ZERO
        )
        if o.status == Order.OrderStatus.COMPLETED or is_finalized_partial_refund:
            completed_order_vnpay += ev['net']
            completed_orders_count += 1
        else:
            pending_completion_order_vnpay += ev['net']

    bookings = list(
        WorkshopBooking.objects.filter(session__workshop__village=village)
        .select_related('session')
        .prefetch_related('payments__refunds')
    )
    completed_workshop_vnpay = ZERO
    pending_completion_workshop_vnpay = ZERO
    completed_bookings_count = 0

    for b in bookings:
        ev = evaluate_booking_revenue(b)
        if not ev['is_paid'] or ev['net'] <= ZERO:
            continue
        sess = b.session
        session_done = bool(
            sess
            and (
                sess.status == WorkshopSession.SessionStatus.COMPLETED
                or (sess.end_at is not None and sess.end_at <= now)
            )
        )
        booking_realized = b.status in (
            WorkshopBooking.BookingStatus.CHECKED_IN,
            WorkshopBooking.BookingStatus.NO_SHOW,
        ) or (
            b.status == WorkshopBooking.BookingStatus.CANCELLED
            and ev['refunded'] > ZERO
            and ev['pending_refund'] <= ZERO
        )
        if session_done and booking_realized:
            completed_workshop_vnpay += ev['net']
            completed_bookings_count += 1
        else:
            pending_completion_workshop_vnpay += ev['net']

    eligible_vnpay_total = completed_order_vnpay + completed_workshop_vnpay
    eligible_total = eligible_vnpay_total + completed_order_cod
    pending_completion_total = pending_completion_order_vnpay + pending_completion_workshop_vnpay

    return {
        'completed_order_vnpay_revenue': completed_order_vnpay,
        'completed_orders_count': completed_orders_count,
        'completed_order_cod_revenue': completed_order_cod,
        'completed_cod_orders_count': completed_cod_orders_count,
        'completed_workshop_revenue': completed_workshop_vnpay,
        'completed_bookings_count': completed_bookings_count,
        'eligible_vnpay_revenue': eligible_vnpay_total,
        'eligible_total_revenue': eligible_total,
        'pending_completion_order_revenue': pending_completion_order_vnpay,
        'pending_completion_workshop_revenue': pending_completion_workshop_vnpay,
        'pending_completion_revenue': pending_completion_total,
        'cod_revenue': completed_order_cod,
    }

