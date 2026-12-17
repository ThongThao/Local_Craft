from django.urls import path
from .views import CraftVillageListView, CraftVillageDetailView, MyVillageView, VillageActivityAnalyticsView
from .settlement_views import VillageSettlementListCreateView, VillageSettlementCancelView

urlpatterns = [
    path('', CraftVillageListView.as_view(), name='village-list'),
    path('my-village/', MyVillageView.as_view(), name='village-my-village'),
    path('activity-statistics/', VillageActivityAnalyticsView.as_view(), name='village-activity-statistics'),
    path('settlements/', VillageSettlementListCreateView.as_view(), name='village-settlements-list-create'),
    path('settlements/<int:settlement_id>/', VillageSettlementCancelView.as_view(), name='village-settlements-cancel'),
    path('<int:pk>/', CraftVillageDetailView.as_view(), name='village-detail'),
    path('slug/<slug:slug>/', CraftVillageDetailView.as_view(lookup_field='slug'), name='village-detail-slug'),
]
