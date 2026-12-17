"""
Admin Craft Villages Supervision & Approval API Views.
Strictly restricted to authenticated users with the ADMIN role.
Policy:
  - CRAFT_VILLAGE users register their account and complete village onboarding,
    which stores the village directly in `craft_villages` with status=PENDING.
  - Administrators supervise all villages (PENDING, ACTIVE, INACTIVE, REJECTED),
    review pending village profiles (APPROVE -> ACTIVE or REJECT -> REJECTED with note),
    and toggle display status (ACTIVE <-> INACTIVE) without editing village profile content.
"""

from decimal import Decimal

from django.db.models import Avg, Count, Q
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

# pyrefly: ignore [missing-import]
from apps.accounts.models import User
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
from apps.reviews.models import Review
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage, CraftVillageDetail
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop, WorkshopSession


def _compute_village_financials(village: CraftVillage) -> dict:
    """
    Compute exact net revenue (paid/completed minus completed refunds) and
    detailed order/booking breakdowns for a craft village.
    """
    orders = list(
        Order.objects.select_related('user')
        .filter(village=village)
        .prefetch_related('payments__refunds')
        .order_by('-created_at')
    )
    orders_rev = Decimal('0')
    refunded_total = Decimal('0')
    orders_completed = 0
    orders_pending = 0
    orders_cancelled = 0

    for o in orders:
        if o.status == Order.OrderStatus.COMPLETED:
            orders_completed += 1
        elif o.status == Order.OrderStatus.CANCELLED:
            orders_cancelled += 1
        else:
            orders_pending += 1

        order_payments = list(o.payments.all())
        has_paid_pay = any(
            p.status in (
                Payment.PaymentRecordStatus.SUCCESS,
                Payment.PaymentRecordStatus.PARTIALLY_REFUNDED,
                Payment.PaymentRecordStatus.REFUNDED,
            )
            for p in order_payments
        )
        was_paid = (
            o.payment_status in (
                Order.PaymentStatus.PAID,
                Order.PaymentStatus.PARTIALLY_REFUNDED,
                Order.PaymentStatus.REFUNDED,
            )
            or o.status == Order.OrderStatus.COMPLETED
            or has_paid_pay
        )
        if not was_paid:
            continue
        gross = Decimal(str(o.total_amount or 0))
        refunded = Decimal('0')
        for p in order_payments:
            for rf in p.refunds.all():
                if rf.status == Refund.RefundStatus.COMPLETED:
                    refunded += Decimal(
                        str(rf.amount_approved if rf.amount_approved is not None else rf.amount_requested or 0)
                    )
        if o.payment_status == Order.PaymentStatus.REFUNDED and refunded <= 0:
            refunded = gross
        capped = min(gross, refunded)
        refunded_total += capped
        orders_rev += max(Decimal('0'), gross - capped)

    bookings = list(
        WorkshopBooking.objects.select_related('user', 'session__workshop')
        .filter(session__workshop__village=village)
        .prefetch_related('payments__refunds')
        .order_by('-created_at')
    )
    bookings_rev = Decimal('0')
    bookings_confirmed = 0
    bookings_cancelled = 0

    for b in bookings:
        if b.status in (
            WorkshopBooking.BookingStatus.CONFIRMED,
            WorkshopBooking.BookingStatus.CHECKED_IN,
        ):
            bookings_confirmed += 1
        elif b.status in (
            WorkshopBooking.BookingStatus.CANCELLED,
            WorkshopBooking.BookingStatus.NO_SHOW,
        ):
            bookings_cancelled += 1

        b_payments = list(b.payments.all())
        has_paid_pay = any(
            p.status in (
                Payment.PaymentRecordStatus.SUCCESS,
                Payment.PaymentRecordStatus.PARTIALLY_REFUNDED,
                Payment.PaymentRecordStatus.REFUNDED,
            )
            for p in b_payments
        )
        was_paid = (
            b.status in (
                WorkshopBooking.BookingStatus.CONFIRMED,
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            )
            or has_paid_pay
        )
        if not was_paid:
            continue
        gross = Decimal(str(b.total_amount or 0))
        refunded = Decimal('0')
        has_full_refund = False
        for p in b_payments:
            if p.status == Payment.PaymentRecordStatus.REFUNDED:
                has_full_refund = True
            for rf in p.refunds.all():
                if rf.status == Refund.RefundStatus.COMPLETED:
                    refunded += Decimal(
                        str(rf.amount_approved if rf.amount_approved is not None else rf.amount_requested or 0)
                    )
        if has_full_refund and refunded <= 0:
            refunded = gross
        capped = min(gross, refunded)
        refunded_total += capped
        bookings_rev += max(Decimal('0'), gross - capped)

    return {
        'orders': orders,
        'bookings': bookings,
        'orders_revenue': float(orders_rev),
        'bookings_revenue': float(bookings_rev),
        'refunded_total': float(refunded_total),
        'total_revenue': float(orders_rev + bookings_rev),
        'orders_total': len(orders),
        'orders_completed': orders_completed,
        'orders_pending': orders_pending,
        'orders_cancelled': orders_cancelled,
        'bookings_total': len(bookings),
        'bookings_confirmed': bookings_confirmed,
        'bookings_cancelled': bookings_cancelled,
        'transactions_count': len(orders) + len(bookings),
    }


def _serialize_manager(user: User | None) -> dict | None:
    if not user:
        return None
    return {
        'user_id': user.user_id,
        'full_name': user.full_name or user.email,
        'email': user.email,
        'phone': user.phone,
        'avatar_url': user.avatar_url,
        'status': user.status,
        'last_login': user.last_login.isoformat() if user.last_login else None,
        'created_at': user.created_at.isoformat() if user.created_at else None,
    }


def _serialize_detail(detail: CraftVillageDetail | None) -> dict | None:
    if not detail:
        return None
    return {
        'tagline': detail.tagline or '',
        'heritage_badge': detail.heritage_badge or '',
        'founded_era': detail.founded_era or '',
        'about_headline': detail.about_headline or '',
        'craft_specialty': detail.craft_specialty or '',
        'craft_specialty_note': detail.craft_specialty_note or '',
        'location_highlight': detail.location_highlight or '',
        'signature_feature': detail.signature_feature or '',
        'signature_feature_note': detail.signature_feature_note or '',
        'best_visit_time': detail.best_visit_time or '',
        'opening_hours': detail.opening_hours or '',
        'travel_guide': detail.travel_guide or '',
        'nearby_landmarks': detail.nearby_landmarks or '',
    }


def _serialize_admin_village(v: CraftVillage, include_deep: bool = False) -> dict:
    detail_obj = getattr(v, 'detail', None)
    products_list = list(v.products.all())
    workshops_list = list(v.workshops.all())
    artisans_list = list(v.artisans.all())
    stories_list = list(v.stories.all())

    products_approved = sum(1 for p in products_list if p.status == Product.ProductStatus.APPROVED)
    products_pending = sum(1 for p in products_list if p.status == Product.ProductStatus.PENDING)
    workshops_approved = sum(1 for w in workshops_list if w.status == Workshop.WorkshopStatus.APPROVED)
    workshops_pending = sum(1 for w in workshops_list if w.status == Workshop.WorkshopStatus.PENDING)

    fin = _compute_village_financials(v)

    data = {
        'village_id': v.village_id,
        'village_name': v.village_name,
        'slug': v.slug,
        'description': v.description or '',
        'province': v.province,
        'district': v.district or '',
        'address': v.address or '',
        'latitude': float(v.latitude) if v.latitude is not None else None,
        'longitude': float(v.longitude) if v.longitude is not None else None,
        'cover_image_url': v.cover_image_url or '',
        'status': v.status,
        'moderation_note': v.moderation_note or '',
        'manager_user': _serialize_manager(v.manager_user),
        'detail': _serialize_detail(detail_obj),
        'craft_specialty': (detail_obj.craft_specialty if detail_obj else '') or '',
        'artisans_count': len(artisans_list),
        'products_count': len(products_list),
        'products_approved_count': products_approved,
        'products_pending_count': products_pending,
        'workshops_count': len(workshops_list),
        'workshops_approved_count': workshops_approved,
        'workshops_pending_count': workshops_pending,
        'stories_count': len(stories_list),
        'transactions_count': fin['transactions_count'],
        'total_revenue': fin['total_revenue'],
        'created_at': v.created_at.isoformat() if v.created_at else None,
        'updated_at': v.updated_at.isoformat() if v.updated_at else None,
    }

    if include_deep:
        review_agg = Review.objects.filter(
            Q(product__village=v) | Q(booking__session__workshop__village=v),
            status=Review.ReviewStatus.VISIBLE,
        ).aggregate(avg=Avg('rating'), cnt=Count('review_id'))

        data['metrics'] = {
            'orders_revenue': fin['orders_revenue'],
            'bookings_revenue': fin['bookings_revenue'],
            'refunded_total': fin['refunded_total'],
            'total_revenue': fin['total_revenue'],
            'orders_total': fin['orders_total'],
            'orders_completed': fin['orders_completed'],
            'orders_pending': fin['orders_pending'],
            'orders_cancelled': fin['orders_cancelled'],
            'bookings_total': fin['bookings_total'],
            'bookings_confirmed': fin['bookings_confirmed'],
            'bookings_cancelled': fin['bookings_cancelled'],
            'reviews_count': review_agg['cnt'] or 0,
            'avg_rating': round(float(review_agg['avg']), 1) if review_agg['avg'] is not None else 0.0,
        }

        data['artisans'] = [
            {
                'artisan_id': a.artisan_id,
                'display_name': a.display_name,
                'avatar_url': a.avatar_url or '',
                'bio': a.bio or '',
                'experience_years': a.experience_years or 0,
                'verification_status': a.verification_status,
                'verification_note': a.verification_note or '',
                'created_at': a.created_at.isoformat() if a.created_at else None,
            }
            for a in sorted(artisans_list, key=lambda x: x.created_at, reverse=True)
        ]

        data['products'] = [
            {
                'product_id': p.product_id,
                'product_name': p.product_name,
                'slug': p.slug,
                'category_name': p.category.category_name if p.category_id else '',
                'artisan_name': p.artisan.display_name if p.artisan_id else '',
                'base_price': float(p.base_price or 0),
                'variants_count': len(list(p.variants.all())),
                'cover_image_url': p.cover_image_url or '',
                'status': p.status,
                'moderation_note': p.moderation_note or '',
                'published_at': p.published_at.isoformat() if p.published_at else None,
                'created_at': p.created_at.isoformat() if p.created_at else None,
            }
            for p in sorted(products_list, key=lambda x: x.created_at, reverse=True)
        ]

        data['workshops'] = [
            {
                'workshop_id': w.workshop_id,
                'workshop_name': w.workshop_name,
                'slug': w.slug,
                'category_name': w.category.category_name if w.category_id else '',
                'artisan_name': w.artisan.display_name if w.artisan_id else '',
                'price_per_person': float(w.price_per_person or 0),
                'duration_minutes': w.duration_minutes or 0,
                'min_participants': w.min_participants or 1,
                'location_address': w.location_address or '',
                'sessions_count': len(list(w.sessions.all())),
                'open_sessions_count': sum(
                    1 for s in w.sessions.all() if s.status == WorkshopSession.SessionStatus.OPEN
                ),
                'cover_image_url': w.cover_image_url or '',
                'status': w.status,
                'created_at': w.created_at.isoformat() if w.created_at else None,
            }
            for w in sorted(workshops_list, key=lambda x: x.created_at, reverse=True)
        ]

        data['stories'] = [
            {
                'story_id': st.story_id,
                'title': st.title,
                'slug': st.slug,
                'summary': st.summary or '',
                'content': st.content or '',
                'artisan_name': st.artisan.display_name if st.artisan_id else '',
                'cover_image_url': st.cover_image_url or '',
                'status': st.status,
                'published_at': st.published_at.isoformat() if st.published_at else None,
                'created_at': st.created_at.isoformat() if st.created_at else None,
            }
            for st in sorted(stories_list, key=lambda x: x.created_at, reverse=True)
        ]

        recent_tx = []
        for o in fin['orders'][:8]:
            recent_tx.append({
                'id': f'ord-{o.order_id}',
                'type': 'ORDER',
                'code': o.order_code,
                'customer_name': (o.user.full_name if o.user_id else '') or o.recipient_name or 'Khách hàng',
                'customer_email': o.user.email if o.user_id else '',
                'title': f'Đơn hàng sản phẩm ({o.payment_method or "COD"})',
                'amount': float(o.total_amount or 0),
                'status': o.status,
                'payment_status': o.payment_status,
                'created_at': o.created_at.isoformat() if o.created_at else None,
            })
        for b in fin['bookings'][:8]:
            ws_title = (
                b.session.workshop.workshop_name
                if b.session_id and b.session.workshop_id
                else 'Đặt lịch Workshop'
            )
            recent_tx.append({
                'id': f'bk-{b.booking_id}',
                'type': 'WORKSHOP',
                'code': b.booking_code,
                'customer_name': (b.user.full_name if b.user_id else '') or b.contact_name or 'Khách hàng',
                'customer_email': (b.user.email if b.user_id else '') or b.contact_email or '',
                'title': f'{ws_title} ({b.participant_count} khách)',
                'amount': float(b.total_amount or 0),
                'status': b.status,
                'payment_status': 'PAID'
                if b.status in (
                    WorkshopBooking.BookingStatus.CONFIRMED,
                    WorkshopBooking.BookingStatus.CHECKED_IN,
                    WorkshopBooking.BookingStatus.NO_SHOW,
                )
                else 'UNPAID',
                'created_at': b.created_at.isoformat() if b.created_at else None,
            })
        recent_tx.sort(key=lambda item: item['created_at'] or '', reverse=True)
        data['recent_transactions'] = recent_tx[:10]

    return data


class AdminVillageListView(APIView):
    """
    GET /api/v1/admin/villages/ - List all craft villages (ACTIVE & INACTIVE) with live stats & summary.
    Villages are created/managed by approved CRAFT_VILLAGE accounts; Admin reviews requests & supervises.
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        search = (request.query_params.get('search') or '').strip()
        status_filter = (request.query_params.get('status') or '').strip().upper()
        province_filter = (request.query_params.get('province') or '').strip()
        ordering = (request.query_params.get('ordering') or 'newest').strip()

        base_qs = (
            CraftVillage.objects.select_related('manager_user', 'detail')
            .prefetch_related('artisans', 'products', 'workshops', 'stories')
        )

        all_serialized = [_serialize_admin_village(v, include_deep=False) for v in base_qs]
        provinces = sorted({v['province'] for v in all_serialized if v['province']})

        summary = {
            'total': len(all_serialized),
            'active': sum(1 for v in all_serialized if v['status'] == CraftVillage.VillageStatus.ACTIVE),
            'pending': sum(1 for v in all_serialized if v['status'] == CraftVillage.VillageStatus.PENDING),
            'rejected': sum(1 for v in all_serialized if v['status'] == CraftVillage.VillageStatus.REJECTED),
            'inactive': sum(1 for v in all_serialized if v['status'] == CraftVillage.VillageStatus.INACTIVE),
            'total_products': Product.objects.count(),
            'total_workshops': Workshop.objects.count(),
            'total_revenue': float(sum(Decimal(str(v['total_revenue'])) for v in all_serialized)),
        }

        filtered = all_serialized
        if status_filter == 'LIVE':
            filtered = [
                v for v in filtered
                if v['status'] in (CraftVillage.VillageStatus.ACTIVE, CraftVillage.VillageStatus.INACTIVE)
            ]
        elif status_filter == 'QUEUE':
            filtered = [
                v for v in filtered
                if v['status'] in (CraftVillage.VillageStatus.PENDING, CraftVillage.VillageStatus.REJECTED)
            ]
        elif status_filter in (
            CraftVillage.VillageStatus.PENDING,
            CraftVillage.VillageStatus.ACTIVE,
            CraftVillage.VillageStatus.INACTIVE,
            CraftVillage.VillageStatus.REJECTED,
        ):
            filtered = [v for v in filtered if v['status'] == status_filter]
        if province_filter and province_filter.upper() != 'ALL':
            filtered = [v for v in filtered if (v['province'] or '').lower() == province_filter.lower()]
        if search:
            q = search.lower()
            filtered = [
                v for v in filtered
                if q in (v['village_name'] or '').lower()
                or q in (v['province'] or '').lower()
                or q in (v['district'] or '').lower()
                or q in (v['address'] or '').lower()
                or q in (v['craft_specialty'] or '').lower()
                or (v['manager_user'] and (
                    q in (v['manager_user']['full_name'] or '').lower()
                    or q in (v['manager_user']['email'] or '').lower()
                ))
            ]

        if ordering == 'name_asc':
            filtered.sort(key=lambda x: (x['village_name'] or '').lower())
        elif ordering == 'revenue_desc':
            filtered.sort(key=lambda x: (-x['total_revenue'], (x['village_name'] or '').lower()))
        elif ordering == 'products_desc':
            filtered.sort(
                key=lambda x: (-(x['products_count'] + x['workshops_count']), (x['village_name'] or '').lower())
            )
        else:
            filtered.sort(key=lambda x: x['created_at'] or '', reverse=True)

        return api_success(
            data={
                'summary': summary,
                'provinces': provinces,
                'villages': filtered,
            },
            message='Lấy danh sách quản lý làng nghề thành công',
        )


class AdminVillageDetailStatusView(APIView):
    """
    GET   /api/v1/admin/villages/<int:village_id>/ - Full village detail, metrics & all related datasets
    PATCH /api/v1/admin/villages/<int:village_id>/ - Toggle display status ONLY (ACTIVE / INACTIVE)
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def _get_village(self, village_id: int):
        v = (
            CraftVillage.objects.select_related('manager_user', 'detail')
            .prefetch_related(
                'artisans',
                'products__category',
                'products__artisan',
                'products__variants',
                'workshops__category',
                'workshops__artisan',
                'workshops__sessions',
                'stories__artisan',
            )
            .filter(village_id=village_id)
            .first()
        )
        if not v:
            return None, api_error(message='Không tìm thấy làng nghề.', status_code=404)
        return v, None

    def get(self, request, village_id: int):
        village, err = self._get_village(village_id)
        if err:
            return err
        return api_success(
            data=_serialize_admin_village(village, include_deep=True),
            message='Lấy toàn bộ thông tin chi tiết làng nghề thành công',
        )

    def patch(self, request, village_id: int):
        village, err = self._get_village(village_id)
        if err:
            return err

        disallowed_keys = set(request.data.keys()) - {'status', 'moderation_note'}
        if disallowed_keys:
            return api_error(
                message='Thông tin hồ sơ, ảnh bìa và đại diện do Làng nghề tự quản lý; Quản trị viên chỉ xét duyệt và kiểm soát trạng thái hiển thị.',
                status_code=400,
            )

        st = (request.data.get('status') or '').strip().upper()
        valid_statuses = {
            CraftVillage.VillageStatus.ACTIVE,
            CraftVillage.VillageStatus.INACTIVE,
            CraftVillage.VillageStatus.REJECTED,
        }
        if st not in valid_statuses:
            return api_error(
                message='Trạng thái cập nhật chỉ chấp nhận ACTIVE, INACTIVE hoặc REJECTED.',
                status_code=400,
            )

        note_raw = request.data.get('moderation_note')
        note = str(note_raw).strip() if note_raw is not None else None

        if st == CraftVillage.VillageStatus.REJECTED and not note:
            return api_error(
                message='Vui lòng nhập lý do từ chối hồ sơ làng nghề để thông báo cho người đại diện.',
                status_code=400,
            )

        prev_status = village.status
        village.status = st
        update_fields = ['status', 'updated_at']
        if note is not None:
            village.moderation_note = note or None
            update_fields.append('moderation_note')
        elif st == CraftVillage.VillageStatus.ACTIVE and prev_status in (
            CraftVillage.VillageStatus.PENDING,
            CraftVillage.VillageStatus.REJECTED,
        ):
            village.moderation_note = None
            update_fields.append('moderation_note')

        village.save(update_fields=update_fields)

        # Notify village manager of approval / rejection / pause
        if village.manager_user_id:
            try:
                from apps.notifications.services import notify_user
                if st == CraftVillage.VillageStatus.ACTIVE and prev_status in (
                    CraftVillage.VillageStatus.PENDING,
                    CraftVillage.VillageStatus.REJECTED,
                ):
                    notify_user(
                        village.manager_user,
                        notification_type='VILLAGE_APPROVED',
                        title=f'Làng nghề "{village.village_name}" đã được phê duyệt!',
                        message=(
                            f'Chúc mừng! Quản trị viên đã phê duyệt hồ sơ làng nghề "{village.village_name}". '
                            f'Làng nghề của bạn hiện đã hiển thị công khai trên LocalCraft.'
                            + (f' Ghi chú: {note}' if note else '')
                        ),
                        target_type='VILLAGE',
                        target_id=village.village_id,
                    )
                elif st == CraftVillage.VillageStatus.REJECTED:
                    notify_user(
                        village.manager_user,
                        notification_type='VILLAGE_REJECTED',
                        title=f'Hồ sơ làng nghề "{village.village_name}" chưa được phê duyệt',
                        message=(
                            f'Hồ sơ làng nghề "{village.village_name}" chưa đạt yêu cầu hiển thị. '
                            f'Lý do: {note}. Bạn có thể chỉnh sửa thông tin và gửi duyệt lại.'
                        ),
                        target_type='VILLAGE',
                        target_id=village.village_id,
                    )
            except Exception:
                pass

        village, _ = self._get_village(village_id)
        if st == CraftVillage.VillageStatus.ACTIVE and prev_status in (
            CraftVillage.VillageStatus.PENDING,
            CraftVillage.VillageStatus.REJECTED,
        ):
            msg = f'Đã phê duyệt và kích hoạt hiển thị làng nghề "{village.village_name}"!'
        elif st == CraftVillage.VillageStatus.REJECTED:
            msg = f'Đã từ chối hồ sơ làng nghề "{village.village_name}".'
        elif st == CraftVillage.VillageStatus.ACTIVE:
            msg = f'Đã kích hoạt lại hiển thị làng nghề "{village.village_name}".'
        else:
            msg = f'Đã tạm dừng hiển thị làng nghề "{village.village_name}".'

        return api_success(
            data=_serialize_admin_village(village, include_deep=True),
            message=msg,
        )
