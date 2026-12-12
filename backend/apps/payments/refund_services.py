import uuid
from decimal import Decimal
from typing import Dict, List, Optional, Tuple

from django.db.models import Q
from django.utils import timezone

from apps.notifications.services import notify_admins, notify_user
from .models import Payment, Refund, RefundPolicy


def _active_policies_qs(now=None):
    now = now or timezone.now()
    return RefundPolicy.objects.filter(
        status='ACTIVE',
        effective_from__lte=now,
    ).filter(Q(effective_to__isnull=True) | Q(effective_to__gte=now))


def _resolve_village_policies(village_id, applies_to: str, now=None) -> List[RefundPolicy]:
    """
    Resolve RefundPolicy rows for a craft village's domain (WORKSHOP or PRODUCT):
      1. Policies configured for this specific `village` (applies_to = target, else ALL)
      2. Global system default policies (`village__isnull=True`, applies_to = target, else ALL)
    """
    now = now or timezone.now()
    base = _active_policies_qs(now)

    if village_id:
        village_specific = list(
            base.filter(village_id=village_id, applies_to=applies_to)
            .order_by('-hours_before_start', '-refund_percentage')
        )
        if village_specific:
            return village_specific
        village_all = list(
            base.filter(village_id=village_id, applies_to=RefundPolicy.AppliesTo.ALL)
            .order_by('-hours_before_start', '-refund_percentage')
        )
        if village_all:
            return village_all

    global_specific = list(
        base.filter(village__isnull=True, applies_to=applies_to)
        .order_by('-hours_before_start', '-refund_percentage')
    )
    if global_specific:
        return global_specific

    return list(
        base.filter(village__isnull=True, applies_to=RefundPolicy.AppliesTo.ALL)
        .order_by('-hours_before_start', '-refund_percentage')
    )


def _format_policy_tier(pol: RefundPolicy, is_workshop: bool) -> str:
    pct = int(pol.refund_percentage) if pol.refund_percentage == int(pol.refund_percentage) else float(pol.refund_percentage)
    fee_part = f" (phí xử lý {int(pol.fixed_fee):,}₫)" if pol.fixed_fee and Decimal(pol.fixed_fee) > 0 else ""
    if is_workshop:
        if pol.hours_before_start and pol.hours_before_start > 0:
            return f"Hủy trước {pol.hours_before_start} giờ: hoàn {pct}%{fee_part}"
        return f"Hủy sát giờ: hoàn {pct}%{fee_part}"
    if pol.description:
        return pol.description.strip()
    return f"Hoàn {pct}% giá trị đơn hàng khi hủy hợp lệ{fee_part}"


def get_workshop_refund_policy_summary(workshop_or_village_id) -> Dict:
    """Return structured RefundPolicy rules & Vietnamese summary for a village's workshops."""
    village_id = (
        getattr(workshop_or_village_id, 'village_id', None)
        if not isinstance(workshop_or_village_id, int)
        else workshop_or_village_id
    )
    policies = _resolve_village_policies(village_id, RefundPolicy.AppliesTo.WORKSHOP)
    if policies:
        tiers = [
            {
                'policy_id': p.refund_policy_id,
                'policy_name': p.policy_name,
                'hours_before_start': p.hours_before_start,
                'refund_percentage': float(p.refund_percentage),
                'fixed_fee': str(p.fixed_fee),
                'description': p.description or _format_policy_tier(p, is_workshop=True),
            }
            for p in policies
        ]
        summary = ' · '.join(_format_policy_tier(p, is_workshop=True) for p in policies)
        return {'source': 'VILLAGE_POLICY' if policies[0].village_id else 'SYSTEM_POLICY', 'summary': summary, 'tiers': tiers}

    return {
        'source': 'DEFAULT',
        'summary': 'Hủy trước 24 giờ so với giờ học: hoàn 100% · Hủy trong vòng dưới 24 giờ trước giờ học: hoàn 50%.',
        'tiers': [
            {
                'policy_id': None,
                'policy_name': 'Chính sách mặc định LocalCraft (>= 24h)',
                'hours_before_start': 24,
                'refund_percentage': 100.0,
                'fixed_fee': '0.00',
                'description': 'Hủy trước 24 giờ: hoàn 100%',
            },
            {
                'policy_id': None,
                'policy_name': 'Chính sách mặc định LocalCraft (< 24h)',
                'hours_before_start': 0,
                'refund_percentage': 50.0,
                'fixed_fee': '0.00',
                'description': 'Hủy trong vòng dưới 24 giờ: hoàn 50%',
            },
        ],
    }


def get_product_refund_policy_summary(product=None, village_id=None) -> Dict:
    """Return structured RefundPolicy rules & Vietnamese summary for a village's product orders."""
    vid = village_id or (getattr(product, 'village_id', None) if product is not None else None)
    policies = _resolve_village_policies(vid, RefundPolicy.AppliesTo.PRODUCT)
    if policies:
        p = policies[0]
        summary = p.description.strip() if p.description else _format_policy_tier(p, is_workshop=False)
        return {
            'source': 'VILLAGE_POLICY' if p.village_id else 'SYSTEM_POLICY',
            'summary': summary,
            'policy_id': p.refund_policy_id,
            'policy_name': p.policy_name,
            'refund_percentage': float(p.refund_percentage),
            'fixed_fee': str(p.fixed_fee),
        }

    return {
        'source': 'DEFAULT',
        'summary': 'Hoàn 100% giá trị đơn hàng khi hủy đơn đã thanh toán trước khi xưởng đóng gói.',
        'policy_id': None,
        'policy_name': 'Chính sách mặc định LocalCraft',
        'refund_percentage': 100.0,
        'fixed_fee': '0.00',
    }


def calculate_workshop_refund_amount(booking, paid_amount: Decimal) -> Tuple[Decimal, Optional[RefundPolicy], Decimal]:
    """
    Calculate refundable amount for a paid workshop booking using the owning CraftVillage's
    WORKSHOP RefundPolicy (falling back to global WORKSHOP policy, then standard 24h 100%/50%).
    Returns (refund_amount, matched_policy, refund_percentage).
    """
    now = timezone.now()
    hours_before = (booking.session.start_at - now).total_seconds() / 3600.0
    workshop = getattr(booking.session, 'workshop', None)
    village_id = getattr(workshop, 'village_id', None) if workshop else None

    policies = _resolve_village_policies(village_id, RefundPolicy.AppliesTo.WORKSHOP, now=now)
    matched_policy = None
    for pol in policies:
        threshold = pol.hours_before_start if pol.hours_before_start is not None else 0
        if hours_before >= threshold:
            matched_policy = pol
            break

    if matched_policy:
        pct = Decimal(matched_policy.refund_percentage)
        gross = (Decimal(paid_amount) * pct / Decimal('100')).quantize(Decimal('0.01'))
        net = max(Decimal('0.00'), gross - Decimal(matched_policy.fixed_fee or 0))
        return net, matched_policy, pct

    if policies:
        return Decimal('0.00'), policies[-1], Decimal('0.00')

    pct = Decimal('100.00') if hours_before >= 24.0 else Decimal('50.00')
    net = (Decimal(paid_amount) * pct / Decimal('100')).quantize(Decimal('0.01'))
    return net, None, pct


def calculate_order_refund_amount(
    order, paid_amount: Decimal
) -> Tuple[Decimal, Optional[RefundPolicy], Decimal, str]:
    """
    Calculate refundable amount for a paid product order using the owning CraftVillage's
    PRODUCT RefundPolicy (falling back to global PRODUCT policy, then 100% default).
    - Shipping fee is refunded 100% when order has not been shipped yet.
    Returns (refund_amount, matched_policy, refund_percentage, policy_summary).
    """
    now = timezone.now()
    paid_dec = Decimal(paid_amount)
    policies = _resolve_village_policies(order.village_id, RefundPolicy.AppliesTo.PRODUCT, now=now)

    if not policies:
        return (
            paid_dec,
            None,
            Decimal('100.00'),
            'Hoàn 100% giá trị đơn hàng theo chính sách mặc định LocalCraft.',
        )

    pol = policies[0]
    pct = Decimal(pol.refund_percentage)
    subtotal_amt = Decimal(order.subtotal or paid_dec)
    gross_items = (subtotal_amt * pct / Decimal('100')).quantize(Decimal('0.01'))
    items_net = max(Decimal('0.00'), gross_items - Decimal(pol.fixed_fee or 0))

    unshipped = order.status in ('PENDING', 'CONFIRMED') or not order.shipped_at
    shipping_refund = Decimal(order.shipping_fee or 0) if unshipped else Decimal('0.00')

    total_refund = min(paid_dec, (items_net + shipping_refund).quantize(Decimal('0.01')))
    summary = pol.description.strip() if pol.description else _format_policy_tier(pol, is_workshop=False)
    return total_refund, pol, pct, summary


def create_or_update_refund_request(
    payment: Payment,
    requested_by,
    reason: str,
    bank_name: str = '',
    bank_account_number: str = '',
    bank_account_holder: str = '',
    amount_requested: Optional[Decimal] = None,
    refund_policy: Optional[RefundPolicy] = None,
    notify: bool = True,
    initial_status: str = Refund.RefundStatus.REQUESTED,
) -> Refund:
    """
    Create (or enrich/promote from DRAFT) a Refund request
    and broadcast realtime notifications to both the Tourist and all Admins when status is REQUESTED.
    """
    target_amount = Decimal(amount_requested if amount_requested is not None else payment.amount)
    if target_amount > payment.amount:
        target_amount = payment.amount

    existing = Refund.objects.filter(payment=payment).order_by('-created_at').first()
    if existing and existing.status in (Refund.RefundStatus.DRAFT, Refund.RefundStatus.REQUESTED):
        updated_fields = []
        if existing.status == Refund.RefundStatus.DRAFT and initial_status == Refund.RefundStatus.REQUESTED:
            existing.status = Refund.RefundStatus.REQUESTED
            existing.requested_at = timezone.now()
            updated_fields.extend(['status', 'requested_at'])
        if reason and reason.strip():
            existing.reason = reason.strip()
            updated_fields.append('reason')
        if bank_name.strip():
            existing.bank_name = bank_name.strip()
            updated_fields.append('bank_name')
        if bank_account_number.strip():
            existing.bank_account_number = bank_account_number.strip()
            updated_fields.append('bank_account_number')
        if bank_account_holder.strip():
            existing.bank_account_holder = bank_account_holder.strip()
            updated_fields.append('bank_account_holder')
        if refund_policy and not existing.refund_policy_id:
            existing.refund_policy = refund_policy
            updated_fields.append('refund_policy')
        if amount_requested is not None and existing.amount_requested != target_amount:
            existing.amount_requested = target_amount
            updated_fields.append('amount_requested')
        if updated_fields:
            updated_fields.append('updated_at')
            existing.save(update_fields=updated_fields)
        refund = existing
    else:
        refund = Refund.objects.create(
            refund_code=f"RFD-{uuid.uuid4().hex[:8].upper()}",
            payment=payment,
            refund_policy=refund_policy,
            requested_by=requested_by,
            amount_requested=target_amount,
            reason=(reason or 'Yêu cầu hoàn tiền từ khách hàng.').strip(),
            bank_name=bank_name.strip(),
            bank_account_number=bank_account_number.strip(),
            bank_account_holder=bank_account_holder.strip(),
            status=initial_status,
        )

    if notify and refund.status == Refund.RefundStatus.REQUESTED:
        if payment.order_id:
            target_label = f"đơn hàng {payment.order.order_code}"
            target_type = 'ORDER'
            target_id = payment.order_id
        elif payment.booking_id:
            target_label = f"đặt chỗ workshop {payment.booking.booking_code}"
            target_type = 'BOOKING'
            target_id = payment.booking_id
        else:
            target_label = f"giao dịch {payment.payment_code}"
            target_type = 'REFUND'
            target_id = refund.refund_id

        bank_summary = (
            f"TK nhận: {refund.bank_name} - {refund.bank_account_number} ({refund.bank_account_holder})."
            if refund.bank_account_number
            else "Chưa cung cấp tài khoản ngân hàng (khách có thể bổ sung trong Hồ sơ)."
        )

        notify_user(
            requested_by,
            notification_type='REFUND_REQUESTED',
            title=f"Đã gửi yêu cầu hoàn tiền {refund.refund_code}",
            message=(
                f"Yêu cầu hoàn {int(refund.amount_requested):,}₫ cho {target_label} đã được chuyển tới Quản trị viên xét duyệt. {bank_summary}"
            ),
            target_type=target_type,
            target_id=target_id,
        )
        notify_admins(
            notification_type='ADMIN_REFUND_REQUEST',
            title=f"Yêu cầu hoàn tiền mới {refund.refund_code}",
            message=(
                f"{requested_by.full_name} ({requested_by.email}) yêu cầu hoàn {int(refund.amount_requested):,}₫ "
                f"cho {target_label}. Lý do: {refund.reason}. {bank_summary}"
            ),
            target_type='REFUND',
            target_id=refund.refund_id,
        )

    return refund
