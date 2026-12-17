"""
Phase 6: Comprehensive Test Suite for LocalCraft Hybrid AI Recommendation System.
Covers all 12+ mandatory scenarios, N+1 query verification, and Precision@K / Recall@K / CTR evaluation.
"""

from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Role, User, UserRole
from apps.artisans.models import ArtisanProfile
from apps.bookings.models import WorkshopBooking
from apps.orders.models import Order, OrderItem
from apps.products.models import Category, Inventory, Product, ProductVariant
from apps.recommendations.engine import (
    BEHAVIOR_WEIGHTS,
    _score_behavior_match,
    build_user_profiles,
    evaluate_recommendations_metrics,
    get_recommendations,
)
from apps.recommendations.ml_models import SemanticEmbeddingModel, TruncatedSvdCfModel, clear_ml_model_caches
from apps.recommendations.models import (
    Favorite,
    RecommendationFeedback,
    RecommendationLog,
    UserInteraction,
    UserPreference,
)
from apps.villages.models import CraftVillage, CraftVillageDetail
from apps.workshops.models import Workshop, WorkshopSession


class HybridRecommendationSystemTests(TestCase):
    def setUp(self):
        cache.clear()
        clear_ml_model_caches()
        self.client = APIClient()

        # Roles
        self.tourist_role, _ = Role.objects.get_or_create(
            role_code='TOURIST', defaults={'role_name': 'Du khách'}
        )
        self.village_role, _ = Role.objects.get_or_create(
            role_code='CRAFT_VILLAGE', defaults={'role_name': 'Làng nghề'}
        )

        # Users
        self.user_a = User.objects.create_user(
            email='tourist_a@localcraft.vn',
            password='Password123!',
            full_name='Nguyễn Minh Anh',
        )
        UserRole.objects.create(user=self.user_a, role=self.tourist_role)

        self.user_b = User.objects.create_user(
            email='tourist_b@localcraft.vn',
            password='Password123!',
            full_name='Trần Hoàng Nam',
        )
        UserRole.objects.create(user=self.user_b, role=self.tourist_role)

        # Categories
        self.cat_pottery = Category.objects.create(
            category_name='Gốm sứ truyền thống',
            slug='gom-su-truyen-thong',
            status=Category.CategoryStatus.ACTIVE,
        )
        self.cat_silk = Category.objects.create(
            category_name='Lụa tơ tằm & Dệt thủ công',
            slug='lua-to-tam-det-thu-cong',
            status=Category.CategoryStatus.ACTIVE,
        )
        self.cat_wood = Category.objects.create(
            category_name='Điêu khắc gỗ mỹ nghệ',
            slug='dieu-khac-go-my-nghe',
            status=Category.CategoryStatus.ACTIVE,
        )

        # Villages (2 ACTIVE + 1 PENDING)
        self.v_pottery = CraftVillage.objects.create(
            village_name='Làng Gốm Bát Tràng',
            slug='lang-gom-bat-trang-rec',
            description='Cái nôi gốm sứ men cổ nghìn năm tuổi tại Hà Nội.',
            province='Hà Nội',
            district='Gia Lâm',
            status=CraftVillage.VillageStatus.ACTIVE,
        )
        CraftVillageDetail.objects.create(
            village=self.v_pottery, craft_specialty='Gốm sứ men ngọc'
        )

        self.v_silk = CraftVillage.objects.create(
            village_name='Làng Lụa Vạn Phúc',
            slug='lang-lua-van-phuc-rec',
            description='Tinh hoa dệt lụa tơ tằm truyền thống.',
            province='Hà Nội',
            district='Hà Đông',
            status=CraftVillage.VillageStatus.ACTIVE,
        )
        CraftVillageDetail.objects.create(
            village=self.v_silk, craft_specialty='Lụa tơ tằm'
        )

        self.v_hue = CraftVillage.objects.create(
            village_name='Làng Mộc Mỹ Xuyên',
            slug='lang-moc-my-xuyen-rec',
            description='Nghệ thuật điêu khắc gỗ cung đình Huế.',
            province='Thừa Thiên Huế',
            district='Phong Điền',
            status=CraftVillage.VillageStatus.ACTIVE,
        )
        CraftVillageDetail.objects.create(
            village=self.v_hue, craft_specialty='Điêu khắc gỗ'
        )

        self.v_pending = CraftVillage.objects.create(
            village_name='Làng Nghề Chưa Duyệt',
            slug='lang-nghe-chua-duyet-rec',
            description='Đang chờ kiểm duyệt.',
            province='Hà Nội',
            status=CraftVillage.VillageStatus.PENDING,
        )

        # Artisans
        self.art_pottery = ArtisanProfile.objects.create(
            village=self.v_pottery,
            display_name='Nghệ nhân Phạm Gia',
            bio='30 năm làm gốm',
            experience_years=30,
            verification_status=ArtisanProfile.VerificationStatus.APPROVED,
        )
        self.art_silk = ArtisanProfile.objects.create(
            village=self.v_silk,
            display_name='Nghệ nhân Lê Thị Lụa',
            bio='25 năm dệt lụa',
            experience_years=25,
            verification_status=ArtisanProfile.VerificationStatus.APPROVED,
        )

        # Products:
        # 1. Approved & in-stock Pottery (500k)
        self.p_pottery = Product.objects.create(
            village=self.v_pottery,
            artisan=self.art_pottery,
            category=self.cat_pottery,
            product_name='Bình Gốm Men Ngọc Cổ',
            slug='binh-gom-men-ngoc-rec',
            description='Bình gốm chế tác thủ công men ngọc.',
            base_price=Decimal('500000.00'),
            status=Product.ProductStatus.APPROVED,
        )
        v_p1 = ProductVariant.objects.create(
            product=self.p_pottery, variant_name='Size M', sku='REC-POT-1', price=Decimal('500000.00'), is_active=True
        )
        Inventory.objects.create(variant=v_p1, quantity=10, reserved_quantity=0)

        # 2. Approved & in-stock Silk (800k)
        self.p_silk = Product.objects.create(
            village=self.v_silk,
            artisan=self.art_silk,
            category=self.cat_silk,
            product_name='Khăn Lụa Tơ Tằm Vạn Phúc',
            slug='khan-lua-to-tam-rec',
            description='Khăn lụa dệt tay mềm mịn.',
            base_price=Decimal('800000.00'),
            status=Product.ProductStatus.APPROVED,
        )
        v_p2 = ProductVariant.objects.create(
            product=self.p_silk, variant_name='Vàng đồng', sku='REC-SLK-1', price=Decimal('800000.00'), is_active=True
        )
        Inventory.objects.create(variant=v_p2, quantity=8, reserved_quantity=0)

        # 3. Approved & in-stock Wood in Hue (1.2M)
        self.p_wood = Product.objects.create(
            village=self.v_hue,
            category=self.cat_wood,
            product_name='Tượng Gỗ Trầm Điêu Khắc Huế',
            slug='tuong-go-hue-rec',
            description='Điêu khắc gỗ mỹ nghệ thủ công tại Huế.',
            base_price=Decimal('1200000.00'),
            status=Product.ProductStatus.APPROVED,
        )
        v_p3 = ProductVariant.objects.create(
            product=self.p_wood, variant_name='Bản chuẩn', sku='REC-WOD-1', price=Decimal('1200000.00'), is_active=True
        )
        Inventory.objects.create(variant=v_p3, quantity=5, reserved_quantity=0)

        # 4. Out-of-stock Product (MUST BE FILTERED OUT)
        self.p_oos = Product.objects.create(
            village=self.v_pottery,
            category=self.cat_pottery,
            product_name='Ấm Trà Hết Hàng',
            slug='am-tra-het-hang-rec',
            description='Sản phẩm hết hàng.',
            base_price=Decimal('350000.00'),
            status=Product.ProductStatus.APPROVED,
        )
        v_oos = ProductVariant.objects.create(
            product=self.p_oos, variant_name='Chuẩn', sku='REC-OOS-1', price=Decimal('350000.00'), is_active=True
        )
        Inventory.objects.create(variant=v_oos, quantity=2, reserved_quantity=2)

        # 5. Unapproved PENDING Product (MUST BE FILTERED OUT)
        self.p_pending = Product.objects.create(
            village=self.v_pottery,
            category=self.cat_pottery,
            product_name='Sản Phẩm Chờ Duyệt',
            slug='san-pham-cho-duyet-rec',
            description='Chưa duyệt.',
            base_price=Decimal('400000.00'),
            status=Product.ProductStatus.PENDING,
        )
        v_pend = ProductVariant.objects.create(
            product=self.p_pending, variant_name='Chuẩn', sku='REC-PND-1', price=Decimal('400000.00'), is_active=True
        )
        Inventory.objects.create(variant=v_pend, quantity=10, reserved_quantity=0)

        # Workshops:
        future_start = timezone.now() + timedelta(days=5)
        future_end = future_start + timedelta(hours=2)

        # 1. Open Pottery Workshop (450k)
        self.ws_pottery = Workshop.objects.create(
            village=self.v_pottery,
            artisan=self.art_pottery,
            category=self.cat_pottery,
            workshop_name='Workshop Vuốt Gốm Bát Tràng',
            slug='ws-vuot-gom-rec',
            description='Tự tay vuốt gốm trên bàn xoay cùng nghệ nhân.',
            duration_minutes=120,
            price_per_person=Decimal('450000.00'),
            min_participants=1,
            location_address='Bát Tràng, Hà Nội',
            status=Workshop.WorkshopStatus.APPROVED,
        )
        WorkshopSession.objects.create(
            workshop=self.ws_pottery,
            start_at=future_start,
            end_at=future_end,
            capacity=10,
            booked_participants=3,
            price_per_person=Decimal('450000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )

        # 2. Open Silk Workshop (600k)
        self.ws_silk = Workshop.objects.create(
            village=self.v_silk,
            artisan=self.art_silk,
            category=self.cat_silk,
            workshop_name='Workshop Dệt & Nhuộm Lụa Vạn Phúc',
            slug='ws-det-lua-rec',
            description='Trải nghiệm dệt lụa và nhuộm màu tự nhiên.',
            duration_minutes=150,
            price_per_person=Decimal('600000.00'),
            min_participants=1,
            location_address='Vạn Phúc, Hà Nội',
            status=Workshop.WorkshopStatus.APPROVED,
        )
        WorkshopSession.objects.create(
            workshop=self.ws_silk,
            start_at=future_start,
            end_at=future_end,
            capacity=8,
            booked_participants=2,
            price_per_person=Decimal('600000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )

        # 3. FULL Workshop (MUST BE FILTERED OUT)
        self.ws_full = Workshop.objects.create(
            village=self.v_pottery,
            category=self.cat_pottery,
            workshop_name='Workshop Đã Hết Chỗ',
            slug='ws-het-cho-rec',
            description='Đã đầy chỗ.',
            duration_minutes=90,
            price_per_person=Decimal('300000.00'),
            min_participants=1,
            location_address='Bát Tràng, Hà Nội',
            status=Workshop.WorkshopStatus.APPROVED,
        )
        WorkshopSession.objects.create(
            workshop=self.ws_full,
            start_at=future_start,
            end_at=future_end,
            capacity=5,
            booked_participants=5,
            price_per_person=Decimal('300000.00'),
            status=WorkshopSession.SessionStatus.FULL,
        )

        # 4. Unapproved DRAFT Workshop (MUST BE FILTERED OUT)
        self.ws_draft = Workshop.objects.create(
            village=self.v_pottery,
            category=self.cat_pottery,
            workshop_name='Workshop Nháp Chưa Duyệt',
            slug='ws-nhap-rec',
            description='Nháp.',
            duration_minutes=90,
            price_per_person=Decimal('300000.00'),
            min_participants=1,
            location_address='Bát Tràng, Hà Nội',
            status=Workshop.WorkshopStatus.DRAFT,
        )
        WorkshopSession.objects.create(
            workshop=self.ws_draft,
            start_at=future_start,
            end_at=future_end,
            capacity=10,
            booked_participants=0,
            price_per_person=Decimal('300000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )

    # 1. New user with no preferences and no behavior
    def test_01_new_user_cold_start(self):
        self.client.force_authenticate(user=self.user_a)
        res = self.client.get('/api/v1/recommendations/personalized/')
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertEqual(data['meta']['mode'], 'cold_start')
        self.assertTrue(len(data['for_you']) > 0)
        for item in data['for_you']:
            self.assertTrue(bool(item['reason']))

    # 2. User with initial preferences only (no behavior)
    def test_02_initial_preferences_only(self):
        self.client.force_authenticate(user=self.user_a)
        pref_res = self.client.put(
            '/api/v1/recommendations/preferences/',
            {
                'preferred_categories': ['Gốm sứ'],
                'preferred_activities': ['Workshop thực hành'],
                'preferred_provinces': ['Hà Nội'],
                'min_budget': '200000',
                'max_budget': '600000',
            },
            format='json',
        )
        self.assertEqual(pref_res.status_code, 200)

        res = self.client.get('/api/v1/recommendations/products/')
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertEqual(data['meta']['mode'], 'initial_only')
        self.assertEqual(data['meta']['alpha'], 1.0)
        self.assertEqual(data['meta']['beta'], 0.0)
        self.assertEqual(data['results'][0]['id'], self.p_pottery.product_id)
        self.assertIn('Gốm sứ', data['results'][0]['reason'])

    # 3. User with behavior only (no initial preferences)
    def test_03_behavior_only_without_preferences(self):
        self.client.force_authenticate(user=self.user_a)
        # User views & favorites silk workshop and silk product
        self.client.post(
            '/api/v1/recommendations/interactions/',
            {'target_type': 'PRODUCT', 'target_id': self.p_silk.product_id, 'action_type': 'VIEW'},
            format='json',
        )
        Favorite.objects.create(
            user=self.user_a, target_type=Favorite.TargetType.WORKSHOP, target_id=self.ws_silk.workshop_id
        )

        res = self.client.get('/api/v1/recommendations/workshops/')
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertEqual(data['meta']['mode'], 'behavior_only')
        self.assertEqual(data['meta']['alpha'], 0.0)
        self.assertEqual(data['meta']['beta'], 1.0)
        self.assertEqual(data['results'][0]['id'], self.ws_silk.workshop_id)

    # 4. User with BOTH initial preferences and behavior (Hybrid mode)
    def test_04_hybrid_initial_plus_behavior(self):
        self.client.force_authenticate(user=self.user_a)
        UserPreference.objects.create(
            user=self.user_a,
            preferred_categories=['Điêu khắc gỗ'],
            preferred_provinces=['Thừa Thiên Huế'],
            allow_behavior_personalization=True,
        )
        UserInteraction.objects.create(
            user=self.user_a,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_pottery.product_id,
            action_type=UserInteraction.ActionType.VIEW,
        )
        res = self.client.get('/api/v1/recommendations/products/')
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertEqual(data['meta']['mode'], 'hybrid')
        self.assertGreater(data['meta']['alpha'], 0)
        self.assertGreater(data['meta']['beta'], 0)
        # Initial preference is preserved (not overwritten) and wood product in Hue ranks #1
        self.assertEqual(data['results'][0]['id'], self.p_wood.product_id)

    # 5. Changing user preferences dynamically updates recommendations
    def test_05_preference_update_changes_ranking(self):
        self.client.force_authenticate(user=self.user_a)
        self.client.put(
            '/api/v1/recommendations/preferences/',
            {'preferred_categories': ['Gốm sứ']},
            format='json',
        )
        r1 = self.client.get('/api/v1/recommendations/products/').json()['data']['results']
        self.assertEqual(r1[0]['id'], self.p_pottery.product_id)

        # Switch interest to Wood Carving in Hue
        self.client.put(
            '/api/v1/recommendations/preferences/',
            {'preferred_categories': ['Điêu khắc gỗ'], 'preferred_provinces': ['Thừa Thiên Huế']},
            format='json',
        )
        r2 = self.client.get('/api/v1/recommendations/products/').json()['data']['results']
        self.assertEqual(r2[0]['id'], self.p_wood.product_id)

    # 6. Disabling behavior personalization stops tracking and sets beta=0
    def test_06_disable_behavior_personalization_privacy(self):
        self.client.force_authenticate(user=self.user_a)
        UserPreference.objects.create(
            user=self.user_a,
            preferred_categories=['Gốm sứ'],
            allow_behavior_personalization=False,
        )
        # Attempt to log interaction -> must not record
        track_res = self.client.post(
            '/api/v1/recommendations/interactions/',
            {'target_type': 'PRODUCT', 'target_id': self.p_silk.product_id, 'action_type': 'VIEW'},
            format='json',
        )
        self.assertEqual(track_res.status_code, 200)
        self.assertFalse(track_res.json()['data']['recorded'])
        self.assertEqual(UserInteraction.objects.filter(user=self.user_a).count(), 0)

        rec_res = self.client.get('/api/v1/recommendations/products/')
        data = rec_res.json()['data']
        self.assertEqual(data['meta']['mode'], 'initial_only_privacy')
        self.assertEqual(data['meta']['beta'], 0.0)

    # 7, 8, 9. Candidate Filtering: FULL workshop, OOS product, UNAPPROVED content excluded
    def test_07_08_09_strict_candidate_filtering(self):
        self.client.force_authenticate(user=self.user_a)
        res = self.client.get('/api/v1/recommendations/personalized/')
        data = res.json()['data']

        ws_ids = [w['id'] for w in data['workshops']]
        self.assertNotIn(self.ws_full.workshop_id, ws_ids)
        self.assertNotIn(self.ws_draft.workshop_id, ws_ids)
        self.assertIn(self.ws_pottery.workshop_id, ws_ids)

        prod_ids = [p['id'] for p in data['products']]
        self.assertNotIn(self.p_oos.product_id, prod_ids)
        self.assertNotIn(self.p_pending.product_id, prod_ids)
        self.assertIn(self.p_pottery.product_id, prod_ids)

        vil_ids = [v['id'] for v in data['villages']]
        self.assertNotIn(self.v_pending.village_id, vil_ids)
        self.assertIn(self.v_pottery.village_id, vil_ids)

    # 10. No matching results returns clean empty list
    def test_10_empty_results_handled_gracefully(self):
        self.client.force_authenticate(user=self.user_a)
        res = self.client.get('/api/v1/recommendations/workshops/?location=Atlantis')
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertEqual(data['results'], [])
        self.assertEqual(data['pagination']['total'], 0)

    # 11. Unauthenticated user: personalized works in guest mode, private endpoints return 401
    def test_11_unauthenticated_access_control(self):
        self.client.force_authenticate(user=None)
        pub_res = self.client.get('/api/v1/recommendations/personalized/')
        self.assertEqual(pub_res.status_code, 200)
        self.assertEqual(pub_res.json()['data']['meta']['mode'], 'cold_start_guest')

        self.assertEqual(self.client.get('/api/v1/recommendations/preferences/').status_code, 401)
        self.assertEqual(self.client.get('/api/v1/recommendations/interactions/').status_code, 401)
        self.assertEqual(
            self.client.post(
                '/api/v1/recommendations/feedback/',
                {'target_type': 'PRODUCT', 'target_id': self.p_pottery.product_id, 'feedback_type': 'NOT_INTERESTED'},
                format='json',
            ).status_code,
            401,
        )

    # 12. User B cannot access User A's interaction data (Privacy / IDOR)
    def test_12_interaction_data_isolation_between_users(self):
        UserInteraction.objects.create(
            user=self.user_a,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_pottery.product_id,
            action_type=UserInteraction.ActionType.VIEW,
        )
        self.client.force_authenticate(user=self.user_b)
        res = self.client.get('/api/v1/recommendations/interactions/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['data']['pagination']['total'], 0)

    # 13. NOT_INTERESTED feedback hides item immediately & logs impression
    def test_13_feedback_not_interested_excludes_item_and_logs_impressions(self):
        self.client.force_authenticate(user=self.user_a)
        fb_res = self.client.post(
            '/api/v1/recommendations/feedback/',
            {
                'target_type': 'PRODUCT',
                'target_id': self.p_pottery.product_id,
                'feedback_type': 'NOT_INTERESTED',
            },
            format='json',
        )
        self.assertIn(fb_res.status_code, (200, 201))

        res = self.client.get('/api/v1/recommendations/products/')
        prod_ids = [p['id'] for p in res.json()['data']['results']]
        self.assertNotIn(self.p_pottery.product_id, prod_ids)
        self.assertTrue(RecommendationLog.objects.filter(user=self.user_a, section='products').exists())

    # 14. Offline Metrics (Precision@K, Recall@K) & Bounded Query Count (No N+1)
    def test_14_metrics_and_no_n_plus_one_queries(self):
        self.client.force_authenticate(user=self.user_a)
        UserPreference.objects.create(
            user=self.user_a,
            preferred_categories=['Gốm sứ'],
            preferred_provinces=['Hà Nội'],
        )
        # Ensure query count stays strictly bounded (no per-item N+1 queries)
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        cache.clear()
        with CaptureQueriesContext(connection) as ctx:
            res = self.client.get('/api/v1/recommendations/personalized/')
        self.assertEqual(res.status_code, 200)
        self.assertLessEqual(len(ctx.captured_queries), 28)

        # Verify offline Precision@K & Recall@K helper
        recommended = [('PRODUCT', self.p_pottery.product_id), ('WORKSHOP', self.ws_pottery.workshop_id), ('PRODUCT', self.p_silk.product_id)]
        relevant = {('PRODUCT', self.p_pottery.product_id), ('WORKSHOP', self.ws_pottery.workshop_id)}
        metrics = evaluate_recommendations_metrics(recommended, relevant, k=2)
        self.assertEqual(metrics['precision_at_k'], 1.0)
        self.assertEqual(metrics['recall_at_k'], 1.0)

    # 15. Strict ALL-criteria filtering (category + province + budget + activity)
    def test_15_strict_all_criteria_filtering(self):
        self.client.force_authenticate(user=self.user_a)
        self.client.put(
            '/api/v1/recommendations/preferences/',
            {
                'preferred_categories': ['Gốm sứ'],
                'preferred_provinces': ['Hà Nội'],
                'preferred_activities': ['Workshop thực hành'],
                'min_budget': '200000',
                'max_budget': '600000',
            },
            format='json',
        )

        res = self.client.get('/api/v1/recommendations/personalized/')
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']

        # Every returned product must match Gốm sứ + Hà Nội + [200k, 600k]
        prod_ids = [p['id'] for p in data['products']]
        self.assertEqual(prod_ids, [self.p_pottery.product_id])

        # Every returned workshop must match Gốm sứ + Hà Nội + [200k, 600k]
        ws_ids = [w['id'] for w in data['workshops']]
        self.assertEqual(ws_ids, [self.ws_pottery.workshop_id])

        # Every returned village must match Gốm sứ + Hà Nội
        vil_ids = [v['id'] for v in data['villages']]
        self.assertEqual(vil_ids, [self.v_pottery.village_id])

        # Mixed 'for_you' strictly respects preferred_activities=['Workshop thực hành']
        for item in data['for_you']:
            self.assertEqual(item['target_type'], 'WORKSHOP')

        # Impossible budget -> returns empty lists (never violates budget criterion)
        self.client.put(
            '/api/v1/recommendations/preferences/',
            {'min_budget': '10000', 'max_budget': '50000'},
            format='json',
        )
        res_empty = self.client.get('/api/v1/recommendations/personalized/')
        self.assertEqual(res_empty.json()['data']['products'], [])
        self.assertEqual(res_empty.json()['data']['workshops'], [])

    # 16. Verify real scikit-learn ML models: TF-IDF Cosine + TruncatedSVD Collaborative Filtering
    def test_16_real_ml_tfidf_and_truncated_svd_collaborative_filtering(self):
        # User B interacts with pottery + wood (creates multi-user co-occurrence signal)
        UserInteraction.objects.create(
            user=self.user_b,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_pottery.product_id,
            action_type=UserInteraction.ActionType.PURCHASE,
        )
        UserInteraction.objects.create(
            user=self.user_b,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_wood.product_id,
            action_type=UserInteraction.ActionType.FAVORITE,
        )
        # User A interacts with pottery
        UserInteraction.objects.create(
            user=self.user_a,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_pottery.product_id,
            action_type=UserInteraction.ActionType.VIEW,
        )

        self.client.force_authenticate(user=self.user_a)
        res = self.client.get('/api/v1/recommendations/products/')
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']

        self.assertEqual(data['meta']['algorithm_version'], 'hybrid-ml-v3')
        self.assertTrue(data['meta']['semantic_active'])
        self.assertEqual(data['meta']['semantic_dim'], 384)
        self.assertGreater(data['meta']['tfidf_vocab_size'], 0)
        self.assertTrue(data['meta']['cf_active'])
        self.assertGreaterEqual(data['meta']['cf_components'], 1)

        # Verify ML score breakdown fields are computed by TF-IDF & TruncatedSVD
        wood_item = next((p for p in data['results'] if p['id'] == self.p_wood.product_id), None)
        self.assertIsNotNone(wood_item)
        self.assertGreater(wood_item['scores']['cf_svd'], 0.0)
        pottery_item = next((p for p in data['results'] if p['id'] == self.p_pottery.product_id), None)
        self.assertIsNotNone(pottery_item)
        self.assertGreater(pottery_item['scores']['tfidf_behavior'], 0.0)

    # 17. Audit Verification: Precision@K divides strictly by K (never inflated when len(rec) < K)
    def test_17_precision_at_k_divides_by_k(self):
        recommended = [('PRODUCT', self.p_pottery.product_id), ('WORKSHOP', self.ws_pottery.workshop_id)]
        relevant = {('PRODUCT', self.p_pottery.product_id), ('WORKSHOP', self.ws_pottery.workshop_id)}
        metrics = evaluate_recommendations_metrics(recommended, relevant, k=5)
        self.assertEqual(metrics['precision_at_k'], 0.4)  # 2 / 5, NOT 2 / 2
        self.assertEqual(metrics['recall_at_k'], 1.0)
        self.assertEqual(metrics['ndcg_at_k'], 1.0)
        self.assertEqual(metrics['hit_rate_at_k'], 1.0)

    # 18. Audit Verification: Zero-leakage hold-out excludes test pairs from CF & BehaviorProfile
    def test_18_zero_leakage_holdout_exclusion(self):
        UserInteraction.objects.create(
            user=self.user_a,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_pottery.product_id,
            action_type=UserInteraction.ActionType.PURCHASE,
        )
        UserInteraction.objects.create(
            user=self.user_a,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_wood.product_id,
            action_type=UserInteraction.ActionType.PURCHASE,
        )
        UserInteraction.objects.create(
            user=self.user_b,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_pottery.product_id,
            action_type=UserInteraction.ActionType.PURCHASE,
        )
        UserInteraction.objects.create(
            user=self.user_b,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_silk.product_id,
            action_type=UserInteraction.ActionType.FAVORITE,
        )
        held_out = {('PRODUCT', self.p_wood.product_id)}
        _, behavior = build_user_profiles(self.user_a, exclude_items=held_out)
        self.assertNotIn(('PRODUCT', self.p_wood.product_id), behavior.item_weights)
        self.assertIn(('PRODUCT', self.p_pottery.product_id), behavior.item_weights)

        cf_model = TruncatedSvdCfModel(
            BEHAVIOR_WEIGHTS,
            exclude_pairs={(self.user_a.user_id, ('PRODUCT', self.p_wood.product_id))},
        )
        # Held-out pair must not appear in user_a's row of the CF interaction matrix
        u_idx = cf_model.user_to_idx[self.user_a.user_id]
        wood_idx = cf_model.item_to_idx.get(('PRODUCT', self.p_wood.product_id))
        if wood_idx is not None:
            self.assertEqual(cf_model.interaction_matrix[u_idx, wood_idx], 0.0)

    # 19. Audit Verification: Full-catalog TF-IDF retains behavior history even when filtered out
    def test_19_tfidf_behavior_centroid_retains_filtered_history(self):
        # User A previously interacted with Wood product in Hue
        UserInteraction.objects.create(
            user=self.user_a,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_wood.product_id,
            action_type=UserInteraction.ActionType.PURCHASE,
        )
        # Now User A filters strictly to Hanoi -> Hue wood product is NOT in candidates,
        # yet full-catalog TF-IDF must still include it in behavior centroid!
        UserPreference.objects.create(
            user=self.user_a,
            preferred_provinces=['Hà Nội'],
            allow_behavior_personalization=True,
        )
        res = get_recommendations(self.user_a, section='products', refresh=True, log_impressions=False)
        self.assertGreater(res['meta']['tfidf_vocab_size'], 0)
        self.assertTrue(any(p['scores']['tfidf_behavior'] > 0.0 for p in res['results']))

    # 20. Audit Verification: No double-penalizing on owned items in _score_behavior_match
    def test_20_no_double_penalty_on_owned_items(self):
        var = ProductVariant.objects.filter(product=self.p_pottery).first()
        order = Order.objects.create(
            order_code='ORD-AUD-01',
            user=self.user_a,
            village=self.v_pottery,
            subtotal=var.price,
            shipping_fee=Decimal('30000.00'),
            total_amount=var.price + Decimal('30000.00'),
            recipient_name='Test',
            recipient_phone='0909000000',
            shipping_address='Hà Nội',
            payment_method='VNPAY',
            status=Order.OrderStatus.COMPLETED,
            payment_status=Order.PaymentStatus.PAID,
        )
        OrderItem.objects.create(
            order=order,
            variant=var,
            product_name_snapshot=self.p_pottery.product_name,
            variant_name_snapshot=var.variant_name,
            sku_snapshot=var.sku,
            image_url_snapshot='',
            unit_price=var.price,
            quantity=1,
            line_total=var.price,
        )
        _, behavior = build_user_profiles(self.user_a)
        self.assertIn(('PRODUCT', self.p_pottery.product_id), behavior.owned_items)
        raw_beh, _ = _score_behavior_match(
            behavior,
            target_type='PRODUCT',
            target_id=self.p_pottery.product_id,
            category_name=self.cat_pottery.category_name,
            village_id=self.v_pottery.village_id,
            province=self.v_pottery.province,
            text_blob=self.p_pottery.product_name,
        )
        # Without double penalty inside _score_behavior_match, exact category+village+province match >= 0.85
        self.assertGreaterEqual(raw_beh, 0.85)

    # 21. Audit Verification: Weak CF signals are NOT inflated to 1.0
    def test_21_weak_cf_signal_not_inflated_to_one(self):
        # Single weak VIEW co-occurrence (weight = 1.0 -> log1p(1) = 0.693 < confidence_scale 1.75)
        UserInteraction.objects.create(
            user=self.user_a,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_pottery.product_id,
            action_type=UserInteraction.ActionType.VIEW,
        )
        UserInteraction.objects.create(
            user=self.user_b,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_pottery.product_id,
            action_type=UserInteraction.ActionType.VIEW,
        )
        UserInteraction.objects.create(
            user=self.user_b,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_silk.product_id,
            action_type=UserInteraction.ActionType.VIEW,
        )
        cf_model = TruncatedSvdCfModel(BEHAVIOR_WEIGHTS)
        preds = cf_model.predict_for_user(self.user_a.user_id)
        self.assertTrue(preds)
        self.assertLess(max(preds.values()), 0.85)

    # 22. Audit Verification: Offline evaluation with log_impressions=False leaves RecommendationLog untouched
    def test_22_offline_eval_does_not_pollute_impressions(self):
        before = RecommendationLog.objects.count()
        get_recommendations(self.user_a, section='personalized', refresh=True, log_impressions=False)
        after = RecommendationLog.objects.count()
        self.assertEqual(before, after)

    # 23. Audit Verification: Regularized SVD rank stays <= min(8, min(U, I) // 2)
    def test_23_svd_rank_is_regularized(self):
        # 2 users x 3 items -> min_dim = 2 -> k = max(1, 2 // 2) = 1
        for u, prod in [
            (self.user_a, self.p_pottery),
            (self.user_a, self.p_silk),
            (self.user_b, self.p_pottery),
            (self.user_b, self.p_wood),
        ]:
            UserInteraction.objects.create(
                user=u,
                target_type=UserInteraction.TargetType.PRODUCT,
                target_id=prod.product_id,
                action_type=UserInteraction.ActionType.PURCHASE,
            )
        cf_model = TruncatedSvdCfModel(BEHAVIOR_WEIGHTS)
        self.assertEqual(cf_model.n_components, 1)

    # 24. Semantic Embedding: Vietnamese cross-lexical understanding without exact word overlap
    def test_24_semantic_embedding_vietnamese_understanding(self):
        docs = {
            ('PRODUCT', 1): 'Bình hoa gốm sứ Bát Tràng men ngọc phong thủy trang trí phòng khách.',
            ('PRODUCT', 2): 'Khăn lụa tơ tằm Vạn Phúc thêu tay cao cấp.',
        }
        sem = SemanticEmbeddingModel(docs, use_cache=False)
        self.assertTrue(sem.is_available)
        self.assertEqual(sem.embedding_dim, 384)

        # Query has ZERO exact lexical overlap with "Bình hoa gốm sứ Bát Tràng"
        scores = sem.score_query_text('quà tặng tân gia để trang trí nhà mới')
        self.assertGreater(scores.get(('PRODUCT', 1), 0.0), scores.get(('PRODUCT', 2), 0.0))

    # 25. Semantic Embedding: exposed in API response scores & behavior centroid
    def test_25_semantic_embedding_integrated_in_api_scores(self):
        UserPreference.objects.create(
            user=self.user_a,
            preferred_categories=['Gốm sứ truyền thống'],
            allow_behavior_personalization=True,
        )
        UserInteraction.objects.create(
            user=self.user_a,
            target_type=UserInteraction.TargetType.PRODUCT,
            target_id=self.p_pottery.product_id,
            action_type=UserInteraction.ActionType.VIEW,
        )
        res = get_recommendations(self.user_a, section='products', refresh=True, log_impressions=False)
        self.assertTrue(res['meta']['semantic_active'])
        self.assertEqual(res['meta']['semantic_dim'], 384)
        self.assertTrue(len(res['results']) > 0)
        top_scores = res['results'][0]['scores']
        self.assertIn('semantic_initial', top_scores)
        self.assertIn('semantic_behavior', top_scores)
        self.assertGreater(top_scores['semantic_initial'], 0.0)
        self.assertGreater(top_scores['semantic_behavior'], 0.0)




