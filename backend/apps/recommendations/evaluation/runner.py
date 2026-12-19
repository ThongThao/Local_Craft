"""
Experimental Evaluation Runner for LocalCraft AI Recommendation vs Popularity-Based Baseline.

Guarantees:
- 100% read-only against production MySQL tables (`log_impressions` is NEVER triggered).
- Reuses LocalCraft's exact `hybrid-ml-v3` scoring logic (`engine.py` & `ml_models.py`).
- Evaluates Handmade Products and Craft Workshops strictly separately.
- Enforces zero data leakage via Temporal Leave-Last-K-Out holdout split.
- Supports both `real` (production read-only DB) and `synthetic` (reproducible seed) modes,
  keeping their results strictly separated.
"""

from __future__ import annotations

import logging
import math
from collections import defaultdict
from datetime import datetime
from typing import Any, Optional

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.decomposition import TruncatedSVD
from sklearn.metrics.pairwise import cosine_similarity

from django.db.models import Avg, Count, F, Sum
from django.utils import timezone

from apps.accounts.models import User
from apps.bookings.models import WorkshopBooking
from apps.orders.models import Order, OrderItem
from apps.products.models import Product
from apps.recommendations.engine import (
    ALGORITHM_VERSION,
    BEHAVIOR_WEIGHTS,
    MAX_REPEAT_CAP,
    TIME_DECAY_HALF_LIFE_DAYS,
    BehaviorProfile,
    InitialProfile,
    _build_initial_semantic_query,
    _compute_hybrid_weights,
    _score_behavior_match,
    _score_initial_match,
    _time_decay,
    build_user_profiles,
    expand_craft_tokens,
    normalize_vi,
)
from apps.recommendations.ml_models import (
    ItemKey,
    SemanticEmbeddingModel,
    TfidfContentModel,
    TruncatedSvdCfModel,
)
from apps.recommendations.models import Favorite, UserInteraction, UserPreference
from apps.reviews.models import Review
from apps.villages.models import CraftVillage
from apps.workshops.models import Workshop, WorkshopSession

from .metrics import (
    ComparisonSummary,
    UserEvaluationResult,
    compute_comparison_summary,
    compute_precision_at_k,
)
from .popularity import (
    DEFAULT_POPULARITY_WEIGHTS,
    PopularityItem,
    PopularityWeights,
    rank_by_popularity,
)
from .synthetic_data import (
    EvalCatalogItem,
    EvalInteractionEvent,
    EvalUserProfile,
    build_synthetic_evaluation_dataset,
)

logger = logging.getLogger(__name__)


class _InMemorySvdCfModel:
    """
    In-memory counterpart of `TruncatedSvdCfModel` with identical mathematics
    (log1p scaling, Regularized TruncatedSVD k <= min(8, min(|U|,|I|)//2),
    Top-N sparsified Item-Item Cosine CF, 55/45 blend) for synthetic mode
    without writing any synthetic records to MySQL.
    """

    def __init__(
        self,
        triples: dict[tuple[int, ItemKey], float],
        *,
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
        self.top_n_neighbors = max(1, int(top_n_neighbors))
        self._fit_triples(triples)

    def _fit_triples(self, triples: dict[tuple[int, ItemKey], float]) -> None:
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
                vals.append(math.log1p(val))

        mat = csr_matrix((vals, (rows, cols)), shape=(len(users), len(items)), dtype=np.float64)
        self.interaction_matrix = mat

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

        try:
            sim = cosine_similarity(mat.T)
            np.fill_diagonal(sim, 0.0)
            n_items = sim.shape[0]
            if n_items > self.top_n_neighbors:
                pruned = np.zeros_like(sim)
                for j in range(n_items):
                    col = sim[:, j]
                    top_idx = np.argpartition(col, -self.top_n_neighbors)[-self.top_n_neighbors :]
                    pruned[top_idx, j] = np.maximum(col[top_idx], 0.0)
                sim = pruned
            else:
                sim = np.maximum(sim, 0.0)
            self.item_sim_matrix = sim
            self.item_sim_norm_denom = np.sum(np.abs(sim), axis=0) + 1e-6
        except Exception:
            self.item_sim_matrix = None
            self.item_sim_norm_denom = None

    def predict_for_user(self, user_id: int) -> dict[ItemKey, float]:
        if user_id not in self.user_to_idx or self.interaction_matrix is None:
            return {}
        u_idx = self.user_to_idx[user_id]
        n_items = len(self.item_keys)
        svd_preds = np.zeros(n_items, dtype=np.float64)
        item_cf_preds = np.zeros(n_items, dtype=np.float64)
        confidence_scale = 1.75

        if self.svd_user_factors is not None and self.svd_components is not None:
            raw_svd = np.maximum(np.dot(self.svd_user_factors[u_idx], self.svd_components), 0.0)
            max_s = float(np.max(raw_svd)) if raw_svd.size > 0 else 0.0
            if max_s > 0:
                svd_preds = np.clip(raw_svd / max(max_s, confidence_scale), 0.0, 1.0)

        if self.item_sim_matrix is not None and self.item_sim_norm_denom is not None:
            user_vec = self.interaction_matrix[u_idx].toarray().ravel()
            raw_cf = np.maximum(np.dot(user_vec, self.item_sim_matrix) / self.item_sim_norm_denom, 0.0)
            max_c = float(np.max(raw_cf)) if raw_cf.size > 0 else 0.0
            if max_c > 0:
                item_cf_preds = np.clip(raw_cf / max(max_c, confidence_scale), 0.0, 1.0)

        blended = 0.55 * svd_preds + 0.45 * item_cf_preds
        return {
            self.item_keys[i]: float(min(1.0, blended[i]))
            for i in range(n_items)
            if blended[i] > 0.0
        }


def _score_ai_hybrid_v3_for_candidates(
    *,
    item_type: str,
    candidate_items: list[EvalCatalogItem],
    initial: InitialProfile,
    behavior: BehaviorProfile,
    alpha: float,
    beta: float,
    tfidf_init_map: dict[ItemKey, float],
    tfidf_beh_map: dict[ItemKey, float],
    sem_init_map: dict[ItemKey, float],
    sem_beh_map: dict[ItemKey, float],
    sem_active: bool,
    cf_map: dict[ItemKey, float],
    quality_map: dict[int, float],
) -> list[tuple[float, int]]:
    """
    Exact `hybrid-ml-v3` scoring equation from `engine.py` applied to a single item_type
    candidate pool. Returns descending list of (hybrid_score, item_id).
    """
    has_cf = bool(cf_map)
    scored: list[tuple[float, int]] = []

    for item in candidate_items:
        key: ItemKey = (item_type, item.item_id)
        blob = f'{item.name} {item.category} {item.village_name} {item.province}'
        q_score = quality_map.get(item.item_id, 0.0)

        rule_init, _ = _score_initial_match(
            initial,
            target_type=item_type,
            category_name=item.category,
            text_blob=blob,
            province=item.province,
            price=item.price,
        )
        rule_beh, _ = _score_behavior_match(
            behavior,
            target_type=item_type,
            target_id=item.item_id,
            category_name=item.category,
            village_id=item.village_id,
            province=item.province,
            text_blob=blob,
        )

        t_init = float(tfidf_init_map.get(key, 0.0))
        t_beh = float(tfidf_beh_map.get(key, 0.0))
        s_init = float(sem_init_map.get(key, 0.0))
        s_beh = float(sem_beh_map.get(key, 0.0))
        cf_s = float(cf_map.get(key, 0.0))

        if initial.has_initial:
            blended_init = (
                min(1.0, 0.45 * rule_init + 0.35 * s_init + 0.20 * t_init)
                if sem_active
                else min(1.0, 0.60 * rule_init + 0.40 * t_init)
            )
        else:
            blended_init = 0.0

        if initial.allow_behavior_personalization and behavior.has_behavior:
            if sem_active and has_cf:
                blended_beh = min(1.0, 0.35 * s_beh + 0.20 * t_beh + 0.30 * cf_s + 0.15 * rule_beh)
            elif sem_active:
                blended_beh = min(1.0, 0.45 * s_beh + 0.25 * t_beh + 0.30 * rule_beh)
            elif has_cf:
                blended_beh = min(1.0, 0.45 * t_beh + 0.35 * cf_s + 0.20 * rule_beh)
            else:
                blended_beh = min(1.0, 0.65 * t_beh + 0.35 * rule_beh)
        else:
            blended_beh = 0.0

        if alpha == 0.0 and beta == 0.0:
            hybrid = q_score
        else:
            hybrid = min(1.0, alpha * blended_init + beta * blended_beh + 0.08 * q_score)

        scored.append((round(float(hybrid), 6), item.item_id))

    scored.sort(key=lambda row: (-row[0], row[1]))
    return scored


def _build_catalog_docs(items: list[EvalCatalogItem]) -> tuple[dict[ItemKey, str], dict[ItemKey, str]]:
    """Build lexical TF-IDF docs and Vietnamese semantic docs for a catalog list."""
    tfidf_docs: dict[ItemKey, str] = {}
    semantic_docs: dict[ItemKey, str] = {}
    for it in items:
        key: ItemKey = (it.item_type, it.item_id)
        tfidf_docs[key] = ' '.join(
            [
                normalize_vi(it.name),
                normalize_vi(it.category),
                normalize_vi(it.village_name),
                normalize_vi(it.province),
                normalize_vi(it.description[:160]),
            ]
        ).strip() or 'localcraft'

        prefix = 'Sản phẩm thủ công mỹ nghệ' if it.item_type == 'PRODUCT' else 'Workshop trải nghiệm thủ công'
        semantic_docs[key] = (
            f'{prefix}: {it.name}. Danh mục: {it.category}. '
            f'Làng nghề: {it.village_name}, {it.province}. {it.description[:200]}'
        ).strip()
    return tfidf_docs, semantic_docs


def _temporal_leave_last_k_out(
    user_item_timestamps: dict[int, dict[int, float]],
    holdout_ratio: float = 0.25,
) -> dict[int, tuple[set[int], set[int]]]:
    """
    Chronological per-user Leave-Last-K-Out split (requires >= 2 distinct items).
    Returns uid -> (train_item_ids, test_item_ids).
    """
    splits: dict[int, tuple[set[int], set[int]]] = {}
    for uid, ts_map in sorted(user_item_timestamps.items()):
        if len(ts_map) < 2:
            continue
        ordered = sorted(ts_map.items(), key=lambda kv: (kv[1], kv[0]))
        n_test = max(1, int(round(len(ordered) * holdout_ratio)))
        if n_test >= len(ordered):
            n_test = len(ordered) - 1
        train_ids = {iid for iid, _ in ordered[:-n_test]}
        test_ids = {iid for iid, _ in ordered[-n_test:]}
        splits[uid] = (train_ids, test_ids)
    return splits


def evaluate_real_database(
    *,
    item_type: str,
    k: int = 5,
    holdout_ratio: float = 0.25,
    weights: PopularityWeights = DEFAULT_POPULARITY_WEIGHTS,
    use_semantic: bool = True,
) -> dict[str, Any]:
    """
    Run read-only Zero-Leakage evaluation on the real MySQL database for a SINGLE item_type
    ('PRODUCT' or 'WORKSHOP').
    """
    expected_type = item_type.upper().strip()
    now = timezone.now()

    # 1. Load eligible catalog strictly matching production filters
    catalog_items: list[EvalCatalogItem] = []
    if expected_type == 'PRODUCT':
        qs = (
            Product.objects.filter(
                status=Product.ProductStatus.APPROVED,
                village__status=CraftVillage.VillageStatus.ACTIVE,
                variants__is_active=True,
                variants__inventory__quantity__gt=F('variants__inventory__reserved_quantity'),
            )
            .select_related('village', 'category')
            .distinct()
            .order_by('product_id')
        )
        for p in qs:
            catalog_items.append(
                EvalCatalogItem(
                    item_id=int(p.product_id),
                    item_type='PRODUCT',
                    name=p.product_name,
                    category=p.category.category_name if p.category_id else '',
                    description=(p.description or '')[:240],
                    village_id=int(p.village_id),
                    village_name=p.village.village_name,
                    province=p.village.province or '',
                    price=float(p.base_price or 0.0),
                    is_eligible=True,
                    is_synthetic=False,
                    data_source='real_mysql',
                )
            )
    else:
        qs = (
            Workshop.objects.filter(
                status=Workshop.WorkshopStatus.APPROVED,
                village__status=CraftVillage.VillageStatus.ACTIVE,
                sessions__status=WorkshopSession.SessionStatus.OPEN,
                sessions__start_at__gt=now,
                sessions__booked_participants__lt=F('sessions__capacity'),
            )
            .select_related('village', 'category')
            .distinct()
            .order_by('workshop_id')
        )
        for w in qs:
            catalog_items.append(
                EvalCatalogItem(
                    item_id=int(w.workshop_id),
                    item_type='WORKSHOP',
                    name=w.workshop_name,
                    category=w.category.category_name if w.category_id else '',
                    description=(w.description or '')[:240],
                    village_id=int(w.village_id),
                    village_name=w.village.village_name,
                    province=w.village.province or '',
                    price=float(w.price_per_person or 0.0),
                    is_eligible=True,
                    is_synthetic=False,
                    data_source='real_mysql',
                )
            )

    item_by_id = {it.item_id: it for it in catalog_items}
    eligible_ids = set(item_by_id.keys())

    # 2. Gather real positive interaction timestamps strictly for `expected_type`
    user_item_ts: dict[int, dict[int, float]] = defaultdict(dict)

    def _rec(uid: Optional[int], iid: Optional[int], dt) -> None:
        if not uid or not iid or int(iid) not in eligible_ids:
            return
        ts = dt.timestamp() if dt else 0.0
        prev = user_item_ts[int(uid)].get(int(iid))
        if prev is None or ts > prev:
            user_item_ts[int(uid)][int(iid)] = ts

    for uid, iid, dt in UserInteraction.objects.filter(
        user_id__isnull=False, target_type=expected_type, target_id__in=eligible_ids
    ).values_list('user_id', 'target_id', 'created_at'):
        _rec(uid, iid, dt)

    for uid, iid, dt in Favorite.objects.filter(
        target_type=expected_type, target_id__in=eligible_ids
    ).values_list('user_id', 'target_id', 'created_at'):
        _rec(uid, iid, dt)

    if expected_type == 'PRODUCT':
        for uid, iid, dt in OrderItem.objects.exclude(
            order__status=Order.OrderStatus.CANCELLED
        ).values_list('order__user_id', 'variant__product_id', 'created_at'):
            _rec(uid, iid, dt)
        for uid, iid, dt in Review.objects.filter(
            status=Review.ReviewStatus.VISIBLE, rating__gte=4, product_id__in=eligible_ids
        ).values_list('user_id', 'product_id', 'created_at'):
            _rec(uid, iid, dt)
    else:
        for uid, iid, dt in WorkshopBooking.objects.filter(
            status__in=[WorkshopBooking.BookingStatus.CONFIRMED, WorkshopBooking.BookingStatus.CHECKED_IN]
        ).values_list('user_id', 'session__workshop_id', 'created_at'):
            _rec(uid, iid, dt)
        for uid, iid, dt in Review.objects.filter(
            status=Review.ReviewStatus.VISIBLE, rating__gte=4, booking__isnull=False
        ).values_list('user_id', 'booking__session__workshop_id', 'created_at'):
            _rec(uid, iid, dt)

    # 3. Temporal Leave-Last-K-Out Split
    splits = _temporal_leave_last_k_out(user_item_ts, holdout_ratio=holdout_ratio)
    exclude_pairs: set[tuple[int, ItemKey]] = {
        (uid, (expected_type, iid))
        for uid, (_, test_ids) in splits.items()
        for iid in test_ids
    }

    # 4. Aggregate Train-Only Popularity Signals (ZERO LEAKAGE)
    purchase_counts: dict[int, float] = defaultdict(float)
    fav_counts: dict[int, float] = defaultdict(float)
    rev_ratings: dict[int, list[float]] = defaultdict(list)

    if expected_type == 'PRODUCT':
        for uid, iid, qty in OrderItem.objects.exclude(
            order__status=Order.OrderStatus.CANCELLED
        ).values_list('order__user_id', 'variant__product_id', 'quantity'):
            if uid and iid and int(iid) in eligible_ids:
                if (int(uid), ('PRODUCT', int(iid))) not in exclude_pairs:
                    purchase_counts[int(iid)] += float(qty or 1)
        for uid, iid, rating in Review.objects.filter(
            status=Review.ReviewStatus.VISIBLE, product_id__in=eligible_ids
        ).values_list('user_id', 'product_id', 'rating'):
            if uid and iid and (int(uid), ('PRODUCT', int(iid))) not in exclude_pairs:
                rev_ratings[int(iid)].append(float(rating))
    else:
        for uid, iid in WorkshopBooking.objects.filter(
            status__in=[WorkshopBooking.BookingStatus.CONFIRMED, WorkshopBooking.BookingStatus.CHECKED_IN]
        ).values_list('user_id', 'session__workshop_id'):
            if uid and iid and int(iid) in eligible_ids:
                if (int(uid), ('WORKSHOP', int(iid))) not in exclude_pairs:
                    purchase_counts[int(iid)] += 1.0
        for uid, iid, rating in Review.objects.filter(
            status=Review.ReviewStatus.VISIBLE, booking__isnull=False
        ).values_list('user_id', 'booking__session__workshop_id', 'rating'):
            if uid and iid and int(iid) in eligible_ids:
                if (int(uid), ('WORKSHOP', int(iid))) not in exclude_pairs:
                    rev_ratings[int(iid)].append(float(rating))

    for uid, iid in Favorite.objects.filter(
        target_type=expected_type, target_id__in=eligible_ids
    ).values_list('user_id', 'target_id'):
        if (int(uid), (expected_type, int(iid))) not in exclude_pairs:
            fav_counts[int(iid)] += 1.0

    pop_items_by_id: dict[int, PopularityItem] = {}
    quality_map: dict[int, float] = {}
    max_tx = max(purchase_counts.values(), default=1.0) or 1.0

    for it in catalog_items:
        r_list = rev_ratings.get(it.item_id, [])
        avg_r = (sum(r_list) / len(r_list)) if r_list else None
        tx_c = purchase_counts.get(it.item_id, 0.0)
        pop_items_by_id[it.item_id] = PopularityItem(
            item_id=it.item_id,
            item_type=expected_type,
            name=it.name,
            category=it.category,
            location=it.province,
            price=it.price,
            purchase_or_booking_count=tx_c,
            favorite_count=fav_counts.get(it.item_id, 0.0),
            review_count=float(len(r_list)),
            average_rating=avg_r,
            is_eligible=True,
            is_synthetic=False,
        )
        # Same quality_score definition as engine.py (train-only)
        quality_map[it.item_id] = min(1.0, ((avg_r or 0.0) / 5.0) * 0.65 + (tx_c / max_tx) * 0.35)

    # 5. Fit Content & CF ML models on Train-only data
    tfidf_docs, semantic_docs = _build_catalog_docs(catalog_items)
    tfidf_model = TfidfContentModel(tfidf_docs)
    sem_model = SemanticEmbeddingModel(semantic_docs, use_cache=False) if use_semantic else None
    sem_active = bool(sem_model and sem_model.is_available)

    cf_model = TruncatedSvdCfModel(
        BEHAVIOR_WEIGHTS,
        TIME_DECAY_HALF_LIFE_DAYS,
        exclude_pairs=exclude_pairs,
    )

    users_by_id = User.objects.in_bulk(list(splits.keys()))
    user_results: list[UserEvaluationResult] = []
    pop_meta_sample: dict[str, Any] = {}

    for uid, (train_ids, test_ids) in splits.items():
        user = users_by_id.get(uid)
        if not user:
            continue

        test_keys = {(expected_type, iid) for iid in test_ids}
        initial, behavior = build_user_profiles(user, exclude_items=test_keys)
        alpha, beta = _compute_hybrid_weights(initial, behavior)

        # Shared unseen eligible candidate pool for BOTH methods
        unseen_items = [
            it
            for it in catalog_items
            if it.item_id not in train_ids and (expected_type, it.item_id) not in behavior.not_interested_items
        ]
        unseen_pop_items = [pop_items_by_id[it.item_id] for it in unseen_items]

        # AI Recommendation (hybrid-ml-v3)
        init_query = ' '.join(
            list(initial.category_tokens)
            + [normalize_vi(p) for p in initial.provinces]
            + list(initial.activity_tokens)
        ).strip()
        tfidf_init_map = tfidf_model.score_query_text(init_query) if initial.has_initial else {}
        tfidf_beh_map = (
            tfidf_model.score_behavior_centroid(behavior.item_weights, ' '.join(behavior.search_queries))
            if (initial.allow_behavior_personalization and behavior.has_behavior)
            else {}
        )
        sem_init_map = (
            sem_model.score_query_text(_build_initial_semantic_query(initial))
            if (sem_active and sem_model and initial.has_initial)
            else {}
        )
        sem_beh_map = (
            sem_model.score_behavior_centroid(behavior.item_weights, ' '.join(behavior.raw_search_queries))
            if (sem_active and sem_model and initial.allow_behavior_personalization and behavior.has_behavior)
            else {}
        )
        cf_map = (
            cf_model.predict_for_user(uid)
            if (initial.allow_behavior_personalization and behavior.has_behavior)
            else {}
        )

        ai_ranked = _score_ai_hybrid_v3_for_candidates(
            item_type=expected_type,
            candidate_items=unseen_items,
            initial=initial,
            behavior=behavior,
            alpha=alpha,
            beta=beta,
            tfidf_init_map=tfidf_init_map,
            tfidf_beh_map=tfidf_beh_map,
            sem_init_map=sem_init_map,
            sem_beh_map=sem_beh_map,
            sem_active=sem_active,
            cf_map=cf_map,
            quality_map=quality_map,
        )
        ai_top_k_ids = [iid for _, iid in ai_ranked[:k]]

        # Popularity-Based Baseline on the EXACT SAME unseen eligible candidates
        pop_top_k_rows, pop_meta = rank_by_popularity(
            unseen_pop_items,
            item_type=expected_type,
            weights=weights,
            top_k=k,
        )
        pop_meta_sample = pop_meta
        pop_top_k_ids = [row['item_id'] for row in pop_top_k_rows]

        ai_p5, ai_hits = compute_precision_at_k(ai_top_k_ids, test_ids, k=k)
        pop_p5, pop_hits = compute_precision_at_k(pop_top_k_ids, test_ids, k=k)

        user_results.append(
            UserEvaluationResult(
                user_id=uid,
                user_label=getattr(user, 'email', f'user-{uid}'),
                item_type=expected_type,
                eligible_candidate_count=len(unseen_items),
                relevant_item_ids=sorted(test_ids),
                ai_top_k_ids=ai_top_k_ids,
                ai_top_k_names=[item_by_id[i].name for i in ai_top_k_ids],
                popularity_top_k_ids=pop_top_k_ids,
                popularity_top_k_names=[item_by_id[i].name for i in pop_top_k_ids],
                ai_relevant_hits=ai_hits,
                popularity_relevant_hits=pop_hits,
                ai_precision_at_k=ai_p5,
                popularity_precision_at_k=pop_p5,
                is_synthetic=False,
                user_profile_summary={
                    'categories': initial.categories,
                    'provinces': initial.provinces,
                    'min_budget': initial.min_budget,
                    'max_budget': initial.max_budget,
                    'train_items': len(train_ids),
                    'held_out_items': len(test_ids),
                },
            )
        )

    summary = compute_comparison_summary(
        user_results,
        mode='real',
        item_type=expected_type,
        total_catalog_size=len(catalog_items),
        k=k,
    )

    return {
        'mode': 'real',
        'is_synthetic': False,
        'item_type': expected_type,
        'algorithm_version': ALGORITHM_VERSION,
        'dataset_stats': {
            'eligible_catalog_items': len(catalog_items),
            'users_with_any_interaction': len(user_item_ts),
            'evaluated_users_min_2_items': len(user_results),
            'total_held_out_pairs': len(exclude_pairs),
            'holdout_ratio': holdout_ratio,
            'semantic_active': sem_active,
            'cf_components': cf_model.n_components,
        },
        'popularity_baseline_meta': pop_meta_sample,
        'summary': summary.to_dict(),
        'per_user_results': [r.to_dict() for r in user_results],
    }


def _build_in_memory_profiles(
    user: EvalUserProfile,
    train_events: list[EvalInteractionEvent],
    item_by_key: dict[ItemKey, EvalCatalogItem],
    ref_now: datetime,
) -> tuple[InitialProfile, BehaviorProfile]:
    """Build exact `InitialProfile` and `BehaviorProfile` from in-memory synthetic data."""
    initial = InitialProfile(
        categories=list(user.preferred_categories),
        activities=list(user.preferred_activities),
        provinces=list(user.preferred_provinces),
        min_budget=user.min_budget,
        max_budget=user.max_budget,
        allow_behavior_personalization=user.allow_behavior_personalization,
        category_tokens=expand_craft_tokens(user.preferred_categories),
        activity_tokens=expand_craft_tokens(user.preferred_activities),
    )

    behavior = BehaviorProfile()
    if not initial.allow_behavior_personalization:
        return initial, behavior

    repeat_counter: dict[tuple[str, str, int], int] = defaultdict(int)
    for ev in train_events:
        key: ItemKey = (ev.item_type, ev.item_id)
        item = item_by_key.get(key)
        if not item:
            continue
        rep_key = (ev.action_type, ev.item_type, ev.item_id)
        repeat_counter[rep_key] += 1
        if repeat_counter[rep_key] > MAX_REPEAT_CAP:
            continue

        base_w = BEHAVIOR_WEIGHTS.get(ev.action_type, 1.0)
        w = base_w * _time_decay(ev.created_at, ref_now)
        if w <= 0:
            continue

        behavior.total_signal_weight += w
        behavior.type_scores[ev.item_type] += w
        behavior.item_weights[key] += w
        if item.category:
            norm_cat = normalize_vi(item.category)
            behavior.category_scores[norm_cat] += w
            behavior.dominant_action_by_category[norm_cat] = ev.action_type
        if item.village_id:
            behavior.village_scores[item.village_id] += w
        if item.province:
            behavior.province_scores[normalize_vi(item.province)] += w
        if ev.action_type == 'FAVORITE':
            behavior.favorited_items.add(key)
        if ev.action_type in ('PURCHASE', 'BOOKING'):
            behavior.owned_items.add(key)
        if ev.action_type == 'VIEW':
            behavior.viewed_items[key] += 1

    return initial, behavior


def evaluate_synthetic_dataset(
    *,
    item_type: str,
    seed: int = 42,
    num_users: int = 24,
    k: int = 5,
    holdout_ratio: float = 0.25,
    weights: PopularityWeights = DEFAULT_POPULARITY_WEIGHTS,
    use_semantic: bool = True,
    bundle=None,
) -> dict[str, Any]:
    """
    Run reproducible Zero-Leakage evaluation on the validated synthetic dataset
    for a SINGLE item_type ('PRODUCT' or 'WORKSHOP').
    """
    expected_type = item_type.upper().strip()
    if bundle is None:
        bundle = build_synthetic_evaluation_dataset(seed=seed, num_users=num_users)

    now = timezone.now()
    catalog_items = bundle.products if expected_type == 'PRODUCT' else bundle.workshops
    item_by_id = {it.item_id: it for it in catalog_items}
    item_by_key: dict[ItemKey, EvalCatalogItem] = {
        (it.item_type, it.item_id): it for it in (bundle.products + bundle.workshops)
    }

    # 1. Gather interaction timestamps for this item_type
    user_item_ts: dict[int, dict[int, float]] = defaultdict(dict)
    for ev in bundle.interactions:
        if ev.item_type != expected_type or ev.item_id not in item_by_id:
            continue
        ts = ev.created_at.timestamp()
        prev = user_item_ts[ev.user_id].get(ev.item_id)
        if prev is None or ts > prev:
            user_item_ts[ev.user_id][ev.item_id] = ts

    splits = _temporal_leave_last_k_out(user_item_ts, holdout_ratio=holdout_ratio)
    exclude_pairs: set[tuple[int, ItemKey]] = {
        (uid, (expected_type, iid))
        for uid, (_, test_ids) in splits.items()
        for iid in test_ids
    }

    # 2. Separate Train-only events & aggregate Train-only popularity + CF triples (ZERO LEAKAGE)
    train_events_by_user: dict[int, list[EvalInteractionEvent]] = defaultdict(list)
    purchase_counts: dict[int, float] = defaultdict(float)
    fav_counts: dict[int, float] = defaultdict(float)
    rev_ratings: dict[int, list[float]] = defaultdict(list)
    cf_triples: dict[tuple[int, ItemKey], float] = defaultdict(float)

    for ev in bundle.interactions:
        pair = (ev.user_id, (ev.item_type, ev.item_id))
        if pair in exclude_pairs:
            continue
        train_events_by_user[ev.user_id].append(ev)

        w = BEHAVIOR_WEIGHTS.get(ev.action_type, 1.0) * _time_decay(ev.created_at, now)
        if w > 0:
            cf_triples[pair] = min(15.0, cf_triples[pair] + w)

        if ev.item_type != expected_type:
            continue
        if ev.action_type in ('PURCHASE', 'BOOKING'):
            purchase_counts[ev.item_id] += float(ev.quantity or 1)
        elif ev.action_type == 'FAVORITE':
            fav_counts[ev.item_id] += 1.0
        elif ev.action_type == 'REVIEW' and ev.rating is not None:
            rev_ratings[ev.item_id].append(float(ev.rating))

    pop_items_by_id: dict[int, PopularityItem] = {}
    quality_map: dict[int, float] = {}
    max_tx = max(purchase_counts.values(), default=1.0) or 1.0

    for it in catalog_items:
        r_list = rev_ratings.get(it.item_id, [])
        avg_r = (sum(r_list) / len(r_list)) if r_list else None
        tx_c = purchase_counts.get(it.item_id, 0.0)
        pop_items_by_id[it.item_id] = PopularityItem(
            item_id=it.item_id,
            item_type=expected_type,
            name=it.name,
            category=it.category,
            location=it.province,
            price=it.price,
            purchase_or_booking_count=tx_c,
            favorite_count=fav_counts.get(it.item_id, 0.0),
            review_count=float(len(r_list)),
            average_rating=avg_r,
            is_eligible=True,
            is_synthetic=it.is_synthetic,
        )
        quality_map[it.item_id] = min(1.0, ((avg_r or 0.0) / 5.0) * 0.65 + (tx_c / max_tx) * 0.35)

    # 3. Fit Content + Semantic + In-Memory SVD/Item-CF models on Train-only data
    tfidf_docs, semantic_docs = _build_catalog_docs(catalog_items)
    tfidf_model = TfidfContentModel(tfidf_docs)
    sem_model = SemanticEmbeddingModel(semantic_docs, use_cache=False) if use_semantic else None
    sem_active = bool(sem_model and sem_model.is_available)
    cf_model = _InMemorySvdCfModel(cf_triples)

    user_by_id = {u.user_id: u for u in bundle.users}
    user_results: list[UserEvaluationResult] = []
    pop_meta_sample: dict[str, Any] = {}

    for uid, (train_ids, test_ids) in splits.items():
        u_prof = user_by_id.get(uid)
        if not u_prof:
            continue

        initial, behavior = _build_in_memory_profiles(
            u_prof, train_events_by_user[uid], item_by_key, now
        )
        alpha, beta = _compute_hybrid_weights(initial, behavior)

        unseen_items = [it for it in catalog_items if it.item_id not in train_ids]
        unseen_pop_items = [pop_items_by_id[it.item_id] for it in unseen_items]

        init_query = ' '.join(
            list(initial.category_tokens)
            + [normalize_vi(p) for p in initial.provinces]
            + list(initial.activity_tokens)
        ).strip()
        tfidf_init_map = tfidf_model.score_query_text(init_query) if initial.has_initial else {}
        tfidf_beh_map = (
            tfidf_model.score_behavior_centroid(behavior.item_weights, '')
            if (initial.allow_behavior_personalization and behavior.has_behavior)
            else {}
        )
        sem_init_map = (
            sem_model.score_query_text(_build_initial_semantic_query(initial))
            if (sem_active and sem_model and initial.has_initial)
            else {}
        )
        sem_beh_map = (
            sem_model.score_behavior_centroid(behavior.item_weights, '')
            if (sem_active and sem_model and initial.allow_behavior_personalization and behavior.has_behavior)
            else {}
        )
        cf_map = (
            cf_model.predict_for_user(uid)
            if (initial.allow_behavior_personalization and behavior.has_behavior)
            else {}
        )

        ai_ranked = _score_ai_hybrid_v3_for_candidates(
            item_type=expected_type,
            candidate_items=unseen_items,
            initial=initial,
            behavior=behavior,
            alpha=alpha,
            beta=beta,
            tfidf_init_map=tfidf_init_map,
            tfidf_beh_map=tfidf_beh_map,
            sem_init_map=sem_init_map,
            sem_beh_map=sem_beh_map,
            sem_active=sem_active,
            cf_map=cf_map,
            quality_map=quality_map,
        )
        ai_top_k_ids = [iid for _, iid in ai_ranked[:k]]

        pop_top_k_rows, pop_meta = rank_by_popularity(
            unseen_pop_items,
            item_type=expected_type,
            weights=weights,
            top_k=k,
        )
        pop_meta_sample = pop_meta
        pop_top_k_ids = [row['item_id'] for row in pop_top_k_rows]

        ai_p5, ai_hits = compute_precision_at_k(ai_top_k_ids, test_ids, k=k)
        pop_p5, pop_hits = compute_precision_at_k(pop_top_k_ids, test_ids, k=k)

        user_results.append(
            UserEvaluationResult(
                user_id=uid,
                user_label=u_prof.label,
                item_type=expected_type,
                eligible_candidate_count=len(unseen_items),
                relevant_item_ids=sorted(test_ids),
                ai_top_k_ids=ai_top_k_ids,
                ai_top_k_names=[item_by_id[i].name for i in ai_top_k_ids],
                popularity_top_k_ids=pop_top_k_ids,
                popularity_top_k_names=[item_by_id[i].name for i in pop_top_k_ids],
                ai_relevant_hits=ai_hits,
                popularity_relevant_hits=pop_hits,
                ai_precision_at_k=ai_p5,
                popularity_precision_at_k=pop_p5,
                is_synthetic=True,
                user_profile_summary={
                    'categories': u_prof.preferred_categories,
                    'provinces': u_prof.preferred_provinces,
                    'min_budget': u_prof.min_budget,
                    'max_budget': u_prof.max_budget,
                    'activity_tier': u_prof.activity_tier,
                    'train_items': len(train_ids),
                    'held_out_items': len(test_ids),
                },
            )
        )

    summary = compute_comparison_summary(
        user_results,
        mode='synthetic',
        item_type=expected_type,
        total_catalog_size=len(catalog_items),
        k=k,
    )

    return {
        'mode': 'synthetic',
        'is_synthetic': True,
        'item_type': expected_type,
        'algorithm_version': ALGORITHM_VERSION,
        'seed': seed,
        'dataset_stats': {
            'eligible_catalog_items': len(catalog_items),
            'real_items_reused': sum(1 for it in catalog_items if not it.is_synthetic),
            'synthetic_items_added': sum(1 for it in catalog_items if it.is_synthetic),
            'evaluated_users': len(user_results),
            'total_held_out_pairs': len(exclude_pairs),
            'holdout_ratio': holdout_ratio,
            'semantic_active': sem_active,
            'cf_components': cf_model.n_components,
        },
        'provenance': bundle.provenance,
        'validation_report': bundle.validation_report,
        'popularity_baseline_meta': pop_meta_sample,
        'summary': summary.to_dict(),
        'per_user_results': [r.to_dict() for r in user_results],
    }


def run_full_experiment(
    *,
    mode: str = 'both',  # 'real', 'synthetic', or 'both'
    item_type: str = 'both',  # 'PRODUCT', 'WORKSHOP', or 'both'
    seed: int = 42,
    num_users: int = 24,
    k: int = 5,
    holdout_ratio: float = 0.25,
    weights: PopularityWeights = DEFAULT_POPULARITY_WEIGHTS,
    use_semantic: bool = True,
) -> dict[str, Any]:
    """Run the requested evaluation suite and return a unified JSON-serializable report."""
    selected_modes = ['real', 'synthetic'] if mode == 'both' else [mode.lower()]
    selected_types = ['PRODUCT', 'WORKSHOP'] if item_type.lower() == 'both' else [item_type.upper()]

    report: dict[str, Any] = {
        'generated_at': timezone.now().isoformat(),
        'algorithm_version': ALGORITHM_VERSION,
        'config': {
            'mode': mode,
            'item_type': item_type,
            'k': k,
            'holdout_ratio': holdout_ratio,
            'seed': seed,
            'num_synthetic_users': num_users,
            'popularity_weights': weights.to_dict(),
            'use_semantic': use_semantic,
        },
        'results': {},
    }

    synthetic_bundle = (
        build_synthetic_evaluation_dataset(seed=seed, num_users=num_users)
        if 'synthetic' in selected_modes
        else None
    )

    if synthetic_bundle is not None:
        report['synthetic_provenance'] = synthetic_bundle.provenance
        report['synthetic_validation'] = synthetic_bundle.validation_report

    for m in selected_modes:
        report['results'][m] = {}
        for t in selected_types:
            logger.info('Running recommendation experiment: mode=%s item_type=%s k=%d', m, t, k)
            if m == 'real':
                report['results'][m][t] = evaluate_real_database(
                    item_type=t,
                    k=k,
                    holdout_ratio=holdout_ratio,
                    weights=weights,
                    use_semantic=use_semantic,
                )
            elif m == 'synthetic':
                report['results'][m][t] = evaluate_synthetic_dataset(
                    item_type=t,
                    seed=seed,
                    num_users=num_users,
                    k=k,
                    holdout_ratio=holdout_ratio,
                    weights=weights,
                    use_semantic=use_semantic,
                    bundle=synthetic_bundle,
                )

    return report
