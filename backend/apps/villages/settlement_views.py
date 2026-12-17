"""
Craft Village Settlement Request API Views.
Strictly restricted to authenticated CRAFT_VILLAGE managers.

Eligibility & Accounting Rules:
  - Includes BOTH COMPLETED VNPay orders (+ finalized partial-refund retained fee)
    AND COMPLETED COD orders AND COMPLETED Workshop sessions (CHECKED_IN / NO_SHOW /
    finalized partial-refund retention).
  - Platform fee (10%) is applied on TOTAL completed revenue (VNPay + COD).
  - Platform collects online VNPay + COD cash-on-delivery via shipping partner, so:
      total_completed = vnpay_gross + cod_gross
      platform_fee    = round(total_completed * 10%)
      payout_amount   = max(0, total_completed - platform_fee)
  - Concurrency-safe: uses `select_for_update()` on CraftVillage inside `transaction.atomic()`.
"""

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from django.db import transaction
from django.utils import timezone
from rest_framework import permissions
from rest_framework.views import APIView

# pyrefly: ignore [missing-import]
from apps.accounts.models import Role, User
# pyrefly: ignore [missing-import]
from apps.common.responses import api_error, api_success
# pyrefly: ignore [missing-import]
from apps.moderation.models import VillageSettlement
# pyrefly: ignore [missing-import]
from apps.moderation.report_views import DEFAULT_PLATFORM_FEE_RATE, serialize_settlement
# pyrefly: ignore [missing-import]
from apps.payments.revenue_service import ZERO, compute_village_settleable_revenue
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage


def _get_managed_village(user):
    if not user or not user.is_authenticated:
        return None
    if not user.user_roles.filter(role__role_code=Role.RoleCode.CRAFT_VILLAGE).exists():
        return None
    return getattr(user, 'managed_village', None)


def _compute_village_settlement_balance(village) -> dict:
    """
    Compute exact withdrawable balance for a CraftVillage from COMPLETED orders (VNPay + COD)
    & COMPLETED workshops only.
    """
    elig = compute_village_settleable_revenue(village)
    settlements = list(
        VillageSettlement.objects.filter(village=village)
        .select_related('village', 'created_by', 'settled_by')
        .order_by('-created_at')
    )

    settled_vnpay = sum(
        (Decimal(str(s.gross_revenue or 0)) for s in settlements if s.status == VillageSettlement.SettlementStatus.COMPLETED),
        ZERO,
    )
    settled_cod = sum(
        (Decimal(str(s.cod_revenue or 0)) for s in settlements if s.status == VillageSettlement.SettlementStatus.COMPLETED),
        ZERO,
    )
    settled_payout = sum(
        (Decimal(str(s.payout_amount or 0)) for s in settlements if s.status == VillageSettlement.SettlementStatus.COMPLETED),
        ZERO,
    )
    in_progress_vnpay = sum(
        (
            Decimal(str(s.gross_revenue or 0))
            for s in settlements
            if s.status in (VillageSettlement.SettlementStatus.REQUESTED, VillageSettlement.SettlementStatus.PROCESSING)
        ),
        ZERO,
    )
    in_progress_cod = sum(
        (
            Decimal(str(s.cod_revenue or 0))
            for s in settlements
            if s.status in (VillageSettlement.SettlementStatus.REQUESTED, VillageSettlement.SettlementStatus.PROCESSING)
        ),
        ZERO,
    )
    in_progress_payout = sum(
        (
            Decimal(str(s.payout_amount or 0))
            for s in settlements
            if s.status in (VillageSettlement.SettlementStatus.REQUESTED, VillageSettlement.SettlementStatus.PROCESSING)
        ),
        ZERO,
    )

    available_vnpay_gross = max(ZERO, elig['eligible_vnpay_revenue'] - settled_vnpay - in_progress_vnpay)
    available_cod_gross = max(ZERO, elig['completed_order_cod_revenue'] - settled_cod - in_progress_cod)
    available_total_gross = available_vnpay_gross + available_cod_gross

    fee_rate = DEFAULT_PLATFORM_FEE_RATE
    estimated_fee = (available_total_gross * fee_rate / Decimal('100')).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
    available_payout = max(ZERO, available_total_gross - estimated_fee)
    cod_fee_debt = ZERO

    return {
        'balance': {
            'completed_order_vnpay_revenue': float(elig['completed_order_vnpay_revenue']),
            'completed_orders_count': elig['completed_orders_count'],
            'completed_order_cod_revenue': float(elig['completed_order_cod_revenue']),
            'completed_cod_orders_count': elig['completed_cod_orders_count'],
            'completed_workshop_revenue': float(elig['completed_workshop_revenue']),
            'completed_bookings_count': elig['completed_bookings_count'],
            'eligible_vnpay_revenue': float(elig['eligible_vnpay_revenue']),
            'eligible_total_revenue': float(elig['eligible_total_revenue']),
            'pending_completion_order_revenue': float(elig['pending_completion_order_revenue']),
            'pending_completion_workshop_revenue': float(elig['pending_completion_workshop_revenue']),
            'pending_completion_revenue': float(elig['pending_completion_revenue']),
            'cod_revenue': float(elig['cod_revenue']),
            'settled_gross': float(settled_vnpay + settled_cod),
            'settled_payout': float(settled_payout),
            'in_progress_gross': float(in_progress_vnpay + in_progress_cod),
            'in_progress_payout': float(in_progress_payout),
            'available_vnpay_gross': float(available_vnpay_gross),
            'available_cod_gross': float(available_cod_gross),
            'available_gross': float(available_total_gross),
            'platform_fee_rate': float(fee_rate),
            'estimated_fee': float(estimated_fee),
            'available_payout': float(available_payout),
            'cod_fee_debt': float(cod_fee_debt),
        },
        'available_vnpay_dec': available_vnpay_gross,
        'available_cod_dec': available_cod_gross,
        'fee_rate_dec': fee_rate,
        'settlements': settlements,
    }


class VillageSettlementListCreateView(APIView):
    """
    GET  /api/v1/villages/settlements/ - View settleable revenue (COMPLETED VNPay+COD orders & workshops) & history
    POST /api/v1/villages/settlements/ - Submit a settlement payout request to Admin
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        village = _get_managed_village(request.user)
        if not village:
            return api_error(message='Chỉ tài khoản quản lý làng nghề mới có quyền xem tất toán.', status_code=403)

        info = _compute_village_settlement_balance(village)
        return api_success(
            data={
                'village_id': village.village_id,
                'village_name': village.village_name,
                'balance': info['balance'],
                'settlements': [serialize_settlement(s) for s in info['settlements']],
            },
            message='Lấy thông tin tất toán doanh thu làng nghề thành công',
        )

    def post(self, request):
        village = _get_managed_village(request.user)
        if not village:
            return api_error(message='Chỉ tài khoản quản lý làng nghề mới có quyền gửi yêu cầu tất toán.', status_code=403)

        bank_name = (request.data.get('bank_name') or '').strip()
        bank_account_number = (request.data.get('bank_account_number') or '').strip()
        bank_account_holder = (request.data.get('bank_account_holder') or '').strip()
        period_label = (request.data.get('period_label') or '').strip()
        note = (request.data.get('note') or '').strip()

        if not bank_name or not bank_account_number or not bank_account_holder:
            return api_error(
                message='Vui lòng nhập đầy đủ Tên ngân hàng, Số tài khoản và Tên chủ tài khoản nhận tiền.',
                status_code=400,
            )

        with transaction.atomic():
            # Row-level lock on CraftVillage prevents concurrent double-withdraw race conditions
            locked_village = CraftVillage.objects.select_for_update().get(pk=village.pk)
            info = _compute_village_settlement_balance(locked_village)
            available_vnpay = info['available_vnpay_dec']
            available_cod = info['available_cod_dec']
            available_total = available_vnpay + available_cod
            fee_rate = info['fee_rate_dec']

            if available_total <= ZERO:
                return api_error(
                    message='Hiện chưa có doanh thu (VNPay/COD) từ đơn hàng hoặc workshop đã hoàn thành đủ điều kiện tất toán.',
                    status_code=400,
                )

            req_gross_raw = request.data.get('gross_revenue')
            if req_gross_raw is not None and str(req_gross_raw).strip() != '':
                try:
                    total_to_settle = Decimal(str(req_gross_raw).strip())
                except (InvalidOperation, ValueError):
                    return api_error(message='Số tiền doanh thu yêu cầu đối soát không hợp lệ.', status_code=400)
                if total_to_settle <= ZERO:
                    return api_error(message='Số tiền yêu cầu tất toán phải lớn hơn 0.', status_code=400)
                if total_to_settle > available_total:
                    return api_error(
                        message=(
                            f'Số tiền yêu cầu ({total_to_settle:,.0f} ₫) vượt quá tổng doanh thu '
                            f'đã hoàn thành đủ điều kiện ({available_total:,.0f} ₫).'
                        ),
                        status_code=400,
                    )
            else:
                total_to_settle = available_total

            # Allocate settled total across VNPay first, then COD
            vnpay_to_settle = min(available_vnpay, total_to_settle)
            cod_to_settle = max(ZERO, total_to_settle - vnpay_to_settle)

            fee_amount = (total_to_settle * fee_rate / Decimal('100')).quantize(Decimal('1'), rounding=ROUND_HALF_UP)
            payout_amount = max(ZERO, total_to_settle - fee_amount)

            if not period_label:
                period_label = f'Yêu cầu tất toán ngày {timezone.localtime(timezone.now()).strftime("%d/%m/%Y")}'

            settlement = VillageSettlement.objects.create(
                village=locked_village,
                period_label=period_label,
                period_end=timezone.localtime(timezone.now()).date(),
                gross_revenue=vnpay_to_settle,
                cod_revenue=cod_to_settle,
                platform_fee_rate=fee_rate,
                platform_fee_amount=fee_amount,
                payout_amount=payout_amount,
                bank_name=bank_name,
                bank_account_number=bank_account_number,
                bank_account_holder=bank_account_holder,
                note=note,
                status=VillageSettlement.SettlementStatus.REQUESTED,
                created_by=request.user,
            )

        # Notify Admins of new settlement request
        try:
            from apps.notifications.services import notify_admins
            notify_admins(
                notification_type='SETTLEMENT_REQUESTED',
                title=f'Yêu cầu tất toán mới từ {village.village_name}',
                message=(
                    f'{village.village_name} gửi yêu cầu tất toán {settlement.settlement_code}: '
                    f'Thực chuyển {int(payout_amount):,} ₫ (VNPay {int(vnpay_to_settle):,} ₫, '
                    f'COD {int(cod_to_settle):,} ₫, trừ {fee_rate}% phí = {int(fee_amount):,} ₫).'
                ),
                target_type='VILLAGE_SETTLEMENT',
                target_id=settlement.settlement_id,
            )
        except Exception:
            pass

        return api_success(
            data=serialize_settlement(settlement),
            message=f'Đã gửi yêu cầu tất toán {settlement.settlement_code} đến Quản trị viên.',
            status_code=201,
        )


class VillageSettlementCancelView(APIView):
    """
    PATCH /api/v1/villages/settlements/<int:settlement_id>/
    Allows the Craft Village to cancel their own REQUESTED settlement before Admin processes it.
    """

    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, settlement_id: int):
        village = _get_managed_village(request.user)
        if not village:
            return api_error(message='Không có quyền thực hiện thao tác này.', status_code=403)

        action = (request.data.get('action') or '').strip().upper()
        if action != 'CANCEL':
            return api_error(message='Hành động không hợp lệ. Làng nghề chỉ có thể hủy yêu cầu đang chờ duyệt.', status_code=400)

        with transaction.atomic():
            settlement = (
                VillageSettlement.objects.select_for_update()
                .filter(pk=settlement_id, village=village)
                .first()
            )
            if not settlement:
                return api_error(message='Không tìm thấy yêu cầu tất toán.', status_code=404)

            if settlement.status != VillageSettlement.SettlementStatus.REQUESTED:
                return api_error(
                    message='Chỉ có thể hủy yêu cầu khi đang ở trạng thái Chờ duyệt.',
                    status_code=400,
                )

            settlement.status = VillageSettlement.SettlementStatus.CANCELLED
            settlement.save(update_fields=['status', 'updated_at'])

        return api_success(
            data=serialize_settlement(settlement),
            message=f'Đã hủy yêu cầu tất toán {settlement.settlement_code}.',
        )
