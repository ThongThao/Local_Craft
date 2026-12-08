from django.db.models import Avg
from rest_framework import serializers
from .models import CraftVillage, CraftVillageDetail


class CraftVillageDetailInfoSerializer(serializers.ModelSerializer):
    class Meta:
        model = CraftVillageDetail
        fields = [
            'tagline',
            'heritage_badge',
            'founded_era',
            'about_headline',
            'craft_specialty',
            'craft_specialty_note',
            'location_highlight',
            'signature_feature',
            'signature_feature_note',
            'best_visit_time',
            'opening_hours',
            'travel_guide',
            'nearby_landmarks',
        ]


class CraftVillageSerializer(serializers.ModelSerializer):
    artisan_count = serializers.SerializerMethodField()
    story_count = serializers.SerializerMethodField()
    product_count = serializers.SerializerMethodField()
    workshop_count = serializers.SerializerMethodField()
    has_workshop = serializers.SerializerMethodField()
    craft_categories = serializers.SerializerMethodField()
    average_rating = serializers.SerializerMethodField()
    review_count = serializers.SerializerMethodField()
    manager_email = serializers.CharField(source='manager_user.email', read_only=True, default='')
    manager_name = serializers.CharField(source='manager_user.full_name', read_only=True, default='')

    # Extension fields stored in craft_village_details (1-to-1)
    tagline = serializers.CharField(source='detail.tagline', max_length=300, required=False, allow_null=True, allow_blank=True)
    heritage_badge = serializers.CharField(source='detail.heritage_badge', max_length=150, required=False, allow_null=True, allow_blank=True)
    founded_era = serializers.CharField(source='detail.founded_era', max_length=100, required=False, allow_null=True, allow_blank=True)
    about_headline = serializers.CharField(source='detail.about_headline', max_length=255, required=False, allow_null=True, allow_blank=True)
    craft_specialty = serializers.CharField(source='detail.craft_specialty', max_length=200, required=False, allow_null=True, allow_blank=True)
    craft_specialty_note = serializers.CharField(source='detail.craft_specialty_note', max_length=300, required=False, allow_null=True, allow_blank=True)
    location_highlight = serializers.CharField(source='detail.location_highlight', max_length=300, required=False, allow_null=True, allow_blank=True)
    signature_feature = serializers.CharField(source='detail.signature_feature', max_length=200, required=False, allow_null=True, allow_blank=True)
    signature_feature_note = serializers.CharField(source='detail.signature_feature_note', max_length=300, required=False, allow_null=True, allow_blank=True)
    best_visit_time = serializers.CharField(source='detail.best_visit_time', max_length=150, required=False, allow_null=True, allow_blank=True)
    opening_hours = serializers.CharField(source='detail.opening_hours', max_length=100, required=False, allow_null=True, allow_blank=True)
    travel_guide = serializers.CharField(source='detail.travel_guide', required=False, allow_null=True, allow_blank=True)
    nearby_landmarks = serializers.CharField(source='detail.nearby_landmarks', max_length=255, required=False, allow_null=True, allow_blank=True)

    class Meta:
        model = CraftVillage
        fields = [
            'village_id',
            'manager_user',
            'manager_name',
            'manager_email',
            'village_name',
            'slug',
            'tagline',
            'heritage_badge',
            'founded_era',
            'about_headline',
            'description',
            'craft_specialty',
            'craft_specialty_note',
            'location_highlight',
            'signature_feature',
            'signature_feature_note',
            'best_visit_time',
            'opening_hours',
            'travel_guide',
            'nearby_landmarks',
            'province',
            'district',
            'address',
            'latitude',
            'longitude',
            'cover_image_url',
            'status',
            'moderation_note',
            'artisan_count',
            'story_count',
            'product_count',
            'workshop_count',
            'has_workshop',
            'craft_categories',
            'average_rating',
            'review_count',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['moderation_note', 'created_at', 'updated_at']

    def create(self, validated_data):
        detail_data = validated_data.pop('detail', None)
        village = super().create(validated_data)
        if detail_data:
            CraftVillageDetail.objects.update_or_create(
                village=village,
                defaults=detail_data,
            )
        return village

    def update(self, instance, validated_data):
        detail_data = validated_data.pop('detail', None)
        village = super().update(instance, validated_data)
        if detail_data:
            CraftVillageDetail.objects.update_or_create(
                village=village,
                defaults=detail_data,
            )
        return village

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        is_privileged = False
        if user and user.is_authenticated:
            from apps.common.permissions import user_has_role
            if user_has_role(user, 'ADMIN') or instance.manager_user_id == user.user_id:
                is_privileged = True
        if not is_privileged:
            data.pop('manager_email', None)
        return data

    def get_artisan_count(self, obj):
        return obj.artisans.filter(verification_status='APPROVED').count()

    def get_story_count(self, obj):
        return obj.stories.filter(status='APPROVED').count()

    def get_product_count(self, obj):
        return obj.products.filter(status='APPROVED').count()

    def get_workshop_count(self, obj):
        return obj.workshops.filter(status='APPROVED').count()

    def get_has_workshop(self, obj):
        return obj.workshops.filter(status='APPROVED').exists()

    def get_craft_categories(self, obj):
        seen = []
        for p in obj.products.filter(status='APPROVED').select_related('category'):
            if p.category and p.category.category_name not in seen:
                seen.append(p.category.category_name)
        for w in obj.workshops.filter(status='APPROVED').select_related('category'):
            if w.category and w.category.category_name not in seen:
                seen.append(w.category.category_name)
        return seen

    def get_average_rating(self, obj):
        from django.db.models import Q
        from apps.reviews.models import Review
        agg = Review.objects.filter(status='VISIBLE').filter(
            Q(product__village=obj, product__status='APPROVED')
            | Q(booking__session__workshop__village=obj, booking__session__workshop__status='APPROVED')
        ).aggregate(avg=Avg('rating'))
        return round(float(agg['avg']), 1) if agg['avg'] is not None else None

    def get_review_count(self, obj):
        from django.db.models import Q
        from apps.reviews.models import Review
        return Review.objects.filter(status='VISIBLE').filter(
            Q(product__village=obj, product__status='APPROVED')
            | Q(booking__session__workshop__village=obj, booking__session__workshop__status='APPROVED')
        ).count()


class CraftVillageDetailSerializer(CraftVillageSerializer):
    artisans = serializers.SerializerMethodField()
    products = serializers.SerializerMethodField()
    workshops = serializers.SerializerMethodField()
    stories = serializers.SerializerMethodField()

    class Meta(CraftVillageSerializer.Meta):
        fields = CraftVillageSerializer.Meta.fields + [
            'artisans',
            'products',
            'workshops',
            'stories',
        ]

    def get_artisans(self, obj):
        from apps.artisans.serializers import ArtisanProfileSerializer
        qs = obj.artisans.filter(verification_status='APPROVED').order_by('-experience_years', 'display_name')
        return ArtisanProfileSerializer(qs, many=True).data

    def get_products(self, obj):
        from apps.products.serializers import ProductSerializer
        qs = obj.products.filter(status='APPROVED').select_related('category', 'village', 'artisan').prefetch_related('images').order_by('-created_at')
        return ProductSerializer(qs, many=True).data

    def get_workshops(self, obj):
        from apps.workshops.serializers import WorkshopDetailSerializer
        qs = obj.workshops.filter(status='APPROVED').select_related('village', 'artisan', 'category').prefetch_related('sessions').order_by('-created_at')
        return WorkshopDetailSerializer(qs, many=True).data

    def get_stories(self, obj):
        from apps.stories.serializers import CraftStorySerializer
        qs = obj.stories.filter(status='APPROVED').select_related('village', 'artisan').order_by('-published_at', '-created_at')
        return CraftStorySerializer(qs, many=True).data
