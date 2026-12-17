from datetime import timedelta
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
import logging
from rest_framework import generics, permissions, status
# pyrefly: ignore [missing-import]
from apps.common.responses import api_success, api_error
from apps.common.permissions import IsCraftVillage, user_has_role
from apps.notifications.services import (
    NotificationService,
    VillageNotificationService,
    notify_user,
    notify_village_manager,
)
from apps.payments.models import Payment
from apps.payments.refund_services import (
    calculate_workshop_refund_amount,
    create_or_update_refund_request,
)
from apps.workshops.models import WorkshopSession
from .models import WorkshopBooking
from .serializers import (
    WorkshopBookingSerializer,
    WorkshopBookingListSerializer,
    WorkshopBookingDetailSerializer,
    CreateBookingSerializer,
    BookingAttendanceSerializer,
)

logger = logging.getLogger(__name__)


BOOKING_SELECT_RELATED = (
    'session',
    'session__workshop',
    'session__workshop__village',
    'session__workshop__artisan',
    'session__workshop__detail',
)
BOOKING_PREFETCH = ('payments__refunds', 'reviews')


def _release_booking_seats(booking: WorkshopBooking):
    """Must be called inside transaction.atomic() with locked booking."""
    session = WorkshopSession.objects.select_for_update().get(pk=booking.session_id)
    session.booked_participants = max(0, session.booked_participants - booking.participant_count)
    if (
        session.status == WorkshopSession.SessionStatus.FULL
        and session.booked_participants < session.capacity
        and session.start_at > timezone.now()
    ):
        session.status = WorkshopSession.SessionStatus.OPEN
    session.save(update_fields=['booked_participants', 'status', 'updated_at'])


def expire_unpaid_bookings() -> int:
    """
    Lazily auto-cancel unpaid PENDING workshop bookings that:
      - passed `expires_at` (30-min payment hold), OR
      - passed `session.start_at` (session already started/ended), OR
      - legacy rows with `expires_at=NULL` created more than 30 minutes ago.
    Releases seats atomically and notifies the tourist in realtime.
    """
    now = timezone.now()
    cutoff = now - timedelta(minutes=30)
    expired_ids = list(
        WorkshopBooking.objects.filter(
            status=WorkshopBooking.BookingStatus.PENDING,
        )
        .filter(
            Q(expires_at__isnull=False, expires_at__lte=now)
            | Q(session__start_at__lte=now)
            | Q(expires_at__isnull=True, created_at__lte=cutoff)
        )
        .exclude(payments__status=Payment.PaymentRecordStatus.SUCCESS)
        .values_list('booking_id', flat=True)[:50]
    )
    if not expired_ids:
        return 0

    count = 0
    for bid in expired_ids:
        with transaction.atomic():
            booking = (
                WorkshopBooking.objects.select_for_update()
                .select_related('user', 'session', 'session__workshop')
                .filter(pk=bid, status=WorkshopBooking.BookingStatus.PENDING)
                .first()
            )
            if not booking:
                continue
            if Payment.objects.filter(booking=booking, status=Payment.PaymentRecordStatus.SUCCESS).exists():
                continue
            past_session = booking.session.start_at <= now
            booking.status = WorkshopBooking.BookingStatus.CANCELLED
            booking.cancelled_at = now
            booking.expires_at = None
            booking.save(update_fields=['status', 'cancelled_at', 'expires_at', 'updated_at'])
            _release_booking_seats(booking)
            Payment.objects.filter(
                booking=booking,
                status=Payment.PaymentRecordStatus.PENDING,
            ).update(status=Payment.PaymentRecordStatus.CANCELLED)
            notify_user(
                booking.user,
                notification_type='BOOKING_EXPIRED',
                title=f"Đã hủy đặt chỗ quá hạn {booking.booking_code}",
                message=(
                    f"Lượt đặt chỗ {booking.booking_code} cho workshop \"{booking.session.workshop.workshop_name}\" "
                    + (
                        "đã quá giờ diễn ra mà chưa hoàn tất thanh toán nên đã được tự động hủy."
                        if past_session
                        else "đã hết thời hạn thanh toán 30 phút nên ghế đã được tự động giải phóng."
                    )
                ),
                target_type='BOOKING',
                target_id=booking.booking_id,
            )
            count += 1
    return count


class BookingListCreateView(generics.GenericAPIView):
    """
    GET /api/v1/bookings/ - List bookings (scoped by role: Tourist sees own, Craft Village sees managed village, Admin sees all/filtered)
    POST /api/v1/bookings/ - Book a workshop session
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from django.db.models import Q
        from apps.workshops.services import sync_workshop_session_statuses
        expire_unpaid_bookings()
        sync_workshop_session_statuses()
        user = request.user

        is_admin = user_has_role(user, 'ADMIN')
        is_village_manager = user_has_role(user, 'CRAFT_VILLAGE')

        if is_admin:
            qs = WorkshopBooking.objects.all()
            village_id = request.query_params.get('village_id')
            if village_id and str(village_id).isdigit():
                qs = qs.filter(session__workshop__village_id=int(village_id))
        elif is_village_manager:
            managed_village = getattr(user, 'managed_village', None)
            if managed_village:
                qs = WorkshopBooking.objects.filter(
                    session__workshop__village=managed_village
                )
            else:
                return api_error(message="Tài khoản chưa được liên kết với làng nghề.", status_code=status.HTTP_403_FORBIDDEN)
        else:
            qs = WorkshopBooking.objects.filter(user=user)

        status_param = request.query_params.get('status')
        if status_param and status_param != 'ALL':
            if status_param in WorkshopBooking.BookingStatus.values:
                qs = qs.filter(status=status_param)

        workshop_id = request.query_params.get('workshop_id')
        if workshop_id and workshop_id != 'ALL' and str(workshop_id).isdigit():
            qs = qs.filter(session__workshop_id=int(workshop_id))

        search = request.query_params.get('search')
        if search:
            s = search.strip()
            qs = qs.filter(
                Q(booking_code__icontains=s)
                | Q(user__full_name__icontains=s)
                | Q(session__workshop__workshop_name__icontains=s)
            )

        qs = (
            qs.select_related('user', *BOOKING_SELECT_RELATED)
            .prefetch_related(*BOOKING_PREFETCH)
            .order_by('-created_at')
        )
        serializer = WorkshopBookingListSerializer(qs, many=True)
        return api_success(data=serializer.data, message="Lấy danh sách đăng ký workshop thành công")

    def post(self, request):
        if not user_has_role(request.user, 'TOURIST'):
            return api_error(
                message="Chức năng đặt chỗ workshop chỉ dành riêng cho tài khoản Du khách.",
                status_code=status.HTTP_403_FORBIDDEN
            )
        expire_unpaid_bookings()
        serializer = CreateBookingSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        booking = serializer.save()
        booking = (
            WorkshopBooking.objects.select_related('user', *BOOKING_SELECT_RELATED)
            .prefetch_related(*BOOKING_PREFETCH)
            .get(pk=booking.booking_id)
        )
        try:
            if hasattr(booking, 'session') and hasattr(booking.session, 'workshop') and hasattr(booking.session.workshop, 'village'):
                VillageNotificationService.notify_new_booking(booking.session.workshop.village, booking)
            # Only notify booking confirmed if already CONFIRMED (unpaid PENDING already got BOOKING_CREATED)
            if booking.status == WorkshopBooking.BookingStatus.CONFIRMED:
                NotificationService.notify_tourist_booking_confirmed(booking)
        except Exception:
            pass
        return api_success(
            data=WorkshopBookingDetailSerializer(booking).data,
            message="Đặt chỗ trải nghiệm thành công!",
            status_code=status.HTTP_201_CREATED,
        )


class BookingDetailView(generics.GenericAPIView):
    """
    GET /api/v1/bookings/<id>/ - Get booking details with strict role & village scoping
    """
    permission_classes = [permissions.IsAuthenticated]

    def _get_booking_and_check_permission(self, request, pk):
        try:
            booking = (
                WorkshopBooking.objects.select_related('user', *BOOKING_SELECT_RELATED)
                .prefetch_related(*BOOKING_PREFETCH)
                .get(pk=pk)
            )
        except WorkshopBooking.DoesNotExist:
            return None, api_error(message="Không tìm thấy đơn đăng ký workshop", status_code=status.HTTP_404_NOT_FOUND)

        user = request.user
        is_admin = user_has_role(user, 'ADMIN')
        is_village_manager = user_has_role(user, 'CRAFT_VILLAGE')

        if is_admin:
            return booking, None
        if is_village_manager:
            managed_village = getattr(user, 'managed_village', None)
            if managed_village:
                if booking.session.workshop.village_id == managed_village.village_id:
                    return booking, None
                return None, api_error(message="Bạn không có quyền xem đơn đăng ký của làng nghề khác.", status_code=status.HTTP_403_FORBIDDEN)
            return None, api_error(message="Tài khoản chưa được liên kết với làng nghề.", status_code=status.HTTP_403_FORBIDDEN)
        if booking.user_id == user.user_id:
            return booking, None
        return None, api_error(message="Bạn không có quyền xem đơn đăng ký này.", status_code=status.HTTP_403_FORBIDDEN)

    def get(self, request, pk):
        from apps.workshops.services import sync_workshop_session_statuses
        expire_unpaid_bookings()
        sync_workshop_session_statuses()
        booking, err_resp = self._get_booking_and_check_permission(request, pk)
        if err_resp:
            return err_resp
        return api_success(data=WorkshopBookingDetailSerializer(booking).data, message="Lấy chi tiết thành công")


class BookingCancelView(generics.GenericAPIView):
    """
    POST /api/v1/bookings/<id>/cancel/
    Atomically cancel a user's upcoming booking, restore seats, enforce 24h RefundPolicy,
    and require reason + bank account details for paid bookings to send a Refund request to Admin.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        expire_unpaid_bookings()
        reason = str(request.data.get('reason') or '').strip()
        bank_name = str(request.data.get('bank_name') or '').strip()
        bank_account_number = str(request.data.get('bank_account_number') or '').strip().replace(' ', '')
        bank_account_holder = str(request.data.get('bank_account_holder') or '').strip()

        with transaction.atomic():
            try:
                booking = (
                    WorkshopBooking.objects.select_for_update()
                    .select_related('user', *BOOKING_SELECT_RELATED)
                    .get(pk=pk)
                )
            except WorkshopBooking.DoesNotExist:
                return api_error(message="Không tìm thấy đơn đăng ký workshop", status_code=404)

            user = request.user
            is_admin = user_has_role(user, 'ADMIN')
            is_village_manager = user_has_role(user, 'CRAFT_VILLAGE')
            is_owner = (booking.user_id == user.user_id)
            managed_village = getattr(user, 'managed_village', None) if is_village_manager else None
            is_village_owner = bool(
                managed_village and booking.session.workshop.village_id == managed_village.village_id
            )
            if not (is_admin or is_owner or is_village_owner):
                return api_error(message="Bạn không có quyền thao tác trên đơn đăng ký này.", status_code=status.HTTP_403_FORBIDDEN)

            if booking.status == WorkshopBooking.BookingStatus.CANCELLED:
                return api_error(message="Đơn đăng ký đã được hủy trước đó.", status_code=400)

            if booking.status in (
                WorkshopBooking.BookingStatus.CHECKED_IN,
                WorkshopBooking.BookingStatus.NO_SHOW,
            ):
                return api_error(message=f"Đơn đăng ký đang ở trạng thái {booking.status}, không thể hủy", status_code=400)

            if booking.session.start_at <= timezone.now():
                return api_error(
                    message="Phiên workshop đã bắt đầu hoặc đã kết thúc, không thể hủy đặt chỗ.",
                    status_code=400,
                )

            paid_payment = (
                Payment.objects.filter(booking=booking, status=Payment.PaymentRecordStatus.SUCCESS)
                .order_by('-paid_at', '-created_at')
                .first()
            )
            if paid_payment and is_owner and not (is_admin or is_village_owner):
                if len(reason) < 5 or len(bank_name) < 2 or len(bank_account_number) < 6 or len(bank_account_holder) < 2:
                    return api_error(
                        message=(
                            "Lượt đặt workshop đã thanh toán cần cung cấp đầy đủ lý do hủy (tối thiểu 5 ký tự) "
                            "và thông tin tài khoản nhận hoàn tiền (ngân hàng, số tài khoản, tên chủ tài khoản)."
                        ),
                        status_code=400,
                    )

            session = WorkshopSession.objects.select_for_update().get(pk=booking.session_id)
            if session.booked_participants < booking.participant_count:
                return api_error(
                    message=f"Dữ liệu số chỗ không nhất quán: session chỉ còn {session.booked_participants} người nhưng đơn đặt yêu cầu {booking.participant_count} người.",
                    status_code=status.HTTP_409_CONFLICT,
                )
            session.booked_participants -= booking.participant_count
            if (
                session.status == WorkshopSession.SessionStatus.FULL
                and session.booked_participants < session.capacity
                and session.start_at > timezone.now()
            ):
                session.status = WorkshopSession.SessionStatus.OPEN
            session.save(update_fields=['booked_participants', 'status', 'updated_at'])

            booking.status = WorkshopBooking.BookingStatus.CANCELLED
            booking.cancelled_at = timezone.now()
            booking.save(update_fields=['status', 'cancelled_at', 'updated_at'])

            Payment.objects.filter(
                booking=booking,
                status=Payment.PaymentRecordStatus.PENDING,
            ).update(status=Payment.PaymentRecordStatus.CANCELLED)

            refund_pct = None
            cancelled_by_staff = bool(is_admin or is_village_owner) and not is_owner
            if paid_payment:
                if cancelled_by_staff:
                    refund_amount = paid_payment.amount
                    policy = None
                    refund_pct = 100
                    policy_note = (
                        f"[Hoàn 100% - Làng nghề hủy đặt chỗ] {reason}"
                        if reason
                        else "[Hoàn 100% - Làng nghề hủy đặt chỗ] Làng nghề đã hủy lượt đặt workshop."
                    )
                else:
                    refund_amount, policy, refund_pct = calculate_workshop_refund_amount(
                        booking, paid_payment.amount
                    )
                    policy_note = (
                        f"[Chính sách hoàn {int(refund_pct)}%] {reason}"
                        if refund_pct is not None and reason
                        else (reason or "Hủy đặt chỗ workshop đã thanh toán")
                    )
                create_or_update_refund_request(
                    payment=paid_payment,
                    requested_by=booking.user,
                    reason=policy_note,
                    bank_name=bank_name,
                    bank_account_number=bank_account_number,
                    bank_account_holder=bank_account_holder,
                    amount_requested=refund_amount,
                    refund_policy=policy,
                    notify=True,
                )
            else:
                notify_user(
                    booking.user,
                    notification_type='BOOKING_CANCELLED',
                    title=f"Đã hủy đặt chỗ {booking.booking_code}",
                    message=(
                        f"Làng nghề đã hủy lượt đặt workshop \"{booking.session.workshop.workshop_name}\" ({booking.booking_code})."
                        if cancelled_by_staff
                        else f"Lượt đặt workshop \"{booking.session.workshop.workshop_name}\" đã được hủy thành công."
                    ),
                    target_type='BOOKING',
                    target_id=booking.booking_id,
                )

            if not cancelled_by_staff:
                notify_village_manager(
                    booking.session.workshop.village,
                    notification_type='BOOKING_CANCELLED',
                    title=f"Khách hủy đặt chỗ {booking.booking_code}",
                    message=f"Khách hàng đã hủy {booking.participant_count} chỗ tại workshop \"{booking.session.workshop.workshop_name}\".",
                    target_type='BOOKING',
                    target_id=booking.booking_id,
                )

        booking = (
            WorkshopBooking.objects.select_related('user', *BOOKING_SELECT_RELATED)
            .prefetch_related(*BOOKING_PREFETCH)
            .get(pk=pk)
        )
        return api_success(
            data=WorkshopBookingDetailSerializer(booking).data,
            message=(
                f"Đã hủy đặt chỗ và gửi yêu cầu hoàn tiền ({int(refund_pct)}%) tới Quản trị viên!"
                if paid_payment and refund_pct is not None
                else "Hủy đơn đặt workshop thành công"
            ),
        )


BookingDetailCancelView = BookingCancelView


class VillageBookingListView(generics.GenericAPIView):
    """
    GET /api/v1/bookings/village/
    List bookings belonging to the authenticated Craft Village Manager's village (or all for Admin).
    """
    permission_classes = [permissions.IsAuthenticated, IsCraftVillage]

    def get(self, request):
        from apps.workshops.services import sync_workshop_session_statuses
        expire_unpaid_bookings()
        sync_workshop_session_statuses()
        user = request.user
        qs = (
            WorkshopBooking.objects.select_related(*BOOKING_SELECT_RELATED)
            .prefetch_related(*BOOKING_PREFETCH)
            .order_by('-created_at')
        )

        if not user_has_role(user, 'ADMIN'):
            managed_village = getattr(user, 'managed_village', None)
            if not managed_village:
                return api_error(message="Tài khoản chưa quản lý làng nghề nào.", status_code=403)
            qs = qs.filter(session__workshop__village_id=managed_village.village_id)

        status_filter = (request.query_params.get('status') or '').strip().upper()
        if status_filter and status_filter in WorkshopBooking.BookingStatus.values:
            qs = qs.filter(status=status_filter)

        return api_success(
            data=WorkshopBookingSerializer(qs, many=True).data,
            message="Lấy danh sách đặt chỗ của làng nghề thành công",
        )


VALID_VILLAGE_BOOKING_TRANSITIONS = {
    WorkshopBooking.BookingStatus.PENDING: [
        WorkshopBooking.BookingStatus.CONFIRMED,
        WorkshopBooking.BookingStatus.CANCELLED,
    ],
    WorkshopBooking.BookingStatus.CONFIRMED: [
        WorkshopBooking.BookingStatus.CHECKED_IN,
        WorkshopBooking.BookingStatus.NO_SHOW,
        WorkshopBooking.BookingStatus.CANCELLED,
    ],
}


class VillageBookingStatusView(generics.GenericAPIView):
    """
    PATCH /api/v1/bookings/<id>/status/
    Allow Craft Village Manager (of the owning village) or Admin to confirm, complete, mark no-show, or cancel bookings.
    """
    permission_classes = [permissions.IsAuthenticated, IsCraftVillage]

    def patch(self, request, pk):
        expire_unpaid_bookings()
        new_status = str(request.data.get('status') or '').strip().upper()
        if new_status not in WorkshopBooking.BookingStatus.values:
            return api_error(message="Trạng thái booking không hợp lệ.", status_code=400)

        with transaction.atomic():
            try:
                booking = (
                    WorkshopBooking.objects.select_for_update()
                    .select_related('user', 'session', 'session__workshop', 'session__workshop__village')
                    .get(pk=pk)
                )
            except WorkshopBooking.DoesNotExist:
                return api_error(message="Không tìm thấy đơn đăng ký workshop.", status_code=404)

            user = request.user
            if not user_has_role(user, 'ADMIN'):
                managed_village = getattr(user, 'managed_village', None)
                if (
                    not managed_village
                    or managed_village.status != 'ACTIVE'
                    or booking.session.workshop.village_id != managed_village.village_id
                ):
                    return api_error(
                        message="Bạn chỉ có quyền xử lý lượt đặt chỗ thuộc làng nghề đang hoạt động của mình.",
                        status_code=403,
                    )

            allowed = VALID_VILLAGE_BOOKING_TRANSITIONS.get(booking.status, [])
            if new_status not in allowed:
                return api_error(
                    message=f"Không thể chuyển trạng thái từ {booking.status} sang {new_status}.",
                    status_code=400,
                )

            now = timezone.now()
            if booking.session.status == WorkshopSession.SessionStatus.CANCELLED:
                return api_error(
                    message="Phiên workshop đã bị hủy, không thể cập nhật trạng thái đặt chỗ.",
                    status_code=400,
                )
            if new_status == WorkshopBooking.BookingStatus.CONFIRMED:
                has_paid = Payment.objects.filter(
                    booking=booking, status=Payment.PaymentRecordStatus.SUCCESS
                ).exists()
                if not has_paid:
                    return api_error(
                        message="Chỉ có thể xác nhận lượt đặt chỗ sau khi khách đã hoàn tất thanh toán.",
                        status_code=400,
                    )
                if booking.session.end_at <= now:
                    return api_error(
                        message="Phiên workshop đã kết thúc, không thể xác nhận đặt chỗ.",
                        status_code=400,
                    )

            if new_status == WorkshopBooking.BookingStatus.CANCELLED and booking.session.start_at <= now:
                return api_error(
                    message="Phiên workshop đã bắt đầu hoặc đã kết thúc, không thể hủy đặt chỗ (chỉ có thể đánh dấu Đã check-in hoặc Không tham gia).",
                    status_code=400,
                )

            if new_status == WorkshopBooking.BookingStatus.CHECKED_IN and now < booking.session.start_at - timedelta(minutes=60):
                return api_error(
                    message="Chỉ có thể check-in từ 60 phút trước giờ bắt đầu buổi workshop.",
                    status_code=400,
                )
            if new_status == WorkshopBooking.BookingStatus.NO_SHOW and booking.session.start_at > now:
                return api_error(
                    message="Chỉ có thể đánh dấu Không tham gia sau khi buổi workshop đã bắt đầu.",
                    status_code=400,
                )

            booking.status = new_status
            update_fields = ['status', 'expires_at', 'updated_at']
            if new_status == WorkshopBooking.BookingStatus.CANCELLED:
                booking.cancelled_at = now
                booking.expires_at = None
                update_fields.append('cancelled_at')
            elif new_status == WorkshopBooking.BookingStatus.CONFIRMED:
                booking.expires_at = None
            booking.save(update_fields=update_fields)

            if new_status == WorkshopBooking.BookingStatus.CONFIRMED:
                from apps.notifications.email_service import send_workshop_ticket_email
                send_workshop_ticket_email(booking)

            created_refund_for_cancel = False
            if new_status == WorkshopBooking.BookingStatus.CANCELLED:
                _release_booking_seats(booking)
                Payment.objects.filter(
                    booking=booking,
                    status=Payment.PaymentRecordStatus.PENDING,
                ).update(status=Payment.PaymentRecordStatus.CANCELLED)
                paid_payment = (
                    Payment.objects.filter(booking=booking, status=Payment.PaymentRecordStatus.SUCCESS)
                    .order_by('-paid_at', '-created_at')
                    .first()
                )
                if paid_payment:
                    create_or_update_refund_request(
                        payment=paid_payment,
                        requested_by=booking.user,
                        reason='Làng nghề hủy lượt đặt chỗ workshop (hoàn 100%) — chờ hoàn tiền.',
                        amount_requested=paid_payment.amount,
                        notify=True,
                    )
                    created_refund_for_cancel = True

            ws_name = booking.session.workshop.workshop_name
            msg_map = {
                WorkshopBooking.BookingStatus.CONFIRMED: (
                    f"Đặt chỗ {booking.booking_code} đã được xác nhận",
                    f"Làng nghề đã xác nhận suất học \"{ws_name}\". Bạn có thể xem Vé điện tử & QR Check-in ngay!",
                ),
                WorkshopBooking.BookingStatus.CHECKED_IN: (
                    f"Đã check-in thành công {booking.booking_code}",
                    f"Bạn đã check-in tham gia workshop \"{ws_name}\". Sau khi buổi trải nghiệm kết thúc, bạn có thể gửi đánh giá cho nghệ nhân nhé!",
                ),
                WorkshopBooking.BookingStatus.NO_SHOW: (
                    f"Ghi nhận không tham gia {booking.booking_code}",
                    f"Làng nghề ghi nhận bạn không tham gia buổi workshop \"{ws_name}\". Theo chính sách, chi phí đặt chỗ không được hoàn lại.",
                ),
                WorkshopBooking.BookingStatus.CANCELLED: (
                    f"Làng nghề đã hủy đặt chỗ {booking.booking_code}",
                    f"Rất tiếc buổi workshop \"{ws_name}\" đã bị hủy bởi làng nghề.",
                ),
            }
            if new_status in msg_map and not (
                new_status == WorkshopBooking.BookingStatus.CANCELLED and created_refund_for_cancel
            ):
                t, m = msg_map[new_status]
                notify_user(
                    booking.user,
                    notification_type=f"BOOKING_{new_status}",
                    title=t,
                    message=m,
                    target_type='BOOKING',
                    target_id=booking.booking_id,
                )

        booking = (
            WorkshopBooking.objects.select_related(*BOOKING_SELECT_RELATED)
            .prefetch_related(*BOOKING_PREFETCH)
            .get(pk=pk)
        )
        return api_success(
            data=WorkshopBookingSerializer(booking).data,
            message=f"Cập nhật trạng thái đặt chỗ sang {new_status} thành công!",
        )
class BookingAttendanceView(generics.GenericAPIView):
    """
    POST /api/v1/bookings/<int:pk>/attendance/
    F05.09 - Điểm danh khách tham gia workshop (Attendance Check-in / No-show).
    Chỉ cho phép Quản lý làng nghề (sở hữu workshop) hoặc Admin thực hiện.
    Chuyển đổi trạng thái:
      CONFIRMED -> CHECKED_IN (Xác nhận check-in tham gia)
      CONFIRMED -> NO_SHOW (Báo không tham gia)
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = BookingAttendanceSerializer

    def post(self, request, pk):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target_status = serializer.validated_data['status']

        from datetime import timedelta
        from django.db import transaction
        from apps.workshops.models import WorkshopSession

        with transaction.atomic():
            # 1. Lock the booking record first with select_for_update() to prevent race conditions
            try:
                booking = WorkshopBooking.objects.select_for_update().select_related(
                    'session',
                    'session__workshop',
                    'session__workshop__village',
                ).get(pk=pk)
            except WorkshopBooking.DoesNotExist:
                return api_error(
                    message="Không tìm thấy đơn đăng ký workshop.",
                    status_code=status.HTTP_404_NOT_FOUND
                )

            session = booking.session
            workshop = session.workshop

            # 2. Check Permissions (Admin or Manager of the owning village)
            user = request.user
            is_admin = user_has_role(user, 'ADMIN')
            is_village_manager = user_has_role(user, 'CRAFT_VILLAGE')
            is_village_owner = (
                is_village_manager and
                hasattr(user, 'managed_village') and
                user.managed_village and
                user.managed_village.status == 'ACTIVE' and
                workshop.village_id == user.managed_village.village_id
            )

            if not (is_admin or is_village_owner):
                return api_error(
                    message="Bạn không có quyền điểm danh đơn đăng ký của làng nghề khác.",
                    status_code=status.HTTP_403_FORBIDDEN
                )

            # 3. Check Session Status
            if session.status == WorkshopSession.SessionStatus.CANCELLED:
                return api_error(
                    message="Không thể điểm danh cho ca workshop đã bị hủy.",
                    status_code=status.HTTP_400_BAD_REQUEST
                )

            # 4. Anti-double processing & State Transition Rules
            if booking.status in [WorkshopBooking.BookingStatus.CHECKED_IN, WorkshopBooking.BookingStatus.NO_SHOW]:
                return api_error(
                    message=f"Đơn đăng ký này đã được xử lý điểm danh trước đó ({booking.get_status_display()}).",
                    status_code=status.HTTP_400_BAD_REQUEST
                )

            if booking.status != WorkshopBooking.BookingStatus.CONFIRMED:
                return api_error(
                    message=f"Chỉ có thể điểm danh cho đơn đăng ký ở trạng thái 'Đã xác nhận' (CONFIRMED). Trạng thái hiện tại: {booking.get_status_display()}.",
                    status_code=status.HTTP_400_BAD_REQUEST
                )

            # 5. Time Window Validation
            now = timezone.now()
            start_window = session.start_at - timedelta(minutes=60)
            end_window = session.end_at + timedelta(hours=24)

            if now < start_window:
                return api_error(
                    message=f"Chưa đến thời gian mở điểm danh cho buổi workshop này (chỉ mở trước giờ bắt đầu tối đa 60 phút, từ {start_window.strftime('%H:%M %d/%m/%Y')}).",
                    status_code=status.HTTP_400_BAD_REQUEST
                )

            if now > end_window:
                return api_error(
                    message=f"Thời hạn điểm danh cho buổi workshop này đã kết thúc (khóa sau {end_window.strftime('%H:%M %d/%m/%Y')}).",
                    status_code=status.HTTP_400_BAD_REQUEST
                )

            # Rule for NO_SHOW: cannot mark no-show before the session starts
            if target_status == WorkshopBooking.BookingStatus.NO_SHOW and now < session.start_at:
                return api_error(
                    message=f"Không thể báo không tham gia trước khi buổi workshop chính thức bắt đầu ({session.start_at.strftime('%H:%M %d/%m/%Y')}).",
                    status_code=status.HTTP_400_BAD_REQUEST
                )

            # 6. Apply Attendance Update (Capacity & Payment remain untouched!)
            booking.status = target_status
            booking.save(update_fields=['status', 'updated_at'])

        booking.refresh_from_db()
        action_msg = (
            "Check-in khách tham gia workshop thành công!"
            if target_status == WorkshopBooking.BookingStatus.CHECKED_IN
            else "Đã ghi nhận khách không tham gia (No-show)."
        )
        return api_success(
            data=WorkshopBookingDetailSerializer(booking).data,
            message=action_msg
        )
