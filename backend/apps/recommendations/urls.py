from django.urls import path
from .views import (
    AIRecommendationView,
    FavoriteListToggleView,
    PersonalizedRecommendationView,
    ProductRecommendationView,
    RecommendationEvaluationView,
    RecommendationFeedbackView,
    UserInteractionView,
    UserPreferenceView,
    VillageRecommendationView,
    WorkshopRecommendationView,
)

urlpatterns = [
    # Legacy routes (preserved for 100% backward compatibility)
    path('favorites/', FavoriteListToggleView.as_view(), name='favorites'),
    path('preferences/', UserPreferenceView.as_view(), name='preferences'),
    path('query/', AIRecommendationView.as_view(), name='recommendation-query'),

    # Hybrid AI Recommendation APIs
    path('recommendations/preferences/', UserPreferenceView.as_view(), name='recommendations-preferences'),
    path('recommendations/personalized/', PersonalizedRecommendationView.as_view(), name='recommendations-personalized'),
    path('recommendations/workshops/', WorkshopRecommendationView.as_view(), name='recommendations-workshops'),
    path('recommendations/products/', ProductRecommendationView.as_view(), name='recommendations-products'),
    path('recommendations/villages/', VillageRecommendationView.as_view(), name='recommendations-villages'),
    path('recommendations/interactions/', UserInteractionView.as_view(), name='recommendations-interactions'),
    path('recommendations/feedback/', RecommendationFeedbackView.as_view(), name='recommendations-feedback'),
    path('recommendations/evaluation/compare/', RecommendationEvaluationView.as_view(), name='recommendations-evaluation-compare'),
]
