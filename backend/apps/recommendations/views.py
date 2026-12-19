from decimal import Decimal
from django.db import IntegrityError
from django.db.models import Q
from rest_framework import generics, permissions, status
# pyrefly: ignore [missing-import]
from apps.common.responses import api_success, api_error
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop
from .engine import (
    get_recommendations,
    invalidate_user_recommendation_cache,
)
from .models import (
    Favorite,
    RecommendationFeedback,
    UserInteraction,
    UserPreference,
)
from .serializers import (
    AIRecommendationQuerySerializer,
    FavoriteSerializer,
    RecommendationFeedbackCreateSerializer,
    RecommendationFeedbackSerializer,
    UserInteractionCreateSerializer,
    UserInteractionSerializer,
    UserPreferenceSerializer,
)


class FavoriteListToggleView(generics.GenericAPIView):
    """
    GET /api/v1/favorites/ - List current user favorites
    POST /api/v1/favorites/ - Toggle favorite (add if not present, remove if present)
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        favorites = Favorite.objects.filter(user=request.user).order_by('-created_at')
        target_type = request.query_params.get('target_type')
        if target_type:
            favorites = favorites.filter(target_type=target_type)
        serializer = FavoriteSerializer(favorites, many=True)
        return api_success(data=serializer.data, message="Lấy danh sách yêu thích thành công")

    def post(self, request):
        target_type = str(request.data.get('target_type') or '').strip().upper()
        raw_target_id = request.data.get('target_id')

        if target_type not in Favorite.TargetType.values:
            return api_error(message="target_type không hợp lệ.", status_code=400)

        try:
            target_id = int(raw_target_id)
            if target_id <= 0:
                raise ValueError
        except (TypeError, ValueError):
            return api_error(message="target_id phải là số nguyên dương.", status_code=400)

        fav = Favorite.objects.filter(
            user=request.user,
            target_type=target_type,
            target_id=target_id
        ).first()

        if fav:
            fav.delete()
            invalidate_user_recommendation_cache(request.user.user_id)
            return api_success(
                data={'is_favorite': False},
                message="Đã bỏ lưu khỏi danh sách yêu thích"
            )
        else:
            # Verify target exists and is publicly active/approved before saving
            from apps.products.models import Product
            from apps.villages.models import CraftVillage
            from apps.stories.models import CraftStory
            exists = False
            if target_type == Favorite.TargetType.PRODUCT:
                exists = Product.objects.filter(pk=target_id, status=Product.ProductStatus.APPROVED).exists()
            elif target_type == Favorite.TargetType.WORKSHOP:
                exists = Workshop.objects.filter(pk=target_id, status=Workshop.WorkshopStatus.APPROVED).exists()
            elif target_type == Favorite.TargetType.VILLAGE:
                exists = CraftVillage.objects.filter(pk=target_id, status=CraftVillage.VillageStatus.ACTIVE).exists()
            elif target_type == Favorite.TargetType.STORY:
                exists = CraftStory.objects.filter(pk=target_id, status=CraftStory.StoryStatus.APPROVED).exists()
            if not exists:
                return api_error(message="Mục yêu thích không tồn tại hoặc không còn khả dụng.", status_code=404)

            try:
                fav = Favorite.objects.create(
                    user=request.user,
                    target_type=target_type,
                    target_id=target_id
                )
            except IntegrityError:
                fav = Favorite.objects.get(
                    user=request.user, target_type=target_type, target_id=target_id
                )
                return api_success(
                    data={'is_favorite': True, 'favorite_id': fav.favorite_id},
                    message="Đã có trong danh sách yêu thích",
                )
            # Log interaction (only if user allows behavior personalization)
            pref = UserPreference.objects.filter(user=request.user).first()
            if not pref or pref.allow_behavior_personalization:
                UserInteraction.objects.create(
                    user=request.user,
                    target_type=target_type,
                    target_id=target_id,
                    action_type=UserInteraction.ActionType.FAVORITE,
                )
            invalidate_user_recommendation_cache(request.user.user_id)
            return api_success(
                data={'is_favorite': True, 'favorite_id': fav.favorite_id},
                message="Đã thêm vào danh sách yêu thích",
                status_code=status.HTTP_201_CREATED
            )


class UserPreferenceView(generics.GenericAPIView):
    """
    GET, POST, PUT /api/v1/preferences/ and /api/v1/recommendations/preferences/
    Manage personalized craft interests, budget, and behavior-personalization privacy toggle.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        pref, _ = UserPreference.objects.get_or_create(user=request.user)
        serializer = UserPreferenceSerializer(pref)
        return api_success(data=serializer.data, message="Lấy sở thích cá nhân thành công")

    def post(self, request):
        return self._upsert_preferences(request)

    def put(self, request):
        return self._upsert_preferences(request)

    def _upsert_preferences(self, request):
        pref, _ = UserPreference.objects.get_or_create(user=request.user)
        serializer = UserPreferenceSerializer(pref, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        invalidate_user_recommendation_cache(request.user.user_id)
        return api_success(data=serializer.data, message="Cập nhật sở thích cá nhân thành công")


class AIRecommendationView(generics.GenericAPIView):
    """
    POST /api/v1/recommendations/query/
    Semantic matching of experiences and craft items based on user prompt & budget.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = AIRecommendationQuerySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        query = serializer.validated_data['query'].lower()
        min_budget = serializer.validated_data.get('min_budget')
        max_budget = serializer.validated_data.get('max_budget')
        location = serializer.validated_data.get('location', '')

        # Query bookable workshops of ACTIVE villages with open upcoming sessions & remaining seats
        from django.db.models import F
        from django.utils import timezone
        from apps.workshops.models import WorkshopSession

        ws_qs = Workshop.objects.filter(
            status=Workshop.WorkshopStatus.APPROVED,
            village__status='ACTIVE',
            sessions__status=WorkshopSession.SessionStatus.OPEN,
            sessions__start_at__gt=timezone.now(),
            sessions__booked_participants__lt=F('sessions__capacity'),
        ).select_related('village', 'artisan').distinct()

        if min_budget is not None:
            ws_qs = ws_qs.filter(price_per_person__gte=min_budget)
        if max_budget is not None:
            ws_qs = ws_qs.filter(price_per_person__lte=max_budget)
        if location and location.strip():
            loc = location.strip()
            ws_qs = ws_qs.filter(
                Q(village__province__icontains=loc) | Q(location_address__icontains=loc)
            )

        # Keyword matching (keep 2-char Vietnamese craft words like gỗ, sứ, đá, tơ, vẽ)
        keywords = [k for k in query.split() if len(k) >= 2]
        query_filter = Q()
        for kw in keywords:
            query_filter |= (
                Q(workshop_name__icontains=kw) |
                Q(description__icontains=kw) |
                Q(village__village_name__icontains=kw) |
                Q(village__province__icontains=kw) |
                Q(artisan__display_name__icontains=kw)
            )

        matched_workshops = ws_qs.filter(query_filter) if keywords else ws_qs
        if not matched_workshops.exists():
            matched_workshops = ws_qs.all()[:3]

        results = []
        for w in matched_workshops[:4]:
            match_score = 96 if any(k in w.workshop_name.lower() for k in keywords) else 91
            village_name = w.village.village_name if w.village else ''
            artisan_name = w.artisan.display_name if w.artisan else ''
            results.append({
                'id': w.workshop_id,
                'type': 'workshop',
                'title': w.workshop_name,
                'artisan': artisan_name,
                'village': village_name,
                'location': w.location_address,
                'price': float(w.price_per_person),
                'formatted_price': f"{int(w.price_per_person):,} đ".replace(',', '.'),
                'image': w.cover_image_url,
                'match_score': match_score,
                'match_label': 'Phù hợp xuất sắc' if match_score >= 95 else 'Gợi ý lý tưởng',
                'reason': f"Phù hợp với mong muốn '{query}' tại {village_name or 'làng nghề'} với mức chi phí hợp lý.",
            })

        return api_success(
            data={
                'query': query,
                'matches': results,
                'total_matches': len(results),
            },
            message="Tìm kiếm gợi ý trải nghiệm thành công"
        )


def _parse_float_param(raw):
    if raw is None or str(raw).strip() == '':
        return None
    try:
        val = float(raw)
        return val if val >= 0 else None
    except (TypeError, ValueError):
        return None


def _parse_int_param(raw, default: int, min_val: int = 1, max_val: int = 50) -> int:
    try:
        v = int(raw)
        return max(min_val, min(v, max_val))
    except (TypeError, ValueError):
        return default


class HybridRecommendationView(generics.GenericAPIView):
    """
    GET /api/v1/recommendations/personalized/
    GET /api/v1/recommendations/workshops/
    GET /api/v1/recommendations/products/
    GET /api/v1/recommendations/villages/
    Supports both authenticated Tourists (hybrid scoring) and guests (cold-start quality ranking).
    """
    permission_classes = [permissions.AllowAny]
    section = 'personalized'

    def get(self, request):
        limit = _parse_int_param(request.query_params.get('limit'), default=8, min_val=1, max_val=30)
        page = _parse_int_param(request.query_params.get('page'), default=1, min_val=1, max_val=100)
        location = (request.query_params.get('location') or '').strip()
        min_budget = _parse_float_param(request.query_params.get('min_budget'))
        max_budget = _parse_float_param(request.query_params.get('max_budget'))
        refresh = str(request.query_params.get('refresh') or '').strip().lower() in ('1', 'true', 'yes')

        data = get_recommendations(
            request.user,
            section=self.section,
            limit=limit,
            page=page,
            location=location,
            min_budget=min_budget,
            max_budget=max_budget,
            refresh=refresh,
            log_impressions=True,
        )
        return api_success(data=data, message="Lấy danh sách gợi ý cá nhân hóa thành công.")


class PersonalizedRecommendationView(HybridRecommendationView):
    section = 'personalized'


class WorkshopRecommendationView(HybridRecommendationView):
    section = 'workshops'


class ProductRecommendationView(HybridRecommendationView):
    section = 'products'


class VillageRecommendationView(HybridRecommendationView):
    section = 'villages'


class UserInteractionView(generics.GenericAPIView):
    """
    GET /api/v1/recommendations/interactions/ - List ONLY current user's own interactions (paginated).
    POST /api/v1/recommendations/interactions/ - Record VIEW / SEARCH / CLICK interaction if privacy allows.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qs = UserInteraction.objects.filter(user=request.user).order_by('-created_at')
        action_type = (request.query_params.get('action_type') or '').strip().upper()
        target_type = (request.query_params.get('target_type') or '').strip().upper()
        if action_type in UserInteraction.ActionType.values:
            qs = qs.filter(action_type=action_type)
        if target_type in UserInteraction.TargetType.values:
            qs = qs.filter(target_type=target_type)

        page = _parse_int_param(request.query_params.get('page'), default=1, min_val=1, max_val=100)
        limit = _parse_int_param(request.query_params.get('limit'), default=20, min_val=1, max_val=50)
        total = qs.count()
        start = (page - 1) * limit
        rows = list(qs[start : start + limit])
        return api_success(
            data={
                'results': UserInteractionSerializer(rows, many=True).data,
                'pagination': {
                    'page': page,
                    'limit': limit,
                    'total': total,
                },
            },
            message="Lấy lịch sử tương tác thành công.",
        )

    def post(self, request):
        serializer = UserInteractionCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data

        pref = UserPreference.objects.filter(user=request.user).first()
        if pref and not pref.allow_behavior_personalization:
            return api_success(
                data={'recorded': False, 'reason': 'behavior_personalization_disabled'},
                message="Cá nhân hóa theo hành vi đang tắt — không ghi nhận tương tác.",
            )

        interaction = UserInteraction.objects.create(
            user=request.user,
            target_type=vd['target_type'],
            target_id=vd.get('target_id', 0),
            action_type=vd['action_type'],
            metadata=vd.get('metadata'),
        )
        invalidate_user_recommendation_cache(request.user.user_id)
        return api_success(
            data={
                'recorded': True,
                'interaction': UserInteractionSerializer(interaction).data,
            },
            message="Ghi nhận tương tác thành công.",
            status_code=status.HTTP_201_CREATED,
        )


class RecommendationFeedbackView(generics.GenericAPIView):
    """
    GET /api/v1/recommendations/feedback/ - List current user's own feedback.
    POST /api/v1/recommendations/feedback/ - Submit NOT_INTERESTED / CLICKED / HELPFUL / CONVERTED feedback.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qs = RecommendationFeedback.objects.filter(user=request.user).order_by('-updated_at')[:100]
        return api_success(
            data=RecommendationFeedbackSerializer(qs, many=True).data,
            message="Lấy danh sách phản hồi đề xuất thành công.",
        )

    def post(self, request):
        serializer = RecommendationFeedbackCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data

        fb, created = RecommendationFeedback.objects.update_or_create(
            user=request.user,
            target_type=vd['target_type'],
            target_id=vd['target_id'],
            feedback_type=vd['feedback_type'],
            defaults={'reason': vd.get('reason', '')},
        )

        # Also record CLICK interaction when user clicks a recommendation (if privacy allows)
        if vd['feedback_type'] == RecommendationFeedback.FeedbackType.CLICKED:
            pref = UserPreference.objects.filter(user=request.user).first()
            if not pref or pref.allow_behavior_personalization:
                UserInteraction.objects.create(
                    user=request.user,
                    target_type=vd['target_type'],
                    target_id=vd['target_id'],
                    action_type=UserInteraction.ActionType.CLICK,
                    metadata={'source': 'recommendation'},
                )

        invalidate_user_recommendation_cache(request.user.user_id)
        return api_success(
            data=RecommendationFeedbackSerializer(fb).data,
            message=(
                "Đã ẩn mục này khỏi danh sách đề xuất của bạn."
                if vd['feedback_type'] == RecommendationFeedback.FeedbackType.NOT_INTERESTED
                else "Đã ghi nhận phản hồi đề xuất."
            ),
            status_code=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class RecommendationEvaluationView(generics.GenericAPIView):
    """
    GET /api/v1/recommendations/evaluation/compare/
    Read-only Admin endpoint to run the AI Recommendation vs Popularity-Based Baseline
    evaluation experiment (Precision@5) and return JSON metrics + per-user comparisons.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from apps.common.permissions import IsAdmin
        from .evaluation.popularity import PopularityWeights
        from .evaluation.runner import run_full_experiment

        if not IsAdmin().has_permission(request, self):
            return api_error(message="Chỉ quản trị viên mới có quyền chạy đánh giá mô hình.", status_code=403)

        mode = str(request.query_params.get('mode', 'both')).strip().lower()
        if mode not in ('real', 'synthetic', 'both'):
            return api_error(message="mode phải là 'real', 'synthetic' hoặc 'both'.", status_code=400)

        item_type = str(request.query_params.get('item_type', 'both')).strip()
        if item_type.upper() not in ('PRODUCT', 'WORKSHOP') and item_type.lower() != 'both':
            return api_error(message="item_type phải là 'PRODUCT', 'WORKSHOP' hoặc 'both'.", status_code=400)

        try:
            seed = int(request.query_params.get('seed', 42))
            num_users = max(5, min(60, int(request.query_params.get('num_users', 24))))
            k = max(1, min(20, int(request.query_params.get('k', 5))))
            holdout_ratio = max(0.1, min(0.5, float(request.query_params.get('holdout_ratio', 0.25))))
            use_semantic = str(request.query_params.get('use_semantic', 'true')).lower() != 'false'
            weights = PopularityWeights(
                purchase_or_booking=float(request.query_params.get('w_purchase', 0.40)),
                favorite=float(request.query_params.get('w_favorite', 0.25)),
                review_count=float(request.query_params.get('w_review', 0.15)),
                average_rating=float(request.query_params.get('w_rating', 0.20)),
            )
        except (TypeError, ValueError) as exc:
            return api_error(message=f"Tham số đánh giá không hợp lệ: {exc}", status_code=400)

        report = run_full_experiment(
            mode=mode,
            item_type=item_type,
            seed=seed,
            num_users=num_users,
            k=k,
            holdout_ratio=holdout_ratio,
            weights=weights,
            use_semantic=use_semantic,
        )
        return api_success(
            data=report,
            message="Chạy thực nghiệm so sánh AI Recommendation vs Popularity-Based thành công.",
        )
