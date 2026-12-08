from django.db.models import Avg
from django.utils import timezone
from rest_framework import serializers
from .models import Workshop, WorkshopDetail, WorkshopSession


class WorkshopSessionSerializer(serializers.ModelSerializer):
    remaining_seats = serializers.IntegerField(read_only=True)

    class Meta:
        model = WorkshopSession
        fields = [
            'session_id',
            'workshop',
            'start_at',
            'end_at',
            'capacity',
            'booked_participants',
            'price_per_person',
            'shift_label',
            'session_focus',
            'status',
            'remaining_seats',
        ]


class WorkshopSerializer(serializers.ModelSerializer):
    village_name = serializers.CharField(source='village.village_name', read_only=True)
    village_slug = serializers.CharField(source='village.slug', read_only=True)
    village_province = serializers.CharField(source='village.province', read_only=True)
    artisan_name = serializers.SerializerMethodField()
    artisan_avatar = serializers.SerializerMethodField()
    category_name = serializers.CharField(source='category.category_name', read_only=True, default='')
    category_slug = serializers.CharField(source='category.slug', read_only=True, default='')
    remaining_seats = serializers.SerializerMethodField()
    max_capacity = serializers.SerializerMethodField()
    open_sessions_count = serializers.SerializerMethodField()
    next_session_at = serializers.SerializerMethodField()
    average_rating = serializers.SerializerMethodField()
    review_count = serializers.SerializerMethodField()

    class Meta:
        model = Workshop
        fields = [
            'workshop_id',
            'village',
            'village_name',
            'village_slug',
            'village_province',
            'artisan',
            'artisan_name',
            'artisan_avatar',
            'category',
            'category_name',
            'category_slug',
            'workshop_name',
            'slug',
            'description',
            'duration_minutes',
            'price_per_person',
            'min_participants',
            'location_address',
            'cover_image_url',
            'status',
            'remaining_seats',
            'max_capacity',
            'open_sessions_count',
            'next_session_at',
            'average_rating',
            'review_count',
            'created_at',
        ]
        read_only_fields = ['created_at']

    def get_artisan_name(self, obj):
        return obj.artisan.display_name if obj.artisan else ''

    def get_artisan_avatar(self, obj):
        return obj.artisan.avatar_url if obj.artisan and obj.artisan.avatar_url else None

    def _get_open_sessions(self, obj):
        now = timezone.now()
        sessions = [
            s for s in obj.sessions.all()
            if s.status == WorkshopSession.SessionStatus.OPEN and s.start_at >= now
        ]
        sessions.sort(key=lambda s: s.start_at)
        return sessions

    def get_remaining_seats(self, obj):
        open_sessions = self._get_open_sessions(obj)
        if not open_sessions:
            return 0
        return sum(s.remaining_seats for s in open_sessions)

    def get_max_capacity(self, obj):
        open_sessions = self._get_open_sessions(obj)
        if open_sessions:
            return max(s.capacity for s in open_sessions)
        all_sessions = list(obj.sessions.all())
        return max((s.capacity for s in all_sessions), default=10)

    def get_open_sessions_count(self, obj):
        return len(self._get_open_sessions(obj))

    def get_next_session_at(self, obj):
        open_sessions = self._get_open_sessions(obj)
        if not open_sessions:
            return None
        return open_sessions[0].start_at.isoformat()

    def get_average_rating(self, obj):
        from apps.reviews.models import Review
        agg = Review.objects.filter(
            booking__session__workshop=obj,
            status='VISIBLE',
        ).aggregate(avg=Avg('rating'))
        return round(float(agg['avg']), 1) if agg['avg'] is not None else None

    def get_review_count(self, obj):
        from apps.reviews.models import Review
        return Review.objects.filter(
            booking__session__workshop=obj,
            status='VISIBLE',
        ).count()

    def validate(self, attrs):
        village = attrs.get('village') or (self.instance.village if self.instance else None)
        artisan = attrs.get('artisan') or (self.instance.artisan if self.instance else None)
        if artisan and village and artisan.village_id != village.village_id:
            raise serializers.ValidationError({
                'artisan': 'Nghệ nhân hướng dẫn phải thuộc về làng nghề tổ chức workshop.'
            })
        return attrs


class WorkshopDetailInfoSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkshopDetail
        fields = [
            'detail_id',
            'workshop_code',
            'experience_badge',
            'heritage_cert_label',
            'gallery_tags',
            'gallery_images',
            'takeaway_summary',
            'price_badge',
            'included_summary',
            'process_subtitle',
            'agenda_steps',
            'preparation_notes',
            'artisan_quote',
            'artisan_lineage',
            'artisan_specialty',
            'distance_note',
            'participant_eligibility',
            'station_badge',
            'included_items',
            'booking_policy_note',
        ]


class WorkshopDetailSerializer(WorkshopSerializer):
    sessions = serializers.SerializerMethodField()
    detail = serializers.SerializerMethodField()
    village_info = serializers.SerializerMethodField()
    artisan_info = serializers.SerializerMethodField()
    related_workshops = serializers.SerializerMethodField()
    refund_policy = serializers.SerializerMethodField()

    class Meta(WorkshopSerializer.Meta):
        fields = WorkshopSerializer.Meta.fields + [
            'sessions',
            'detail',
            'village_info',
            'artisan_info',
            'related_workshops',
            'refund_policy',
        ]

    def get_sessions(self, obj):
        now = timezone.now()
        qs = [
            s for s in obj.sessions.all()
            if s.status in (WorkshopSession.SessionStatus.OPEN, WorkshopSession.SessionStatus.FULL)
            and s.start_at >= now
        ]
        qs.sort(key=lambda s: s.start_at)
        return WorkshopSessionSerializer(qs, many=True).data

    def get_detail(self, obj):
        detail = getattr(obj, 'detail', None)
        if detail is None:
            return None
        return WorkshopDetailInfoSerializer(detail).data

    def get_refund_policy(self, obj):
        from apps.payments.refund_services import get_workshop_refund_policy_summary
        return get_workshop_refund_policy_summary(obj)

    def get_village_info(self, obj):
        v = obj.village
        if not v:
            return None
        v_detail = getattr(v, 'detail', None)
        return {
            'village_id': v.village_id,
            'village_name': v.village_name,
            'slug': v.slug,
            'province': v.province,
            'district': v.district,
            'address': v.address,
            'description': v.description,
            'cover_image_url': v.cover_image_url,
            'about_headline': getattr(v_detail, 'about_headline', None),
            'heritage_badge': getattr(v_detail, 'heritage_badge', None),
            'location_highlight': getattr(v_detail, 'location_highlight', None),
        }

    def get_artisan_info(self, obj):
        a = obj.artisan
        if not a:
            return None
        return {
            'artisan_id': a.artisan_id,
            'display_name': a.display_name,
            'avatar_url': a.avatar_url,
            'bio': a.bio,
            'experience_years': a.experience_years,
            'verification_status': a.verification_status,
            'village_name': obj.village.village_name if obj.village else '',
            'product_count': a.products.filter(status='APPROVED').count(),
            'workshop_count': a.workshops.filter(status=Workshop.WorkshopStatus.APPROVED).count(),
        }

    def get_related_workshops(self, obj):
        qs = (
            Workshop.objects.filter(status=Workshop.WorkshopStatus.APPROVED)
            .exclude(workshop_id=obj.workshop_id)
            .select_related('village', 'artisan', 'category')
            .prefetch_related('sessions')
            .order_by('-created_at')[:3]
        )
        return WorkshopSerializer(qs, many=True).data
