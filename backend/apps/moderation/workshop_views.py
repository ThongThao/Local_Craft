"""
Admin Workshops Moderation & Supervision API Views.
Strictly restricted to authenticated users with the ADMIN role.
Policy:
  - Craft Villages create/submit artisan workshops (DRAFT -> PENDING).
  - Administrators inspect full workshop details (cover image, description, location,
    duration, price, upcoming/all sessions schedule, booking counts, village & artisan info),
    APPROVE pending/rejected workshops for public display, REJECT with a mandatory reason
    sent via realtime notification, or HIDE / UNHIDE live workshops.
"""

from django.db.models import Avg, Count, Q, Sum
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsAdmin
# pyrefly: ignore [missing-import]
from apps.common.responses import api_error, api_success
# pyrefly: ignore [missing-import]
from apps.notifications.services import VillageNotificationService
# pyrefly: ignore [missing-import]
from apps.products.models import Category
# pyrefly: ignore [missing-import]
from apps.reviews.models import Review
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop, WorkshopSession
# pyrefly: ignore [missing-import]
from apps.workshops.services import sync_workshop_session_statuses


def _serialize_admin_workshop(
    workshop: Workshop,
    bookings_map: dict,
    rating_map: dict,
    include_detail: bool = False,
) -> dict:
    now = timezone.now()
    sessions = sorted(list(workshop.sessions.all()), key=lambda s: s.start_at)
    open_upcoming = [
        s for s in sessions if s.status == WorkshopSession.SessionStatus.OPEN and s.start_at >= now
    ]
    next_session_at = open_upcoming[0].start_at.isoformat() if open_upcoming else None

    b_info = bookings_map.get(workshop.workshop_id, {})
    r_info = rating_map.get(workshop.workshop_id, {})

    data = {
        'workshop_id': workshop.workshop_id,
        'workshop_name': workshop.workshop_name,
        'slug': workshop.slug,
        'duration_minutes': int(workshop.duration_minutes or 0),
        'price_per_person': float(workshop.price_per_person or 0),
        'min_participants': int(workshop.min_participants or 1),
        'location_address': workshop.location_address or '',
        'cover_image_url': workshop.cover_image_url or None,
        'status': workshop.status,
        'created_at': workshop.created_at.isoformat() if workshop.created_at else None,
        'updated_at': workshop.updated_at.isoformat() if workshop.updated_at else None,
        'village_id': workshop.village_id,
        'village_name': workshop.village.village_name if workshop.village else '',
        'village_slug': workshop.village.slug if workshop.village else '',
        'village_status': workshop.village.status if workshop.village else '',
        'village_province': workshop.village.province if workshop.village else '',
        'artisan_id': workshop.artisan_id,
        'artisan_name': workshop.artisan.display_name if workshop.artisan else '',
        'category_id': workshop.category_id,
        'category_name': workshop.category.category_name if workshop.category else '',
        'sessions_count': len(sessions),
        'open_upcoming_sessions_count': len(open_upcoming),
        'next_session_at': next_session_at,
        'total_bookings': int(b_info.get('bookings') or 0),
        'total_participants': int(b_info.get('participants') or 0),
        'average_rating': round(float(r_info.get('avg') or 0), 1),
        'reviews_count': int(r_info.get('count') or 0),
    }

    if include_detail:
        detail = getattr(workshop, 'detail', None)
        data['description'] = workshop.description or ''
        data['artisan_avatar_url'] = (
            workshop.artisan.avatar_url if workshop.artisan and workshop.artisan.avatar_url else None
        )
        data['artisan_verification_status'] = (
            workshop.artisan.verification_status if workshop.artisan else None
        )
        data['artisan_bio'] = (workshop.artisan.bio or '') if workshop.artisan else ''
        data['artisan_experience_years'] = (
            int(workshop.artisan.experience_years or 0) if workshop.artisan else 0
        )
        data['takeaway_summary'] = getattr(detail, 'takeaway_summary', None) or ''
        data['included_summary'] = getattr(detail, 'included_summary', None) or ''
        data['participant_eligibility'] = getattr(detail, 'participant_eligibility', None) or ''
        data['gallery_images'] = list(getattr(detail, 'gallery_images', None) or [])
        data['detail'] = {
            'workshop_code': getattr(detail, 'workshop_code', None) or '',
            'experience_badge': getattr(detail, 'experience_badge', None) or '',
            'heritage_cert_label': getattr(detail, 'heritage_cert_label', None) or '',
            'price_badge': getattr(detail, 'price_badge', None) or '',
            'process_subtitle': getattr(detail, 'process_subtitle', None) or '',
            'agenda_steps': list(getattr(detail, 'agenda_steps', None) or []),
            'preparation_notes': list(getattr(detail, 'preparation_notes', None) or []),
            'included_items': list(getattr(detail, 'included_items', None) or []),
            'artisan_quote': getattr(detail, 'artisan_quote', None) or '',
            'artisan_lineage': getattr(detail, 'artisan_lineage', None) or '',
            'artisan_specialty': getattr(detail, 'artisan_specialty', None) or '',
            'distance_note': getattr(detail, 'distance_note', None) or '',
            'booking_policy_note': getattr(detail, 'booking_policy_note', None) or '',
        }
        data['session_stats'] = {
            'total': len(sessions),
            'open': sum(1 for s in sessions if s.status == WorkshopSession.SessionStatus.OPEN),
            'full': sum(1 for s in sessions if s.status == WorkshopSession.SessionStatus.FULL),
            'completed': sum(1 for s in sessions if s.status == WorkshopSession.SessionStatus.COMPLETED),
            'cancelled': sum(1 for s in sessions if s.status == WorkshopSession.SessionStatus.CANCELLED),
        }
        data['sessions'] = [
            {
                'session_id': s.session_id,
                'start_at': s.start_at.isoformat() if s.start_at else None,
                'end_at': s.end_at.isoformat() if s.end_at else None,
                'capacity': int(s.capacity or 0),
                'booked_participants': int(s.booked_participants or 0),
                'remaining_seats': s.remaining_seats,
                'price_per_person': float(s.price_per_person or 0),
                'shift_label': s.shift_label or '',
                'session_focus': s.session_focus or '',
                'status': s.status,
            }
            for s in sessions
        ]

        # Recent bookings + total revenue
        bookings = list(
            WorkshopBooking.objects.select_related('user', 'session')
            .filter(session__workshop_id=workshop.workshop_id)
            .order_by('-created_at')[:10]
        )
        rev_agg = (
            WorkshopBooking.objects.filter(session__workshop_id=workshop.workshop_id)
            .exclude(status=WorkshopBooking.BookingStatus.CANCELLED)
            .aggregate(total=Sum('total_amount'))['total']
            or 0
        )
        data['revenue_total'] = float(rev_agg)
        data['recent_bookings'] = [
            {
                'booking_id': b.booking_id,
                'booking_code': b.booking_code,
                'customer_name': b.contact_name or (b.user.full_name if b.user else 'Du khách'),
                'customer_phone': b.contact_phone or (b.user.phone if b.user else '') or '',
                'session_start_at': b.session.start_at.isoformat() if b.session and b.session.start_at else None,
                'participant_count': int(b.participant_count or 0),
                'total_amount': float(b.total_amount or 0),
                'status': b.status,
                'created_at': b.created_at.isoformat() if b.created_at else None,
            }
            for b in bookings
        ]

        recent_reviews = list(
            Review.objects.select_related('user')
            .filter(booking__session__workshop_id=workshop.workshop_id)
            .order_by('-created_at')[:8]
        )
        data['recent_reviews'] = [
            {
                'review_id': rv.review_id,
                'user_name': rv.user.full_name if rv.user else 'Du khách',
                'rating': int(rv.rating or 0),
                'title': rv.title or '',
                'content': rv.content or '',
                'status': rv.status,
                'reply_content': rv.reply_content or '',
                'created_at': rv.created_at.isoformat() if rv.created_at else None,
            }
            for rv in recent_reviews
        ]

    return data


def _build_bookings_and_rating_maps(workshop_ids: list) -> tuple[dict, dict]:
    if not workshop_ids:
        return {}, {}

    booking_rows = (
        WorkshopBooking.objects.filter(session__workshop_id__in=workshop_ids)
        .exclude(status=WorkshopBooking.BookingStatus.CANCELLED)
        .values('session__workshop_id')
        .annotate(
            cnt=Count('booking_id'),
            total_pax=Sum('participant_count'),
        )
    )
    bookings_map = {
        row['session__workshop_id']: {
            'bookings': int(row['cnt'] or 0),
            'participants': int(row['total_pax'] or 0),
        }
        for row in booking_rows
    }

    rating_rows = (
        Review.objects.filter(
            booking__session__workshop_id__in=workshop_ids,
            status=Review.ReviewStatus.VISIBLE,
        )
        .values('booking__session__workshop_id')
        .annotate(avg=Avg('rating'), cnt=Count('review_id'))
    )
    rating_map = {
        row['booking__session__workshop_id']: {'avg': float(row['avg'] or 0), 'count': int(row['cnt'] or 0)}
        for row in rating_rows
    }
    return bookings_map, rating_map


class AdminWorkshopListView(APIView):
    """
    GET /api/v1/admin/workshops/
    List all workshops for Admin moderation and supervision.
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        from apps.bookings.views import expire_unpaid_bookings
        expire_unpaid_bookings()
        sync_workshop_session_statuses()
        all_qs = Workshop.objects.all()
        summary = {
            'total': all_qs.count(),
            'pending': all_qs.filter(status=Workshop.WorkshopStatus.PENDING).count(),
            'approved': all_qs.filter(status=Workshop.WorkshopStatus.APPROVED).count(),
            'rejected': all_qs.filter(status=Workshop.WorkshopStatus.REJECTED).count(),
            'hidden': all_qs.filter(status=Workshop.WorkshopStatus.HIDDEN).count(),
            'draft': all_qs.filter(status=Workshop.WorkshopStatus.DRAFT).count(),
        }

        qs = (
            Workshop.objects.select_related('village', 'artisan', 'category')
            .prefetch_related('sessions')
        )

        status_param = (request.query_params.get('status') or 'ALL').strip().upper()
        if status_param == 'QUEUE':
            qs = qs.filter(status__in=[Workshop.WorkshopStatus.PENDING, Workshop.WorkshopStatus.REJECTED])
        elif status_param == 'LIVE':
            qs = qs.filter(status__in=[Workshop.WorkshopStatus.APPROVED, Workshop.WorkshopStatus.HIDDEN])
        elif status_param in Workshop.WorkshopStatus.values:
            qs = qs.filter(status=status_param)

        village_id = (request.query_params.get('village_id') or '').strip()
        if village_id and village_id != 'ALL' and village_id.isdigit():
            qs = qs.filter(village_id=int(village_id))

        category_id = (request.query_params.get('category_id') or '').strip()
        if category_id and category_id != 'ALL' and category_id.isdigit():
            qs = qs.filter(category_id=int(category_id))

        search = (request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(workshop_name__icontains=search)
                | Q(slug__icontains=search)
                | Q(description__icontains=search)
                | Q(location_address__icontains=search)
                | Q(village__village_name__icontains=search)
                | Q(artisan__display_name__icontains=search)
                | Q(category__category_name__icontains=search)
            )

        ordering = (request.query_params.get('ordering') or 'newest').strip().lower()
        if ordering == 'oldest':
            qs = qs.order_by('created_at')
        elif ordering == 'price_asc':
            qs = qs.order_by('price_per_person', '-created_at')
        elif ordering == 'price_desc':
            qs = qs.order_by('-price_per_person', '-created_at')
        elif ordering == 'name_asc':
            qs = qs.order_by('workshop_name')
        else:
            qs = qs.order_by('-created_at')

        workshops = list(qs)
        workshop_ids = [w.workshop_id for w in workshops]
        bookings_map, rating_map = _build_bookings_and_rating_maps(workshop_ids)

        serialized = [
            _serialize_admin_workshop(w, bookings_map, rating_map, include_detail=False)
            for w in workshops
        ]

        villages = list(
            CraftVillage.objects.filter(workshops__isnull=False)
            .distinct()
            .order_by('village_name')
            .values('village_id', 'village_name')
        )
        categories = list(
            Category.objects.filter(status=Category.CategoryStatus.ACTIVE)
            .order_by('category_name')
            .values('category_id', 'category_name')
        )

        return api_success(
            data={
                'summary': summary,
                'villages': villages,
                'categories': categories,
                'workshops': serialized,
            },
            message='Lấy danh sách kiểm duyệt workshop thành công.',
        )


class AdminWorkshopDetailModerationView(APIView):
    """
    GET   /api/v1/admin/workshops/<workshop_id>/ - Full workshop details & sessions for inspection
    PATCH /api/v1/admin/workshops/<workshop_id>/ - Explicit moderation action:
      action: APPROVE | REJECT | HIDE | UNHIDE
      moderation_note: required when REJECT (min 5 chars), optional otherwise
    """

    permission_classes = [IsAuthenticated, IsAdmin]

    def _get_workshop(self, workshop_id: int):
        return (
            Workshop.objects.select_related('village', 'artisan', 'category', 'detail')
            .prefetch_related('sessions')
            .filter(workshop_id=workshop_id)
            .first()
        )

    def get(self, request, workshop_id: int):
        from apps.bookings.views import expire_unpaid_bookings
        expire_unpaid_bookings()
        sync_workshop_session_statuses(workshop_id=workshop_id)
        workshop = self._get_workshop(workshop_id)
        if not workshop:
            return api_error(message='Không tìm thấy workshop.', status_code=404)

        bookings_map, rating_map = _build_bookings_and_rating_maps([workshop.workshop_id])
        return api_success(
            data=_serialize_admin_workshop(workshop, bookings_map, rating_map, include_detail=True),
            message='Lấy chi tiết workshop thành công.',
        )

    def patch(self, request, workshop_id: int):
        workshop = self._get_workshop(workshop_id)
        if not workshop:
            return api_error(message='Không tìm thấy workshop.', status_code=404)

        action = str(request.data.get('action') or '').strip().upper()
        note = str(request.data.get('moderation_note') or '').strip()

        if action not in ('APPROVE', 'REJECT', 'HIDE', 'UNHIDE'):
            return api_error(
                message='Hành động kiểm duyệt không hợp lệ. Chỉ chấp nhận: APPROVE, REJECT, HIDE, UNHIDE.',
                status_code=400,
            )

        current_status = workshop.status

        if action == 'APPROVE':
            if current_status not in (Workshop.WorkshopStatus.PENDING, Workshop.WorkshopStatus.REJECTED):
                return api_error(
                    message=f'Chỉ có thể phê duyệt workshop đang Chờ duyệt hoặc Đã từ chối (hiện tại: {current_status}).',
                    status_code=400,
                )
            if workshop.village and workshop.village.status != CraftVillage.VillageStatus.ACTIVE:
                return api_error(
                    message='Không thể duyệt hiển thị công khai vì Làng nghề sở hữu chưa ở trạng thái Hoạt động (ACTIVE).',
                    status_code=400,
                )
            workshop.status = Workshop.WorkshopStatus.APPROVED
            workshop.save(update_fields=['status', 'updated_at'])

            try:
                VillageNotificationService.notify_workshop_status(
                    workshop.village, workshop, is_approved=True
                )
            except Exception:
                pass
            success_msg = f'Đã phê duyệt và hiển thị công khai workshop "{workshop.workshop_name}".'

        elif action == 'REJECT':
            if current_status not in (Workshop.WorkshopStatus.PENDING, Workshop.WorkshopStatus.APPROVED):
                return api_error(
                    message=f'Chỉ có thể từ chối workshop đang Chờ duyệt hoặc Đã duyệt (hiện tại: {current_status}).',
                    status_code=400,
                )
            if len(note) < 5:
                return api_error(
                    message='Vui lòng nhập lý do từ chối cụ thể (tối thiểu 5 ký tự) để làng nghề chỉnh sửa.',
                    status_code=400,
                )
            workshop.status = Workshop.WorkshopStatus.REJECTED
            workshop.save(update_fields=['status', 'updated_at'])

            try:
                VillageNotificationService.notify_workshop_status(
                    workshop.village, workshop, is_approved=False, reason=note
                )
            except Exception:
                pass
            success_msg = f'Đã từ chối workshop "{workshop.workshop_name}" và gửi ghi chú cho làng nghề.'

        elif action == 'HIDE':
            if current_status != Workshop.WorkshopStatus.APPROVED:
                return api_error(
                    message='Chỉ có thể tạm ẩn workshop đang hiển thị công khai (APPROVED).',
                    status_code=400,
                )
            workshop.status = Workshop.WorkshopStatus.HIDDEN
            workshop.save(update_fields=['status', 'updated_at'])
            if workshop.village and workshop.village.manager_user_id:
                try:
                    from apps.notifications.services import notify_user
                    notify_user(
                        workshop.village.manager_user,
                        notification_type='WORKSHOP_HIDDEN',
                        title=f'Workshop "{workshop.workshop_name}" đã bị tạm ẩn',
                        message=(
                            f'Quản trị viên đã tạm ẩn workshop "{workshop.workshop_name}" khỏi danh mục công khai.'
                            + (f' Ghi chú: {note}' if note else '')
                        ),
                        target_type='WORKSHOP',
                        target_id=workshop.workshop_id,
                    )
                except Exception:
                    pass
            success_msg = f'Đã tạm ẩn workshop "{workshop.workshop_name}" khỏi danh mục công khai.'

        else:  # UNHIDE
            if current_status != Workshop.WorkshopStatus.HIDDEN:
                return api_error(
                    message='Chỉ có thể khôi phục hiển thị cho workshop đang bị tạm ẩn (HIDDEN).',
                    status_code=400,
                )
            if workshop.village and workshop.village.status != CraftVillage.VillageStatus.ACTIVE:
                return api_error(
                    message='Không thể khôi phục hiển thị vì Làng nghề sở hữu chưa ở trạng thái Hoạt động (ACTIVE).',
                    status_code=400,
                )
            workshop.status = Workshop.WorkshopStatus.APPROVED
            workshop.save(update_fields=['status', 'updated_at'])
            if workshop.village and workshop.village.manager_user_id:
                try:
                    from apps.notifications.services import notify_user
                    notify_user(
                        workshop.village.manager_user,
                        notification_type='WORKSHOP_UNHIDDEN',
                        title=f'Workshop "{workshop.workshop_name}" đã được khôi phục hiển thị',
                        message=(
                            f'Quản trị viên đã mở lại hiển thị công khai cho workshop "{workshop.workshop_name}".'
                            + (f' Ghi chú: {note}' if note else '')
                        ),
                        target_type='WORKSHOP',
                        target_id=workshop.workshop_id,
                    )
                except Exception:
                    pass
            success_msg = f'Đã khôi phục hiển thị công khai workshop "{workshop.workshop_name}".'

        bookings_map, rating_map = _build_bookings_and_rating_maps([workshop.workshop_id])
        return api_success(
            data=_serialize_admin_workshop(workshop, bookings_map, rating_map, include_detail=True),
            message=success_msg,
        )
