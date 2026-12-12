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

    return {
        'completed': completed_count,
        'full': full_count,
        'reopened': reopened_count,
    }
