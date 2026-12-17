"""
Admin Reports & Analytics API Views + Admin Village Settlement Approval Views.
Strictly restricted to authenticated users with the ADMIN role.

Separation of responsibilities:
  - Reports & Analytics (`AdminReportsAnalyticsView`): Pure revenue, user growth, and village performance.
  - Village Settlements (`AdminSettlementListView`, `AdminSettlementActionView`):
    ONLY Craft Villages can submit settlement requests (for COMPLETED orders & COMPLETED workshops).
    Admin reviews, approves (REQUESTED -> PROCESSING -> VietQR), completes with bill proof
    (PROCESSING -> COMPLETED), or rejects (REJECTED).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from django.db import transaction
from django.db.models import Avg, Count
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

# pyrefly: ignore [missing-import]
from apps.accounts.models import Role, User
# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsAdmin
# pyrefly: ignore [missing-import]
from apps.common.responses import api_error, api_success
# pyrefly: ignore [missing-import]
from apps.orders.models import Order
# pyrefly: ignore [missing-import]
from apps.payments.revenue_service import (
    ZERO,
    compute_revenue_summary,
    evaluate_booking_revenue,
    evaluate_order_revenue,
)
# pyrefly: ignore [missing-import]
from apps.reviews.models import Review
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage
from .models import VillageSettlement

DEFAULT_PLATFORM_FEE_RATE = Decimal('10.00')


def _pct_growth(current: float, previous: float) -> float:
    if previous <= 0:
        return 100.0 if current > 0 else 0.0
    return round(((current - previous) / previous) * 100.0, 1)


def _resolve_range_window(range_key: str, now: datetime) -> tuple[Optional[datetime], datetime, datetime, str]:
    key = (range_key or '30d').strip().lower()
    if key not in ('7d', '30d', '90d', '12m', 'all'):
        key = '30d'

    local_now = timezone.localtime(now)
    if key == '7d':
        start_day = local_now.date() - timedelta(days=6)
        start_dt = local_now.replace(year=start_day.year, month=start_day.month, day=start_day.day, hour=0, minute=0, second=0, microsecond=0)
        return start_dt, start_dt - timedelta(days=7), start_dt, key
    if key == '30d':
        start_day = local_now.date() - timedelta(days=29)
        start_dt = local_now.replace(year=start_day.year, month=start_day.month, day=start_day.day, hour=0, minute=0, second=0, microsecond=0)
        return start_dt, start_dt - timedelta(days=30), start_dt, key
    if key == '90d':
        start_day = local_now.date() - timedelta(days=89)
        start_dt = local_now.replace(year=start_day.year, month=start_day.month, day=start_day.day, hour=0, minute=0, second=0, microsecond=0)
        return start_dt, start_dt - timedelta(days=90), start_dt, key
    if key == '12m':
        y, m = local_now.year, local_now.month
        for _ in range(11):
            m -= 1
            if m == 0:
                m = 12
                y -= 1
        start_dt = local_now.replace(year=y, month=m, day=1, hour=0, minute=0, second=0, microsecond=0)
        prev_start = start_dt.replace(year=start_dt.year - 1)
        return start_dt, prev_start, start_dt, key

    last_30 = now - timedelta(days=30)
    return None, now - timedelta(days=60), last_30, 'all'


def _build_buckets(range_key: str, now: datetime) -> list[dict]:
    local_now = timezone.localtime(now)
    buckets: list[dict] = []

    if range_key == '7d':
        start_day = local_now.date() - timedelta(days=6)
        for i in range(7):
            d = start_day + timedelta(days=i)
            buckets.append({'mode': 'day', 'date': d, 'label': d.strftime('%d/%m')})
        return buckets

    if range_key == '30d':
        start_day = local_now.date() - timedelta(days=29)
        edges = [0, 4, 8, 12, 16, 20, 25, 30]
        for idx in range(7):
            b_start = start_day + timedelta(days=edges[idx])
            b_end = start_day + timedelta(days=edges[idx + 1] - 1)
            buckets.append({'mode': 'span', 'start': b_start, 'end': b_end, 'label': b_end.strftime('%d/%m')})
        return buckets

    if range_key == '90d':
        start_day = local_now.date() - timedelta(days=89)
        for i in range(6):
            b_start = start_day + timedelta(days=i * 15)
            b_end = start_day + timedelta(days=min(89, (i + 1) * 15 - 1))
            buckets.append({'mode': 'span', 'start': b_start, 'end': b_end, 'label': b_end.strftime('%d/%m')})
        return buckets

    months: list[tuple[int, int]] = []
    y, m = local_now.year, local_now.month
    for _ in range(12):
        months.append((y, m))
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    months.reverse()
    for yr, mo in months:
        buckets.append({'mode': 'month', 'year': yr, 'month': mo, 'label': f'T{mo:02d}/{str(yr)[2:]}'})
    return buckets


def _dt_in_bucket(local_dt: datetime, bucket: dict) -> bool:
    mode = bucket['mode']
    if mode == 'day':
        return local_dt.date() == bucket['date']
    if mode == 'span':
        return bucket['start'] <= local_dt.date() <= bucket['end']
    return local_dt.year == bucket['year'] and local_dt.month == bucket['month']


def serialize_settlement(s: VillageSettlement) -> dict:
    return {
        'settlement_id': s.settlement_id,
        'settlement_code': s.settlement_code,
        'village_id': s.village_id,
        'village_name': s.village.village_name if s.village_id else '',
        'village_province': s.village.province if s.village_id else '',
        'period_label': s.period_label or '',
        'period_start': s.period_start.isoformat() if s.period_start else None,
        'period_end': s.period_end.isoformat() if s.period_end else None,
        'gross_revenue': float(s.gross_revenue or 0),
        'cod_revenue': float(s.cod_revenue or 0),
        'total_settlement_base': float((s.gross_revenue or 0) + (s.cod_revenue or 0)),
        'platform_fee_rate': float(s.platform_fee_rate or 0),
        'platform_fee_amount': float(s.platform_fee_amount or 0),
        'payout_amount': float(s.payout_amount or 0),
        'bank_name': s.bank_name or '',
        'bank_account_number': s.bank_account_number or '',
        'bank_account_holder': s.bank_account_holder or '',
        'transfer_proof_url': s.transfer_proof_url or '',
        'note': s.note or '',
        'admin_note': s.admin_note or '',
        'status': s.status,
        'requested_by_name': (s.created_by.full_name or s.created_by.email) if s.created_by_id else '',
        'settled_by_name': (s.settled_by.full_name or s.settled_by.email) if s.settled_by_id else '',
        'settled_at': s.settled_at.isoformat() if s.settled_at else None,
        'created_at': s.created_at.isoformat() if s.created_at else None,
    }


class AdminReportsAnalyticsView(APIView):
    """
    GET /api/v1/admin/reports/analytics/?range=7d|30d|90d|12m|all
    Clean, focused analytics:
      - Revenue analysis (Orders vs Workshops, VNPay vs COD, Refunds)
      - User growth (Tourists vs Craft Villages, active buyers)
      - Village performance leaderboard (revenue, orders, workshops, ratings)
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        now = timezone.now()
        start_dt, prev_start_dt, prev_end_dt, range_key = _resolve_range_window(
            request.query_params.get('range', '30d'), now
        )

        all_orders = list(
            Order.objects.select_related('village')
            .prefetch_related('payments__refunds')
        )
        all_bookings = list(
            WorkshopBooking.objects.select_related('session__workshop__village')
            .prefetch_related('payments__refunds')
        )

        period_orders = [o for o in all_orders if start_dt is None or (o.created_at and o.created_at >= start_dt)]
        period_bookings = [b for b in all_bookings if start_dt is None or (b.created_at and b.created_at >= start_dt)]

        period_rev = compute_revenue_summary(
            prefetched_orders=period_orders,
            prefetched_bookings=period_bookings,
        )

        if range_key == 'all':
            cur_growth_orders = [o for o in all_orders if o.created_at and o.created_at >= prev_end_dt]
            cur_growth_bookings = [b for b in all_bookings if b.created_at and b.created_at >= prev_end_dt]
            cur_growth_rev = float(
                compute_revenue_summary(prefetched_orders=cur_growth_orders, prefetched_bookings=cur_growth_bookings)['net_total_revenue']
            )
        else:
            cur_growth_rev = float(period_rev['net_total_revenue'])

        prev_orders = [o for o in all_orders if o.created_at and prev_start_dt <= o.created_at < prev_end_dt]
        prev_bookings = [b for b in all_bookings if b.created_at and prev_start_dt <= b.created_at < prev_end_dt]
        prev_rev = float(
            compute_revenue_summary(prefetched_orders=prev_orders, prefetched_bookings=prev_bookings)['net_total_revenue']
        )
        revenue_growth_pct = _pct_growth(cur_growth_rev, prev_rev)

        # Revenue series
        buckets = _build_buckets(range_key, now)
        order_eval_cache = {o.order_id: evaluate_order_revenue(o) for o in all_orders}
        booking_eval_cache = {b.booking_id: evaluate_booking_revenue(b) for b in all_bookings}

        chart_orders = [(timezone.localtime(o.created_at), order_eval_cache[o.order_id]) for o in all_orders if o.created_at]
        chart_bookings = [(timezone.localtime(b.created_at), booking_eval_cache[b.booking_id]) for b in all_bookings if b.created_at]

        revenue_series = []
        for bkt in buckets:
            o_net = ZERO
            o_cnt = 0
            b_net = ZERO
            b_cnt = 0
            for ldt, ev in chart_orders:
                if _dt_in_bucket(ldt, bkt):
                    o_cnt += 1
                    if ev['is_paid']:
                        o_net += ev['net']
            for ldt, ev in chart_bookings:
                if _dt_in_bucket(ldt, bkt):
                    b_cnt += 1
                    if ev['is_paid']:
                        b_net += ev['net']
            revenue_series.append({
                'label': bkt['label'],
                'order_revenue': float(o_net),
                'workshop_revenue': float(b_net),
                'total_revenue': float(o_net + b_net),
                'orders_count': o_cnt,
                'bookings_count': b_cnt,
            })

        # User growth
        all_users = list(User.objects.prefetch_related('user_roles__role').only('user_id', 'created_at', 'status'))
        total_users = len(all_users)
        total_tourists = 0
        total_villages_role = 0
        user_entries = []
        for u in all_users:
            codes = {ur.role.role_code for ur in u.user_roles.all() if ur.role_id}
            is_village = Role.RoleCode.CRAFT_VILLAGE in codes
            is_admin = Role.RoleCode.ADMIN in codes
            if is_village:
                total_villages_role += 1
            elif not is_admin:
                total_tourists += 1
            if u.created_at:
                user_entries.append((timezone.localtime(u.created_at), is_village, is_admin))

        new_users_period = sum(1 for u in all_users if start_dt is None or (u.created_at and u.created_at >= start_dt))
        cur_new_u = sum(1 for u in all_users if u.created_at and u.created_at >= prev_end_dt) if range_key == 'all' else new_users_period
        prev_new_u = sum(1 for u in all_users if u.created_at and prev_start_dt <= u.created_at < prev_end_dt)
        user_growth_pct = _pct_growth(cur_new_u, prev_new_u)

        active_buyer_ids = set()
        for o in period_orders:
            if order_eval_cache[o.order_id]['is_paid'] and o.user_id:
                active_buyer_ids.add(o.user_id)
        for b in period_bookings:
            if booking_eval_cache[b.booking_id]['is_paid'] and b.user_id:
                active_buyer_ids.add(b.user_id)

        user_series = []
        for bkt in buckets:
            nt = 0
            nv = 0
            for ldt, is_v, is_a in user_entries:
                if _dt_in_bucket(ldt, bkt) and not is_a:
                    if is_v:
                        nv += 1
                    else:
                        nt += 1
            user_series.append({
                'label': bkt['label'],
                'new_tourists': nt,
                'new_villages': nv,
                'total_new': nt + nv,
            })

        # Village performance (pure performance metrics, no settlement clutter)
        villages = list(CraftVillage.objects.select_related('manager_user').order_by('village_name'))
        orders_by_v: dict[int, list[Order]] = {}
        for o in period_orders:
            if o.village_id:
                orders_by_v.setdefault(o.village_id, []).append(o)

        bookings_by_v: dict[int, list[WorkshopBooking]] = {}
        for b in period_bookings:
            vid = b.session.workshop.village_id if (b.session_id and b.session.workshop_id) else None
            if vid:
                bookings_by_v.setdefault(vid, []).append(b)

        prod_ratings = {
            row['product__village_id']: (row['avg'], row['cnt'])
            for row in Review.objects.filter(status=Review.ReviewStatus.VISIBLE, product__village_id__isnull=False)
            .values('product__village_id')
            .annotate(avg=Avg('rating'), cnt=Count('review_id'))
        }
        bk_ratings = {
            row['booking__session__workshop__village_id']: (row['avg'], row['cnt'])
            for row in Review.objects.filter(status=Review.ReviewStatus.VISIBLE, booking__session__workshop__village_id__isnull=False)
            .values('booking__session__workshop__village_id')
            .annotate(avg=Avg('rating'), cnt=Count('review_id'))
        }

        village_performance = []
        active_villages_with_sales = 0
        for v in villages:
            vid = v.village_id
            v_orders = orders_by_v.get(vid, [])
            v_bookings = bookings_by_v.get(vid, [])
            v_rev = compute_revenue_summary(prefetched_orders=v_orders, prefetched_bookings=v_bookings)
            if v_rev['net_total_revenue'] > ZERO:
                active_villages_with_sales += 1

            pr_avg, pr_cnt = prod_ratings.get(vid, (None, 0))
            br_avg, br_cnt = bk_ratings.get(vid, (None, 0))
            tot_rev_cnt = (pr_cnt or 0) + (br_cnt or 0)
            avg_rating = (
                round(((float(pr_avg or 0) * (pr_cnt or 0)) + (float(br_avg or 0) * (br_cnt or 0))) / tot_rev_cnt, 1)
                if tot_rev_cnt > 0
                else 0.0
            )

            village_performance.append({
                'village_id': vid,
                'village_name': v.village_name,
                'province': v.province or '',
                'status': v.status,
                'orders_count': len(v_orders),
                'bookings_count': len(v_bookings),
                'order_revenue': float(v_rev['net_order_revenue']),
                'workshop_revenue': float(v_rev['net_workshop_revenue']),
                'net_revenue': float(v_rev['net_total_revenue']),
                'vnpay_revenue': float(v_rev['vnpay_total_net_revenue']),
                'cod_revenue': float(v_rev['cod_net_revenue']),
                'avg_rating': avg_rating,
                'reviews_count': tot_rev_cnt,
            })

        village_performance.sort(key=lambda x: (-x['net_revenue'], -(x['orders_count'] + x['bookings_count']), x['village_name']))

        gross_total = float(period_rev['gross_total_revenue'])
        refunded_total = float(period_rev['total_refunded_amount'])
        refund_rate_pct = round((refunded_total / gross_total) * 100.0, 1) if gross_total > 0 else 0.0

        return api_success(
            data={
                'range': range_key,
                'updated_at': now.isoformat(),
                'summary': {
                    'net_revenue': float(period_rev['net_total_revenue']),
                    'order_revenue': float(period_rev['net_order_revenue']),
                    'workshop_revenue': float(period_rev['net_workshop_revenue']),
                    'revenue_growth_pct': revenue_growth_pct,
                    'total_orders': len(period_orders),
                    'total_bookings': len(period_bookings),
                    'total_users': total_users,
                    'new_users_period': new_users_period,
                    'user_growth_pct': user_growth_pct,
                    'active_buyers_period': len(active_buyer_ids),
                    'active_villages_with_sales': active_villages_with_sales,
                    'total_villages': len(villages),
                    'refund_rate_pct': refund_rate_pct,
                    'total_refunded_amount': refunded_total,
                },
                'revenue_breakdown': {
                    'gross_total_revenue': gross_total,
                    'total_refunded_amount': refunded_total,
                    'pending_refund_amount': float(period_rev['pending_refund_amount']),
                    'net_order_revenue': float(period_rev['net_order_revenue']),
                    'net_workshop_revenue': float(period_rev['net_workshop_revenue']),
                    'vnpay_net_revenue': float(period_rev['vnpay_total_net_revenue']),
                    'cod_net_revenue': float(period_rev['cod_net_revenue']),
                    'series': revenue_series,
                },
                'user_growth': {
                    'total_users': total_users,
                    'total_tourists': total_tourists,
                    'total_villages_role': total_villages_role,
                    'new_users_period': new_users_period,
                    'active_buyers_period': len(active_buyer_ids),
                    'series': user_series,
                },
                'village_performance': village_performance,
            },
            message='Lấy báo cáo và thống kê thành công',
        )


class AdminSettlementListView(APIView):
    """
    GET /api/v1/admin/settlements/
    Lists all village-submitted settlement requests for Admin review & payout.
    (Admin does NOT create settlement requests — only Craft Villages submit them.)
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        status_filter = (request.query_params.get('status') or 'ALL').strip().upper()
        search = (request.query_params.get('search') or '').strip().lower()

        all_items = list(
            VillageSettlement.objects.select_related('village', 'created_by', 'settled_by')
            .exclude(status=VillageSettlement.SettlementStatus.CANCELLED)
            .order_by('-created_at')
        )

        requested_cnt = sum(1 for s in all_items if s.status == VillageSettlement.SettlementStatus.REQUESTED)
        processing_cnt = sum(1 for s in all_items if s.status == VillageSettlement.SettlementStatus.PROCESSING)
        completed_cnt = sum(1 for s in all_items if s.status == VillageSettlement.SettlementStatus.COMPLETED)
        rejected_cnt = sum(1 for s in all_items if s.status == VillageSettlement.SettlementStatus.REJECTED)

        pending_payout_total = sum(
            (Decimal(str(s.payout_amount or 0)) for s in all_items if s.status in (VillageSettlement.SettlementStatus.REQUESTED, VillageSettlement.SettlementStatus.PROCESSING)),
            ZERO,
        )
        total_settled_payout = sum(
            (Decimal(str(s.payout_amount or 0)) for s in all_items if s.status == VillageSettlement.SettlementStatus.COMPLETED),
            ZERO,
        )
        total_platform_fee = sum(
            (Decimal(str(s.platform_fee_amount or 0)) for s in all_items if s.status == VillageSettlement.SettlementStatus.COMPLETED),
            ZERO,
        )

        filtered = all_items
        if status_filter == 'ACTIONABLE':
            filtered = [
                s for s in filtered
                if s.status in (VillageSettlement.SettlementStatus.REQUESTED, VillageSettlement.SettlementStatus.PROCESSING)
            ]
        elif status_filter != 'ALL':
            filtered = [s for s in filtered if s.status == status_filter]

        if search:
            filtered = [
                s for s in filtered
                if search in (s.settlement_code or '').lower()
                or search in (s.village.village_name if s.village_id else '').lower()
                or search in (s.bank_account_number or '').lower()
                or search in (s.bank_account_holder or '').lower()
            ]

        return api_success(
            data={
                'summary': {
                    'total_settlements': len(all_items),
                    'requested_count': requested_cnt,
                    'processing_count': processing_cnt,
                    'completed_count': completed_cnt,
                    'rejected_count': rejected_cnt,
                    'pending_payout_total': float(pending_payout_total),
                    'total_settled_payout': float(total_settled_payout),
                    'total_platform_fee_collected': float(total_platform_fee),
                },
                'settlements': [serialize_settlement(s) for s in filtered],
            },
            message='Lấy danh sách yêu cầu tất toán làng nghề thành công',
        )


class AdminSettlementActionView(APIView):
    """
    PATCH /api/v1/admin/settlements/<int:settlement_id>/
    2-step Admin approval workflow (mirrors Refund Approval UX):
      - APPROVE  : REQUESTED  -> PROCESSING (unlocks VietQR transfer screen)
      - COMPLETE : PROCESSING -> COMPLETED  (saves transfer bill proof + notifies village)
      - REJECT   : REQUESTED / PROCESSING -> REJECTED (requires admin_note + releases balance)
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def patch(self, request, settlement_id: int):
        action = (request.data.get('action') or '').strip().upper()
        admin_note = (request.data.get('admin_note') or request.data.get('note') or '').strip()
        proof_url = (request.data.get('transfer_proof_url') or '').strip()

        if action not in ('APPROVE', 'COMPLETE', 'REJECT'):
            return api_error(message='Hành động không hợp lệ. Chỉ hỗ trợ APPROVE, COMPLETE hoặc REJECT.', status_code=400)

        with transaction.atomic():
            settlement = (
                VillageSettlement.objects.select_for_update()
                .select_related('village', 'village__manager_user', 'created_by', 'settled_by')
                .filter(pk=settlement_id)
                .first()
            )
            if not settlement:
                return api_error(message='Không tìm thấy yêu cầu tất toán.', status_code=404)

            if action == 'APPROVE':
                if settlement.status != VillageSettlement.SettlementStatus.REQUESTED:
                    return api_error(
                        message='Chỉ có thể chấp nhận duyệt yêu cầu đang ở trạng thái Chờ duyệt.',
                        status_code=400,
                    )
                settlement.status = VillageSettlement.SettlementStatus.PROCESSING
                if admin_note:
                    settlement.admin_note = admin_note
                settlement.save(update_fields=['status', 'admin_note', 'updated_at'])

            if action == 'COMPLETE':
                if settlement.status != VillageSettlement.SettlementStatus.PROCESSING:
                    return api_error(
                        message='Chỉ có thể xác nhận hoàn tất cho phiếu đang ở trạng thái Đang chuyển khoản.',
                        status_code=400,
                    )
                if not proof_url and not settlement.transfer_proof_url:
                    return api_error(
                        message='Vui lòng đính kèm ảnh bill xác nhận chuyển khoản trước khi đánh dấu Đã tất toán.',
                        status_code=400,
                    )
                settlement.status = VillageSettlement.SettlementStatus.COMPLETED
                settlement.settled_by = request.user
                settlement.settled_at = timezone.now()
                if proof_url:
                    settlement.transfer_proof_url = proof_url
                if admin_note:
                    settlement.admin_note = admin_note
                settlement.save(
                    update_fields=['status', 'settled_by', 'settled_at', 'transfer_proof_url', 'admin_note', 'updated_at']
                )

            elif action == 'REJECT':
                if settlement.status not in (
                    VillageSettlement.SettlementStatus.REQUESTED,
                    VillageSettlement.SettlementStatus.PROCESSING,
                ):
                    return api_error(
                        message='Không thể từ chối phiếu đã hoàn tất hoặc đã hủy.',
                        status_code=400,
                    )
                if not admin_note:
                    return api_error(message='Vui lòng nhập lý do từ chối yêu cầu tất toán.', status_code=400)

                settlement.status = VillageSettlement.SettlementStatus.REJECTED
                settlement.admin_note = admin_note
                settlement.settled_by = request.user
                settlement.settled_at = timezone.now()
                settlement.save(update_fields=['status', 'admin_note', 'settled_by', 'settled_at', 'updated_at'])

        # Post-commit notifications
        if action == 'APPROVE':
            if settlement.village and settlement.village.manager_user_id:
                try:
                    from apps.notifications.services import notify_user
                    notify_user(
                        user=settlement.village.manager_user,
                        notification_type='SETTLEMENT_APPROVED',
                        title=f'Yêu cầu tất toán {settlement.settlement_code} đã được duyệt',
                        message=(
                            f'Quản trị viên đã chấp nhận duyệt yêu cầu tất toán {settlement.settlement_code} '
                            f'({int(settlement.payout_amount):,} ₫) và đang tiến hành chuyển khoản.'
                        ),
                        target_type='VILLAGE_SETTLEMENT',
                        target_id=settlement.settlement_id,
                    )
                except Exception:
                    pass
            return api_success(
                data=serialize_settlement(settlement),
                message=f'Đã duyệt yêu cầu {settlement.settlement_code}. Vui lòng quét mã VietQR để chuyển khoản.',
            )

        if action == 'COMPLETE':
            if settlement.village and settlement.village.manager_user_id:
                try:
                    from apps.notifications.services import notify_user
                    notify_user(
                        user=settlement.village.manager_user,
                        notification_type='SETTLEMENT_COMPLETED',
                        title=f'Đã tất toán doanh thu ({settlement.settlement_code})',
                        message=(
                            f'LocalCraft đã chuyển khoản {int(settlement.payout_amount):,} ₫ '
                            f'(VNPay {int(settlement.gross_revenue):,} ₫, COD {int(settlement.cod_revenue):,} ₫, '
                            f'trừ {settlement.platform_fee_rate}% phí nền tảng = {int(settlement.platform_fee_amount):,} ₫) '
                            f'về tài khoản {settlement.bank_name} - {settlement.bank_account_number}.'
                        ),
                        target_type='VILLAGE_SETTLEMENT',
                        target_id=settlement.settlement_id,
                    )
                except Exception:
                    pass
            return api_success(
                data=serialize_settlement(settlement),
                message=f'Đã xác nhận hoàn tất tất toán {settlement.settlement_code}.',
            )

        if settlement.village and settlement.village.manager_user_id:
            try:
                from apps.notifications.services import notify_user
                notify_user(
                    user=settlement.village.manager_user,
                    notification_type='SETTLEMENT_REJECTED',
                    title=f'Yêu cầu tất toán {settlement.settlement_code} bị từ chối',
                    message=f'Lý do từ Quản trị viên: {admin_note}',
                    target_type='VILLAGE_SETTLEMENT',
                    target_id=settlement.settlement_id,
                )
            except Exception:
                pass

        return api_success(
            data=serialize_settlement(settlement),
            message=f'Đã từ chối yêu cầu tất toán {settlement.settlement_code}.',
        )
