"""
Independent Retrieval-Augmented Generation (RAG) Service for LocalCraft AI Chatbot.

Completely decoupled from `apps.recommendations` (zero shared state or imports).
Features:
- Hybrid Retrieval: Multilingual Dense Embeddings (SentenceTransformer 384-dim, 70%)
  + Lexical TF-IDF Cosine Similarity (30%) for sharp Vietnamese proper-noun & semantic recall.
- Strictly indexes & retrieves ONLY APPROVED/ACTIVE public records:
  KnowledgeChunk (APPROVED), CraftStory (APPROVED), CraftVillage (ACTIVE),
  Workshop (APPROVED + active village), Product (APPROVED + active village).
- Idempotent `sync_knowledge_base()` to chunk and persist approved cultural content
  into `KnowledgeSource` + `KnowledgeChunk` with SHA-256 content hashes.
"""

from __future__ import annotations

import hashlib
import time
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Optional

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from django.conf import settings
from django.db.models import F, Prefetch, Q
from django.utils import timezone

# pyrefly: ignore [missing-import]
from apps.products.models import Product, ProductVariant
# pyrefly: ignore [missing-import]
from apps.stories.models import CraftStory
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop, WorkshopSession
from .models import KnowledgeChunk, KnowledgeSource


DEFAULT_CHATBOT_EMBEDDING_MODEL = 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'

_CHATBOT_ST_CACHE: dict[str, object] = {}
_CHATBOT_RAG_INDEX_CACHE: dict[str, tuple[float, 'RagIndex']] = {}
_RAG_CACHE_TTL_SECONDS = 180.0


def clear_chatbot_rag_cache() -> None:
    """Clear in-process RAG vector/TF-IDF index cache (keeps transformer weights loaded)."""
    _CHATBOT_RAG_INDEX_CACHE.clear()


def _normalize_vi(text: Optional[str]) -> str:
    if not text:
        return ''
    s = unicodedata.normalize('NFD', str(text))
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn')
    return s.replace('đ', 'd').replace('Đ', 'd').lower().strip()


def _get_chatbot_embedder(model_name: str):
    if model_name in _CHATBOT_ST_CACHE:
        return _CHATBOT_ST_CACHE[model_name]
    try:
        from sentence_transformers import SentenceTransformer

        try:
            model = SentenceTransformer(model_name, local_files_only=True)
        except Exception:
            model = SentenceTransformer(model_name)
        _CHATBOT_ST_CACHE[model_name] = model
        return model
    except Exception:
        _CHATBOT_ST_CACHE[model_name] = None
        return None


@dataclass
class RetrievedDoc:
    doc_id: str
    source_type: str  # KNOWLEDGE | STORY | VILLAGE | WORKSHOP | PRODUCT
    title: str
    content: str
    url: str = ''
    score: float = 0.0
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_citation(self) -> dict[str, Any]:
        return {
            'title': self.title,
            'type': self.source_type,
            'url': self.url,
            'score': round(self.score, 4),
        }


@dataclass
class RagIndex:
    docs: list[RetrievedDoc]
    tfidf_vectorizer: Optional[TfidfVectorizer]
    tfidf_matrix: Any
    embedding_matrix: Optional[np.ndarray]
    embedding_model_name: str
    semantic_active: bool


def _collect_live_approved_documents() -> list[RetrievedDoc]:
    """
    Gather all APPROVED/ACTIVE public LocalCraft documents for RAG grounding.
    Strictly excludes PENDING, REJECTED, ARCHIVED, or inactive records.
    """
    docs: list[RetrievedDoc] = []
    now = timezone.now()

    # 1. Approved KnowledgeChunks (manual or synced cultural knowledge)
    chunks = (
        KnowledgeChunk.objects.filter(
            knowledge_source__status=KnowledgeSource.KnowledgeStatus.APPROVED,
        )
        .filter(
            Q(knowledge_source__related_story__isnull=True)
            | Q(knowledge_source__related_story__status=CraftStory.StoryStatus.APPROVED)
        )
        .select_related('knowledge_source', 'knowledge_source__related_village', 'knowledge_source__related_story')
        .order_by('knowledge_source_id', 'chunk_index')[:300]
    )
    for ch in chunks:
        src = ch.knowledge_source
        url = src.source_url or ''
        if url.startswith('/stories/'):
            url = f'/villages/{src.related_village.slug}' if (src.related_village_id and src.related_village) else '/explore'
        if not url and src.related_village_id and src.related_village:
            url = f'/villages/{src.related_village.slug}'
        elif not url and src.related_story_id and src.related_story and src.related_story.village_id:
            url = f'/villages/{src.related_story.village.slug}'
        docs.append(
            RetrievedDoc(
                doc_id=f'chunk:{ch.knowledge_chunk_id}',
                source_type='KNOWLEDGE',
                title=src.source_title,
                content=ch.chunk_content.strip(),
                url=url,
                metadata={'source_type': src.source_type},
            )
        )

    # 2. Approved CraftStories
    stories = (
        CraftStory.objects.filter(status=CraftStory.StoryStatus.APPROVED)
        .select_related('village', 'artisan')
        .order_by('-story_id')[:120]
    )
    for st in stories:
        vname = st.village.village_name if st.village_id else ''
        aname = st.artisan.display_name if st.artisan_id else ''
        excerpt = (st.summary or '').strip()
        body = (st.content or '')[:500].strip()
        content = (
            f'Câu chuyện di sản: {st.title}. Làng nghề: {vname}. Nghệ nhân: {aname}. '
            f'{excerpt} {body}'
        ).strip()
        story_url = f'/villages/{st.village.slug}' if (st.village_id and st.village) else '/explore'
        docs.append(
            RetrievedDoc(
                doc_id=f'story:{st.story_id}',
                source_type='STORY',
                title=f'{st.title} ({vname})' if vname else st.title,
                content=content,
                url=story_url,
                metadata={'village': vname},
            )
        )

    # 3. Active CraftVillages
    villages = (
        CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE)
        .select_related('detail')
        .order_by('village_id')[:120]
    )
    for v in villages:
        detail = getattr(v, 'detail', None)
        spec = (detail.craft_specialty if detail else '') or ''
        tagline = (detail.tagline if detail else '') or ''
        location = f'{v.district}, {v.province}' if v.district else (v.province or '')
        content = (
            f'Làng nghề truyền thống: {v.village_name}. Địa chỉ: {location}. '
            f'Nghề thủ công đặc trưng: {spec}. {tagline}. {(v.description or "")[:450]}'
        ).strip()
        docs.append(
            RetrievedDoc(
                doc_id=f'village:{v.village_id}',
                source_type='VILLAGE',
                title=f'{v.village_name} ({v.province})',
                content=content,
                url=f'/villages/{v.slug}',
                metadata={'province': v.province or '', 'specialty': spec},
            )
        )

    # 4. Approved Workshops (with next open session info)
    open_sessions_qs = WorkshopSession.objects.filter(
        status=WorkshopSession.SessionStatus.OPEN,
        start_at__gt=now,
        booked_participants__lt=F('capacity'),
    ).order_by('start_at')

    workshops = (
        Workshop.objects.filter(
            status=Workshop.WorkshopStatus.APPROVED,
            village__status=CraftVillage.VillageStatus.ACTIVE,
        )
        .select_related('village', 'artisan', 'category')
        .prefetch_related(Prefetch('sessions', queryset=open_sessions_qs, to_attr='open_sessions'))
        .order_by('workshop_id')[:150]
    )
    for w in workshops:
        vname = w.village.village_name if w.village_id else ''
        prov = w.village.province if w.village_id else ''
        cat = w.category.category_name if w.category_id else ''
        price = int(w.price_per_person or 0)
        open_sess = getattr(w, 'open_sessions', []) or []
        if open_sess:
            nxt = open_sess[0]
            seats = max(0, int(nxt.capacity) - int(nxt.booked_participants))
            sess_info = f'Lịch gần nhất: {nxt.start_at.strftime("%d/%m/%Y %H:%M")} (còn {seats} chỗ).'
        else:
            sess_info = 'Hiện chưa có lịch mở mới.'
        content = (
            f'Workshop trải nghiệm: {w.workshop_name}. Danh mục: {cat}. '
            f'Tại: {vname}, {prov} ({w.location_address or ""}). '
            f'Giá vé: {price:,}đ/khách. Thời lượng: {w.duration_minutes} phút. '
            f'{sess_info} {(w.description or "")[:360]}'
        ).strip()
        docs.append(
            RetrievedDoc(
                doc_id=f'workshop:{w.workshop_id}',
                source_type='WORKSHOP',
                title=w.workshop_name,
                content=content,
                url=f'/workshops/{w.slug}',
                metadata={'price': price, 'village': vname, 'province': prov},
            )
        )

    # 5. Approved Products
    sellable_variants_qs = (
        ProductVariant.objects.filter(
            is_active=True,
            inventory__quantity__gt=F('inventory__reserved_quantity'),
        )
        .select_related('inventory')
        .order_by('price')
    )
    products = (
        Product.objects.filter(
            status=Product.ProductStatus.APPROVED,
            village__status=CraftVillage.VillageStatus.ACTIVE,
        )
        .select_related('village', 'artisan', 'category')
        .prefetch_related(Prefetch('variants', queryset=sellable_variants_qs, to_attr='sellable_variants'))
        .order_by('product_id')[:200]
    )
    for p in products:
        vname = p.village.village_name if p.village_id else ''
        prov = p.village.province if p.village_id else ''
        cat = p.category.category_name if p.category_id else ''
        aname = p.artisan.display_name if p.artisan_id else ''
        price = int(p.base_price or 0)
        in_stock = bool(getattr(p, 'sellable_variants', []))
        stock_txt = 'Còn hàng' if in_stock else 'Tạm hết hàng'
        content = (
            f'Sản phẩm thủ công: {p.product_name}. Danh mục: {cat}. '
            f'Làng nghề: {vname}, {prov}. Nghệ nhân: {aname}. '
            f'Giá: {price:,}đ. Trạng thái: {stock_txt}. {(p.description or "")[:360]}'
        ).strip()
        docs.append(
            RetrievedDoc(
                doc_id=f'product:{p.product_id}',
                source_type='PRODUCT',
                title=p.product_name,
                content=content,
                url=f'/products/{p.slug}',
                metadata={'price': price, 'village': vname, 'province': prov, 'in_stock': in_stock},
            )
        )

    return docs


def _build_or_get_rag_index(use_cache: bool = True) -> RagIndex:
    model_name = getattr(settings, 'CHATBOT_EMBEDDING_MODEL', DEFAULT_CHATBOT_EMBEDDING_MODEL)
    docs = _collect_live_approved_documents()
    if not docs:
        return RagIndex(
            docs=[],
            tfidf_vectorizer=None,
            tfidf_matrix=None,
            embedding_matrix=None,
            embedding_model_name=model_name,
            semantic_active=False,
        )

    fingerprint = hashlib.sha256(
        '|'.join(f'{d.doc_id}:{len(d.content)}:{d.content[:60]}' for d in docs).encode('utf-8')
    ).hexdigest()[:24]
    cache_key = f'{model_name}:{fingerprint}'
    now_ts = time.monotonic()

    if use_cache:
        cached = _CHATBOT_RAG_INDEX_CACHE.get(cache_key)
        if cached and (now_ts - cached[0]) < _RAG_CACHE_TTL_SECONDS:
            return cached[1]

    # 1. Lexical TF-IDF index (accent-normalized Vietnamese)
    norm_corpus = [_normalize_vi(f'{d.title} {d.content}') or 'localcraft' for d in docs]
    vectorizer: Optional[TfidfVectorizer] = TfidfVectorizer(
        ngram_range=(1, 2),
        min_df=1,
        max_features=5000,
        sublinear_tf=True,
    )
    try:
        tfidf_matrix = vectorizer.fit_transform(norm_corpus)
    except ValueError:
        vectorizer = None
        tfidf_matrix = None

    # 2. Dense Multilingual Semantic Embedding index (natural Vietnamese with diacritics)
    embedder = _get_chatbot_embedder(model_name)
    embedding_matrix: Optional[np.ndarray] = None
    semantic_active = False
    if embedder is not None:
        raw_corpus = [f'{d.title}. {d.content}' for d in docs]
        try:
            mat = embedder.encode(
                raw_corpus,
                normalize_embeddings=True,
                show_progress_bar=False,
                convert_to_numpy=True,
            )
            mat = np.asarray(mat, dtype=np.float32)
            if mat.ndim == 2 and mat.shape[0] == len(docs):
                embedding_matrix = mat
                semantic_active = True
        except Exception:
            embedding_matrix = None
            semantic_active = False

    idx = RagIndex(
        docs=docs,
        tfidf_vectorizer=vectorizer,
        tfidf_matrix=tfidf_matrix,
        embedding_matrix=embedding_matrix,
        embedding_model_name=model_name,
        semantic_active=semantic_active,
    )
    if use_cache:
        _CHATBOT_RAG_INDEX_CACHE[cache_key] = (now_ts, idx)
    return idx


_PROVINCE_GROUPS: dict[str, tuple[list[str], list[str]]] = {
    # keyword_in_query -> (exact_province_tokens, nearby_province_tokens)
    'ha noi': (['ha noi'], ['bac ninh', 'hai duong', 'hung yen', 'vinh phuc', 'ninh binh', 'nam dinh']),
    'mien bac': (['ha noi', 'bac ninh', 'hai duong', 'hung yen', 'ninh binh', 'nam dinh', 'hai phong'], []),
    'hue': (['hue', 'thua thien'], ['da nang', 'quang nam']),
    'da nang': (['da nang'], ['quang nam', 'hoi an', 'hue', 'thua thien']),
    'hoi an': (['quang nam', 'hoi an'], ['da nang', 'hue', 'thua thien']),
    'quang nam': (['quang nam', 'hoi an'], ['da nang']),
    'mien trung': (['hue', 'thua thien', 'da nang', 'quang nam', 'hoi an'], []),
    'binh duong': (['binh duong'], ['ho chi minh', 'dong nai']),
    'ho chi minh': (['ho chi minh', 'sai gon'], ['binh duong', 'dong nai', 'dong thap', 'an giang']),
    'sai gon': (['ho chi minh', 'sai gon'], ['binh duong', 'dong nai', 'dong thap', 'an giang']),
    'dong thap': (['dong thap'], ['an giang', 'can tho']),
    'an giang': (['an giang'], ['dong thap', 'can tho']),
    'mien nam': (['ho chi minh', 'binh duong', 'dong thap', 'an giang', 'can tho'], []),
}


def _detect_geo_filters(norm_query: str) -> tuple[set[str], set[str], bool]:
    """Return (exact_provinces, nearby_provinces, wants_nearby) detected from normalized query."""
    exact: set[str] = set()
    nearby: set[str] = set()
    wants_nearby = any(k in norm_query for k in ('gan ', 'quanh ', 'lan can', 'vung '))
    for key, (ex_list, nb_list) in _PROVINCE_GROUPS.items():
        if key in norm_query:
            exact.update(ex_list)
            if wants_nearby or key.startswith('mien '):
                nearby.update(nb_list)
    return exact, nearby, wants_nearby


def _detect_query_intents(norm_query: str) -> set[str]:
    """Detect explicit entity intent(s) from normalized Vietnamese query so links match what user asked."""
    intents: set[str] = set()
    if any(k in norm_query for k in ('workshop', 'trai nghiem', 'hoc lam', 'lop hoc', 'dat cho', 'dat lich', 'gia ve', 'cuoi tuan', 'thuc hanh')):
        intents.add('WORKSHOP')
    if any(k in norm_query for k in ('san pham', 'mua ', 'dat mua', 'qua tang', 'gia ban', 'binh ', 'khan ', 'tuong ', 'tranh ', 'khay ', 'hop ', 'ao dai', 'lu xong')):
        intents.add('PRODUCT')
    if any(k in norm_query for k in ('lang nghe', 'tham quan', 'o dau', 'dia chi', 'lich su', 'di san', 'gan ha noi', 'gan hue', 'gan hoi an', 'gan da nang')):
        intents.add('VILLAGE')
    return intents


def retrieve_rag_context(
    query: str,
    *,
    top_k: int = 6,
    min_score: float = 0.16,
    use_cache: bool = True,
) -> tuple[list[RetrievedDoc], dict[str, Any]]:
    """
    Hybrid Semantic (70%) + Lexical TF-IDF (30%) + Intent-Aware Boosting retrieval over approved LocalCraft corpus.
    Deduplicates by (source_type, title) and filters low-relevance tail items so every link matches the query.
    """
    cleaned = (query or '').strip()
    if not cleaned:
        return [], {'semantic_active': False, 'corpus_size': 0}

    rag_idx = _build_or_get_rag_index(use_cache=use_cache)
    n_docs = len(rag_idx.docs)
    if n_docs == 0:
        return [], {'semantic_active': False, 'corpus_size': 0}

    sem_scores = np.zeros(n_docs, dtype=np.float64)
    lex_scores = np.zeros(n_docs, dtype=np.float64)
    q_norm = _normalize_vi(cleaned)

    if rag_idx.semantic_active and rag_idx.embedding_matrix is not None:
        embedder = _get_chatbot_embedder(rag_idx.embedding_model_name)
        if embedder is not None:
            try:
                q_emb = embedder.encode(
                    [cleaned],
                    normalize_embeddings=True,
                    show_progress_bar=False,
                    convert_to_numpy=True,
                )
                sem_scores = np.maximum(rag_idx.embedding_matrix @ np.asarray(q_emb[0], dtype=np.float32), 0.0)
            except Exception:
                pass

    if rag_idx.tfidf_vectorizer is not None and rag_idx.tfidf_matrix is not None:
        if q_norm:
            q_tfidf = rag_idx.tfidf_vectorizer.transform([q_norm])
            if q_tfidf.nnz > 0:
                lex_scores = cosine_similarity(q_tfidf, rag_idx.tfidf_matrix).ravel()

    if rag_idx.semantic_active and np.any(sem_scores > 0):
        combined = 0.70 * sem_scores + 0.30 * lex_scores
    else:
        combined = lex_scores

    # Intent-aware + Geo-aware reranking so workshop/product/village & regional queries return ALL matching items
    intents = _detect_query_intents(q_norm)
    exact_provs, nearby_provs, wants_nearby = _detect_geo_filters(q_norm)

    if intents or exact_provs:
        adjusted = combined.copy()
        for idx_i, d in enumerate(rag_idx.docs):
            if combined[idx_i] <= 0.03:
                continue
            if intents:
                if d.source_type in intents:
                    adjusted[idx_i] += 0.18
                elif 'VILLAGE' in intents and d.source_type in ('KNOWLEDGE', 'STORY'):
                    adjusted[idx_i] += 0.04
                else:
                    adjusted[idx_i] = max(0.0, adjusted[idx_i] - 0.10)

            if exact_provs:
                doc_loc = _normalize_vi(
                    f"{d.metadata.get('province', '')} {d.title} {d.content[:180]}"
                )
                if any(p in doc_loc for p in exact_provs):
                    adjusted[idx_i] += 0.34
                elif nearby_provs and any(p in doc_loc for p in nearby_provs):
                    adjusted[idx_i] += 0.22
                else:
                    adjusted[idx_i] = max(0.0, adjusted[idx_i] - 0.18)
        combined = adjusted

    effective_top_k = max(top_k, 8) if exact_provs else top_k
    ranked_indices = np.argsort(-combined)
    top_score = float(combined[ranked_indices[0]]) if len(ranked_indices) > 0 else 0.0
    dynamic_cutoff = max(min_score, top_score * (0.55 if exact_provs else 0.65))

    results: list[RetrievedDoc] = []
    seen_titles: set[str] = set()
    seen_urls: set[str] = set()

    for i in ranked_indices:
        score = float(combined[i])
        if score < dynamic_cutoff:
            break
        doc = rag_idx.docs[int(i)]
        title_key = _normalize_vi(doc.title)
        if title_key in seen_titles:
            continue
        if doc.url and doc.url in seen_urls:
            continue
        seen_titles.add(title_key)
        if doc.url:
            seen_urls.add(doc.url)
        results.append(
            RetrievedDoc(
                doc_id=doc.doc_id,
                source_type=doc.source_type,
                title=doc.title,
                content=doc.content,
                url=doc.url,
                score=score,
                metadata=doc.metadata,
            )
        )
        if len(results) >= effective_top_k:
            break

    meta = {
        'semantic_active': rag_idx.semantic_active,
        'embedding_model': rag_idx.embedding_model_name if rag_idx.semantic_active else '',
        'corpus_size': n_docs,
        'retrieved_count': len(results),
    }
    return results, meta


def _chunk_text(text: str, chunk_size: int = 450, overlap: int = 60) -> list[str]:
    clean = ' '.join((text or '').split()).strip()
    if not clean:
        return []
    if len(clean) <= chunk_size:
        return [clean]
    chunks: list[str] = []
    start = 0
    while start < len(clean):
        end = min(len(clean), start + chunk_size)
        chunks.append(clean[start:end].strip())
        if end >= len(clean):
            break
        start = max(0, end - overlap)
    return chunks


def sync_knowledge_base() -> dict[str, int]:
    """
    Idempotently sync APPROVED CraftVillages and CraftStories into KnowledgeSource + KnowledgeChunk
    tables with SHA-256 content hashes for persistent RAG storage & admin visibility.
    """
    sources_synced = 0
    chunks_created = 0
    now = timezone.now()

    # Sync Active CraftVillages
    for v in CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE).select_related('detail'):
        detail = getattr(v, 'detail', None)
        spec = (detail.craft_specialty if detail else '') or ''
        tagline = (detail.tagline if detail else '') or ''
        full_text = (
            f'Làng nghề {v.village_name} tại {v.district or ""}, {v.province or ""}. '
            f'Nghề truyền thống: {spec}. {tagline}. {v.description or ""}'
        ).strip()
        src, _ = KnowledgeSource.objects.update_or_create(
            source_type='VILLAGE_PROFILE',
            related_village=v,
            defaults={
                'source_title': f'Hồ sơ làng nghề: {v.village_name}',
                'source_url': f'/villages/{v.slug}',
                'source_content': full_text,
                'status': KnowledgeSource.KnowledgeStatus.APPROVED,
                'approved_at': now,
            },
        )
        sources_synced += 1
        chunks_created += _upsert_source_chunks(src, full_text)

    # Sync Approved CraftStories
    for st in CraftStory.objects.filter(status=CraftStory.StoryStatus.APPROVED).select_related('village'):
        vname = st.village.village_name if st.village_id else ''
        full_text = f'{st.title} ({vname}). {st.summary or ""} {st.content or ""}'.strip()
        src, _ = KnowledgeSource.objects.update_or_create(
            source_type='CRAFT_STORY',
            related_story=st,
            defaults={
                'source_title': f'Câu chuyện di sản: {st.title}',
                'source_url': f'/stories/{st.slug}',
                'source_content': full_text,
                'related_village': st.village,
                'status': KnowledgeSource.KnowledgeStatus.APPROVED,
                'approved_at': now,
            },
        )
        sources_synced += 1
        chunks_created += _upsert_source_chunks(src, full_text)

    clear_chatbot_rag_cache()
    return {'sources_synced': sources_synced, 'chunks_upserted': chunks_created}


def _upsert_source_chunks(source: KnowledgeSource, full_text: str) -> int:
    pieces = _chunk_text(full_text)
    count = 0
    for idx, piece in enumerate(pieces):
        digest = hashlib.sha256(piece.encode('utf-8')).hexdigest()
        KnowledgeChunk.objects.update_or_create(
            knowledge_source=source,
            chunk_index=idx,
            defaults={
                'chunk_content': piece,
                'content_hash': digest,
                'token_count': len(piece.split()),
                'embedding_ref': f'st-minilm-384:{digest[:12]}',
            },
        )
        count += 1
    KnowledgeChunk.objects.filter(knowledge_source=source, chunk_index__gte=len(pieces)).delete()
    return count
