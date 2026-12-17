"""
User Support Requests & Admin Support Handling API Views.
Allows authenticated users (Tourist / Craft Village) to submit support requests
(e.g., changing locked account email, account security, orders/workshops, refunds)
and allows Administrators to review, respond, and apply approved email changes safely.
"""

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

# pyrefly: ignore [missing-import]
from apps.accounts.models import Role, User
# pyrefly: ignore [missing-import]
from apps.common.permissions import IsAdmin
# pyrefly: ignore [missing-import]
from apps.common.responses import api_error, api_success
# pyrefly: ignore [missing-import]
from apps.notifications.models import Notification

from .models import SupportRequest


CATEGORY_LABELS = dict(SupportRequest.Category.choices)
STATUS_LABELS = dict(SupportRequest.Status.choices)


def _serialize_support_request(req: SupportRequest, include_user_details: bool = True) -> dict:
    user = req.user
    role_code = 'TOURIST'
    role_name = 'Du khách'
    if hasattr(user, 'user_roles'):
        urs = list(user.user_roles.all())
        if urs:
            role_code = urs[0].role.role_code
            role_name = urs[0].role.role_name

    payload = {
        'request_id': req.request_id,
        'ticket_code': req.ticket_code,
        'category': req.category,
        'category_label': CATEGORY_LABELS.get(req.category, req.category),
        'subject': req.subject,
        'description': req.description,
        'current_email_snapshot': req.current_email_snapshot or user.email,
        'requested_email': req.requested_email,
        'email_applied': bool(req.email_applied),
        'status': req.status,
        'status_label': STATUS_LABELS.get(req.status, req.status),
        'admin_note': req.admin_note,
        'handled_by_name': req.handled_by.full_name if req.handled_by_id else None,
        'handled_at': req.handled_at.isoformat() if req.handled_at else None,
        'created_at': req.created_at.isoformat() if req.created_at else None,
        'updated_at': req.updated_at.isoformat() if req.updated_at else None,
    }
    if include_user_details:
        payload.update({
            'user_id': user.user_id,
            'user_full_name': user.full_name or user.email,
            'user_email': user.email,
            'user_phone': user.phone,
            'user_avatar_url': user.avatar_url,
            'user_role_code': role_code,
            'user_role_name': role_name,
        })
    return payload


def _notify_admins_new_support(req: SupportRequest) -> None:
    try:
        from apps.notifications.services import notify_admins
        cat_label = CATEGORY_LABELS.get(req.category, req.category)
        notify_admins(
            notification_type='SUPPORT_REQUEST_CREATED',
            title=f'Yêu cầu hỗ trợ mới ({req.ticket_code})',
            message=(
                f'{req.user.full_name or req.user.email} vừa gửi yêu cầu "{cat_label}": '
                f'{req.subject}'
            ),
            target_type='SUPPORT_REQUEST',
            target_id=req.request_id,
        )
    except Exception:
        pass


def _notify_user_support_updated(req: SupportRequest, applied_email: bool = False) -> None:
    try:
        from apps.notifications.services import notify_user
        if applied_email:
            title = f'Đã cập nhật email mới ({req.ticket_code})'
            msg = (
                f'Quản trị viên đã phê duyệt và cập nhật email tài khoản của bạn thành '
                f'{req.requested_email}.'
            )
            if req.admin_note:
                msg += f' Ghi chú: {req.admin_note}'
        elif req.status == SupportRequest.Status.RESOLVED:
            title = f'Yêu cầu hỗ trợ đã được giải quyết ({req.ticket_code})'
            msg = req.admin_note or f'Yêu cầu "{req.subject}" của bạn đã được Quản trị viên giải quyết.'
        elif req.status == SupportRequest.Status.REJECTED:
            title = f'Yêu cầu hỗ trợ bị từ chối ({req.ticket_code})'
            msg = f'Yêu cầu "{req.subject}" chưa được chấp thuận. Lý do: {req.admin_note or "Không đạt điều kiện."}'
        elif req.status == SupportRequest.Status.IN_PROGRESS:
            title = f'Yêu cầu hỗ trợ đang được xử lý ({req.ticket_code})'
            msg = req.admin_note or f'Quản trị viên đang tiếp nhận và kiểm tra yêu cầu "{req.subject}" của bạn.'
        else:
            return

        notify_user(
            user=req.user,
            notification_type='SUPPORT_REQUEST_UPDATED',
            title=title,
            message=msg,
            target_type='SUPPORT_REQUEST',
            target_id=req.request_id,
        )
    except Exception:
        pass


class MySupportRequestListCreateView(APIView):
    """
    GET  /api/v1/support-requests/   -> List current authenticated user's support requests
    POST /api/v1/support-requests/   -> Submit a new support request (e.g., email change)
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = (
            SupportRequest.objects.filter(user=request.user)
            .select_related('user', 'handled_by')
            .prefetch_related('user__user_roles__role')
            .order_by('-created_at')
        )
        items = [_serialize_support_request(req, include_user_details=False) for req in qs]
        return api_success(
            data=items,
            message='Lấy danh sách yêu cầu hỗ trợ thành công',
        )

    def post(self, request):
        user = request.user
        category = (request.data.get('category') or SupportRequest.Category.EMAIL_CHANGE).strip().upper()
        subject = (request.data.get('subject') or '').strip()
        description = (request.data.get('description') or '').strip()
        requested_email = (request.data.get('requested_email') or '').strip().lower()

        valid_categories = {choice[0] for choice in SupportRequest.Category.choices}
        if category not in valid_categories:
            return api_error(
                message='Loại yêu cầu hỗ trợ không hợp lệ.',
                status_code=400,
            )

        if not subject or len(subject) < 5:
            return api_error(
                message='Vui lòng nhập tiêu đề yêu cầu tối thiểu 5 ký tự.',
                status_code=400,
            )
        if len(subject) > 200:
            return api_error(
                message='Tiêu đề yêu cầu tối đa 200 ký tự.',
                status_code=400,
            )
        if not description or len(description) < 10:
            return api_error(
                message='Vui lòng mô tả chi tiết yêu cầu (tối thiểu 10 ký tự) để Quản trị viên hỗ trợ nhanh nhất.',
                status_code=400,
            )

        if category == SupportRequest.Category.EMAIL_CHANGE:
            if not requested_email:
                return api_error(
                    message='Vui lòng nhập địa chỉ email mới mong muốn.',
                    status_code=400,
                )
            try:
                validate_email(requested_email)
            except DjangoValidationError:
                return api_error(
                    message='Địa chỉ email mới không đúng định dạng.',
                    status_code=400,
                )

            if requested_email == (user.email or '').strip().lower():
                return api_error(
                    message='Email mới phải khác với email hiện tại của tài khoản.',
                    status_code=400,
                )

            if User.objects.filter(email__iexact=requested_email).exclude(pk=user.pk).exists():
                return api_error(
                    message='Địa chỉ email mới này đã được sử dụng bởi một tài khoản khác trên hệ thống.',
                    status_code=400,
                )

            has_open_email_req = SupportRequest.objects.filter(
                user=user,
                category=SupportRequest.Category.EMAIL_CHANGE,
                status__in=[SupportRequest.Status.PENDING, SupportRequest.Status.IN_PROGRESS],
            ).exists()
            if has_open_email_req:
                return api_error(
                    message='Bạn đang có một yêu cầu đổi email chờ xử lý. Vui lòng đợi Quản trị viên phản hồi trước khi gửi yêu cầu mới.',
                    status_code=400,
                )
        else:
            requested_email = None

        req = SupportRequest.objects.create(
            user=user,
            category=category,
            subject=subject,
            description=description,
            current_email_snapshot=user.email,
            requested_email=requested_email,
            status=SupportRequest.Status.PENDING,
        )

        _notify_admins_new_support(req)

        return api_success(
            data=_serialize_support_request(req, include_user_details=False),
            message='Đã gửi yêu cầu hỗ trợ thành công! Quản trị viên sẽ tiếp nhận và phản hồi sớm nhất.',
            status_code=201,
        )


class AdminSupportRequestListView(APIView):
    """
    GET /api/v1/admin/support-requests/
    Query params: search, status, category
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        search = (request.query_params.get('search') or '').strip()
        status_filter = (request.query_params.get('status') or '').strip().upper()
        category_filter = (request.query_params.get('category') or '').strip().upper()

        base_qs = SupportRequest.objects.select_related('user', 'handled_by').prefetch_related(
            'user__user_roles__role'
        )

        summary = {
            'total': base_qs.count(),
            'pending': base_qs.filter(status=SupportRequest.Status.PENDING).count(),
            'in_progress': base_qs.filter(status=SupportRequest.Status.IN_PROGRESS).count(),
            'resolved': base_qs.filter(status=SupportRequest.Status.RESOLVED).count(),
            'rejected': base_qs.filter(status=SupportRequest.Status.REJECTED).count(),
            'email_change_pending': base_qs.filter(
                category=SupportRequest.Category.EMAIL_CHANGE,
                status__in=[SupportRequest.Status.PENDING, SupportRequest.Status.IN_PROGRESS],
            ).count(),
        }

        filtered_qs = base_qs
        if status_filter and status_filter != 'ALL':
            filtered_qs = filtered_qs.filter(status=status_filter)
        if category_filter and category_filter != 'ALL':
            filtered_qs = filtered_qs.filter(category=category_filter)
        if search:
            filtered_qs = filtered_qs.filter(
                Q(ticket_code__icontains=search)
                | Q(subject__icontains=search)
                | Q(description__icontains=search)
                | Q(requested_email__icontains=search)
                | Q(user__full_name__icontains=search)
                | Q(user__email__icontains=search)
            )

        filtered_qs = filtered_qs.order_by('-created_at')
        items = [_serialize_support_request(r, include_user_details=True) for r in filtered_qs]

        return api_success(
            data={
                'summary': summary,
                'requests': items,
            },
            message='Lấy danh sách yêu cầu hỗ trợ người dùng thành công',
        )


class AdminSupportRequestUpdateView(APIView):
    """
    PATCH /api/v1/admin/support-requests/<int:request_id>/
    Body: {
      status: 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED' | 'PENDING',
      admin_note?: string,
      apply_email_change?: boolean
    }
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def patch(self, request, request_id: int):
        next_status = (request.data.get('status') or '').strip().upper()
        admin_note = request.data.get('admin_note')
        if admin_note is not None:
            admin_note = str(admin_note).strip()
        apply_email_change = bool(request.data.get('apply_email_change', False))

        valid_statuses = {choice[0] for choice in SupportRequest.Status.choices}
        if next_status and next_status not in valid_statuses:
            return api_error(message='Trạng thái xử lý không hợp lệ.', status_code=400)

        applied_now = False
        with transaction.atomic():
            try:
                sup_req = (
                    SupportRequest.objects.select_for_update()
                    .select_related('user', 'handled_by')
                    .prefetch_related('user__user_roles__role')
                    .get(pk=request_id)
                )
            except SupportRequest.DoesNotExist:
                return api_error(message='Không tìm thấy yêu cầu hỗ trợ.', status_code=404)

            if sup_req.status in (SupportRequest.Status.RESOLVED, SupportRequest.Status.REJECTED):
                return api_error(
                    message='Yêu cầu hỗ trợ này đã kết thúc (Đã giải quyết hoặc Từ chối), không thể thay đổi trạng thái.',
                    status_code=400,
                )

            if not next_status:
                next_status = sup_req.status

            if next_status == SupportRequest.Status.REJECTED and not admin_note:
                return api_error(
                    message='Vui lòng nhập lý do từ chối để thông báo rõ ràng tới người dùng.',
                    status_code=400,
                )

            if apply_email_change:
                if sup_req.category != SupportRequest.Category.EMAIL_CHANGE:
                    return api_error(
                        message='Chỉ yêu cầu thuộc loại Đổi địa chỉ email mới hỗ trợ tự động cập nhật email.',
                        status_code=400,
                    )
                if not sup_req.requested_email:
                    return api_error(
                        message='Yêu cầu này không có địa chỉ email mới hợp lệ.',
                        status_code=400,
                    )
                if sup_req.email_applied:
                    return api_error(
                        message='Email mới cho yêu cầu này đã được áp dụng trước đó.',
                        status_code=400,
                    )
                target_user = sup_req.user
                if target_user.user_roles.filter(role__role_code=Role.RoleCode.ADMIN).exists():
                    return api_error(
                        message='Không thể thay đổi email của tài khoản Quản trị viên qua mục hỗ trợ.',
                        status_code=403,
                    )

                new_email = sup_req.requested_email.strip().lower()
                try:
                    validate_email(new_email)
                except DjangoValidationError:
                    return api_error(message='Địa chỉ email mới không đúng định dạng.', status_code=400)

                if User.objects.filter(email__iexact=new_email).exclude(pk=target_user.pk).exists():
                    return api_error(
                        message='Email mới hiện đã được đăng ký bởi một tài khoản khác, không thể cập nhật.',
                        status_code=400,
                    )

                next_status = SupportRequest.Status.RESOLVED
                if not sup_req.current_email_snapshot:
                    sup_req.current_email_snapshot = target_user.email
                target_user.email = new_email
                target_user.email_verified_at = timezone.now()
                target_user.save(update_fields=['email', 'email_verified_at', 'updated_at'])

                sup_req.email_applied = True
                sup_req.status = next_status
                if admin_note is not None:
                    sup_req.admin_note = admin_note
                elif not sup_req.admin_note:
                    sup_req.admin_note = f'Đã xác minh và cập nhật email tài khoản sang {new_email}.'
                sup_req.handled_by = request.user
                sup_req.handled_at = timezone.now()
                sup_req.save()
                applied_now = True
            else:
                sup_req.status = next_status
                if admin_note is not None:
                    sup_req.admin_note = admin_note
                sup_req.handled_by = request.user
                sup_req.handled_at = timezone.now()
                sup_req.save()

        _notify_user_support_updated(sup_req, applied_email=applied_now)

        sup_req.refresh_from_db()
        return api_success(
            data=_serialize_support_request(sup_req, include_user_details=True),
            message=(
                f'Đã duyệt và cập nhật email mới ({sup_req.requested_email}) cho người dùng thành công!'
                if applied_now
                else 'Cập nhật trạng thái và phản hồi yêu cầu hỗ trợ thành công.'
            ),
        )
