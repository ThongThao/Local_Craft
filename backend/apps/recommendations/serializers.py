from rest_framework import serializers
from .models import Favorite, UserPreference, UserInteraction
# pyrefly: ignore [missing-import]
from apps.products.models import Product
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage
# pyrefly: ignore [missing-import]
from apps.stories.models import CraftStory


class FavoriteSerializer(serializers.ModelSerializer):
    target_data = serializers.SerializerMethodField()

    class Meta:
        model = Favorite
        fields = [
            'favorite_id',
            'user',
            'target_type',
            'target_id',
            'target_data',
            'created_at',
        ]
        read_only_fields = ['user', 'created_at']

    def get_target_data(self, obj):
        if obj.target_type == Favorite.TargetType.PRODUCT:
            p = (
                Product.objects.select_related('village', 'category')
                .filter(pk=obj.target_id, status=Product.ProductStatus.APPROVED)
                .first()
            )
            if p:
                return {
                    'title': p.product_name,
                    'slug': p.slug,
                    'image': p.cover_image_url,
                    'price': str(p.base_price),
                    'village_name': p.village.village_name if p.village_id else '',
                    'province': p.village.province if p.village_id else '',
                    'category_name': p.category.category_name if p.category_id else '',
                }
        elif obj.target_type == Favorite.TargetType.WORKSHOP:
            w = (
                Workshop.objects.select_related('village')
                .filter(pk=obj.target_id, status=Workshop.WorkshopStatus.APPROVED)
                .first()
            )
            if w:
                return {
                    'title': w.workshop_name,
                    'slug': w.slug,
                    'image': w.cover_image_url,
                    'price': str(w.price_per_person),
                    'village_name': w.village.village_name if w.village_id else '',
                    'province': w.village.province if w.village_id else '',
                    'duration_minutes': w.duration_minutes,
                }
        elif obj.target_type == Favorite.TargetType.VILLAGE:
            v = CraftVillage.objects.filter(pk=obj.target_id, status=CraftVillage.VillageStatus.ACTIVE).first()
            if v:
                return {
                    'title': v.village_name,
                    'slug': v.slug,
                    'image': v.cover_image_url,
                    'province': v.province,
                    'district': v.district or '',
                }
        elif obj.target_type == Favorite.TargetType.STORY:
            s = CraftStory.objects.select_related('village').filter(
                pk=obj.target_id, status=CraftStory.StoryStatus.APPROVED
            ).first()
            if s:
                return {
                    'title': s.title,
                    'slug': s.village.slug if s.village_id else '',
                    'image': s.cover_image_url,
                    'village_name': s.village.village_name if s.village_id else '',
                    'province': s.village.province if s.village_id else '',
                }
        return None


class UserPreferenceSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserPreference
        fields = [
            'preference_id',
            'preferred_categories',
            'preferred_activities',
            'preferred_provinces',
            'min_budget',
            'max_budget',
            'preferred_language',
            'updated_at',
        ]

    def validate(self, attrs):
        min_b = attrs.get('min_budget', self.instance.min_budget if self.instance else None)
        max_b = attrs.get('max_budget', self.instance.max_budget if self.instance else None)
        if min_b is not None and min_b < 0:
            raise serializers.ValidationError({'min_budget': 'Ngân sách tối thiểu không được âm.'})
        if max_b is not None and max_b < 0:
            raise serializers.ValidationError({'max_budget': 'Ngân sách tối đa không được âm.'})
        if min_b is not None and max_b is not None and min_b > max_b:
            raise serializers.ValidationError({'max_budget': 'Ngân sách tối đa phải lớn hơn hoặc bằng ngân sách tối thiểu.'})
        return attrs


class AIRecommendationQuerySerializer(serializers.Serializer):
    query = serializers.CharField(max_length=500)
    min_budget = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    max_budget = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    location = serializers.CharField(max_length=100, required=False, allow_blank=True)
