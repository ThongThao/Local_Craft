"""
Real Machine Learning Models for LocalCraft Hybrid Recommendation System (`hybrid-ml-v2`).

Models implemented with scikit-learn + NumPy + SciPy:
1. Content-Based ML: TfidfVectorizer (unigram + bigram, sublinear TF) + Cosine Similarity
   - Fit on the FULL eligible catalog so IDF is unbiased and historical items are never dropped.
   - Computes semantic similarity between User Initial Preference Vector and catalog items.
   - Computes semantic similarity between Time-Decayed Weighted User Behavior Centroid Vector and catalog items.
2. Collaborative Filtering ML: TruncatedSVD (Regularized Latent Matrix Factorization) + Top-N Normalized Item-Based Cosine CF
   - Learns low-rank user & item latent representations (rank k <= min(8, min(|U|, |I|) // 2))
     from the sparse User x Item implicit feedback matrix (including CartItem, deterministic ordering, 180-day window).
   - Supports `cutoff_at` and `exclude_pairs` for zero-leakage temporal/hold-out evaluation.
   - Avoids per-user max inflation so weak collaborative signals stay proportional to true affinity.
"""

from __future__ import annotations

import hashlib
import math
import time
from collections import defaultdict
from datetime import timedelta
from typing import Optional

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from django.conf import settings
from django.utils import timezone

# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.orders.models import CartItem, Order, OrderItem
# pyrefly: ignore [missing-import]
from apps.reviews.models import Review
from .models import Favorite, UserInteraction

ItemKey = tuple[str, int]

DEFAULT_EMBEDDING_MODEL = 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'

# Lightweight in-process caches (bypassed in tests/offline eval where needed)
_CF_CACHE: dict[str, tuple[float, 'TruncatedSvdCfModel']] = {}
_CF_CACHE_TTL_SECONDS = 120.0
_ST_MODEL_CACHE: dict[str, object] = {}
_SEMANTIC_INDEX_CACHE: dict[str, tuple[float, list[ItemKey], dict[ItemKey, int], np.ndarray]] = {}
_SEMANTIC_INDEX_TTL_SECONDS = 300.0
_QUERY_EMB_CACHE: dict[tuple[str, str], np.ndarray] = {}


def clear_ml_model_caches() -> None:
    """Clear in-process ML index/CF caches (keeps loaded transformer weights in memory)."""
    _CF_CACHE.clear()
    _SEMANTIC_INDEX_CACHE.clear()


def _get_sentence_transformer(model_name: str):
    """Singleton loader for SentenceTransformer; tries local cache first for zero network latency."""
    if model_name in _ST_MODEL_CACHE:
        return _ST_MODEL_CACHE[model_name]
    try:
        from sentence_transformers import SentenceTransformer

        try:
            model = SentenceTransformer(model_name, local_files_only=True)
        except Exception:
            model = SentenceTransformer(model_name)
        _ST_MODEL_CACHE[model_name] = model
        return model
    except Exception:
        _ST_MODEL_CACHE[model_name] = None
        return None


class SemanticEmbeddingModel:
    """
    Dense Multilingual Semantic Embedding model using SentenceTransformer
    (`paraphrase-multilingual-MiniLM-L12-v2`, 384-dim, Vietnamese-capable).

    Complements lexical TF-IDF by capturing Vietnamese semantic meaning across
    product titles, descriptions, craft village specialties, and workshop stories.
    Gracefully disables itself (`is_available = False`) if transformer weights are unavailable.
    """

    def __init__(
        self,
        item_docs: dict[ItemKey, str],
        model_name: Optional[str] = None,
        *,
        use_cache: bool = True,
    ):
        self.model_name: str = model_name or getattr(
            settings, 'RECOMMENDATION_EMBEDDING_MODEL', DEFAULT_EMBEDDING_MODEL
        )
        self.item_keys: list[ItemKey] = []
        self.key_to_idx: dict[ItemKey, int] = {}
        self.embedding_matrix: Optional[np.ndarray] = None
        self.embedding_dim: int = 0
        self.is_available: bool = False

        if not item_docs:
            return

        model = _get_sentence_transformer(self.model_name)
        if model is None:
            return

        sorted_items = sorted(item_docs.items(), key=lambda kv: kv[0])
        fingerprint = hashlib.sha256(
            '|'.join(f'{k[0]}:{k[1]}:{doc}' for k, doc in sorted_items).encode('utf-8')
        ).hexdigest()[:24]
        cache_key = f'{self.model_name}:{fingerprint}'
        now_ts = time.monotonic()

        if use_cache:
            cached = _SEMANTIC_INDEX_CACHE.get(cache_key)
            if cached and (now_ts - cached[0]) < _SEMANTIC_INDEX_TTL_SECONDS:
                _, self.item_keys, self.key_to_idx, self.embedding_matrix = cached
                self.embedding_dim = int(self.embedding_matrix.shape[1]) if self.embedding_matrix.ndim == 2 else 0
                self.is_available = self.embedding_dim > 0
                return

        keys = [k for k, _ in sorted_items]
        corpus = [doc or 'LocalCraft thủ công mỹ nghệ Việt Nam' for _, doc in sorted_items]
        try:
            mat = model.encode(
                corpus,
                normalize_embeddings=True,
                show_progress_bar=False,
                convert_to_numpy=True,
            )
            mat = np.asarray(mat, dtype=np.float32)
            if mat.ndim != 2 or mat.shape[0] != len(keys):
                return
            key_to_idx = {k: idx for idx, k in enumerate(keys)}
            self.item_keys = keys
            self.key_to_idx = key_to_idx
            self.embedding_matrix = mat
            self.embedding_dim = int(mat.shape[1])
            self.is_available = True
            if use_cache:
                _SEMANTIC_INDEX_CACHE[cache_key] = (now_ts, keys, key_to_idx, mat)
        except Exception:
            self.is_available = False

    def _encode_query(self, text: str) -> Optional[np.ndarray]:
        cleaned = (text or '').strip()
        if not cleaned or not self.is_available:
            return None
        q_key = (self.model_name, cleaned)
        cached = _QUERY_EMB_CACHE.get(q_key)
        if cached is not None:
            return cached
        model = _get_sentence_transformer(self.model_name)
        if model is None:
            return None
        try:
            vec = model.encode(
                [cleaned],
                normalize_embeddings=True,
                show_progress_bar=False,
                convert_to_numpy=True,
            )
            arr = np.asarray(vec[0], dtype=np.float32)
            if len(_QUERY_EMB_CACHE) >= 256:
                _QUERY_EMB_CACHE.clear()
            _QUERY_EMB_CACHE[q_key] = arr
            return arr
        except Exception:
            return None

    def score_query_text(self, query_text: str) -> dict[ItemKey, float]:
        """Compute calibrated Cosine Similarity in [0, 1] between a Vietnamese query and catalog embeddings."""
        if not self.is_available or self.embedding_matrix is None:
            return {}
        q_vec = self._encode_query(query_text)
        if q_vec is None:
            return {}
        sims = np.maximum(self.embedding_matrix @ q_vec, 0.0)
        max_sim = float(np.max(sims)) if sims.size > 0 else 0.0
        if max_sim <= 0.0:
            return {}
        # Floor denominator at 0.65 so weak unrelated semantic hits stay low
        denom = max(max_sim, 0.65)
        return {
            self.item_keys[i]: float(min(1.0, sims[i] / denom))
            for i in range(len(self.item_keys))
            if sims[i] > 0.05
        }

    def score_behavior_centroid(
        self,
        item_weights: dict[ItemKey, float],
        search_text: str = '',
    ) -> dict[ItemKey, float]:
        """
        Compute a weighted User Semantic Behavior Centroid in dense 384-dim space from
        historical interacted catalog items + search queries, then score all catalog items.
        """
        if not self.is_available or self.embedding_matrix is None:
            return {}

        centroid = np.zeros(self.embedding_dim, dtype=np.float32)
        total_w = 0.0

        for key, weight in item_weights.items():
            idx = self.key_to_idx.get(key)
            if idx is not None and weight > 0:
                centroid += self.embedding_matrix[idx] * float(weight)
                total_w += float(weight)

        if search_text.strip():
            s_vec = self._encode_query(search_text)
            if s_vec is not None:
                centroid += s_vec * 2.0
                total_w += 2.0

        norm = float(np.linalg.norm(centroid))
        if total_w <= 0.0 or norm <= 1e-8:
            return {}

        centroid = centroid / norm
        sims = np.maximum(self.embedding_matrix @ centroid, 0.0)
        max_sim = float(np.max(sims)) if sims.size > 0 else 0.0
        if max_sim <= 0.0:
            return {}
        denom = max(max_sim, 0.65)
        return {
            self.item_keys[i]: float(min(1.0, sims[i] / denom))
            for i in range(len(self.item_keys))
            if sims[i] > 0.05
        }


class TfidfContentModel:
    """
    Content-Based Machine Learning model using scikit-learn TfidfVectorizer + Cosine Similarity.
    Fit on the full eligible catalog so IDF weights remain stable across users and filtered queries.
    """

    def __init__(self, item_docs: dict[ItemKey, str]):
        self.item_keys: list[ItemKey] = list(item_docs.keys())
        self.key_to_idx: dict[ItemKey, int] = {k: idx for idx, k in enumerate(self.item_keys)}
        self.vectorizer: Optional[TfidfVectorizer] = None
        self.tfidf_matrix = None

        if not self.item_keys:
            return

        corpus = [item_docs[k] or 'localcraft' for k in self.item_keys]
        self.vectorizer = TfidfVectorizer(
            ngram_range=(1, 2),
            min_df=1,
            max_features=3000,
            sublinear_tf=True,
        )
        try:
            self.tfidf_matrix = self.vectorizer.fit_transform(corpus)
        except ValueError:
            self.vectorizer = None
            self.tfidf_matrix = None

    def score_query_text(self, query_text: str) -> dict[ItemKey, float]:
        """Compute calibrated Cosine Similarity in [0, 1] between a preference text vector and catalog items."""
        if self.vectorizer is None or self.tfidf_matrix is None or not query_text.strip():
            return {}
        q_vec = self.vectorizer.transform([query_text])
        if q_vec.nnz == 0:
            return {}
        sims = cosine_similarity(q_vec, self.tfidf_matrix).ravel()
        max_sim = float(np.max(sims)) if sims.size > 0 else 0.0
        if max_sim <= 0.0:
            return {}
        # Floor denominator at 0.50 so weak cosine matches are never inflated to 1.0
        denom = max(max_sim, 0.50)
        return {
            self.item_keys[i]: float(min(1.0, sims[i] / denom))
            for i in range(len(self.item_keys))
            if sims[i] > 0.0
        }

    def score_behavior_centroid(
        self,
        item_weights: dict[ItemKey, float],
        search_text: str = '',
    ) -> dict[ItemKey, float]:
        """
        Build a weighted User Behavior Vector in full-catalog TF-IDF space from interacted items + search queries,
        then compute calibrated Cosine Similarity against all catalog items.
        """
        if self.vectorizer is None or self.tfidf_matrix is None:
            return {}

        n_features = self.tfidf_matrix.shape[1]
        centroid = np.zeros((1, n_features), dtype=np.float64)
        total_w = 0.0

        for key, weight in item_weights.items():
            idx = self.key_to_idx.get(key)
            if idx is not None and weight > 0:
                centroid += self.tfidf_matrix[idx].toarray() * float(weight)
                total_w += float(weight)

        if search_text.strip():
            s_vec = self.vectorizer.transform([search_text])
            if s_vec.nnz > 0:
                centroid += s_vec.toarray() * 2.0
                total_w += 2.0

        if total_w <= 0.0 or not np.any(centroid):
            return {}

        centroid /= total_w
        sims = cosine_similarity(centroid, self.tfidf_matrix).ravel()
        max_sim = float(np.max(sims)) if sims.size > 0 else 0.0
        if max_sim <= 0.0:
            return {}
        denom = max(max_sim, 0.50)
        return {
            self.item_keys[i]: float(min(1.0, sims[i] / denom))
            for i in range(len(self.item_keys))
            if sims[i] > 0.0
        }


class TruncatedSvdCfModel:
    """
    Collaborative Filtering Machine Learning model using scikit-learn TruncatedSVD
    (Regularized Latent Matrix Factorization) + Top-N Normalized Item-Based Cosine CF
    on the sparse User x Item implicit feedback matrix.
    """

    def __init__(
        self,
        behavior_weights: dict[str, float],
        half_life_days: float = 30.0,
        *,
        cutoff_at=None,
        exclude_pairs: Optional[set[tuple[int, ItemKey]]] = None,
        top_n_neighbors: int = 10,
    ):
        self.user_to_idx: dict[int, int] = {}
        self.item_keys: list[ItemKey] = []
        self.item_to_idx: dict[ItemKey, int] = {}
        self.svd_user_factors: Optional[np.ndarray] = None
        self.svd_components: Optional[np.ndarray] = None
        self.interaction_matrix: Optional[csr_matrix] = None
        self.item_sim_matrix: Optional[np.ndarray] = None
        self.item_sim_norm_denom: Optional[np.ndarray] = None
        self.n_components: int = 0
        self.top_n_neighbors: int = max(1, int(top_n_neighbors))
        self._fit(behavior_weights, half_life_days, cutoff_at=cutoff_at, exclude_pairs=exclude_pairs)

    @classmethod
    def get_or_fit(
        cls,
        behavior_weights: dict[str, float],
        half_life_days: float = 30.0,
        *,
        cutoff_at=None,
        exclude_pairs: Optional[set[tuple[int, ItemKey]]] = None,
        use_cache: bool = True,
    ) -> 'TruncatedSvdCfModel':
        """Return cached CF model in production, or fit fresh when evaluating with cutoff/exclusions."""
        if not use_cache or cutoff_at is not None or exclude_pairs:
            return cls(
                behavior_weights,
                half_life_days,
                cutoff_at=cutoff_at,
                exclude_pairs=exclude_pairs,
            )
        cache_key = f'cf:{half_life_days}'
        now_ts = time.monotonic()
        cached = _CF_CACHE.get(cache_key)
        if cached and (now_ts - cached[0]) < _CF_CACHE_TTL_SECONDS:
            return cached[1]
        model = cls(behavior_weights, half_life_days)
        _CF_CACHE[cache_key] = (now_ts, model)
        return model

    def _fit(
        self,
        behavior_weights: dict[str, float],
        half_life_days: float,
        *,
        cutoff_at=None,
        exclude_pairs: Optional[set[tuple[int, ItemKey]]] = None,
    ) -> None:
        ref_now = cutoff_at or timezone.now()
        since = ref_now - timedelta(days=180)
        excluded = exclude_pairs or set()
        triples: dict[tuple[int, ItemKey], float] = defaultdict(float)

        def decay(dt) -> float:
            if not dt:
                return 0.5
            days = max(0.0, (ref_now - dt).total_seconds() / 86400.0)
            return math.exp(-math.log(2.0) * days / half_life_days)

        def add_entry(uid: int, item_key: ItemKey, weight: float, cap: Optional[float] = None) -> None:
            pair = (int(uid), item_key)
            if pair in excluded or weight <= 0:
                return
            if cap is not None:
                triples[pair] = min(cap, triples[pair] + weight)
            else:
                triples[pair] += weight

        # 1. Explicit UserInteraction logs (capped per user-item, deterministic order)
        inter_qs = UserInteraction.objects.filter(
            user_id__isnull=False,
            created_at__gte=since,
            created_at__lte=ref_now,
            target_id__gt=0,
        ).order_by('-created_at')
        for uid, t_type, t_id, action, created_at in inter_qs.values_list(
            'user_id', 'target_type', 'target_id', 'action_type', 'created_at'
        )[:2000]:
            w = behavior_weights.get(action, 1.0) * decay(created_at)
            add_entry(uid, (t_type, int(t_id)), w, cap=15.0)

        # 2. Favorites (180-day window, deterministic order)
        fav_qs = Favorite.objects.filter(
            created_at__gte=since,
            created_at__lte=ref_now,
        ).order_by('-created_at')
        for uid, t_type, t_id, created_at in fav_qs.values_list(
            'user_id', 'target_type', 'target_id', 'created_at'
        )[:1500]:
            w = behavior_weights.get(UserInteraction.ActionType.FAVORITE, 3.0) * decay(created_at)
            add_entry(uid, (t_type, int(t_id)), w)

        # 3. Workshop Bookings (CONFIRMED / COMPLETED)
        bk_qs = WorkshopBooking.objects.filter(
            status__in=[WorkshopBooking.BookingStatus.CONFIRMED, WorkshopBooking.BookingStatus.CHECKED_IN],
            created_at__gte=since,
            created_at__lte=ref_now,
        ).order_by('-created_at')
        for uid, ws_id, created_at in bk_qs.values_list(
            'user_id', 'session__workshop_id', 'created_at'
        )[:1500]:
            if uid and ws_id:
                w = behavior_weights.get(UserInteraction.ActionType.BOOKING, 5.0) * decay(created_at)
                add_entry(uid, ('WORKSHOP', int(ws_id)), w)

        # 4. Product Orders (non-CANCELLED)
        oi_qs = (
            OrderItem.objects.exclude(order__status=Order.OrderStatus.CANCELLED)
            .filter(created_at__gte=since, created_at__lte=ref_now)
            .order_by('-created_at')
        )
        for uid, prod_id, created_at in oi_qs.values_list(
            'order__user_id', 'variant__product_id', 'created_at'
        )[:2000]:
            if uid and prod_id:
                w = behavior_weights.get(UserInteraction.ActionType.PURCHASE, 5.0) * decay(created_at)
                add_entry(uid, ('PRODUCT', int(prod_id)), w)

        # 5. Cart Items (strong purchase intent — aligned with build_user_profiles)
        ci_qs = CartItem.objects.filter(
            added_at__gte=since,
            added_at__lte=ref_now,
        ).order_by('-added_at')
        for uid, prod_id, added_at in ci_qs.values_list(
            'cart__user_id', 'variant__product_id', 'added_at'
        )[:1000]:
            if uid and prod_id:
                w = behavior_weights.get(UserInteraction.ActionType.ADD_TO_CART, 3.5) * decay(added_at)
                add_entry(uid, ('PRODUCT', int(prod_id)), w)

        # 6. Positive Reviews (rating >= 4)
        rv_qs = Review.objects.filter(
            status=Review.ReviewStatus.VISIBLE,
            rating__gte=4,
            created_at__gte=since,
            created_at__lte=ref_now,
        ).order_by('-created_at')
        for uid, prod_id, ws_id, created_at in rv_qs.values_list(
            'user_id', 'product_id', 'booking__session__workshop_id', 'created_at'
        )[:1000]:
            w = behavior_weights.get(UserInteraction.ActionType.REVIEW, 4.0) * decay(created_at)
            if uid and prod_id:
                add_entry(uid, ('PRODUCT', int(prod_id)), w)
            elif uid and ws_id:
                add_entry(uid, ('WORKSHOP', int(ws_id)), w)

        if not triples:
            return

        users = sorted({u for u, _ in triples.keys()})
        items = sorted({it for _, it in triples.keys()})
        if len(users) < 2 or len(items) < 2:
            return

        self.user_to_idx = {u: i for i, u in enumerate(users)}
        self.item_keys = items
        self.item_to_idx = {it: i for i, it in enumerate(items)}

        rows, cols, vals = [], [], []
        for (uid, item_key), val in triples.items():
            if val > 0:
                rows.append(self.user_to_idx[uid])
                cols.append(self.item_to_idx[item_key])
                # Log-scaled implicit confidence to dampen extreme outliers
                vals.append(math.log1p(val))

        mat = csr_matrix((vals, (rows, cols)), shape=(len(users), len(items)), dtype=np.float64)
        self.interaction_matrix = mat

        # 1. Fit Regularized TruncatedSVD (avoid near-identity rank = min(U, I) - 1)
        min_dim = min(len(users), len(items))
        k = max(1, min(8, min_dim // 2))
        self.n_components = k
        try:
            svd = TruncatedSVD(n_components=k, random_state=42)
            self.svd_user_factors = svd.fit_transform(mat)
            self.svd_components = svd.components_
        except Exception:
            self.svd_user_factors = None
            self.svd_components = None

        # 2. Precompute Top-N sparsified Item-Item Cosine Similarity matrix
        try:
            sim = cosine_similarity(mat.T)
            np.fill_diagonal(sim, 0.0)
            n_items = sim.shape[0]
            if n_items > self.top_n_neighbors:
                pruned = np.zeros_like(sim)
                for j in range(n_items):
                    col = sim[:, j]
                    top_idx = np.argpartition(col, -self.top_n_neighbors)[-self.top_n_neighbors:]
                    pruned[top_idx, j] = np.maximum(col[top_idx], 0.0)
                sim = pruned
            else:
                sim = np.maximum(sim, 0.0)
            self.item_sim_matrix = sim
            self.item_sim_norm_denom = np.sum(np.abs(sim), axis=0) + 1e-6
        except Exception:
            self.item_sim_matrix = None
            self.item_sim_norm_denom = None

    def predict_for_user(self, user_id: Optional[int]) -> dict[ItemKey, float]:
        """
        Return calibrated collaborative filtering scores in [0, 1] for items in the CF matrix,
        blending TruncatedSVD latent predictions (55%) + Top-N Normalized Item-Based Cosine CF (45%).
        Weak collaborative signals are NOT inflated to 1.0.
        """
        if not user_id or user_id not in self.user_to_idx or self.interaction_matrix is None:
            return {}

        u_idx = self.user_to_idx[user_id]
        n_items = len(self.item_keys)
        svd_preds = np.zeros(n_items, dtype=np.float64)
        item_cf_preds = np.zeros(n_items, dtype=np.float64)

        # Reference scale ~ log1p(5.0) ≈ 1.79 (one strong booking/purchase)
        confidence_scale = 1.75

        if self.svd_user_factors is not None and self.svd_components is not None:
            raw_svd = np.dot(self.svd_user_factors[u_idx], self.svd_components)
            raw_svd = np.maximum(raw_svd, 0.0)
            max_s = float(np.max(raw_svd)) if raw_svd.size > 0 else 0.0
            if max_s > 0:
                svd_preds = np.clip(raw_svd / max(max_s, confidence_scale), 0.0, 1.0)

        if self.item_sim_matrix is not None and self.item_sim_norm_denom is not None:
            user_vec = self.interaction_matrix[u_idx].toarray().ravel()
            # Normalized weighted average over Top-N neighbors
            raw_cf = np.dot(user_vec, self.item_sim_matrix) / self.item_sim_norm_denom
            raw_cf = np.maximum(raw_cf, 0.0)
            max_c = float(np.max(raw_cf)) if raw_cf.size > 0 else 0.0
            if max_c > 0:
                item_cf_preds = np.clip(raw_cf / max(max_c, confidence_scale), 0.0, 1.0)

        blended = 0.55 * svd_preds + 0.45 * item_cf_preds
        return {
            self.item_keys[i]: float(min(1.0, blended[i]))
            for i in range(n_items)
            if blended[i] > 0.0
        }
