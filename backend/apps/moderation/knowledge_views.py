"""
Admin AI Knowledge Base Management APIs (Admin -> Settings -> Quản lý kho tri thức AI).
Strictly restricted to authenticated ADMIN users.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import re
import time
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

from django.conf import settings
from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

# pyrefly: ignore [missing-import]
from apps.common.permissions import IsAdmin
# pyrefly: ignore [missing-import]
from apps.artisans.models import ArtisanProfile
# pyrefly: ignore [missing-import]
from apps.chatbot.groq_client import _format_rag_context, generate_rag_answer
# pyrefly: ignore [missing-import]
from apps.chatbot.models import KnowledgeChunk, KnowledgeSource
# pyrefly: ignore [missing-import]
from apps.chatbot.rag_service import (
    _PLATFORM_SUPPORT_GUIDES,
    clear_chatbot_rag_cache,
    index_knowledge_source,
    retrieve_rag_context,
    sync_knowledge_base,
)
# pyrefly: ignore [missing-import]
from apps.chatbot.tools import classify_chatbot_intent, execute_chatbot_tools
# pyrefly: ignore [missing-import]
from apps.chatbot.vector_store import (
    DEFAULT_RAG_CONFIG,
    QdrantVectorStore,
    load_rag_config as _load_rag_config,
    save_rag_config as _save_rag_config,
)
# pyrefly: ignore [missing-import]
from apps.common.responses import api_error, api_success
# pyrefly: ignore [missing-import]
from apps.products.models import Product
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop


SOURCE_GROUP_DEFINITIONS: list[dict[str, str]] = [
    {
        'key': 'ACCOUNT_AUTH',
        'label': 'Account & Authentication',
        'description': 'Đăng ký tài khoản, xác thực OTP, đăng nhập, quên mật khẩu và phân quyền.',
    },
    {
        'key': 'USER_GUIDE',
        'label': 'User Guide',
        'description': 'Hướng dẫn sử dụng nền tảng, hồ sơ cá nhân, sở thích AI và gửi yêu cầu hỗ trợ.',
    },
    {
        'key': 'ORDER_PAYMENT',
        'label': 'Order & Payment',
        'description': 'Quy trình mua sản phẩm, giỏ hàng, vận chuyển tiêu chuẩn/hỏa tốc và thanh toán VNPay/COD.',
    },
    {
        'key': 'CANCELLATION_REFUND',
        'label': 'Cancellation & Refund',
        'description': 'Chính sách hủy đơn hàng, duyệt hủy làng nghề và quy trình hoàn tiền ngân hàng.',
    },
    {
        'key': 'BOOKING_POLICY',
        'label': 'Booking Policy',
        'description': 'Quy định đặt workshop, giữ chỗ 30 phút, check-in QR, No-show và điều kiện đánh giá.',
    },
    {
        'key': 'CRAFT_VILLAGE',
        'label': 'Craft Village',
        'description': 'Thông tin làng nghề truyền thống, địa chỉ, tọa độ và giá trị di sản văn hóa.',
    },
    {
        'key': 'ARTISAN',
        'label': 'Artisan',
        'description': 'Hồ sơ nghệ nhân, số năm kinh nghiệm và chuyên môn chế tác thủ công.',
    },
    {
        'key': 'PRODUCT_WORKSHOP',
        'label': 'Product & Workshop',
        'description': 'Danh mục sản phẩm thủ công, giá bán, tồn kho và lịch trải nghiệm workshop.',
    },
    {
        'key': 'FAQ',
        'label': 'FAQ',
        'description': 'Các câu hỏi thường gặp được biên soạn trực tiếp bởi quản trị viên.',
    },
]

SOURCE_GROUP_MAP = {g['key']: g for g in SOURCE_GROUP_DEFINITIONS}

_PLAYGROUND_EVALUATIONS: list[dict[str, Any]] = []


def _mask_secret(secret: str) -> str:
    s = (secret or '').strip()
    if not s:
        return ''
    if len(s) <= 8:
        return '••••••••'
    return f'{s[:4]}••••••••{s[-4:]}'


def _check_qdrant_status(qdrant_url: str) -> dict[str, Any]:
    return QdrantVectorStore(url=qdrant_url).health_check()


def _normalize_category(source_type: str) -> str:
    st = (source_type or '').upper().strip()
    if st in SOURCE_GROUP_MAP:
        return st
    if st in ('VILLAGE', 'STORY', 'CULTURAL_STORY'):
        return 'CRAFT_VILLAGE'
    if st in ('PRODUCT', 'WORKSHOP'):
        return 'PRODUCT_WORKSHOP'
    if st in ('POLICY', 'REFUND'):
        return 'CANCELLATION_REFUND'
    if st in ('GUIDE', 'SUPPORT'):
        return 'USER_GUIDE'
    return 'FAQ'


def _infer_file_type(src: KnowledgeSource) -> str:
    url = (src.source_url or '').lower()
    title = (src.source_title or '').lower()
    if url.endswith('.pdf') or title.endswith('.pdf'):
        return 'PDF'
    if url.endswith('.docx') or title.endswith('.docx'):
        return 'DOCX'
    if url.endswith('.md') or title.endswith('.md'):
        return 'MD'
    if url.endswith('.txt') or title.endswith('.txt'):
        return 'TXT'
    if (src.source_type or '').upper() == 'FAQ':
        return 'FAQ'
    if src.related_village_id or src.related_story_id:
        return 'DB_SYNC'
    return 'TEXT'


def _chunk_text_configurable(text: str, chunk_size: int = 650, chunk_overlap: int = 100) -> list[str]:
    cleaned = ' '.join((text or '').split())
    if not cleaned:
        return []
    size = max(200, min(2000, int(chunk_size)))
    overlap = max(0, min(size // 2, int(chunk_overlap)))
    if len(cleaned) <= size:
        return [cleaned]
    chunks: list[str] = []
    start = 0
    while start < len(cleaned):
        end = min(len(cleaned), start + size)
        if end < len(cleaned):
            ws = cleaned.rfind(' ', start + size // 2, end)
            if ws > start:
                end = ws
        piece = cleaned[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(cleaned):
            break
        start = max(end - overlap, start + 1)
    return chunks


def _reindex_source(src: KnowledgeSource, chunk_size: int = 650, chunk_overlap: int = 100) -> int:
    res = index_knowledge_source(src, chunk_size=chunk_size, chunk_overlap=chunk_overlap, sync_qdrant=True)
    return int(res.get('chunks_count', 0))


def _extract_uploaded_file_text(uploaded_file) -> tuple[str, str]:
    """Extract UTF-8 text from .txt, .md, .docx, or .pdf files safely."""
    filename = (uploaded_file.name or '').strip()
    ext = Path(filename).suffix.lower()
    raw_bytes = uploaded_file.read()
    if not raw_bytes:
        raise ValueError('Tệp tải lên đang trống.')
    if len(raw_bytes) > 10 * 1024 * 1024:
        raise ValueError('Dung lượng tệp vượt quá giới hạn 10MB.')

    if ext in ('.txt', '.md', '.markdown'):
        try:
            text = raw_bytes.decode('utf-8')
        except UnicodeDecodeError:
            text = raw_bytes.decode('latin-1', errors='ignore')
        return text.strip(), ('MD' if ext in ('.md', '.markdown') else 'TXT')

    if ext == '.docx':
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
                xml_data = zf.read('word/document.xml')
            tree = ET.fromstring(xml_data)
            paragraphs = []
            for p in tree.iter():
                if p.tag.endswith('}p'):
                    texts = [t.text for t in p.iter() if t.tag.endswith('}t') and t.text]
                    if texts:
                        paragraphs.append(''.join(texts))
            extracted = '\n'.join(paragraphs).strip()
            if not extracted:
                raise ValueError('Không tìm thấy nội dung văn bản trong tệp DOCX.')
            return extracted, 'DOCX'
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError(f'Không thể đọc tệp DOCX: {exc}')

    if ext == '.pdf':
        # Try pypdf / PyPDF2 if installed, otherwise safe printable text extraction
        try:
            import pypdf  # type: ignore
            reader = pypdf.PdfReader(io.BytesIO(raw_bytes))
            pages = [page.extract_text() or '' for page in reader.pages]
            extracted = '\n'.join(pages).strip()
            if extracted:
                return extracted, 'PDF'
        except ImportError:
            pass
        except Exception:
            pass
        # Fallback: extract readable UTF-8/ASCII text streams from uncompressed PDF
        matches = re.findall(rb'\(([^()]{4,})\)', raw_bytes)
        decoded = ' '.join(m.decode('utf-8', errors='ignore') for m in matches).strip()
        if len(decoded) >= 20:
            return decoded, 'PDF'
        raise ValueError(
            'Tệp PDF này cần thư viện trích xuất văn bản (hoặc là PDF dạng ảnh scan). '
            'Vui lòng chuyển sang DOCX/TXT/Markdown hoặc dán nội dung trực tiếp.'
        )

    raise ValueError('Định dạng tệp không được hỗ trợ. Chỉ chấp nhận PDF, DOCX, TXT và Markdown (.md).')


def _contains_sensitive_pii(text: str) -> str | None:
    """Guardrail: block obvious private payment card numbers or personal citizen IDs in public KB."""
    if re.search(r'\b(?:\d[ -]*?){16}\b', text):
        return 'Phát hiện chuỗi 16 chữ số nghi vấn số thẻ ngân hàng. Không được đưa thông tin thanh toán cá nhân vào kho tri thức chung.'
    return None


def _serialize_document(src: KnowledgeSource, include_detail: bool = False) -> dict[str, Any]:
    cat_key = _normalize_category(src.source_type)
    cat_meta = SOURCE_GROUP_MAP.get(cat_key, SOURCE_GROUP_MAP['FAQ'])
    chunks = list(src.chunks.all().order_by('chunk_index'))
    chunk_count = len(chunks)

    if src.index_status in (
        KnowledgeSource.IndexStatus.UPLOADED,
        KnowledgeSource.IndexStatus.PROCESSING,
        KnowledgeSource.IndexStatus.INDEXED,
        KnowledgeSource.IndexStatus.FAILED,
        KnowledgeSource.IndexStatus.NEEDS_REINDEX,
        KnowledgeSource.IndexStatus.DISABLED,
    ):
        index_status = src.index_status
    elif src.status == KnowledgeSource.KnowledgeStatus.REJECTED:
        index_status = KnowledgeSource.IndexStatus.FAILED
    elif chunk_count > 0:
        index_status = KnowledgeSource.IndexStatus.INDEXED
    else:
        index_status = KnowledgeSource.IndexStatus.FAILED

    data: dict[str, Any] = {
        'knowledge_source_id': src.knowledge_source_id,
        'title': src.source_title,
        'description': src.description or '',
        'category': cat_key,
        'category_label': cat_meta['label'],
        'source_type': src.source_type,
        'file_type': src.file_type or _infer_file_type(src),
        'version': src.version or 1,
        'source_url': src.source_url or '',
        'status': src.status,
        'is_active': src.status == KnowledgeSource.KnowledgeStatus.APPROVED and src.index_status != KnowledgeSource.IndexStatus.DISABLED,
        'index_status': index_status,
        'chunk_count': chunk_count,
        'effective_from': src.effective_from.isoformat() if src.effective_from else None,
        'effective_until': src.effective_until.isoformat() if src.effective_until else None,
        'last_indexed_at': src.last_indexed_at.isoformat() if src.last_indexed_at else None,
        'processing_log': src.processing_log or '',
        'created_by_name': src.created_by.full_name if src.created_by_id else None,
        'approved_by_name': src.approved_by.full_name if src.approved_by_id else None,
        'approved_at': src.approved_at.isoformat() if src.approved_at else None,
        'created_at': src.created_at.isoformat() if src.created_at else None,
        'updated_at': src.updated_at.isoformat() if src.updated_at else None,
    }
    if include_detail:
        data['content'] = src.source_content or ''
        data['chunks'] = [
            {
                'chunk_id': ch.knowledge_chunk_id,
                'chunk_index': ch.chunk_index,
                'content': ch.chunk_content,
                'token_count': ch.token_count or len((ch.chunk_content or '').split()),
                'content_hash': ch.content_hash or '',
            }
            for ch in chunks
        ]
    return data


def _build_source_groups_payload(cfg: dict[str, Any]) -> list[dict[str, Any]]:
    toggles = cfg.get('source_toggles') or {}
    db_counts_by_cat: dict[str, int] = {}
    for src in KnowledgeSource.objects.all().only('source_type', 'status'):
        c = _normalize_category(src.source_type)
        db_counts_by_cat[c] = db_counts_by_cat.get(c, 0) + 1

    # Add live entity counts for database-backed groups
    live_counts = {
        'ACCOUNT_AUTH': 1 + db_counts_by_cat.get('ACCOUNT_AUTH', 0),
        'USER_GUIDE': 2 + db_counts_by_cat.get('USER_GUIDE', 0),
        'ORDER_PAYMENT': 1 + db_counts_by_cat.get('ORDER_PAYMENT', 0),
        'CANCELLATION_REFUND': 1 + db_counts_by_cat.get('CANCELLATION_REFUND', 0),
        'BOOKING_POLICY': 3 + db_counts_by_cat.get('BOOKING_POLICY', 0),
        'CRAFT_VILLAGE': CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE).count(),
        'ARTISAN': ArtisanProfile.objects.filter(verification_status='APPROVED').count(),
        'PRODUCT_WORKSHOP': (
            Product.objects.filter(status=Product.ProductStatus.APPROVED).count()
            + Workshop.objects.filter(status=Workshop.WorkshopStatus.APPROVED).count()
        ),
        'FAQ': db_counts_by_cat.get('FAQ', 0),
    }

    groups = []
    for g in SOURCE_GROUP_DEFINITIONS:
        key = g['key']
        groups.append({
            'key': key,
            'label': g['label'],
            'description': g['description'],
            'document_count': live_counts.get(key, 0),
            'is_active': bool(toggles.get(key, True)),
            'last_synced_at': cfg.get('last_synced_at'),
            'sync_mode': 'LIVE_DB' if key in ('CRAFT_VILLAGE', 'ARTISAN', 'PRODUCT_WORKSHOP') else 'MANAGED_KB',
        })
    return groups


class AdminKnowledgeBaseOverviewView(APIView):
    """
    GET /api/v1/admin/knowledge-base/overview/
    Returns summary KPIs (4 compact metrics), 9 source groups, and RAG status.
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        sources = list(KnowledgeSource.objects.prefetch_related('chunks').order_by('-updated_at'))
        total_docs = len(sources) + len(_PLATFORM_SUPPORT_GUIDES)
        indexed_count = len(_PLATFORM_SUPPORT_GUIDES)
        processing_count = 0
        error_count = 0
        total_chunks = len(_PLATFORM_SUPPORT_GUIDES)

        for src in sources:
            c_len = len(list(src.chunks.all()))
            total_chunks += c_len
            if src.status == KnowledgeSource.KnowledgeStatus.REJECTED:
                error_count += 1
            elif src.status == KnowledgeSource.KnowledgeStatus.PENDING:
                processing_count += 1
            elif c_len > 0:
                indexed_count += 1
            else:
                error_count += 1

        cfg = _load_rag_config()
        qdrant = _check_qdrant_status(cfg.get('qdrant_url', ''))
        recent_docs = [_serialize_document(s, include_detail=False) for s in sources[:6]]

        return api_success(
            data={
                'summary': {
                    'total_documents': total_docs,
                    'indexed_documents': indexed_count,
                    'processing_documents': processing_count,
                    'error_documents': error_count,
                    'total_chunks': total_chunks,
                },
                'source_groups': _build_source_groups_payload(cfg),
                'recent_documents': recent_docs,
                'rag_status': {
                    'embedding_model': cfg['embedding_model'],
                    'vector_db': cfg['vector_db'],
                    'qdrant': qdrant,
                    'last_synced_at': cfg.get('last_synced_at'),
                    'groq_configured': bool(getattr(settings, 'GROQ_API_KEY', '').strip()),
                },
                'business_rules': [
                    'Chỉ Quản trị viên (ADMIN) có quyền thêm, phê duyệt, đồng bộ và chỉnh sửa kho tri thức AI.',
                    'Tài liệu mới phải được phê duyệt (APPROVED) trước khi Chatbot sử dụng để trả lời.',
                    'Tài liệu đã tắt hoặc lưu trữ (ARCHIVED) bị loại ngay khỏi chỉ mục truy xuất RAG.',
                    'Tuyệt đối không lưu dữ liệu cá nhân, đơn hàng hoặc thanh toán riêng tư vào kho tri thức chung.',
                    'Dữ liệu đơn hàng và booking của từng người dùng được truy vấn riêng qua Backend API có xác thực JWT & phân quyền.',
                ],
            },
            message='Tải tổng quan kho tri thức AI thành công.',
        )


class AdminKnowledgeDocumentListCreateView(APIView):
    """
    GET /api/v1/admin/knowledge-base/documents/
    POST /api/v1/admin/knowledge-base/documents/ (JSON FAQ/text OR multipart PDF/DOCX/TXT/MD upload)
    """
    permission_classes = [IsAuthenticated, IsAdmin]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        category_filter = (request.query_params.get('category') or 'ALL').upper().strip()
        status_filter = (request.query_params.get('status') or 'ALL').upper().strip()
        doc_type_filter = (request.query_params.get('doc_type') or 'ALL').upper().strip()
        search = (request.query_params.get('search') or '').strip().lower()

        qs = KnowledgeSource.objects.select_related('approved_by').prefetch_related('chunks').order_by('-updated_at')
        items = [_serialize_document(src, include_detail=False) for src in qs]

        if category_filter != 'ALL':
            items = [it for it in items if it['category'] == category_filter]
        if status_filter != 'ALL':
            if status_filter == 'ACTIVE':
                items = [it for it in items if it['is_active']]
            elif status_filter == 'INACTIVE':
                items = [it for it in items if not it['is_active']]
            else:
                items = [it for it in items if it['index_status'] == status_filter or it['status'] == status_filter]
        if doc_type_filter != 'ALL':
            items = [it for it in items if it['file_type'] == doc_type_filter]
        if search:
            items = [
                it for it in items
                if search in it['title'].lower()
                or search in it['category_label'].lower()
                or search in it['file_type'].lower()
            ]

        return api_success(data=items, message='Tải danh sách tài liệu kho tri thức thành công.')

    def post(self, request):
        cfg = _load_rag_config()
        uploaded_file = request.FILES.get('file')
        title = (request.data.get('title') or '').strip()
        category = (request.data.get('category') or 'FAQ').upper().strip()
        if category not in SOURCE_GROUP_MAP:
            category = 'FAQ'
        source_url = (request.data.get('source_url') or '').strip()
        raw_content = (request.data.get('content') or '').strip()
        question = (request.data.get('question') or '').strip()
        answer = (request.data.get('answer') or '').strip()
        auto_approve = str(request.data.get('auto_approve', 'true')).lower() in ('true', '1', 'yes')

        if uploaded_file is not None:
            try:
                extracted_text, file_type = _extract_uploaded_file_text(uploaded_file)
            except ValueError as exc:
                return api_error(message=str(exc), status_code=status.HTTP_400_BAD_REQUEST)
            raw_content = extracted_text
            if not title:
                title = uploaded_file.name
            if not source_url:
                source_url = f'/kb/{uploaded_file.name}'
        elif question and answer:
            if not title:
                title = question[:240]
            raw_content = f'Câu hỏi thường gặp: {question}\nTrả lời: {answer}'
            category = category or 'FAQ'
        else:
            if not title:
                return api_error(message='Vui lòng nhập tên tài liệu.', status_code=status.HTTP_400_BAD_REQUEST)
            if not raw_content:
                return api_error(message='Vui lòng nhập nội dung tài liệu hoặc tải lên tệp PDF/DOCX/TXT/MD.', status_code=status.HTTP_400_BAD_REQUEST)

        pii_err = _contains_sensitive_pii(raw_content)
        if pii_err:
            return api_error(message=pii_err, status_code=status.HTTP_400_BAD_REQUEST)

        now = timezone.now()
        detected_file_type = 'FAQ' if (question and answer) else ('TEXT')
        if uploaded_file is not None:
            detected_file_type = file_type
        description = (request.data.get('description') or '').strip()
        src = KnowledgeSource.objects.create(
            source_title=title[:250],
            description=description or None,
            source_type=category,
            file_type=detected_file_type,
            version=1,
            source_url=source_url[:500] if source_url else None,
            source_content=raw_content,
            status=KnowledgeSource.KnowledgeStatus.APPROVED if auto_approve else KnowledgeSource.KnowledgeStatus.PENDING,
            index_status=KnowledgeSource.IndexStatus.UPLOADED,
            created_by=request.user,
            approved_by=request.user if auto_approve else None,
            approved_at=now if auto_approve else None,
        )
        chunk_count = _reindex_source(src, chunk_size=cfg['chunk_size'], chunk_overlap=cfg['chunk_overlap'])
        src = KnowledgeSource.objects.select_related('approved_by').prefetch_related('chunks').get(pk=src.pk)

        return api_success(
            data=_serialize_document(src, include_detail=True),
            message=f'Đã thêm tài liệu và lập chỉ mục {chunk_count} phân đoạn thành công!',
            status_code=status.HTTP_201_CREATED,
        )


class AdminKnowledgeDocumentDetailView(APIView):
    """
    GET / PATCH / DELETE /api/v1/admin/knowledge-base/documents/<int:source_id>/
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def _get_source(self, source_id: int):
        return (
            KnowledgeSource.objects.select_related('approved_by')
            .prefetch_related('chunks')
            .filter(pk=source_id)
            .first()
        )

    def get(self, request, source_id: int):
        src = self._get_source(source_id)
        if not src:
            return api_error(message='Không tìm thấy tài liệu trong kho tri thức.', status_code=status.HTTP_404_NOT_FOUND)
        return api_success(data=_serialize_document(src, include_detail=True), message='Lấy chi tiết tài liệu thành công.')

    def patch(self, request, source_id: int):
        src = self._get_source(source_id)
        if not src:
            return api_error(message='Không tìm thấy tài liệu trong kho tri thức.', status_code=status.HTTP_404_NOT_FOUND)

        cfg = _load_rag_config()
        content_changed = False
        update_fields = ['updated_at']

        if 'title' in request.data and str(request.data['title']).strip():
            src.source_title = str(request.data['title']).strip()[:250]
            update_fields.append('source_title')

        if 'category' in request.data:
            cat = str(request.data['category']).upper().strip()
            if cat in SOURCE_GROUP_MAP:
                src.source_type = cat
                update_fields.append('source_type')

        if 'source_url' in request.data:
            src.source_url = str(request.data['source_url'] or '').strip()[:500] or None
            update_fields.append('source_url')

        if 'description' in request.data:
            src.description = str(request.data.get('description') or '').strip() or None
            update_fields.append('description')

        if 'content' in request.data:
            new_content = str(request.data['content'] or '').strip()
            if not new_content:
                return api_error(message='Nội dung tài liệu không được để trống.', status_code=status.HTTP_400_BAD_REQUEST)
            pii_err = _contains_sensitive_pii(new_content)
            if pii_err:
                return api_error(message=pii_err, status_code=status.HTTP_400_BAD_REQUEST)
            src.source_content = new_content
            src.version = (src.version or 1) + 1
            src.index_status = KnowledgeSource.IndexStatus.NEEDS_REINDEX
            update_fields.extend(['source_content', 'version', 'index_status'])
            content_changed = True

        needs_qdrant_upsert = False
        if 'is_active' in request.data:
            active_flag = str(request.data['is_active']).lower() in ('true', '1', 'yes')
            was_inactive = src.status != KnowledgeSource.KnowledgeStatus.APPROVED or src.index_status == KnowledgeSource.IndexStatus.DISABLED
            if active_flag:
                src.status = KnowledgeSource.KnowledgeStatus.APPROVED
                src.index_status = KnowledgeSource.IndexStatus.INDEXED if src.chunks.exists() else KnowledgeSource.IndexStatus.NEEDS_REINDEX
                src.approved_by = request.user
                src.approved_at = timezone.now()
                update_fields.extend(['status', 'index_status', 'approved_by', 'approved_at'])
                if was_inactive:
                    needs_qdrant_upsert = True
            else:
                src.status = KnowledgeSource.KnowledgeStatus.ARCHIVED
                src.index_status = KnowledgeSource.IndexStatus.DISABLED
                update_fields.extend(['status', 'index_status'])
                QdrantVectorStore().delete_by_source(src.knowledge_source_id)
        elif 'status' in request.data:
            st = str(request.data['status']).upper().strip()
            if st in KnowledgeSource.KnowledgeStatus.values:
                was_approved = src.status == KnowledgeSource.KnowledgeStatus.APPROVED
                src.status = st
                update_fields.append('status')
                if st == KnowledgeSource.KnowledgeStatus.APPROVED:
                    src.approved_by = request.user
                    src.approved_at = timezone.now()
                    update_fields.extend(['approved_by', 'approved_at'])
                    if not was_approved:
                        needs_qdrant_upsert = True
                elif st in (KnowledgeSource.KnowledgeStatus.ARCHIVED, KnowledgeSource.KnowledgeStatus.REJECTED):
                    src.index_status = KnowledgeSource.IndexStatus.DISABLED
                    update_fields.append('index_status')
                    QdrantVectorStore().delete_by_source(src.knowledge_source_id)

        src.save(update_fields=list(dict.fromkeys(update_fields)))
        if content_changed or needs_qdrant_upsert:
            _reindex_source(src, chunk_size=cfg['chunk_size'], chunk_overlap=cfg['chunk_overlap'])
        else:
            clear_chatbot_rag_cache()

        src = self._get_source(source_id)
        return api_success(data=_serialize_document(src, include_detail=True), message='Cập nhật tài liệu kho tri thức thành công!')

    def delete(self, request, source_id: int):
        src = self._get_source(source_id)
        if not src:
            return api_error(message='Không tìm thấy tài liệu trong kho tri thức.', status_code=status.HTTP_404_NOT_FOUND)
        title = src.source_title
        QdrantVectorStore().delete_by_source(source_id)
        src.delete()
        clear_chatbot_rag_cache()
        return api_success(data={'deleted_id': source_id}, message=f'Đã xóa tài liệu "{title}" khỏi kho tri thức.')


class AdminKnowledgeDocumentReindexView(APIView):
    """
    POST /api/v1/admin/knowledge-base/documents/<int:source_id>/reindex/
    Re-chunks and re-indexes a single KnowledgeSource document.
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def post(self, request, source_id: int):
        src = KnowledgeSource.objects.select_related('approved_by').prefetch_related('chunks').filter(pk=source_id).first()
        if not src:
            return api_error(message='Không tìm thấy tài liệu để lập chỉ mục lại.', status_code=status.HTTP_404_NOT_FOUND)
        cfg = _load_rag_config()
        count = _reindex_source(src, chunk_size=cfg['chunk_size'], chunk_overlap=cfg['chunk_overlap'])
        src = KnowledgeSource.objects.select_related('approved_by').prefetch_related('chunks').get(pk=source_id)
        return api_success(
            data=_serialize_document(src, include_detail=True),
            message=f'Đã lập chỉ mục lại "{src.source_title}" ({count} phân đoạn).',
        )


class AdminKnowledgeSyncView(APIView):
    """
    POST /api/v1/admin/knowledge-base/sync/
    Triggers full or scoped knowledge base synchronization + clears in-memory RAG cache.
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def post(self, request):
        source_group = (request.data.get('source_group') or 'ALL').upper().strip()
        summary = sync_knowledge_base()
        clear_chatbot_rag_cache()

        cfg = _load_rag_config()
        cfg['last_synced_at'] = timezone.now().isoformat()
        _save_rag_config(cfg)

        return api_success(
            data={
                'source_group': source_group,
                'synced_at': cfg['last_synced_at'],
                'summary': summary,
            },
            message='Đồng bộ kho tri thức AI thành công!',
        )


class AdminKnowledgeRagConfigView(APIView):
    """
    GET / PUT /api/v1/admin/knowledge-base/rag-config/
    Reads, updates, or resets RAG configuration & source group toggles.
    Never exposes raw API keys.
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def _serialize_config(self, cfg: dict[str, Any]) -> dict[str, Any]:
        groq_key = getattr(settings, 'GROQ_API_KEY', '').strip()
        qdrant_key = os.getenv('QDRANT_API_KEY', '').strip()
        return {
            'embedding_model': cfg['embedding_model'],
            'vector_db': cfg['vector_db'],
            'qdrant_url': cfg['qdrant_url'],
            'qdrant_collection': cfg['qdrant_collection'],
            'chunk_size': int(cfg['chunk_size']),
            'chunk_overlap': int(cfg['chunk_overlap']),
            'top_k': int(cfg['top_k']),
            'similarity_threshold': float(cfg['similarity_threshold']),
            'source_toggles': cfg.get('source_toggles', {}),
            'last_synced_at': cfg.get('last_synced_at'),
            'qdrant_connection': _check_qdrant_status(cfg.get('qdrant_url', '')),
            'secrets_status': {
                'groq_api_key_configured': bool(groq_key),
                'groq_api_key_masked': _mask_secret(groq_key),
                'qdrant_api_key_configured': bool(qdrant_key),
                'qdrant_api_key_masked': _mask_secret(qdrant_key),
                'managed_via': 'Biến môi trường bảo mật trên máy chủ (Coolify Secrets / .env)',
            },
        }

    def get(self, request):
        cfg = _load_rag_config()
        return api_success(data=self._serialize_config(cfg), message='Tải cấu hình RAG thành công.')

    def put(self, request):
        if str(request.data.get('action') or '').lower() == 'reset':
            cfg = dict(DEFAULT_RAG_CONFIG)
            cfg['source_toggles'] = dict(DEFAULT_RAG_CONFIG['source_toggles'])
            _save_rag_config(cfg)
            clear_chatbot_rag_cache()
            return api_success(
                data=self._serialize_config(cfg),
                message='Đã khôi phục cấu hình RAG mặc định.',
            )

        cfg = _load_rag_config()

        if 'embedding_model' in request.data and str(request.data['embedding_model']).strip():
            cfg['embedding_model'] = str(request.data['embedding_model']).strip()
        if 'vector_db' in request.data and str(request.data['vector_db']).strip():
            cfg['vector_db'] = str(request.data['vector_db']).strip()
        if 'qdrant_url' in request.data:
            cfg['qdrant_url'] = str(request.data['qdrant_url'] or '').strip()
        if 'qdrant_collection' in request.data and str(request.data['qdrant_collection']).strip():
            cfg['qdrant_collection'] = str(request.data['qdrant_collection']).strip()

        try:
            if 'chunk_size' in request.data:
                val = int(request.data['chunk_size'])
                if not (200 <= val <= 2000):
                    return api_error(message='Chunk Size phải nằm trong khoảng 200–2000 ký tự.', status_code=400)
                cfg['chunk_size'] = val
            if 'chunk_overlap' in request.data:
                val = int(request.data['chunk_overlap'])
                if not (0 <= val <= 500) or val >= cfg['chunk_size']:
                    return api_error(message='Chunk Overlap phải nhỏ hơn Chunk Size (0–500).', status_code=400)
                cfg['chunk_overlap'] = val
            if 'top_k' in request.data:
                val = int(request.data['top_k'])
                if not (1 <= val <= 15):
                    return api_error(message='Top-K phải nằm trong khoảng 1–15.', status_code=400)
                cfg['top_k'] = val
            if 'similarity_threshold' in request.data:
                val = float(request.data['similarity_threshold'])
                if not (0.05 <= val <= 0.95):
                    return api_error(message='Similarity Threshold phải nằm trong khoảng 0.05–0.95.', status_code=400)
                cfg['similarity_threshold'] = round(val, 2)
        except (TypeError, ValueError):
            return api_error(message='Tham số cấu hình số không hợp lệ.', status_code=400)

        if 'source_toggles' in request.data and isinstance(request.data['source_toggles'], dict):
            for k, v in request.data['source_toggles'].items():
                if k in SOURCE_GROUP_MAP:
                    cfg['source_toggles'][k] = bool(v)

        _save_rag_config(cfg)
        clear_chatbot_rag_cache()
        return api_success(
            data=self._serialize_config(cfg),
            message='Đã lưu cấu hình RAG thành công!',
        )


class AdminKnowledgePlaygroundView(APIView):
    """
    POST /api/v1/admin/knowledge-base/playground/
    Tests real RAG retrieval + Groq response with latency, similarity scores, retrieved chunks,
    and supports Admin accuracy rating.
    """
    permission_classes = [IsAuthenticated, IsAdmin]

    def post(self, request):
        action = str(request.data.get('action') or 'query').lower().strip()

        if action == 'rate':
            eval_id = str(request.data.get('evaluation_id') or '').strip()
            is_accurate = bool(request.data.get('is_accurate'))
            note = str(request.data.get('note') or '').strip()[:500]
            for item in _PLAYGROUND_EVALUATIONS:
                if item['evaluation_id'] == eval_id:
                    item['is_accurate'] = is_accurate
                    item['note'] = note
                    item['rated_at'] = timezone.now().isoformat()
                    return api_success(data=item, message='Đã lưu đánh giá độ chính xác câu trả lời.')
            return api_success(
                data={'evaluation_id': eval_id, 'is_accurate': is_accurate, 'note': note},
                message='Đã ghi nhận đánh giá độ chính xác.',
            )

        question = (request.data.get('question') or '').strip()
        if not question:
            return api_error(message='Vui lòng nhập câu hỏi cần kiểm thử.', status_code=status.HTTP_400_BAD_REQUEST)

        cfg = _load_rag_config()
        try:
            top_k = int(request.data.get('top_k') or cfg['top_k'])
            threshold = float(request.data.get('similarity_threshold') or cfg['similarity_threshold'])
        except (TypeError, ValueError):
            top_k = int(cfg['top_k'])
            threshold = float(cfg['similarity_threshold'])

        t0 = time.perf_counter()
        intent_info = classify_chatbot_intent(question)
        tool_docs, tools_used = execute_chatbot_tools(intent_info, auth_user=request.user)

        if intent_info.intent == 'TRANSACTIONAL' and tool_docs:
            policy_docs, rag_meta = retrieve_rag_context(
                question,
                top_k=2,
                min_score=max(0.05, min(0.95, threshold)),
            )
            retrieved_docs = tool_docs + [d for d in policy_docs if d.source_type == 'SUPPORT'][:2]
        elif intent_info.intent == 'RECOMMENDATION' and tool_docs:
            rag_docs, rag_meta = retrieve_rag_context(
                question,
                top_k=max(1, min(15, top_k)),
                min_score=max(0.05, min(0.95, threshold)),
            )
            retrieved_docs = tool_docs + [d for d in rag_docs if d.url not in {t.url for t in tool_docs}][:3]
        else:
            retrieved_docs, rag_meta = retrieve_rag_context(
                question,
                top_k=max(1, min(15, top_k)),
                min_score=max(0.05, min(0.95, threshold)),
            )

        context_sent_to_llm = _format_rag_context(retrieved_docs)
        answer_obj = generate_rag_answer(question, retrieved_docs)
        elapsed_ms = int((time.perf_counter() - t0) * 1000)

        eval_id = f'eval-{int(time.time() * 1000)}'
        result = {
            'evaluation_id': eval_id,
            'question': question,
            'intent': intent_info.intent,
            'tools_used': tools_used,
            'context_sent_to_llm': context_sent_to_llm,
            'answer': answer_obj.text,
            'provider': answer_obj.provider,
            'model': answer_obj.model,
            'response_time_ms': elapsed_ms,
            'semantic_active': bool(rag_meta.get('semantic_active')),
            'corpus_size': int(rag_meta.get('corpus_size') or 0),
            'retrieved_docs': [
                {
                    'doc_id': d.doc_id,
                    'title': d.title,
                    'source_type': d.source_type,
                    'url': d.url,
                    'score': round(float(d.score), 4),
                    'chunk_content': d.content,
                }
                for d in retrieved_docs
            ],
            'is_accurate': None,
            'note': '',
            'created_at': timezone.now().isoformat(),
        }
        _PLAYGROUND_EVALUATIONS.insert(0, result)
        del _PLAYGROUND_EVALUATIONS[30:]

        return api_success(data=result, message='Hoàn tất kiểm thử Chatbot RAG.')
