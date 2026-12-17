"""
Workshop domain services:
- Automatic synchronization of WorkshopSession statuses based on wall-clock time
  and booked_participants vs capacity.
"""

from django.db.models import F
from django.utils import timezone

from .models import WorkshopSession


def sync_workshop_session_statuses(workshop_id: int | None = None) -> dict:
    """
    Automatically synchronize WorkshopSession statuses:
      1. OPEN / FULL sessions whose end_at <= now -> COMPLETED
      2. Upcoming OPEN sessions where booked_participants >= capacity -> FULL
      3. Upcoming FULL sessions where booked_participants < capacity -> OPEN

    Never modifies CANCELLED or already COMPLETED sessions.
    Safe and idempotent to call before listing/retrieving workshops or sessions.
    """
    now = timezone.now()
    base_qs = WorkshopSession.objects.all()
    if workshop_id is not None:
        base_qs = base_qs.filter(workshop_id=workshop_id)

    completed_count = base_qs.filter(
        status__in=[
            WorkshopSession.SessionStatus.OPEN,
            WorkshopSession.SessionStatus.FULL,
        ],
        end_at__lte=now,
    ).update(
        status=WorkshopSession.SessionStatus.COMPLETED,
        updated_at=now,
    )

    full_count = base_qs.filter(
        status=WorkshopSession.SessionStatus.OPEN,
        end_at__gt=now,
        booked_participants__gte=F('capacity'),
    ).update(
        status=WorkshopSession.SessionStatus.FULL,
        updated_at=now,
    )

    reopened_count = base_qs.filter(
        status=WorkshopSession.SessionStatus.FULL,
        end_at__gt=now,
        booked_participants__lt=F('capacity'),
    ).update(
        status=WorkshopSession.SessionStatus.OPEN,
        updated_at=now,
    )

    # 4. Auto-mark CONFIRMED bookings as NO_SHOW once their WorkshopSession is COMPLETED
    # without having been checked in (payment & revenue are retained; no refund).
    auto_no_show_count = 0
    from django.db import transaction
    from apps.bookings.models import WorkshopBooking
    from apps.notifications.services import notify_user

    no_show_qs = WorkshopBooking.objects.filter(
        session__status=WorkshopSession.SessionStatus.COMPLETED,
        status=WorkshopBooking.BookingStatus.CONFIRMED,
    )
    if workshop_id is not None:
        no_show_qs = no_show_qs.filter(session__workshop_id=workshop_id)

    candidate_ids = list(no_show_qs.values_list('booking_id', flat=True))
    for bid in candidate_ids:
        with transaction.atomic():
            booking = (
                WorkshopBooking.objects.select_for_update()
                .select_related('user', 'session', 'session__workshop')
                .filter(
                    pk=bid,
                    status=WorkshopBooking.BookingStatus.CONFIRMED,
                    session__status=WorkshopSession.SessionStatus.COMPLETED,
                )
                .first()
            )
            if not booking:
                continue
            booking.status = WorkshopBooking.BookingStatus.NO_SHOW
            booking.save(update_fields=['status', 'updated_at'])
            auto_no_show_count += 1
            try:
                ws_name = booking.session.workshop.workshop_name
                notify_user(
                    booking.user,
                    notification_type='BOOKING_NO_SHOW',
                    title=f"Ghi nhận không tham gia {booking.booking_code}",
                    message=(
                        f"Buổi workshop \"{ws_name}\" đã kết thúc nhưng bạn chưa check-in tham gia. "
                        f"Đơn đặt chỗ {booking.booking_code} đã tự động chuyển sang trạng thái Không tham gia "
                        f"(không hoàn tiền theo chính sách)."
                    ),
                    target_type='BOOKING',
                    target_id=booking.booking_id,
                )
            except Exception:
                pass

    return {
        'completed': completed_count,
        'full': full_count,
        'reopened': reopened_count,
        'auto_no_show': auto_no_show_count,
    }
