"""
Vector Store (Qdrant REST Client), Heading-Aware Chunker, and Shared RAG Config
for LocalCraft Production-Ready AI Knowledge Base.
"""

from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Optional

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

DEFAULT_CHATBOT_EMBEDDING_MODEL = 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'

SOURCE_GROUP_KEYS = (
    'ACCOUNT_AUTH',
    'USER_GUIDE',
    'ORDER_PAYMENT',
    'CANCELLATION_REFUND',
    'BOOKING_POLICY',
    'CRAFT_VILLAGE',
    'ARTISAN',
    'PRODUCT_WORKSHOP',
    'FAQ',
)

DEFAULT_RAG_CONFIG: dict[str, Any] = {
    'embedding_model': DEFAULT_CHATBOT_EMBEDDING_MODEL,
    'vector_db': 'qdrant',
    'qdrant_url': os.getenv('QDRANT_URL', 'http://qdrant:6333'),
    'qdrant_collection': os.getenv('QDRANT_COLLECTION', 'localcraft_knowledge_v1'),
    'chunk_size': 650,
    'chunk_overlap': 100,
    'chunking_strategy': 'heading_paragraph',
    'top_k': 6,
    'similarity_threshold': 0.16,
    'llm_temperature': 0.2,
    'llm_max_tokens': 950,
    'llm_timeout': 25.0,
    'source_toggles': {k: True for k in SOURCE_GROUP_KEYS},
    'last_synced_at': None,
}

_RAG_CONFIG_FILE = Path(settings.BASE_DIR) / '.cache' / 'rag_config.json'


def load_rag_config() -> dict[str, Any]:
    cfg = dict(DEFAULT_RAG_CONFIG)
    cfg['source_toggles'] = dict(DEFAULT_RAG_CONFIG['source_toggles'])
    try:
        if _RAG_CONFIG_FILE.exists():
            raw = json.loads(_RAG_CONFIG_FILE.read_text(encoding='utf-8'))
            if isinstance(raw, dict):
                toggles = raw.get('source_toggles')
                cfg.update({k: v for k, v in raw.items() if k != 'source_toggles'})
                if isinstance(toggles, dict):
                    cfg['source_toggles'].update(toggles)
    except Exception:
        pass
    return cfg


def save_rag_config(cfg: dict[str, Any]) -> dict[str, Any]:
    _RAG_CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
    _RAG_CONFIG_FILE.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding='utf-8')
    return cfg


def clean_document_text(text: str) -> str:
    """Normalize line endings and whitespace while preserving Markdown headings & paragraph breaks."""
    if not text:
        return ''
    s = text.replace('\r\n', '\n').replace('\r', '\n')
    lines = [re.sub(r'[ \t]+', ' ', line).strip() for line in s.split('\n')]
    cleaned = '\n'.join(lines)
    cleaned = re.sub(r'\n{3,}', '\n\n', cleaned)
    return cleaned.strip()


def chunk_text_smart(
    text: str,
    *,
    chunk_size: int = 650,
    chunk_overlap: int = 100,
    strategy: str = 'heading_paragraph',
) -> list[str]:
    """
    Heading & paragraph-aware chunker that preserves Markdown heading context
    and avoids arbitrary mid-sentence cuts.
    """
    cleaned = clean_document_text(text)
    if not cleaned:
        return []

    size = max(200, min(2000, int(chunk_size)))
    overlap = max(0, min(size // 2, int(chunk_overlap)))

    if len(cleaned) <= size:
        return [cleaned]

    # Split into logical sections by Markdown headings (#, ##, ###) or double newlines
    if strategy == 'heading_paragraph':
        raw_blocks = re.split(r'\n(?=#{1,4}\s)|\n\n+', cleaned)
    else:
        raw_blocks = cleaned.split('\n\n')

    blocks = [b.strip() for b in raw_blocks if b and b.strip()]
    chunks: list[str] = []
    current = ''
    active_heading = ''

    def _split_long_block(block: str) -> list[str]:
        """Split an oversized block along sentence boundaries before falling back to word boundaries."""
        sentences = re.split(r'(?<=[.!?。])\s+', block)
        out: list[str] = []
        buf = ''
        for sent in sentences:
            sent = sent.strip()
            if not sent:
                continue
            if len(buf) + len(sent) + 1 <= size:
                buf = f'{buf} {sent}'.strip()
            else:
                if buf:
                    out.append(buf)
                if len(sent) <= size:
                    buf = sent
                else:
                    # Sentence itself > size: split on whitespace
                    start = 0
                    while start < len(sent):
                        end = min(len(sent), start + size)
                        if end < len(sent):
                            ws = sent.rfind(' ', start + size // 2, end)
                            if ws > start:
                                end = ws
                        piece = sent[start:end].strip()
                        if piece:
                            out.append(piece)
                        if end >= len(sent):
                            break
                        start = max(end - overlap, start + 1)
                    buf = ''
        if buf:
            out.append(buf)
        return out

    for block in blocks:
        first_line = block.split('\n', 1)[0].strip()
        if re.match(r'^#{1,4}\s+', first_line):
            active_heading = first_line

        if len(block) > size:
            if current:
                chunks.append(current.strip())
                current = ''
            sub_pieces = _split_long_block(block)
            for idx_p, sp in enumerate(sub_pieces):
                if idx_p > 0 and active_heading and not sp.startswith('#'):
                    sp = f'{active_heading}\n{sp}'
                chunks.append(sp.strip())
            continue

        candidate = f'{current}\n\n{block}'.strip() if current else block
        if len(candidate) <= size:
            current = candidate
        else:
            if current:
                chunks.append(current.strip())
            # Apply controlled tail overlap from previous chunk if helpful
            if overlap > 0 and current:
                tail = current[-overlap:].strip()
                ws = tail.find(' ')
                if ws > 0:
                    tail = tail[ws + 1:].strip()
                prefixed = f'{tail}\n{block}'.strip() if tail else block
                current = prefixed if len(prefixed) <= size else block
            else:
                current = block

    if current:
        chunks.append(current.strip())

    return [c for c in chunks if c]


def format_text_for_embedding(text: str, model_name: str, *, is_query: bool = False) -> str:
    """Apply E5 `query: ` / `passage: ` prefixes when using E5 models; keep raw for MiniLM."""
    if 'e5' in (model_name or '').lower():
        prefix = 'query: ' if is_query else 'passage: '
        return f'{prefix}{text}'
    return text


class QdrantVectorStore:
    """
    Lightweight HTTP client for Qdrant Vector Database (upsert, delete by source_id,
    filtered similarity search). Gracefully degrades when Qdrant is not reachable.
    """

    def __init__(self, url: Optional[str] = None, collection: Optional[str] = None, api_key: Optional[str] = None):
        cfg = load_rag_config()
        self.url = (url or cfg.get('qdrant_url') or '').strip().rstrip('/')
        self.collection = (collection or cfg.get('qdrant_collection') or 'localcraft_knowledge_v1').strip()
        self.api_key = (api_key if api_key is not None else os.getenv('QDRANT_API_KEY', '')).strip()
        self.timeout = 3.0

    def _headers(self) -> dict[str, str]:
        h = {'Content-Type': 'application/json'}
        if self.api_key:
            h['api-key'] = self.api_key
        return h

    def health_check(self) -> dict[str, Any]:
        if not self.url or not self.url.startswith(('http://', 'https://')):
            return {
                'connected': False,
                'status': 'STANDBY_HYBRID',
                'status_label': 'Hybrid Index nội bộ (Qdrant chưa cấu hình)',
                'qdrant_url': self.url or 'http://qdrant:6333',
                'detail': 'Đang chạy Hybrid Vector Index nội bộ (SentenceTransformer + TF-IDF).',
            }
        try:
            resp = requests.get(f'{self.url}/collections', headers=self._headers(), timeout=0.8)
            if resp.status_code < 500:
                return {
                    'connected': True,
                    'status': 'CONNECTED',
                    'status_label': 'Đã kết nối Qdrant',
                    'qdrant_url': self.url,
                    'detail': f'Kết nối Qdrant thành công tại {self.url} (collection: {self.collection}).',
                }
        except Exception:
            pass
        return {
            'connected': False,
            'status': 'STANDBY_HYBRID',
            'status_label': 'Hybrid Index nội bộ (Qdrant chờ kết nối)',
            'qdrant_url': self.url,
            'detail': f'Qdrant tại {self.url} chưa phản hồi — hệ thống tự động sử dụng Hybrid Vector Index nội bộ.',
        }

    def ensure_collection(self, vector_size: int) -> bool:
        if not self.url:
            return False
        try:
            check = requests.get(
                f'{self.url}/collections/{self.collection}',
                headers=self._headers(),
                timeout=self.timeout,
            )
            if check.status_code == 200:
                return True
            create = requests.put(
                f'{self.url}/collections/{self.collection}',
                headers=self._headers(),
                json={'vectors': {'size': int(vector_size), 'distance': 'Cosine'}},
                timeout=self.timeout,
            )
            return create.status_code in (200, 201)
        except Exception as exc:
            logger.debug('Qdrant ensure_collection skipped: %s', exc)
            return False

    def upsert_points(self, points: list[dict[str, Any]], vector_size: int) -> bool:
        if not points or not self.url:
            return False
        if not self.ensure_collection(vector_size):
            return False
        try:
            resp = requests.put(
                f'{self.url}/collections/{self.collection}/points?wait=true',
                headers=self._headers(),
                json={'points': points},
                timeout=self.timeout * 2,
            )
            return resp.status_code in (200, 201)
        except Exception as exc:
            logger.debug('Qdrant upsert_points failed: %s', exc)
            return False

    def delete_by_source(self, source_id: int) -> bool:
        if not self.url:
            return False
        try:
            resp = requests.post(
                f'{self.url}/collections/{self.collection}/points/delete?wait=true',
                headers=self._headers(),
                json={
                    'filter': {
                        'must': [
                            {'key': 'source_id', 'match': {'value': int(source_id)}},
                        ]
                    }
                },
                timeout=self.timeout,
            )
            return resp.status_code in (200, 201)
        except Exception as exc:
            logger.debug('Qdrant delete_by_source skipped: %s', exc)
            return False

    def search(
        self,
        query_vector: list[float],
        *,
        top_k: int = 6,
        score_threshold: float = 0.16,
    ) -> list[dict[str, Any]]:
        if not self.url or not query_vector:
            return []
        try:
            payload = {
                'vector': query_vector,
                'limit': int(top_k),
                'score_threshold': float(score_threshold),
                'with_payload': True,
                'filter': {
                    'must': [
                        {'key': 'approval_status', 'match': {'value': 'APPROVED'}},
                    ]
                },
            }
            resp = requests.post(
                f'{self.url}/collections/{self.collection}/points/search',
                headers=self._headers(),
                json=payload,
                timeout=self.timeout,
            )
            if resp.status_code == 200:
                return resp.json().get('result') or []
        except Exception as exc:
            logger.debug('Qdrant search fallback to hybrid index: %s', exc)
        return []
