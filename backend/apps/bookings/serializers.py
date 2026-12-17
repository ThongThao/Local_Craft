import uuid
from datetime import timedelta
from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from .models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.notifications.services import notify_user
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop, WorkshopSession

BOOKING_UNPAID_TTL_MINUTES = 30
BOOKING_LEAD_TIME_MINUTES = 60


class WorkshopBookingListSerializer(serializers.ModelSerializer):
    """
    List serializer with PII minimization (omits phone and email from bulk list).
    """
    workshop_id = serializers.IntegerField(source='session.workshop.workshop_id', read_only=True)
    workshop_name = serializers.CharField(source='session.workshop.workshop_name', read_only=True)
    workshop_slug = serializers.CharField(source='session.workshop.slug', read_only=True)
    workshop_code = serializers.SerializerMethodField()
    workshop_image = serializers.CharField(source='session.workshop.cover_image_url', read_only=True)
    workshop_description = serializers.CharField(source='session.workshop.description', read_only=True, default='')
    duration_minutes = serializers.IntegerField(source='session.workshop.duration_minutes', read_only=True, default=0)
    village_id = serializers.IntegerField(source='session.workshop.village.village_id', read_only=True)
    village_name = serializers.CharField(source='session.workshop.village.village_name', read_only=True, default='')
    village_province = serializers.CharField(source='session.workshop.village.province', read_only=True, default='')
    artisan_name = serializers.SerializerMethodField()
    artisan_bio = serializers.SerializerMethodField()
    artisan_experience_years = serializers.SerializerMethodField()
    artisan_avatar = serializers.SerializerMethodField()
    start_at = serializers.DateTimeField(source='session.start_at', read_only=True)
    end_at = serializers.DateTimeField(source='session.end_at', read_only=True)
    session_status = serializers.CharField(source='session.status', read_only=True)
    session_capacity = serializers.IntegerField(source='session.capacity', read_only=True, default=0)
    shift_label = serializers.CharField(source='session.shift_label', read_only=True, default='')
    session_focus = serializers.CharField(source='session.session_focus', read_only=True, default='')
    location_address = serializers.CharField(source='session.workshop.location_address', read_only=True)
    station_badge = serializers.SerializerMethodField()
    takeaway_summary = serializers.SerializerMethodField()
    included_items = serializers.SerializerMethodField()
    booking_policy_note = serializers.SerializerMethodField()
    payment_status = serializers.SerializerMethodField()
    payment_method = serializers.SerializerMethodField()
    payment_code = serializers.SerializerMethodField()
    payment_paid_at = serializers.SerializerMethodField()
    provider_transaction_id = serializers.SerializerMethodField()
    refund = serializers.SerializerMethodField()
    refund_policy_preview = serializers.SerializerMethodField()
    has_review = serializers.SerializerMethodField()
    can_review = serializers.SerializerMethodField()
    user_id = serializers.IntegerField(source='user.user_id', read_only=True)
    customer_name = serializers.CharField(source='user.full_name', read_only=True, default='')
    user_name = serializers.CharField(source='user.full_name', read_only=True, default='')

    class Meta:
        model = WorkshopBooking
        fields = [
            'booking_id',
            'booking_code',
            'session',
            'workshop_id',
            'workshop_name',
            'workshop_slug',
            'workshop_code',
            'workshop_image',
            'workshop_description',
            'duration_minutes',
            'village_id',
            'village_name',
            'village_province',
            'artisan_name',
            'artisan_bio',
            'artisan_experience_years',
            'artisan_avatar',
            'start_at',
            'end_at',
            'session_status',
            'session_capacity',
            'shift_label',
            'session_focus',
            'location_address',
            'station_badge',
            'takeaway_summary',
            'included_items',
            'booking_policy_note',
            'user_id',
            'customer_name',
            'user_name',
            'participant_count',
            'unit_price',
            'total_amount',
            'status',
            'payment_status',
            'payment_method',
            'payment_code',
            'payment_paid_at',
            'provider_transaction_id',
            'refund',
            'refund_policy_preview',
            'has_review',
            'can_review',
            'contact_name',
            'contact_phone',
            'contact_email',
            'expires_at',
            'cancelled_at',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['booking_code', 'unit_price', 'total_amount', 'status', 'cancelled_at', 'created_at', 'updated_at']

    def _get_workshop_detail(self, obj):
        workshop = getattr(obj.session, 'workshop', None)
        return getattr(workshop, 'detail', None) if workshop else None

    def get_artisan_name(self, obj):
        workshop = getattr(obj.session, 'workshop', None)
        if workshop and workshop.artisan:
            return workshop.artisan.display_name
        return ''

    def get_artisan_bio(self, obj):
        workshop = getattr(obj.session, 'workshop', None)
        if workshop and workshop.artisan:
            return workshop.artisan.bio or ''
        return ''

    def get_artisan_experience_years(self, obj):
        workshop = getattr(obj.session, 'workshop', None)
        if workshop and workshop.artisan:
            return workshop.artisan.experience_years or 0
        return 0

    def get_artisan_avatar(self, obj):
        workshop = getattr(obj.session, 'workshop', None)
        if workshop and workshop.artisan:
            return workshop.artisan.avatar_url or ''
        return ''

    def get_workshop_code(self, obj):
        detail = self._get_workshop_detail(obj)
        return getattr(detail, 'workshop_code', '') or ''

    def get_station_badge(self, obj):
        detail = self._get_workshop_detail(obj)
        return getattr(detail, 'station_badge', '') or ''

    def get_takeaway_summary(self, obj):
        detail = self._get_workshop_detail(obj)
        return getattr(detail, 'takeaway_summary', '') or ''

    def get_included_items(self, obj):
        detail = self._get_workshop_detail(obj)
        items = getattr(detail, 'included_items', None)
        return items if isinstance(items, list) else []

    def get_booking_policy_note(self, obj):
        detail = self._get_workshop_detail(obj)
        return getattr(detail, 'booking_policy_note', '') or ''

    def _get_latest_payment(self, obj):
        payments = list(obj.payments.all())
        if not payments:
            return None
        # Prefer REFUNDED/PARTIALLY_REFUNDED > SUCCESS > latest by created_at
        refunded = [p for p in payments if p.status in ('REFUNDED', 'PARTIALLY_REFUNDED')]
        if refunded:
            refunded.sort(key=lambda p: p.updated_at or p.created_at, reverse=True)
            return refunded[0]
        paid = [p for p in payments if p.status == 'SUCCESS']
        if paid:
            paid.sort(key=lambda p: p.paid_at or p.created_at, reverse=True)
            return paid[0]
        payments.sort(key=lambda p: p.created_at, reverse=True)
        return payments[0]

    def get_payment_status(self, obj):
        p = self._get_latest_payment(obj)
        if not p:
            return 'UNPAID'
        if p.status == 'SUCCESS':
            return 'PAID'
        if p.status in ('REFUNDED', 'PARTIALLY_REFUNDED'):
            return p.status
        return 'UNPAID'

    def get_payment_method(self, obj):
        p = self._get_latest_payment(obj)
        if not p or p.status not in ('SUCCESS', 'REFUNDED', 'PARTIALLY_REFUNDED'):
            return ''
        return p.payment_method

    def get_payment_code(self, obj):
        p = self._get_latest_payment(obj)
        if not p or p.status not in ('SUCCESS', 'REFUNDED', 'PARTIALLY_REFUNDED'):
            return ''
        return p.payment_code

    def get_payment_paid_at(self, obj):
        p = self._get_latest_payment(obj)
        if not p or p.status not in ('SUCCESS', 'REFUNDED', 'PARTIALLY_REFUNDED'):
            return None
        dt = p.paid_at or p.created_at
        return dt.isoformat() if dt else None

    def get_provider_transaction_id(self, obj):
        p = self._get_latest_payment(obj)
        if not p or p.status not in ('SUCCESS', 'REFUNDED', 'PARTIALLY_REFUNDED'):
            return ''
        return p.provider_transaction_id or ''

    def get_refund(self, obj):
        latest_refund = None
        for p in obj.payments.all():
            for r in p.refunds.all():
                if latest_refund is None or r.created_at > latest_refund.created_at:
                    latest_refund = r
        if not latest_refund:
            return None
        return {
            'refund_id': latest_refund.refund_id,
            'refund_code': latest_refund.refund_code,
            'status': latest_refund.status,
            'amount_requested': str(latest_refund.amount_requested),
            'amount_approved': str(latest_refund.amount_approved) if latest_refund.amount_approved is not None else None,
            'reason': latest_refund.reason,
            'bank_name': latest_refund.bank_name,
            'bank_account_number': latest_refund.bank_account_number,
            'bank_account_holder': latest_refund.bank_account_holder,
            'transfer_proof_url': latest_refund.transfer_proof_url or '',
            'admin_note': latest_refund.admin_note,
            'requested_at': latest_refund.requested_at.isoformat() if latest_refund.requested_at else None,
            'processed_at': latest_refund.processed_at.isoformat() if latest_refund.processed_at else None,
        }

    def get_refund_policy_preview(self, obj):
        from apps.payments.refund_services import (
            calculate_workshop_refund_amount,
            get_workshop_refund_policy_summary,
        )
        amt, pol, pct = calculate_workshop_refund_amount(obj, obj.total_amount)
        policy_info = get_workshop_refund_policy_summary(obj.session.workshop)
        return {
            'policy_id': pol.refund_policy_id if pol else None,
            'policy_name': pol.policy_name if pol else 'Chính sách hoàn tiền mặc định',
            'refund_percentage': float(pct),
            'estimated_refund_amount': str(amt),
            'summary': policy_info['summary'],
            'tiers': policy_info['tiers'],
        }

    def get_has_review(self, obj):
        return len(list(obj.reviews.all())) > 0

    def get_can_review(self, obj):
        if obj.status != WorkshopBooking.BookingStatus.CHECKED_IN:
            return False
        if obj.session.status != WorkshopSession.SessionStatus.COMPLETED:
            return False
        return len(list(obj.reviews.all())) == 0


class WorkshopBookingDetailSerializer(WorkshopBookingListSerializer):
    """
    Full detail serializer for V12 (authorized view with contact, session, and payment details).
    """
    customer_email = serializers.CharField(source='user.email', read_only=True, default='')
    customer_phone = serializers.CharField(source='user.phone', read_only=True, default='')
    user_email = serializers.CharField(source='user.email', read_only=True, default='')
    user_phone = serializers.CharField(source='user.phone', read_only=True, default='')
    session_id = serializers.IntegerField(source='session.session_id', read_only=True)
    session_capacity = serializers.IntegerField(source='session.capacity', read_only=True)
    session_booked_participants = serializers.IntegerField(source='session.booked_participants', read_only=True)
    session_remaining_seats = serializers.IntegerField(source='session.remaining_seats', read_only=True)
    session_status = serializers.CharField(source='session.status', read_only=True)
    workshop_description = serializers.CharField(source='session.workshop.description', read_only=True, default='')
    workshop_duration_minutes = serializers.IntegerField(source='session.workshop.duration_minutes', read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)
    payment_info = serializers.SerializerMethodField()
    refundable_amount = serializers.SerializerMethodField()

    class Meta(WorkshopBookingListSerializer.Meta):
        fields = WorkshopBookingListSerializer.Meta.fields + [
            'customer_email',
            'customer_phone',
            'user_email',
            'user_phone',
            'special_request',
            'cancelled_at',
            'session_id',
            'session_capacity',
            'session_booked_participants',
            'session_remaining_seats',
            'session_status',
            'workshop_description',
            'workshop_duration_minutes',
            'updated_at',
            'payment_info',
            'refundable_amount',
        ]
        read_only_fields = WorkshopBookingListSerializer.Meta.read_only_fields + ['cancelled_at', 'updated_at']

    def get_payment_info(self, obj):
        try:
            payment = obj.payments.order_by('-created_at').first()
            if not payment:
                return None
            return {
                'payment_id': payment.payment_id,
                'payment_code': payment.payment_code,
                'payment_method': payment.payment_method,
                'amount': str(payment.amount),
                'currency': payment.currency,
                'status': payment.status,
                'provider_transaction_id': payment.provider_transaction_id,
                'paid_at': payment.paid_at.isoformat() if payment.paid_at else None,
                'created_at': payment.created_at.isoformat() if payment.created_at else None,
            }
        except Exception:
            return None

    def get_refundable_amount(self, obj):
        try:
            from apps.payments.models import Payment, Refund
            from django.db.models import Sum
            paid_agg = Payment.objects.filter(
                booking=obj,
                status=Payment.PaymentRecordStatus.SUCCESS
            ).aggregate(t=Sum('amount'))['t'] or Decimal('0.00')

            refund_agg = Refund.objects.filter(
                payment__booking=obj,
                status__in=[Refund.RefundStatus.COMPLETED, Refund.RefundStatus.PROCESSING]
            ).aggregate(t=Sum('amount_approved'))['t'] or Decimal('0.00')

            refundable = max(Decimal('0.00'), paid_agg - refund_agg)
            return float(refundable)
        except Exception:
            return 0.0


# Backward-compatible alias
WorkshopBookingSerializer = WorkshopBookingDetailSerializer



class CreateBookingSerializer(serializers.Serializer):
    session_id = serializers.IntegerField(required=False, allow_null=True)
    workshop_id = serializers.IntegerField(required=False, allow_null=True)
    participant_count = serializers.IntegerField(min_value=1, default=1)
    contact_name = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    contact_phone = serializers.CharField(max_length=30, required=False, allow_blank=True, default='')
    contact_email = serializers.EmailField(max_length=255, required=False, allow_blank=True, default='')
    special_request = serializers.CharField(required=False, allow_blank=True, default='')

    def validate(self, attrs):
        session_id = attrs.get('session_id')
        workshop_id = attrs.get('workshop_id')
        participants = attrs.get('participant_count', 1)

        session = None
        now = timezone.now()
        cutoff = now + timedelta(minutes=BOOKING_LEAD_TIME_MINUTES)
        if session_id:
            try:
                session = WorkshopSession.objects.select_related(
                    'workshop', 'workshop__village', 'workshop__artisan'
                ).get(pk=session_id)
            except WorkshopSession.DoesNotExist:
                raise serializers.ValidationError({"session_id": "Phiên trải nghiệm không tồn tại."})
        elif workshop_id:
            candidates = WorkshopSession.objects.select_related(
                'workshop', 'workshop__village', 'workshop__artisan'
            ).filter(
                workshop_id=workshop_id,
                workshop__status=Workshop.WorkshopStatus.APPROVED,
                workshop__village__status='ACTIVE',
                status=WorkshopSession.SessionStatus.OPEN,
                start_at__gt=cutoff,
            ).order_by('start_at')
            session = next((s for s in candidates if s.remaining_seats >= participants), None)

            if not session:
                raise serializers.ValidationError({"workshop_id": "Hiện chưa có phiên trải nghiệm sắp tới còn đủ chỗ cho workshop này."})
        else:
            raise serializers.ValidationError("Cần cung cấp session_id hoặc workshop_id.")

        ws = session.workshop
        if (
            ws.status != Workshop.WorkshopStatus.APPROVED
            or not ws.village_id
            or ws.village.status != 'ACTIVE'
            or (ws.artisan_id and ws.artisan.verification_status != 'APPROVED')
        ):
            raise serializers.ValidationError("Workshop hoặc làng nghề hiện không khả dụng để đăng ký.")

        if session.status != WorkshopSession.SessionStatus.OPEN:
            raise serializers.ValidationError("Phiên trải nghiệm hiện không nhận đăng ký.")

        if session.start_at <= now:
            raise serializers.ValidationError("Phiên trải nghiệm đã bắt đầu hoặc đã kết thúc, không thể đăng ký.")

        if session.start_at <= cutoff:
            raise serializers.ValidationError(
                "Vui lòng đặt trước giờ bắt đầu workshop ít nhất 1 tiếng để nghệ nhân chuẩn bị nguyên vật liệu."
            )

        # Enforce min_participants only when opening an empty session (allow solo/small joiners if session already has guests)
        min_req = getattr(session.workshop, 'min_participants', 1) or 1
        if session.booked_participants == 0 and participants < min_req:
            raise serializers.ValidationError(
                f"Ca học này chưa có người đăng ký nên cần tối thiểu {min_req} người tham gia để mở lớp."
            )

        if session.booked_participants + participants > session.capacity:
            raise serializers.ValidationError(
                f"Không đủ chỗ trống. Chỉ còn {session.remaining_seats} chỗ."
            )

        # Prevent duplicate or overlapping active workshop bookings for the same tourist
        user = self.context['request'].user
        overlapping = WorkshopBooking.objects.select_related('session__workshop').filter(
            user=user,
            status__in=[
                WorkshopBooking.BookingStatus.PENDING,
                WorkshopBooking.BookingStatus.CONFIRMED,
            ],
            session__start_at__lt=session.end_at,
            session__end_at__gt=session.start_at,
        ).first()
        if overlapping:
            raise serializers.ValidationError(
                f"Bạn đã có lịch đặt workshop \"{overlapping.session.workshop.workshop_name}\" "
                f"({overlapping.booking_code}) bị trùng khung giờ này."
            )

        attrs['session_pk'] = session.session_id
        return attrs

    def create(self, validated_data):
        session_pk = validated_data['session_pk']
        participants = validated_data['participant_count']
        user = self.context['request'].user

        contact_name = (validated_data.get('contact_name') or '').strip() or getattr(user, 'full_name', '') or ''
        contact_phone = (validated_data.get('contact_phone') or '').strip() or getattr(user, 'phone', '') or ''
        contact_email = (validated_data.get('contact_email') or '').strip() or getattr(user, 'email', '') or ''

        code = f"LC-{uuid.uuid4().hex[:8].upper()}"

        with transaction.atomic():
            session = WorkshopSession.objects.select_for_update().select_related(
                'workshop', 'workshop__village', 'workshop__artisan', 'workshop__detail'
            ).get(pk=session_pk)

            if session.workshop.status != Workshop.WorkshopStatus.APPROVED:
                raise serializers.ValidationError("Workshop hiện không khả dụng để đăng ký.")

            if session.status != WorkshopSession.SessionStatus.OPEN:
                raise serializers.ValidationError("Phiên trải nghiệm hiện không nhận đăng ký.")

            if session.start_at <= timezone.now():
                raise serializers.ValidationError("Phiên trải nghiệm đã bắt đầu hoặc đã kết thúc.")

            if session.booked_participants + participants > session.capacity:
                raise serializers.ValidationError(
                    f"Không đủ chỗ trống. Chỉ còn {session.remaining_seats} chỗ."
                )

            now = timezone.now()
            unit_price = session.price_per_person
            total_amount = unit_price * Decimal(participants)
            expires_at = min(now + timedelta(minutes=BOOKING_UNPAID_TTL_MINUTES), session.start_at)

            booking = WorkshopBooking.objects.create(
                booking_code=code,
                user=user,
                session=session,
                participant_count=participants,
                unit_price=unit_price,
                total_amount=total_amount,
                status=WorkshopBooking.BookingStatus.PENDING,
                contact_name=contact_name,
                contact_phone=contact_phone,
                contact_email=contact_email,
                special_request=validated_data.get('special_request', ''),
                expires_at=expires_at,
            )

            session.booked_participants += participants
            if session.booked_participants >= session.capacity:
                session.status = WorkshopSession.SessionStatus.FULL
            session.save(update_fields=['booked_participants', 'status', 'updated_at'])

            notify_user(
                user,
                notification_type='BOOKING_CREATED',
                title=f"Đã giữ chỗ Workshop {booking.booking_code}",
                message=(
                    f"Bạn đã giữ {participants} chỗ cho workshop \"{session.workshop.workshop_name}\" "
                    f"({int(total_amount):,}₫). Vui lòng hoàn tất thanh toán VNPay trong 30 phút để nhận Vé điện tử & Mã QR."
                ),
                target_type='BOOKING',
                target_id=booking.booking_id,
            )

        return booking


class BookingAttendanceSerializer(serializers.Serializer):
    """
    Serializer for F05.09 attendance check-in / no-show operations.
    Accepts only CHECKED_IN (Đã check-in) or NO_SHOW (Không tham gia).
    """
    status = serializers.ChoiceField(
        choices=[
            (WorkshopBooking.BookingStatus.CHECKED_IN, 'Đã check-in (CHECKED_IN)'),
            (WorkshopBooking.BookingStatus.NO_SHOW, 'Không tham gia (NO_SHOW)'),
        ],
        error_messages={
            'required': 'Trạng thái điểm danh là bắt buộc.',
            'invalid_choice': 'Trạng thái điểm danh không hợp lệ. Chỉ chấp nhận CHECKED_IN hoặc NO_SHOW.',
        }
    )

