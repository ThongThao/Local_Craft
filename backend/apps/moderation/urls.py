from django.urls import path
from .views import (
    AdminDashboardView,
    AdminUserDetailUpdateView,
    AdminUserListView,
)
from .support_views import (
    AdminSupportRequestListView,
    AdminSupportRequestUpdateView,
)
from .village_views import (
    AdminVillageDetailStatusView,
    AdminVillageListView,
)
from .product_views import (
    AdminProductDetailModerationView,
    AdminProductListView,
)
from .workshop_views import (
    AdminWorkshopDetailModerationView,
    AdminWorkshopListView,
)
from .transaction_views import AdminTransactionListView
from .report_views import (
    AdminReportsAnalyticsView,
    AdminSettlementActionView,
    AdminSettlementListView,
)
from .knowledge_views import (
    AdminKnowledgeBaseOverviewView,
    AdminKnowledgeDocumentDetailView,
    AdminKnowledgeDocumentListCreateView,
    AdminKnowledgeDocumentReindexView,
    AdminKnowledgePlaygroundView,
    AdminKnowledgeRagConfigView,
    AdminKnowledgeSyncView,
)

urlpatterns = [
    path('dashboard/', AdminDashboardView.as_view(), name='admin-dashboard'),
    path('users/', AdminUserListView.as_view(), name='admin-users-list'),
    path('users/<int:user_id>/', AdminUserDetailUpdateView.as_view(), name='admin-users-detail'),
    path('villages/', AdminVillageListView.as_view(), name='admin-villages-list'),
    path('villages/<int:village_id>/', AdminVillageDetailStatusView.as_view(), name='admin-villages-detail'),
    path('products/', AdminProductListView.as_view(), name='admin-products-list'),
    path('products/<int:product_id>/', AdminProductDetailModerationView.as_view(), name='admin-products-detail'),
    path('workshops/', AdminWorkshopListView.as_view(), name='admin-workshops-list'),
    path('workshops/<int:workshop_id>/', AdminWorkshopDetailModerationView.as_view(), name='admin-workshops-detail'),
    path('transactions/', AdminTransactionListView.as_view(), name='admin-transactions-list'),
    # Admin Reports & Analytics (separate from Settlements)
    path('reports/analytics/', AdminReportsAnalyticsView.as_view(), name='admin-reports-analytics'),
    # Admin Village Settlement Approval (requests submitted by Craft Villages only)
    path('settlements/', AdminSettlementListView.as_view(), name='admin-settlements-list'),
    path(
        'settlements/<int:settlement_id>/',
        AdminSettlementActionView.as_view(),
        name='admin-settlement-action',
    ),
    path('support-requests/', AdminSupportRequestListView.as_view(), name='admin-support-requests-list'),
    path(
        'support-requests/<int:request_id>/',
        AdminSupportRequestUpdateView.as_view(),
        name='admin-support-requests-update',
    ),
    # AI Knowledge Base Management (Admin -> Settings -> Quản lý kho tri thức AI)
    path('knowledge-base/overview/', AdminKnowledgeBaseOverviewView.as_view(), name='admin-kb-overview'),
    path('knowledge-base/documents/', AdminKnowledgeDocumentListCreateView.as_view(), name='admin-kb-documents'),
    path('knowledge-base/documents/<int:source_id>/', AdminKnowledgeDocumentDetailView.as_view(), name='admin-kb-document-detail'),
    path('knowledge-base/documents/<int:source_id>/reindex/', AdminKnowledgeDocumentReindexView.as_view(), name='admin-kb-document-reindex'),
    path('knowledge-base/sync/', AdminKnowledgeSyncView.as_view(), name='admin-kb-sync'),
    path('knowledge-base/rag-config/', AdminKnowledgeRagConfigView.as_view(), name='admin-kb-rag-config'),
    path('knowledge-base/playground/', AdminKnowledgePlaygroundView.as_view(), name='admin-kb-playground'),
]
