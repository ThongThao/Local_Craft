import json
import queue
import threading
from typing import Optional

from django.db import transaction

from .models import Notification
from .serializers import NotificationSerializer

_SUBSCRIBERS_LOCK = threading.Lock()
_USER_SUBSCRIBERS: dict[int, set[queue.Queue]] = {}


def subscribe_user(user_id: int) -> queue.Queue:
    """Register an in-process SSE queue for realtime notification delivery."""
    q: queue.Queue = queue.Queue(maxsize=100)
    with _SUBSCRIBERS_LOCK:
        _USER_SUBSCRIBERS.setdefault(user_id, set()).add(q)
    return q


def unsubscribe_user(user_id: int, q: queue.Queue) -> None:
    """Unregister an SSE queue when the client disconnects."""
    with _SUBSCRIBERS_LOCK:
        subs = _USER_SUBSCRIBERS.get(user_id)
        if subs:
            subs.discard(q)
            if not subs:
                _USER_SUBSCRIBERS.pop(user_id, None)


def _publish_payload(user_id: int, payload: dict) -> None:
    serialized = json.dumps(payload, ensure_ascii=False, default=str)
    with _SUBSCRIBERS_LOCK:
        queues = list(_USER_SUBSCRIBERS.get(user_id, ()))
    for q in queues:
        try:
            q.put_nowait(serialized)
        except queue.Full:
            pass


def notify_user(
    user,
    notification_type: str,
    title: str,
    message: str,
    target_type: Optional[str] = None,
    target_id: Optional[int] = None,
) -> Optional[Notification]:
    """Create a persistent Notification row and push it immediately to connected SSE clients."""
    if not user or not getattr(user, 'user_id', None):
        return None
    notif = Notification.objects.create(
        user=user,
        notification_type=notification_type,
        title=title[:200],
        message=message,
        target_type=target_type,
        target_id=target_id,
    )
    payload = NotificationSerializer(notif).data
    user_id = user.user_id

    def _emit():
        _publish_payload(user_id, payload)

    transaction.on_commit(_emit)
    return notif


def notify_admins(
    notification_type: str,
    title: str,
    message: str,
    target_type: Optional[str] = None,
    target_id: Optional[int] = None,
) -> list[Notification]:
    """Create & broadcast a realtime notification to all active ADMIN users."""
    from apps.accounts.models import Role, User

    admins = list(
        User.objects.filter(
            user_roles__role__role_code=Role.RoleCode.ADMIN,
            status=User.UserStatus.ACTIVE,
        ).distinct()
    )
    created = []
    for admin in admins:
        n = notify_user(
            admin,
            notification_type=notification_type,
            title=title,
            message=message,
            target_type=target_type,
            target_id=target_id,
        )
        if n:
            created.append(n)
    return created


def notify_village_manager(
    village,
    notification_type: str,
    title: str,
    message: str,
    target_type: Optional[str] = None,
    target_id: Optional[int] = None,
) -> Optional[Notification]:
    """Create & broadcast a realtime notification to a craft village's manager user."""
    manager = getattr(village, 'manager_user', None) if village else None
    if not manager:
        return None
    return notify_user(
        manager,
        notification_type=notification_type,
        title=title,
        message=message,
        target_type=target_type,
        target_id=target_id,
    )
