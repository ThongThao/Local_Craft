import json
import queue
import time

from django.http import HttpResponse, StreamingHttpResponse
from django.utils import timezone
from rest_framework import generics, permissions
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError

from apps.common.responses import api_success, api_error
from .models import Notification
from .serializers import NotificationSerializer
from .services import subscribe_user, unsubscribe_user


class NotificationListView(generics.ListAPIView):
    """
    GET /api/v1/notifications/
    Optional Query Parameters:
      - is_read: 'true' | 'false' (filter read status)
      - limit: int (default 20, max 100)
      - offset: int (default 0)
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = NotificationSerializer

    def get_queryset(self):
        qs = Notification.objects.filter(user=self.request.user).order_by('-created_at')
        is_read_param = self.request.query_params.get('is_read')
        if is_read_param is not None:
            if is_read_param.lower() in ['true', '1']:
                qs = qs.filter(is_read=True)
            elif is_read_param.lower() in ['false', '0']:
                qs = qs.filter(is_read=False)
        return qs

    def list(self, request, *args, **kwargs):
        qs = self.get_queryset()
        total_count = qs.count()
        unread_count = Notification.objects.filter(user=request.user, is_read=False).count()

        try:
            limit = max(1, min(int(request.query_params.get('limit', 50)), 200))
        except (ValueError, TypeError):
            limit = 50

        try:
            offset = max(int(request.query_params.get('offset', 0)), 0)
        except (ValueError, TypeError):
            offset = 0

        paged_qs = qs[offset:offset + limit]
        serializer = self.get_serializer(paged_qs, many=True)

        return api_success(
            data={
                'notifications': serializer.data,
                'total_count': total_count,
                'unread_count': unread_count,
                'limit': limit,
                'offset': offset,
            },
            message="Lấy danh sách thông báo thành công"
        )


class NotificationUnreadCountView(generics.GenericAPIView):
    """
    GET /api/v1/notifications/unread-count/
    Lightweight endpoint returning unread notification count for the Topbar badge.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        count = Notification.objects.filter(user=request.user, is_read=False).count()
        return api_success(
            data={"unread_count": count},
            message="Lấy số lượng thông báo chưa đọc thành công"
        )


class NotificationDetailView(generics.GenericAPIView):
    """
    GET /api/v1/notifications/<id>/
    DELETE /api/v1/notifications/<id>/
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        try:
            notif = Notification.objects.get(pk=pk, user=request.user)
            return api_success(
                data=NotificationSerializer(notif).data,
                message="Lấy chi tiết thông báo thành công",
            )
        except Notification.DoesNotExist:
            return api_error(message="Thông báo không tồn tại", status_code=404)

    def delete(self, request, pk):
        try:
            notif = Notification.objects.get(pk=pk, user=request.user)
            notif.delete()
            return api_success(
                data={'notification_id': pk},
                message="Đã xóa thông báo",
            )
        except Notification.DoesNotExist:
            return api_error(message="Thông báo không tồn tại", status_code=404)


class NotificationMarkReadView(generics.GenericAPIView):
    """
    POST /api/v1/notifications/<id>/read/
    Marks a single notification as read.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            notif = Notification.objects.get(pk=pk, user=request.user)
            if not notif.is_read:
                notif.is_read = True
                notif.read_at = timezone.now()
                notif.save(update_fields=['is_read', 'read_at'])
            return api_success(data=NotificationSerializer(notif).data, message="Đánh dấu đã đọc thành công")
        except Notification.DoesNotExist:
            return api_error(message="Thông báo không tồn tại", status_code=404)


class NotificationMarkAllReadView(generics.GenericAPIView):
    """
    POST /api/v1/notifications/read-all/
    Marks all notifications for the authenticated user as read in a single query.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        now = timezone.now()
        updated = Notification.objects.filter(user=request.user, is_read=False).update(
            is_read=True,
            read_at=now,
        )
        return api_success(
            data={'updated_count': updated},
            message="Đã đánh dấu tất cả thông báo là đã đọc",
        )


NotificationReadAllView = NotificationMarkAllReadView
NotificationDeleteView = NotificationDetailView


def _authenticate_sse_request(request):
    """Authenticate SSE connection using Bearer header or ?token= query parameter."""
    raw_token = ''
    auth_header = request.META.get('HTTP_AUTHORIZATION', '')
    if auth_header.startswith('Bearer '):
        raw_token = auth_header[7:].strip()
    if not raw_token:
        raw_token = (request.GET.get('token') or '').strip()
    if not raw_token:
        return None
    jwt_auth = JWTAuthentication()
    try:
        validated = jwt_auth.get_validated_token(raw_token)
        return jwt_auth.get_user(validated)
    except (InvalidToken, TokenError, Exception):
        return None


def notification_stream_view(request):
    """
    GET /api/v1/notifications/stream/?token=<jwt>
    Realtime Server-Sent Events (SSE) stream pushing new notifications immediately.
    """
    if request.method == 'OPTIONS':
        resp = HttpResponse(status=204)
        return resp

    user = _authenticate_sse_request(request)
    if not user or not user.is_authenticated:
        return HttpResponse(
            json.dumps({'success': False, 'message': 'Yêu cầu đăng nhập để kết nối thông báo realtime.'}),
            status=401,
            content_type='application/json',
        )

    last_id_raw = request.GET.get('last_id') or request.META.get('HTTP_LAST_EVENT_ID') or '0'
    try:
        last_seen_id = int(last_id_raw)
    except (TypeError, ValueError):
        last_seen_id = 0

    def event_stream():
        q = subscribe_user(user.user_id)
        seen_id = last_seen_id
        try:
            unread_count = Notification.objects.filter(user_id=user.user_id, is_read=False).count()
            yield f"retry: 3000\nevent: connected\ndata: {json.dumps({'unread_count': unread_count})}\n\n"

            # Flush any notifications missed while reconnecting
            if seen_id > 0:
                missed = list(
                    Notification.objects.filter(
                        user_id=user.user_id,
                        notification_id__gt=seen_id,
                    ).order_by('notification_id')[:20]
                )
                for n in missed:
                    seen_id = max(seen_id, n.notification_id)
                    payload = json.dumps(NotificationSerializer(n).data, ensure_ascii=False, default=str)
                    yield f"id: {n.notification_id}\nevent: notification\ndata: {payload}\n\n"
            else:
                latest = (
                    Notification.objects.filter(user_id=user.user_id)
                    .order_by('-notification_id')
                    .values_list('notification_id', flat=True)
                    .first()
                )
                seen_id = latest or 0

            # Keep stream alive for ~45s per cycle (EventSource auto-reconnects cleanly, no leaked WSGI threads)
            deadline = time.monotonic() + 45.0
            while time.monotonic() < deadline:
                remaining = max(0.5, min(10.0, deadline - time.monotonic()))
                try:
                    raw_json = q.get(timeout=remaining)
                    parsed = json.loads(raw_json)
                    nid = int(parsed.get('notification_id') or 0)
                    if nid > seen_id:
                        seen_id = nid
                    yield f"id: {nid}\nevent: notification\ndata: {raw_json}\n\n"
                except queue.Empty:
                    # Cross-process safety check against DB on heartbeat
                    newer = list(
                        Notification.objects.filter(
                            user_id=user.user_id,
                            notification_id__gt=seen_id,
                        ).order_by('notification_id')[:10]
                    )
                    if newer:
                        for n in newer:
                            seen_id = max(seen_id, n.notification_id)
                            payload = json.dumps(NotificationSerializer(n).data, ensure_ascii=False, default=str)
                            yield f"id: {n.notification_id}\nevent: notification\ndata: {payload}\n\n"
                    else:
                        yield ": heartbeat\n\n"
        finally:
            unsubscribe_user(user.user_id, q)

    response = StreamingHttpResponse(event_stream(), content_type='text/event-stream')
    response['Cache-Control'] = 'no-cache'
    response['X-Accel-Buffering'] = 'no'
    return response
