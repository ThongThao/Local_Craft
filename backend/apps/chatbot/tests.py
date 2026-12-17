"""
Comprehensive Test Suite for LocalCraft Independent RAG + Groq AI Chatbot (`apps.chatbot`).
Verifies:
1. Hybrid Semantic + TF-IDF RAG retrieval (strictly APPROVED/ACTIVE only, excludes PENDING/REJECTED).
2. Groq Chat Completions API integration (mocked HTTP 200) with RAG context & multi-turn memory.
3. Graceful grounded extractive fallback when GROQ_API_KEY is unset or Groq returns 503/timeout.
4. Strict session ownership (IDOR protection returns 403) and session delete.
5. Idempotent `sync_knowledge_base()` chunking & SHA-256 deduplication.
"""

from datetime import timedelta
from decimal import Decimal
from unittest.mock import MagicMock, patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Role, User, UserRole
from apps.chatbot.models import ChatMessage, ChatSession, KnowledgeChunk, KnowledgeSource
from apps.chatbot.rag_service import (
    clear_chatbot_rag_cache,
    retrieve_rag_context,
    sync_knowledge_base,
)
from apps.products.models import Category, Inventory, Product, ProductVariant
from apps.stories.models import CraftStory
from apps.villages.models import CraftVillage, CraftVillageDetail
from apps.workshops.models import Workshop, WorkshopSession


class RagGroqChatbotTests(TestCase):
    def setUp(self):
        clear_chatbot_rag_cache()
        self.client = APIClient()

        self.tourist_role, _ = Role.objects.get_or_create(
            role_code='TOURIST', defaults={'role_name': 'Du khách'}
        )
        self.user_a = User.objects.create_user(
            email='chat_user_a@localcraft.vn',
            password='Password123!',
            full_name='Nguyễn Thảo Vy',
        )
        UserRole.objects.create(user=self.user_a, role=self.tourist_role)

        self.user_b = User.objects.create_user(
            email='chat_user_b@localcraft.vn',
            password='Password123!',
            full_name='Lê Quốc Anh',
        )
        UserRole.objects.create(user=self.user_b, role=self.tourist_role)

        self.cat_pottery = Category.objects.create(
            category_name='Gốm sứ truyền thống',
            slug='chat-gom-su',
            status=Category.CategoryStatus.ACTIVE,
        )
        self.v_battrang = CraftVillage.objects.create(
            village_name='Làng Gốm Bát Tràng',
            slug='chat-bat-trang',
            description='Làng gốm cổ truyền bên sông Hồng nổi tiếng với men ngọc và men rạn.',
            province='Hà Nội',
            district='Gia Lâm',
            status=CraftVillage.VillageStatus.ACTIVE,
        )
        CraftVillageDetail.objects.create(
            village=self.v_battrang,
            craft_specialty='Gốm sứ men ngọc',
            tagline='Di sản 700 năm bên sông Hồng',
        )

        # PENDING village must NEVER be retrieved
        self.v_pending = CraftVillage.objects.create(
            village_name='Làng Bí Mật Chưa Duyệt',
            slug='chat-pending-village',
            description='Thông tin nội bộ chưa được kiểm duyệt.',
            province='Hà Nội',
            status=CraftVillage.VillageStatus.PENDING,
        )

        # Approved Product
        self.p_vase = Product.objects.create(
            village=self.v_battrang,
            category=self.cat_pottery,
            product_name='Bình Hút Lộc Gốm Men Ngọc Bát Tràng',
            slug='chat-binh-hut-loc',
            description='Bình gốm phong thủy làm quà tặng tân gia sang trọng.',
            base_price=Decimal('650000.00'),
            status=Product.ProductStatus.APPROVED,
        )
        var = ProductVariant.objects.create(
            product=self.p_vase, variant_name='Chuẩn', sku='CHAT-VASE-1', price=Decimal('650000.00'), is_active=True
        )
        Inventory.objects.create(variant=var, quantity=12, reserved_quantity=0)

        # Approved Workshop with open session
        future_start = timezone.now() + timedelta(days=3)
        self.ws_pottery = Workshop.objects.create(
            village=self.v_battrang,
            category=self.cat_pottery,
            workshop_name='Workshop Vuốt Gốm Bát Tràng Cuối Tuần',
            slug='chat-ws-vuot-gom',
            description='Tự tay vuốt gốm trên bàn xoay cùng nghệ nhân Bát Tràng.',
            duration_minutes=120,
            price_per_person=Decimal('380000.00'),
            min_participants=1,
            location_address='Gia Lâm, Hà Nội',
            status=Workshop.WorkshopStatus.APPROVED,
        )
        WorkshopSession.objects.create(
            workshop=self.ws_pottery,
            start_at=future_start,
            end_at=future_start + timedelta(hours=2),
            capacity=10,
            booked_participants=2,
            price_per_person=Decimal('380000.00'),
            status=WorkshopSession.SessionStatus.OPEN,
        )

        # Approved vs Pending CraftStory
        self.story_approved = CraftStory.objects.create(
            village=self.v_battrang,
            title='Bí quyết pha men rạn cổ Bát Tràng',
            slug='chat-story-men-ran',
            summary='Nghệ nhân giữ bí quyết tro trấu và đất sét trắng sông Hồng.',
            content='Men rạn là dòng men độc bản của gốm Bát Tràng từ thế kỷ 16.',
            status=CraftStory.StoryStatus.APPROVED,
        )
        self.story_pending = CraftStory.objects.create(
            village=self.v_battrang,
            title='Câu chuyện chưa duyệt tuyệt mật',
            slug='chat-story-pending',
            summary='Nội dung chưa duyệt.',
            content='Không được phép hiển thị cho người dùng.',
            status=CraftStory.StoryStatus.PENDING,
        )

    def test_01_rag_retrieval_finds_approved_and_blocks_pending(self):
        docs, meta = retrieve_rag_context('Workshop vuốt gốm Bát Tràng giá bao nhiêu?', top_k=5, use_cache=False)
        self.assertGreater(len(docs), 0)
        self.assertTrue(meta['semantic_active'])
        titles = ' '.join(d.title for d in docs)
        self.assertIn('Bát Tràng', titles)
        # Ensure PENDING village/story are never indexed
        all_text = ' '.join(f'{d.title} {d.content}' for d in docs)
        self.assertNotIn('Làng Bí Mật Chưa Duyệt', all_text)
        self.assertNotIn('Câu chuyện chưa duyệt tuyệt mật', all_text)

    @override_settings(GROQ_API_KEY='gsk_test_fake_key', GROQ_MODEL='llama-3.3-70b-versatile')
    @patch('apps.chatbot.groq_client.requests.post')
    def test_02_groq_api_called_with_rag_context_and_citations(self, mock_post):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            'model': 'llama-3.3-70b-versatile',
            'choices': [
                {
                    'message': {
                        'content': 'Workshop Vuốt Gốm Bát Tràng Cuối Tuần có giá 380,000đ/khách (120 phút) tại Gia Lâm, Hà Nội.'
                    }
                }
            ],
            'usage': {'prompt_tokens': 320, 'completion_tokens': 35},
        }
        mock_post.return_value = mock_resp

        self.client.force_authenticate(user=self.user_a)
        res = self.client.post(
            '/api/v1/chatbot/query/',
            {'message': 'Workshop vuốt gốm Bát Tràng giá bao nhiêu?'},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertEqual(data['provider'], 'groq')
        self.assertEqual(data['model'], 'llama-3.3-70b-versatile')
        self.assertIn('380,000đ', data['message'])
        self.assertGreater(len(data['citations']), 0)
        self.assertTrue(mock_post.called)

        # Verify system prompt contained retrieved LocalCraft RAG context
        sent_payload = mock_post.call_args.kwargs['json']
        sys_msg = sent_payload['messages'][0]['content']
        self.assertIn('[TƯ LIỆU LOCALCRAFT]', sys_msg)
        self.assertIn('Bát Tràng', sys_msg)

        # Follow-up turn passes conversation history to Groq
        res2 = self.client.post(
            '/api/v1/chatbot/query/',
            {'session_id': data['session_id'], 'message': 'Còn chỗ không?'},
            format='json',
        )
        self.assertEqual(res2.status_code, 200)
        sent_payload_2 = mock_post.call_args.kwargs['json']
        self.assertGreaterEqual(len(sent_payload_2['messages']), 4)  # system + prev user + prev assistant + cur user

    @override_settings(GROQ_API_KEY='')
    def test_03_graceful_rag_fallback_when_groq_key_missing(self):
        res = self.client.post(
            '/api/v1/chatbot/query/',
            {'message': 'Gốm Bát Tràng có sản phẩm quà tặng tân gia nào không?'},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()['data']
        self.assertEqual(data['provider'], 'rag_fallback')
        self.assertGreater(len(data['citations']), 0)
        self.assertIn('Bát Tràng', data['message'])

    @override_settings(GROQ_API_KEY='gsk_test_fake_key')
    @patch('apps.chatbot.groq_client.requests.post')
    def test_04_graceful_fallback_on_groq_http_error(self, mock_post):
        mock_resp = MagicMock()
        mock_resp.status_code = 503
        mock_resp.text = 'Service Unavailable'
        mock_post.return_value = mock_resp

        res = self.client.post(
            '/api/v1/chatbot/query/',
            {'message': 'Giới thiệu làng gốm Bát Tràng'},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['data']['provider'], 'rag_fallback')

    @override_settings(GROQ_API_KEY='')
    def test_05_session_idor_protection_and_delete(self):
        self.client.force_authenticate(user=self.user_a)
        r1 = self.client.post('/api/v1/chatbot/query/', {'message': 'Bát Tràng ở đâu?'}, format='json')
        sid = r1.json()['data']['session_id']

        # User B cannot access or post into User A's session
        self.client.force_authenticate(user=self.user_b)
        r_forbid = self.client.post(
            '/api/v1/chatbot/query/', {'session_id': sid, 'message': 'Xem trộm'}, format='json'
        )
        self.assertEqual(r_forbid.status_code, 403)

        r_detail_404 = self.client.get(f'/api/v1/chatbot/sessions/{sid}/')
        self.assertEqual(r_detail_404.status_code, 404)

        # User A can delete own session
        self.client.force_authenticate(user=self.user_a)
        r_del = self.client.delete(f'/api/v1/chatbot/sessions/{sid}/')
        self.assertEqual(r_del.status_code, 200)
        self.assertFalse(ChatSession.objects.filter(pk=sid).exists())

    def test_06_sync_knowledge_base_is_idempotent(self):
        s1 = sync_knowledge_base()
        self.assertGreaterEqual(s1['sources_synced'], 2)  # 1 active village + 1 approved story
        self.assertGreaterEqual(s1['chunks_upserted'], 2)
        count_after_1 = KnowledgeChunk.objects.count()

        # Re-running does not create duplicate chunks
        sync_knowledge_base()
        self.assertEqual(KnowledgeChunk.objects.count(), count_after_1)
        self.assertFalse(KnowledgeSource.objects.filter(related_village=self.v_pending).exists())
        self.assertFalse(KnowledgeSource.objects.filter(related_story=self.story_pending).exists())
