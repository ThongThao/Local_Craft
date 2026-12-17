"""
Admin Dashboard & Moderation Analytics API Views.
Strictly restricted to authenticated users with the ADMIN role.
"""

from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

# pyrefly: ignore [missing-import]
from apps.accounts.models import Role, User, UserRole
# pyrefly: ignore [missing-import]
from apps.artisans.models import ArtisanProfile
# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsAdmin
# pyrefly: ignore [missing-import]
from apps.common.responses import api_error, api_success
# pyrefly: ignore [missing-import]
from apps.orders.models import Order
# pyrefly: ignore [missing-import]
from apps.payments.models import Payment, Refund
# pyrefly: ignore [missing-import]
from apps.products.models import Product
# pyrefly: ignore [missing-import]
from apps.recommendations.models import Favorite
# pyrefly: ignore [missing-import]
from apps.reviews.models import Review
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop
from .models import SupportRequest


def _pct_growth(current: int, previous: int) -> float:
    if previous <= 0:
        return 100.0 if current > 0 else 0.0
    return round(((current - previous) / previous) * 100.0, 1)


def _format_payment_method(method: str | None) -> str:
    raw = (method or '').upper().strip()
    mapping = {
        'VNPAY': 'VNPay QR',
        'VNPAY_QR': 'VNPay QR',
        'COD': 'Thanh toán COD',
        'MOMO': 'Ví MoMo',
        'BANK_TRANSFER': 'Chuyển khoản',
        'CARD': 'Thẻ quốc tế',
    }
    return mapping.get(raw, raw or 'VNPay QR')


def _normalize_tx_status(raw_status: str | None) -> str:
    st = (raw_status or '').upper().strip()
    if st in ('SUCCESS', 'PAID', 'COMPLETED'):
        return 'SUCCESS'
    if st in ('REFUNDED', 'PARTIALLY_REFUNDED'):
        return 'REFUNDED'
    if st in ('FAILED', 'CANCELLED'):
        return 'FAILED'
    return 'PENDING'


def _build_transaction_series(range_key: str, now):
    """Build real Order + WorkshopBooking volume & revenue series for 7d, 30d, or 12m."""
    local_now = timezone.localtime(now)
    series = []

    if range_key == '7d':
        start_day = local_now.date() - timedelta(days=6)
        orders_qs = list(
            Order.objects.filter(created_at__date__gte=start_day).values(
                'created_at', 'total_amount', 'payment_status'
            )
        )
        bookings_qs = list(
            WorkshopBooking.objects.filter(created_at__date__gte=start_day).values(
                'created_at', 'total_amount', 'status'
            )
        )
        for i in range(7):
            day = start_day + timedelta(days=i)
            day_orders = [o for o in orders_qs if timezone.localtime(o['created_at']).date() == day]
            day_bookings = [b for b in bookings_qs if timezone.localtime(b['created_at']).date() == day]
            rev = sum(
                Decimal(str(o['total_amount'] or 0))
                for o in day_orders
                if o['payment_status'] == Order.PaymentStatus.PAID
            ) + sum(
                Decimal(str(b['total_amount'] or 0))
                for b in day_bookings
                if b['status'] in (
                WorkshopBooking.BookingStatus.CONFIRMED,
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            )
            )
            series.append({
                'label': day.strftime('%d/%m'),
                'orders': len(day_orders),
                'bookings': len(day_bookings),
                'total': len(day_orders) + len(day_bookings),
                'revenue': float(rev),
            })
        return series

    if range_key == '12m':
        # 12 calendar months ending with current month
        months = []
        y, m = local_now.year, local_now.month
        for _ in range(12):
            months.append((y, m))
            m -= 1
            if m == 0:
                m = 12
                y -= 1
        months.reverse()
        first_y, first_m = months[0]
        start_dt = local_now.replace(year=first_y, month=first_m, day=1, hour=0, minute=0, second=0, microsecond=0)
        orders_qs = list(
            Order.objects.filter(created_at__gte=start_dt).values(
                'created_at', 'total_amount', 'payment_status'
            )
        )
        bookings_qs = list(
            WorkshopBooking.objects.filter(created_at__gte=start_dt).values(
                'created_at', 'total_amount', 'status'
            )
        )
        for yr, mo in months:
            mo_orders = [
                o for o in orders_qs
                if timezone.localtime(o['created_at']).year == yr
                and timezone.localtime(o['created_at']).month == mo
            ]
            mo_bookings = [
                b for b in bookings_qs
                if timezone.localtime(b['created_at']).year == yr
                and timezone.localtime(b['created_at']).month == mo
            ]
            rev = sum(
                Decimal(str(o['total_amount'] or 0))
                for o in mo_orders
                if o['payment_status'] == Order.PaymentStatus.PAID
            ) + sum(
                Decimal(str(b['total_amount'] or 0))
                for b in mo_bookings
                if b['status'] in (
                WorkshopBooking.BookingStatus.CONFIRMED,
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            )
            )
            series.append({
                'label': f'T{mo:02d}/{str(yr)[2:]}',
                'orders': len(mo_orders),
                'bookings': len(mo_bookings),
                'total': len(mo_orders) + len(mo_bookings),
                'revenue': float(rev),
            })
        return series

    # Default: 30d grouped into 7 chronological checkpoints (~4-5 day buckets)
    start_day = local_now.date() - timedelta(days=29)
    orders_qs = list(
        Order.objects.filter(created_at__date__gte=start_day).values(
            'created_at', 'total_amount', 'payment_status'
        )
    )
    bookings_qs = list(
        WorkshopBooking.objects.filter(created_at__date__gte=start_day).values(
            'created_at', 'total_amount', 'status'
        )
    )
    bucket_edges = [0, 4, 8, 12, 16, 20, 25, 30]
    for idx in range(7):
        b_start = start_day + timedelta(days=bucket_edges[idx])
        b_end = start_day + timedelta(days=bucket_edges[idx + 1] - 1)
        b_orders = [
            o for o in orders_qs
            if b_start <= timezone.localtime(o['created_at']).date() <= b_end
        ]
        b_bookings = [
            b for b in bookings_qs
            if b_start <= timezone.localtime(b['created_at']).date() <= b_end
        ]
        rev = sum(
            Decimal(str(o['total_amount'] or 0))
            for o in b_orders
            if o['payment_status'] == Order.PaymentStatus.PAID
        ) + sum(
            Decimal(str(b['total_amount'] or 0))
            for b in b_bookings
            if b['status'] in (
                WorkshopBooking.BookingStatus.CONFIRMED,
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            )
        )
        series.append({
            'label': b_end.strftime('%d/%m'),
            'orders': len(b_orders),
            'bookings': len(b_bookings),
            'total': len(b_orders) + len(b_bookings),
            'revenue': float(rev),
        })
    return series


class AdminDashboardView(APIView):
    """
    GET /api/v1/admin/dashboard/?range=7d|30d|12m
    Aggregated live analytics, recent transactions, and pending moderation queue for Admin Panel.
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        range_key = (request.query_params.get('range') or '30d').lower().strip()
        if range_key not in ('7d', '30d', '12m'):
            range_key = '30d'

        now = timezone.now()
        last_30d = now - timedelta(days=30)
        prev_30d = now - timedelta(days=60)

        # 1. Accounts & Role distribution
        total_accounts = User.objects.count()
        new_accounts_month = User.objects.filter(created_at__gte=last_30d).count()
        prev_accounts_month = User.objects.filter(
            created_at__gte=prev_30d, created_at__lt=last_30d
        ).count()
        account_growth_pct = _pct_growth(new_accounts_month, prev_accounts_month)

        tourist_count = UserRole.objects.filter(role__role_code=Role.RoleCode.TOURIST).count()
        village_role_count = UserRole.objects.filter(role__role_code=Role.RoleCode.CRAFT_VILLAGE).count()
        admin_count = UserRole.objects.filter(role__role_code=Role.RoleCode.ADMIN).count()
        role_total = max(1, tourist_count + village_role_count + admin_count)

        role_distribution = [
            {
                'code': 'TOURIST',
                'label': 'Du khách (Tourist)',
                'count': tourist_count,
                'percentage': round((tourist_count / role_total) * 100, 1),
                'color': '#173D35',
            },
            {
                'code': 'CRAFT_VILLAGE',
                'label': 'Làng nghề / Nghệ nhân',
                'count': village_role_count,
                'percentage': round((village_role_count / role_total) * 100, 1),
                'color': '#984628',
            },
            {
                'code': 'ADMIN',
                'label': 'Quản trị viên (Admin)',
                'count': admin_count,
                'percentage': round((admin_count / role_total) * 100, 1),
                'color': '#BACBB3',
            },
        ]

        # 2. Artisans, Villages, Products, Workshops
        total_artisans = ArtisanProfile.objects.count()
        pending_artisans = ArtisanProfile.objects.filter(
            verification_status=ArtisanProfile.VerificationStatus.PENDING
        ).count()

        villages_approved = CraftVillage.objects.filter(
            status=CraftVillage.VillageStatus.ACTIVE
        ).count()
        villages_pending = CraftVillage.objects.filter(
            status=CraftVillage.VillageStatus.PENDING
        ).count()

        products_visible = Product.objects.filter(
            status=Product.ProductStatus.APPROVED
        ).count()
        products_pending = Product.objects.filter(
            status=Product.ProductStatus.PENDING
        ).count()

        workshops_active = Workshop.objects.filter(
            status=Workshop.WorkshopStatus.APPROVED
        ).count()
        workshops_pending = Workshop.objects.filter(
            status=Workshop.WorkshopStatus.PENDING
        ).count()

        total_reviews = Review.objects.count()
        pending_refunds = Refund.objects.filter(
            status__in=[Refund.RefundStatus.REQUESTED, Refund.RefundStatus.PROCESSING]
        ).count()

        # 3. Transactions & Revenue
        total_orders = Order.objects.count()
        total_bookings = WorkshopBooking.objects.count()
        total_transactions = total_orders + total_bookings

        monthly_success_orders = Order.objects.filter(
            created_at__gte=last_30d,
            payment_status=Order.PaymentStatus.PAID,
        ).count()
        monthly_success_bookings = WorkshopBooking.objects.filter(
            created_at__gte=last_30d,
            status__in=[
                WorkshopBooking.BookingStatus.CONFIRMED,
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            ],
        ).count()
        monthly_successful_transactions = monthly_success_orders + monthly_success_bookings

        prev_success_orders = Order.objects.filter(
            created_at__gte=prev_30d,
            created_at__lt=last_30d,
            payment_status=Order.PaymentStatus.PAID,
        ).count()
        prev_success_bookings = WorkshopBooking.objects.filter(
            created_at__gte=prev_30d,
            created_at__lt=last_30d,
            status__in=[
                WorkshopBooking.BookingStatus.CONFIRMED,
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            ],
        ).count()
        transaction_growth_pct = _pct_growth(
            monthly_successful_transactions, prev_success_orders + prev_success_bookings
        )

        paid_order_rev = (
            Order.objects.filter(payment_status=Order.PaymentStatus.PAID).aggregate(
                total=Sum('total_amount')
            )['total']
            or Decimal('0')
        )
        paid_booking_rev = (
            WorkshopBooking.objects.filter(
                status__in=[
                WorkshopBooking.BookingStatus.CONFIRMED,
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            ]
            ).aggregate(total=Sum('total_amount'))['total']
            or Decimal('0')
        )
        total_revenue = float(paid_order_rev + paid_booking_rev)

        monthly_order_rev = (
            Order.objects.filter(
                created_at__gte=last_30d,
                payment_status=Order.PaymentStatus.PAID,
            ).aggregate(total=Sum('total_amount'))['total']
            or Decimal('0')
        )
        monthly_booking_rev = (
            WorkshopBooking.objects.filter(
                created_at__gte=last_30d,
                status__in=[
                WorkshopBooking.BookingStatus.CONFIRMED,
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            ],
            ).aggregate(total=Sum('total_amount'))['total']
            or Decimal('0')
        )
        monthly_revenue = float(monthly_order_rev + monthly_booking_rev)

        prev_order_rev = (
            Order.objects.filter(
                created_at__gte=prev_30d,
                created_at__lt=last_30d,
                payment_status=Order.PaymentStatus.PAID,
            ).aggregate(total=Sum('total_amount'))['total']
            or Decimal('0')
        )
        prev_booking_rev = (
            WorkshopBooking.objects.filter(
                created_at__gte=prev_30d,
                created_at__lt=last_30d,
                status__in=[
                WorkshopBooking.BookingStatus.CONFIRMED,
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            ],
            ).aggregate(total=Sum('total_amount'))['total']
            or Decimal('0')
        )
        prev_monthly_revenue = float(prev_order_rev + prev_booking_rev)
        revenue_growth_pct = (
            round(((monthly_revenue - prev_monthly_revenue) / prev_monthly_revenue) * 100.0, 1)
            if prev_monthly_revenue > 0
            else (100.0 if monthly_revenue > 0 else 0.0)
        )

        # 4. Transaction time series
        transaction_series = _build_transaction_series(range_key, now)

        # 5. Recent transactions (unified latest Payments + Orders/Bookings without Payment)
        recent_tx_items = []
        seen_order_ids = set()
        seen_booking_ids = set()

        recent_payments = (
            Payment.objects.select_related(
                'order', 'order__user', 'order__village',
                'booking', 'booking__user', 'booking__session__workshop',
            )
            .order_by('-created_at')[:12]
        )
        for p in recent_payments:
            if p.order_id:
                seen_order_ids.add(p.order_id)
                actor_name = p.order.user.full_name or p.order.recipient_name or p.order.user.email
                actor_email = p.order.user.email
                tx_type = 'ORDER'
                tx_type_label = 'Mua sản phẩm'
                ref_code = p.order.order_code or p.payment_code
                target_title = p.order.village.village_name if p.order.village_id else 'Đơn hàng thủ công'
                target_id = p.order_id
            elif p.booking_id:
                seen_booking_ids.add(p.booking_id)
                actor_name = p.booking.user.full_name or p.booking.contact_name or p.booking.user.email
                actor_email = p.booking.user.email
                tx_type = 'WORKSHOP'
                tx_type_label = 'Đặt workshop'
                ref_code = p.booking.booking_code or p.payment_code
                target_title = (
                    p.booking.session.workshop.workshop_name
                    if p.booking.session_id and p.booking.session.workshop_id
                    else 'Trải nghiệm Workshop'
                )
                target_id = p.booking_id
            else:
                continue

            recent_tx_items.append({
                'id': f'pay-{p.payment_id}',
                'code': ref_code,
                'payment_code': p.payment_code,
                'actor_name': actor_name,
                'actor_email': actor_email,
                'transaction_type': tx_type,
                'transaction_type_label': tx_type_label,
                'target_title': target_title,
                'amount': float(p.amount or 0),
                'payment_method': _format_payment_method(p.payment_method),
                'status': _normalize_tx_status(p.status),
                'raw_status': p.status,
                'created_at': (p.paid_at or p.created_at).isoformat(),
                'target_id': target_id,
            })

        # Fill remaining slots from recent Orders/Bookings that don't have a Payment record (e.g. COD)
        if len(recent_tx_items) < 8:
            extra_orders = (
                Order.objects.select_related('user', 'village')
                .exclude(order_id__in=seen_order_ids)
                .order_by('-created_at')[:8]
            )
            for o in extra_orders:
                st = (
                    'REFUNDED'
                    if o.payment_status in (Order.PaymentStatus.REFUNDED, Order.PaymentStatus.PARTIALLY_REFUNDED)
                    else 'SUCCESS'
                    if o.payment_status == Order.PaymentStatus.PAID or o.status == Order.OrderStatus.COMPLETED
                    else 'FAILED'
                    if o.status == Order.OrderStatus.CANCELLED
                    else 'PENDING'
                )
                recent_tx_items.append({
                    'id': f'ord-{o.order_id}',
                    'code': o.order_code,
                    'payment_code': o.order_code,
                    'actor_name': o.user.full_name or o.recipient_name or o.user.email,
                    'actor_email': o.user.email,
                    'transaction_type': 'ORDER',
                    'transaction_type_label': 'Mua sản phẩm',
                    'target_title': o.village.village_name if o.village_id else 'Đơn hàng thủ công',
                    'amount': float(o.total_amount or 0),
                    'payment_method': _format_payment_method(o.payment_method),
                    'status': st,
                    'raw_status': o.status,
                    'created_at': o.created_at.isoformat(),
                    'target_id': o.order_id,
                })

            extra_bookings = (
                WorkshopBooking.objects.select_related('user', 'session__workshop')
                .exclude(booking_id__in=seen_booking_ids)
                .order_by('-created_at')[:8]
            )
            for b in extra_bookings:
                st = (
                    'SUCCESS'
                    if b.status in (
                        WorkshopBooking.BookingStatus.CONFIRMED,
                        WorkshopBooking.BookingStatus.CHECKED_IN,
                        WorkshopBooking.BookingStatus.NO_SHOW,
                    )
                    else 'FAILED'
                    if b.status == WorkshopBooking.BookingStatus.CANCELLED
                    else 'PENDING'
                )
                recent_tx_items.append({
                    'id': f'bk-{b.booking_id}',
                    'code': b.booking_code,
                    'payment_code': b.booking_code,
                    'actor_name': b.user.full_name or b.contact_name or b.user.email,
                    'actor_email': b.user.email,
                    'transaction_type': 'WORKSHOP',
                    'transaction_type_label': 'Đặt workshop',
                    'target_title': (
                        b.session.workshop.workshop_name
                        if b.session_id and b.session.workshop_id
                        else 'Trải nghiệm Workshop'
                    ),
                    'amount': float(b.total_amount or 0),
                    'payment_method': 'VNPay QR',
                    'status': st,
                    'raw_status': b.status,
                    'created_at': b.created_at.isoformat(),
                    'target_id': b.booking_id,
                })

        recent_tx_items.sort(key=lambda x: x['created_at'], reverse=True)
        recent_transactions = recent_tx_items[:8]

        # 6. Recent Admin Moderation Activities (real pending records sorted newest first)
        activities = []

        for v_pending in (
            CraftVillage.objects.select_related('manager_user')
            .filter(status=CraftVillage.VillageStatus.PENDING)
            .order_by('-created_at')[:4]
        ):
            activities.append({
                'id': f'village-{v_pending.village_id}',
                'kind': 'VILLAGE_PENDING',
                'title_prefix': 'Làng nghề mới chờ phê duyệt:',
                'subject': f'{v_pending.village_name} ({v_pending.province})',
                'created_at': v_pending.created_at.isoformat(),
                'action_label': 'Kiểm duyệt',
                'action_variant': 'primary',
                'target_section': 'villages',
                'target_id': v_pending.village_id,
            })

        for prod in (
            Product.objects.select_related('village')
            .filter(status=Product.ProductStatus.PENDING)
            .order_by('-created_at')[:4]
        ):
            activities.append({
                'id': f'prod-{prod.product_id}',
                'kind': 'PRODUCT_PENDING',
                'title_prefix': 'Sản phẩm mới chờ kiểm duyệt:',
                'subject': prod.product_name,
                'created_at': prod.created_at.isoformat(),
                'action_label': 'Kiểm duyệt',
                'action_variant': 'primary',
                'target_section': 'products',
                'target_id': prod.product_id,
            })

        for ws in (
            Workshop.objects.select_related('village')
            .filter(status=Workshop.WorkshopStatus.PENDING)
            .order_by('-created_at')[:4]
        ):
            activities.append({
                'id': f'ws-{ws.workshop_id}',
                'kind': 'WORKSHOP_PENDING',
                'title_prefix': 'Workshop mới chờ kiểm duyệt:',
                'subject': ws.workshop_name,
                'created_at': ws.created_at.isoformat(),
                'action_label': 'Kiểm duyệt',
                'action_variant': 'primary',
                'target_section': 'workshops',
                'target_id': ws.workshop_id,
            })

        for rf in (
            Refund.objects.select_related('payment', 'requested_by')
            .filter(status__in=[Refund.RefundStatus.REQUESTED, Refund.RefundStatus.PROCESSING])
            .order_by('-requested_at')[:4]
        ):
            activities.append({
                'id': f'refund-{rf.refund_id}',
                'kind': 'REFUND_PENDING',
                'title_prefix': 'Giao dịch cần xử lý hoàn tiền:',
                'subject': f'Yêu cầu {rf.refund_code} ({int(rf.amount_requested):,} ₫)',
                'created_at': rf.requested_at.isoformat(),
                'action_label': 'Xử lý',
                'action_variant': 'clay',
                'target_section': 'transactions',
                'target_id': rf.refund_id,
            })

        pending_support_requests = SupportRequest.objects.filter(
            status__in=[SupportRequest.Status.PENDING, SupportRequest.Status.IN_PROGRESS]
        ).count()

        for sup in (
            SupportRequest.objects.select_related('user')
            .filter(status__in=[SupportRequest.Status.PENDING, SupportRequest.Status.IN_PROGRESS])
            .order_by('-created_at')[:4]
        ):
            activities.append({
                'id': f'support-{sup.request_id}',
                'kind': 'SUPPORT_PENDING',
                'title_prefix': 'Yêu cầu hỗ trợ người dùng:',
                'subject': f'{sup.ticket_code} · {sup.subject}',
                'created_at': sup.created_at.isoformat(),
                'action_label': 'Hỗ trợ',
                'action_variant': 'clay',
                'target_section': 'support',
                'target_id': sup.request_id,
            })

        activities.sort(key=lambda x: x['created_at'], reverse=True)
        recent_activities = activities[:6]

        total_pending = (
            villages_pending
            + products_pending
            + workshops_pending
            + pending_refunds
            + pending_support_requests
        )

        return api_success(
            data={
                'range': range_key,
                'updated_at': now.isoformat(),
                'kpis': {
                    'total_accounts': total_accounts,
                    'new_accounts_month': new_accounts_month,
                    'account_growth_pct': account_growth_pct,
                    'total_artisans': total_artisans,
                    'pending_artisans': pending_artisans,
                    'total_villages': villages_approved,
                    'pending_villages': villages_pending,
                    'approved_products': products_visible,
                    'approved_workshops': workshops_active,
                    'total_transactions': total_transactions,
                    'monthly_successful_transactions': monthly_successful_transactions,
                    'transaction_growth_pct': transaction_growth_pct,
                    'total_revenue': total_revenue,
                    'order_revenue': float(paid_order_rev),
                    'workshop_revenue': float(paid_booking_rev),
                    'monthly_revenue': monthly_revenue,
                    'revenue_growth_pct': revenue_growth_pct,
                },
                'transaction_series': transaction_series,
                'role_distribution': role_distribution,
                'content_stats': {
                    'villages_approved': villages_approved,
                    'villages_pending': villages_pending,
                    'products_visible': products_visible,
                    'products_pending': products_pending,
                    'workshops_active': workshops_active,
                    'workshops_pending': workshops_pending,
                    'total_reviews': total_reviews,
                },
                'recent_transactions': recent_transactions,
                'recent_activities': recent_activities,
                'sidebar_badges': {
                    'artisans': pending_artisans,
                    'villages': villages_pending,
                    'products': products_pending,
                    'workshops': workshops_pending,
                    'transactions': pending_refunds,
                    'support_requests': pending_support_requests,
                    'total_pending': total_pending,
                },
            },
            message='Lấy dữ liệu tổng quan hệ thống thành công',
        )


ROLE_DISPLAY_LABELS = {
    Role.RoleCode.TOURIST: 'Du khách',
    Role.RoleCode.CRAFT_VILLAGE: 'Làng nghề',
    Role.RoleCode.ADMIN: 'Quản trị viên',
}


def _serialize_admin_user(u: User) -> dict:
    user_role = next(iter(u.user_roles.all()), None)
    role_code = user_role.role.role_code if user_role and user_role.role_id else Role.RoleCode.TOURIST
    role_name = ROLE_DISPLAY_LABELS.get(role_code, role_code)

    managed_village = getattr(u, 'managed_village', None)

    return {
        'user_id': u.user_id,
        'email': u.email,
        'full_name': u.full_name,
        'phone': u.phone,
        'gender': u.gender,
        'birth_date': u.birth_date.isoformat() if u.birth_date else None,
        'address': u.address,
        'avatar_url': u.avatar_url,
        'status': u.status,
        'role_code': role_code,
        'role_name': role_name,
        'email_verified': bool(u.email_verified_at),
        'email_verified_at': u.email_verified_at.isoformat() if u.email_verified_at else None,
        'last_login': u.last_login.isoformat() if u.last_login else None,
        'created_at': u.created_at.isoformat() if u.created_at else None,
        'orders_count': getattr(u, 'orders_count', 0),
        'bookings_count': getattr(u, 'bookings_count', 0),
        'reviews_count': getattr(u, 'reviews_count', 0),
        'managed_village_name': managed_village.village_name if managed_village else None,
        'managed_village_status': managed_village.status if managed_village else None,
    }


class AdminUserListView(APIView):
    """
    GET /api/v1/admin/users/?search=&role=&status=&ordering=
    List non-admin user accounts (TOURIST & CRAFT_VILLAGE) with live summary metrics.
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        search = (request.query_params.get('search') or '').strip()
        role_filter = (request.query_params.get('role') or 'ALL').upper().strip()
        status_filter = (request.query_params.get('status') or 'ALL').upper().strip()
        ordering = (request.query_params.get('ordering') or 'newest').lower().strip()

        now = timezone.now()
        last_30d = now - timedelta(days=30)

        non_admin_base = User.objects.exclude(
            user_roles__role__role_code=Role.RoleCode.ADMIN
        )

        # Live summary across non-admin accounts only
        summary = {
            'total': non_admin_base.count(),
            'active': non_admin_base.filter(status=User.UserStatus.ACTIVE).count(),
            'inactive': non_admin_base.filter(status=User.UserStatus.INACTIVE).count(),
            'suspended': non_admin_base.filter(status=User.UserStatus.SUSPENDED).count(),
            'tourists': non_admin_base.filter(
                user_roles__role__role_code=Role.RoleCode.TOURIST
            ).count(),
            'craft_villages': non_admin_base.filter(
                user_roles__role__role_code=Role.RoleCode.CRAFT_VILLAGE
            ).count(),
            'admins': 0,
            'new_30d': non_admin_base.filter(created_at__gte=last_30d).count(),
        }

        qs = (
            non_admin_base.select_related('managed_village')
            .prefetch_related('user_roles__role')
            .annotate(
                orders_count=Count('orders', distinct=True),
                bookings_count=Count('bookings', distinct=True),
                reviews_count=Count('reviews', distinct=True),
            )
        )

        if search:
            qs = qs.filter(
                Q(full_name__icontains=search)
                | Q(email__icontains=search)
                | Q(phone__icontains=search)
            )

        if role_filter in (Role.RoleCode.TOURIST, Role.RoleCode.CRAFT_VILLAGE):
            qs = qs.filter(user_roles__role__role_code=role_filter)

        if status_filter in (User.UserStatus.ACTIVE, User.UserStatus.INACTIVE, User.UserStatus.SUSPENDED):
            qs = qs.filter(status=status_filter)

        if ordering == 'oldest':
            qs = qs.order_by('created_at')
        elif ordering == 'name_asc':
            qs = qs.order_by('full_name', '-created_at')
        elif ordering == 'last_login':
            qs = qs.order_by('-last_login', '-created_at')
        else:
            qs = qs.order_by('-created_at')

        users_data = [_serialize_admin_user(u) for u in qs]
        return api_success(
            data={
                'summary': summary,
                'users': users_data,
            },
            message='Lấy danh sách tài khoản thành công',
        )


class AdminUserDetailUpdateView(APIView):
    """
    GET /api/v1/admin/users/<user_id>/ - Detailed user profile, stats & recent activity
    PATCH /api/v1/admin/users/<user_id>/ - Update non-admin user status only
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def _get_non_admin_user(self, user_id: int):
        target = (
            User.objects.select_related('managed_village')
            .prefetch_related('user_roles__role')
            .annotate(
                orders_count=Count('orders', distinct=True),
                bookings_count=Count('bookings', distinct=True),
                reviews_count=Count('reviews', distinct=True),
            )
            .filter(user_id=user_id)
            .first()
        )
        if not target:
            return None, api_error(message='Không tìm thấy tài khoản người dùng.', status_code=404)

        current_role_obj = next(iter(target.user_roles.all()), None)
        current_role_code = (
            current_role_obj.role.role_code
            if current_role_obj and current_role_obj.role_id
            else Role.RoleCode.TOURIST
        )
        if current_role_code == Role.RoleCode.ADMIN:
            return None, api_error(
                message='Không được phép xem hoặc chỉnh sửa tài khoản Quản trị viên tại màn hình này.',
                status_code=403,
            )
        return target, None

    def get(self, request, user_id: int):
        target, err = self._get_non_admin_user(user_id)
        if err:
            return err

        base = _serialize_admin_user(target)

        # Exact net spending calculation:
        # Include actually paid orders (PAID / PARTIALLY_REFUNDED / COMPLETED / successful Payment)
        # and paid workshop bookings (CONFIRMED / COMPLETED / NO_SHOW / successful Payment),
        # then subtract completed refunds (and full amount for REFUNDED items without Refund rows).
        user_orders = list(
            Order.objects.filter(user=target)
            .prefetch_related('payments__refunds')
            .order_by('-created_at')
        )
        orders_net_spent = Decimal('0')
        total_refunded = Decimal('0')
        for o in user_orders:
            order_payments = list(o.payments.all())
            has_paid_payment = any(
                p.status
                in (
                    Payment.PaymentRecordStatus.SUCCESS,
                    Payment.PaymentRecordStatus.PARTIALLY_REFUNDED,
                    Payment.PaymentRecordStatus.REFUNDED,
                )
                for p in order_payments
            )
            was_paid = (
                o.payment_status
                in (
                    Order.PaymentStatus.PAID,
                    Order.PaymentStatus.PARTIALLY_REFUNDED,
                    Order.PaymentStatus.REFUNDED,
                )
                or o.status == Order.OrderStatus.COMPLETED
                or has_paid_payment
            )
            if not was_paid:
                continue

            gross = Decimal(str(o.total_amount or 0))
            completed_refund = Decimal('0')
            for p in order_payments:
                for rf in p.refunds.all():
                    if rf.status == Refund.RefundStatus.COMPLETED:
                        completed_refund += Decimal(
                            str(rf.amount_approved if rf.amount_approved is not None else rf.amount_requested or 0)
                        )

            if o.payment_status == Order.PaymentStatus.REFUNDED and completed_refund <= 0:
                completed_refund = gross

            refund_capped = min(gross, completed_refund)
            total_refunded += refund_capped
            orders_net_spent += max(Decimal('0'), gross - refund_capped)

        user_bookings = list(
            WorkshopBooking.objects.filter(user=target)
            .prefetch_related('payments__refunds')
            .order_by('-created_at')
        )
        bookings_net_spent = Decimal('0')
        for b in user_bookings:
            booking_payments = list(b.payments.all())
            has_paid_payment = any(
                p.status
                in (
                    Payment.PaymentRecordStatus.SUCCESS,
                    Payment.PaymentRecordStatus.PARTIALLY_REFUNDED,
                    Payment.PaymentRecordStatus.REFUNDED,
                )
                for p in booking_payments
            )
            was_paid = (
                b.status
                in (
                    WorkshopBooking.BookingStatus.CONFIRMED,
                    WorkshopBooking.BookingStatus.CHECKED_IN,
                    WorkshopBooking.BookingStatus.NO_SHOW,
                )
                or has_paid_payment
            )
            if not was_paid:
                continue

            gross = Decimal(str(b.total_amount or 0))
            completed_refund = Decimal('0')
            has_full_refunded_payment = False
            for p in booking_payments:
                if p.status == Payment.PaymentRecordStatus.REFUNDED:
                    has_full_refunded_payment = True
                for rf in p.refunds.all():
                    if rf.status == Refund.RefundStatus.COMPLETED:
                        completed_refund += Decimal(
                            str(rf.amount_approved if rf.amount_approved is not None else rf.amount_requested or 0)
                        )

            if has_full_refunded_payment and completed_refund <= 0:
                completed_refund = gross

            refund_capped = min(gross, completed_refund)
            total_refunded += refund_capped
            bookings_net_spent += max(Decimal('0'), gross - refund_capped)

        favorites_count = Favorite.objects.filter(user=target).count()

        recent_orders = (
            Order.objects.select_related('village')
            .filter(user=target)
            .order_by('-created_at')[:5]
        )
        recent_bookings = (
            WorkshopBooking.objects.select_related('session__workshop')
            .filter(user=target)
            .order_by('-created_at')[:5]
        )

        recent_activities = []
        for o in recent_orders:
            recent_activities.append({
                'id': f'ord-{o.order_id}',
                'type': 'ORDER',
                'code': o.order_code,
                'title': o.village.village_name if o.village_id else 'Đơn hàng thủ công',
                'amount': float(o.total_amount or 0),
                'status': o.status,
                'payment_status': o.payment_status,
                'created_at': o.created_at.isoformat(),
            })
        for b in recent_bookings:
            ws_name = (
                b.session.workshop.workshop_name
                if b.session_id and b.session.workshop_id
                else 'Trải nghiệm Workshop'
            )
            recent_activities.append({
                'id': f'bk-{b.booking_id}',
                'type': 'WORKSHOP',
                'code': b.booking_code,
                'title': ws_name,
                'amount': float(b.total_amount or 0),
                'status': b.status,
                'payment_status': 'PAID'
                if b.status in (
                    WorkshopBooking.BookingStatus.CONFIRMED,
                    WorkshopBooking.BookingStatus.CHECKED_IN,
                    WorkshopBooking.BookingStatus.NO_SHOW,
                )
                else 'UNPAID',
                'created_at': b.created_at.isoformat(),
            })
        recent_activities.sort(key=lambda item: item['created_at'], reverse=True)

        managed_village = getattr(target, 'managed_village', None)
        managed_village_info = None
        if managed_village:
            managed_village_info = {
                'village_id': managed_village.village_id,
                'village_name': managed_village.village_name,
                'province': managed_village.province,
                'status': managed_village.status,
                'products_count': Product.objects.filter(village=managed_village).count(),
                'workshops_count': Workshop.objects.filter(village=managed_village).count(),
            }

        # Detect real suspicious / anomalous signals from DB records
        now = timezone.now()
        suspicious_activities = []
        role_code = base.get('role_code', Role.RoleCode.TOURIST)

        if target.status == User.UserStatus.SUSPENDED:
            suspicious_activities.append({
                'id': 'acct-suspended',
                'severity': 'HIGH',
                'title': 'Tài khoản đang bị khóa',
                'detail': 'Tài khoản hiện ở trạng thái tạm khóa và toàn bộ phiên đăng nhập đã bị thu hồi.',
                'detected_at': (target.updated_at or now).isoformat(),
            })

        if role_code == Role.RoleCode.CRAFT_VILLAGE and managed_village:
            rejected_products = Product.objects.filter(
                village=managed_village, status=Product.ProductStatus.REJECTED
            )
            rej_prod_count = rejected_products.count()
            if rej_prod_count > 0:
                latest_rp = rejected_products.order_by('-updated_at').first()
                suspicious_activities.append({
                    'id': 'village-rejected-products',
                    'severity': 'HIGH' if rej_prod_count >= 3 else 'MEDIUM',
                    'title': f'Có {rej_prod_count} sản phẩm bị từ chối kiểm duyệt',
                    'detail': f'Làng nghề "{managed_village.village_name}" có {rej_prod_count} sản phẩm không đạt tiêu chuẩn hiển thị.',
                    'detected_at': (latest_rp.updated_at if latest_rp else now).isoformat(),
                })

            rejected_ws = Workshop.objects.filter(
                village=managed_village, status=Workshop.WorkshopStatus.REJECTED
            )
            rej_ws_count = rejected_ws.count()
            if rej_ws_count > 0:
                latest_rw = rejected_ws.order_by('-updated_at').first()
                suspicious_activities.append({
                    'id': 'village-rejected-workshops',
                    'severity': 'HIGH' if rej_ws_count >= 2 else 'MEDIUM',
                    'title': f'Có {rej_ws_count} workshop bị từ chối kiểm duyệt',
                    'detail': f'Làng nghề "{managed_village.village_name}" có lịch trải nghiệm bị từ chối phê duyệt.',
                    'detected_at': (latest_rw.updated_at if latest_rw else now).isoformat(),
                })

            village_cancelled_orders = Order.objects.filter(
                village=managed_village, status=Order.OrderStatus.CANCELLED
            )
            vc_count = village_cancelled_orders.count()
            if vc_count >= 3:
                latest_vc = village_cancelled_orders.order_by('-updated_at').first()
                suspicious_activities.append({
                    'id': 'village-cancelled-orders',
                    'severity': 'HIGH' if vc_count >= 6 else 'MEDIUM',
                    'title': f'Nhiều đơn hàng tại làng nghề bị hủy ({vc_count} đơn)',
                    'detail': 'Tỷ lệ đơn hàng hủy bất thường cần rà soát chất lượng giao hàng và tồn kho.',
                    'detected_at': (latest_vc.updated_at if latest_vc else now).isoformat(),
                })
        else:
            user_orders_qs = Order.objects.filter(user=target)
            user_bookings_qs = WorkshopBooking.objects.filter(user=target)
            total_orders = user_orders_qs.count()
            cancelled_orders = user_orders_qs.filter(status=Order.OrderStatus.CANCELLED).count()
            total_bookings = user_bookings_qs.count()
            cancelled_bookings = user_bookings_qs.filter(
                status__in=[
                    WorkshopBooking.BookingStatus.CANCELLED,
                    WorkshopBooking.BookingStatus.NO_SHOW,
                ]
            ).count()
            total_tx = total_orders + total_bookings
            total_cancelled = cancelled_orders + cancelled_bookings

            if total_cancelled >= 2 and (total_cancelled >= 3 or (total_tx > 0 and (total_cancelled / total_tx) >= 0.4)):
                cancel_rate = int(round((total_cancelled / max(total_tx, 1)) * 100))
                latest_cancel_o = user_orders_qs.filter(status=Order.OrderStatus.CANCELLED).order_by('-updated_at').first()
                latest_cancel_b = user_bookings_qs.filter(
                    status__in=[
                        WorkshopBooking.BookingStatus.CANCELLED,
                        WorkshopBooking.BookingStatus.NO_SHOW,
                    ]
                ).order_by('-updated_at').first()
                latest_dt = max(
                    [d for d in [latest_cancel_o.updated_at if latest_cancel_o else None, latest_cancel_b.updated_at if latest_cancel_b else None] if d],
                    default=now,
                )
                suspicious_activities.append({
                    'id': 'high-cancellation',
                    'severity': 'HIGH' if (total_cancelled >= 4 or cancel_rate >= 60) else 'MEDIUM',
                    'title': f'Tỷ lệ hủy đơn / workshop cao ({cancel_rate}%)',
                    'detail': f'Đã hủy {cancelled_orders} đơn hàng và {cancelled_bookings} lượt đặt workshop trên tổng {total_tx} giao dịch.',
                    'detected_at': latest_dt.isoformat(),
                })

            refunds_qs = Refund.objects.filter(requested_by=target).exclude(
                status=Refund.RefundStatus.DRAFT
            )
            rejected_refunds = refunds_qs.filter(status=Refund.RefundStatus.REJECTED).count()
            total_refunds = refunds_qs.count()
            if rejected_refunds > 0:
                latest_rf = refunds_qs.filter(status=Refund.RefundStatus.REJECTED).order_by('-requested_at').first()
                suspicious_activities.append({
                    'id': 'rejected-refunds',
                    'severity': 'HIGH',
                    'title': f'Có {rejected_refunds} yêu cầu hoàn tiền bị từ chối',
                    'detail': f'Tài khoản đã gửi tổng cộng {total_refunds} yêu cầu hoàn tiền, trong đó {rejected_refunds} yêu cầu không hợp lệ.',
                    'detected_at': (latest_rf.requested_at if latest_rf else now).isoformat(),
                })
            elif total_refunds >= 2:
                latest_rf = refunds_qs.order_by('-requested_at').first()
                suspicious_activities.append({
                    'id': 'frequent-refunds',
                    'severity': 'MEDIUM',
                    'title': f'Gửi nhiều yêu cầu hoàn tiền ({total_refunds} lần)',
                    'detail': 'Tần suất yêu cầu hoàn tiền cao hơn mức thông thường, cần lưu ý khi duyệt hoàn tiền tiếp theo.',
                    'detected_at': (latest_rf.requested_at if latest_rf else now).isoformat(),
                })

            failed_payments = Payment.objects.filter(
                Q(order__user=target) | Q(booking__user=target),
                status=Payment.PaymentRecordStatus.FAILED,
            )
            failed_pay_count = failed_payments.count()
            if failed_pay_count >= 2:
                latest_fp = failed_payments.order_by('-created_at').first()
                suspicious_activities.append({
                    'id': 'failed-payments',
                    'severity': 'HIGH' if failed_pay_count >= 4 else 'MEDIUM',
                    'title': f'Nhiều giao dịch thanh toán thất bại ({failed_pay_count} lần)',
                    'detail': 'Phát hiện nhiều phiên thanh toán không thành công liên tiếp, cần theo dõi dấu hiệu bất thường.',
                    'detected_at': (latest_fp.created_at if latest_fp else now).isoformat(),
                })

            hidden_reviews = Review.objects.filter(user=target, status=Review.ReviewStatus.HIDDEN)
            hidden_rev_count = hidden_reviews.count()
            if hidden_rev_count > 0:
                latest_hr = hidden_reviews.order_by('-updated_at').first()
                suspicious_activities.append({
                    'id': 'hidden-reviews',
                    'severity': 'HIGH',
                    'title': f'Có {hidden_rev_count} đánh giá bị ẩn do vi phạm',
                    'detail': 'Tài khoản từng có nội dung đánh giá bị Quản trị viên ẩn khỏi hệ thống.',
                    'detected_at': (latest_hr.updated_at if latest_hr else now).isoformat(),
                })

            burst_reviews = Review.objects.filter(
                user=target, created_at__gte=now - timedelta(hours=24)
            )
            if burst_reviews.count() >= 3:
                latest_br = burst_reviews.order_by('-created_at').first()
                suspicious_activities.append({
                    'id': 'review-burst',
                    'severity': 'MEDIUM',
                    'title': f'Gửi {burst_reviews.count()} đánh giá trong 24 giờ qua',
                    'detail': 'Hoạt động đánh giá dày đặc bất thường trong thời gian ngắn.',
                    'detected_at': (latest_br.created_at if latest_br else now).isoformat(),
                })

        recent_support_7d = SupportRequest.objects.filter(
            user=target, created_at__gte=now - timedelta(days=7)
        )
        if recent_support_7d.count() >= 3:
            latest_sr = recent_support_7d.order_by('-created_at').first()
            suspicious_activities.append({
                'id': 'frequent-support',
                'severity': 'LOW',
                'title': f'Gửi {recent_support_7d.count()} yêu cầu hỗ trợ trong 7 ngày',
                'detail': 'Tần suất gửi ticket hỗ trợ cao, cần kiểm tra tránh spam yêu cầu.',
                'detected_at': (latest_sr.created_at if latest_sr else now).isoformat(),
            })

        if not target.email_verified_at and (
            base.get('orders_count', 0) > 0
            or base.get('bookings_count', 0) > 0
            or recent_support_7d.exists()
        ):
            suspicious_activities.append({
                'id': 'unverified-active',
                'severity': 'LOW',
                'title': 'Chưa xác thực email nhưng đã phát sinh hoạt động',
                'detail': 'Tài khoản chưa hoàn tất xác thực email, cần cân nhắc xác minh khi phát sinh tranh chấp.',
                'detected_at': (target.last_login or target.created_at or now).isoformat(),
            })

        severity_order = {'HIGH': 0, 'MEDIUM': 1, 'LOW': 2}
        suspicious_activities.sort(key=lambda item: severity_order.get(item['severity'], 3))

        if any(a['severity'] == 'HIGH' for a in suspicious_activities):
            risk_level = 'HIGH'
        elif any(a['severity'] == 'MEDIUM' for a in suspicious_activities):
            risk_level = 'MEDIUM'
        elif any(a['severity'] == 'LOW' for a in suspicious_activities):
            risk_level = 'LOW'
        else:
            risk_level = 'SAFE'

        all_user_support_qs = SupportRequest.objects.filter(user=target).order_by('-created_at')
        total_support_requests_count = all_user_support_qs.count()
        open_support_reqs = all_user_support_qs.filter(
            status__in=[SupportRequest.Status.PENDING, SupportRequest.Status.IN_PROGRESS]
        )
        pending_support_requests = [
            {
                'request_id': sr.request_id,
                'ticket_code': sr.ticket_code,
                'category': sr.category,
                'category_label': sr.get_category_display(),
                'subject': sr.subject,
                'requested_email': sr.requested_email,
                'status': sr.status,
                'status_label': sr.get_status_display(),
                'created_at': sr.created_at.isoformat() if sr.created_at else None,
            }
            for sr in open_support_reqs
        ]

        detail = {
            **base,
            'password_changed_at': target.password_changed_at.isoformat() if target.password_changed_at else None,
            'updated_at': target.updated_at.isoformat() if target.updated_at else None,
            'favorites_count': favorites_count,
            'total_spent': float(orders_net_spent + bookings_net_spent),
            'spent_breakdown': {
                'orders_spent': float(orders_net_spent),
                'bookings_spent': float(bookings_net_spent),
                'refunded_total': float(total_refunded),
            },
            'managed_village_info': managed_village_info,
            'recent_activities': recent_activities[:5],
            'risk_level': risk_level,
            'suspicious_activities': suspicious_activities,
            'pending_support_requests': pending_support_requests,
            'total_support_requests_count': total_support_requests_count,
        }
        return api_success(data=detail, message='Lấy chi tiết tài khoản thành công')

    def patch(self, request, user_id: int):
        target, err = self._get_non_admin_user(user_id)
        if err:
            return err

        if 'role_code' in request.data and request.data.get('role_code') is not None:
            return api_error(
                message='Chức năng thay đổi hoặc nâng quyền vai trò không được hỗ trợ tại đây.',
                status_code=400,
            )

        new_status = request.data.get('status')
        if new_status is None:
            return api_error(message='Vui lòng chọn trạng thái tài khoản cần cập nhật.', status_code=400)

        new_status = str(new_status).upper().strip()
        valid_statuses = {
            User.UserStatus.ACTIVE,
            User.UserStatus.INACTIVE,
            User.UserStatus.SUSPENDED,
        }
        if new_status not in valid_statuses:
            return api_error(message='Trạng thái tài khoản không hợp lệ.', status_code=400)

        with transaction.atomic():
            if new_status != target.status:
                if new_status == User.UserStatus.SUSPENDED:
                    target.suspend(revoke_tokens=True)
                else:
                    target.status = new_status
                    target.save(update_fields=['status', 'updated_at'])

        refreshed = (
            User.objects.select_related('managed_village')
            .prefetch_related('user_roles__role')
            .annotate(
                orders_count=Count('orders', distinct=True),
                bookings_count=Count('bookings', distinct=True),
                reviews_count=Count('reviews', distinct=True),
            )
            .get(user_id=target.user_id)
        )

        return api_success(
            data=_serialize_admin_user(refreshed),
            message='Cập nhật trạng thái tài khoản thành công!',
        )
