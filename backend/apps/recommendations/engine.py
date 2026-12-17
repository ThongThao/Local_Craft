"""
LocalCraft Hybrid AI Recommendation Engine (Phase 2 & Phase 3).
Pure Python + optimized Django ORM + Redis/LocMem cache.
Zero N+1 queries, strict candidate filtering, dual-profile (Initial + Behavior)
with time-decay, anti-spam cap, privacy opt-out, diversity ranking, and
grounded Vietnamese explanations.
"""

from __future__ import annotations

import hashlib
import math
import unicodedata
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import timedelta
from decimal import Decimal
from typing import Any, Optional

from django.core.cache import cache
from django.db.models import Avg, Count, F, Prefetch, Q, Sum
from django.utils import timezone

# pyrefly: ignore [missing-import]
from apps.bookings.models import WorkshopBooking
# pyrefly: ignore [missing-import]
from apps.orders.models import CartItem, Order, OrderItem
# pyrefly: ignore [missing-import]
from apps.products.models import Product, ProductVariant
# pyrefly: ignore [missing-import]
from apps.reviews.models import Review
# pyrefly: ignore [missing-import]
from apps.villages.models import CraftVillage
# pyrefly: ignore [missing-import]
from apps.workshops.models import Workshop, WorkshopSession
# pyrefly: ignore [missing-import]
from apps.workshops.services import sync_workshop_session_statuses
from .ml_models import (
    SemanticEmbeddingModel,
    TfidfContentModel,
    TruncatedSvdCfModel,
    clear_ml_model_caches,
)
from .models import (
    Favorite,
    RecommendationFeedback,
    RecommendationLog,
    UserInteraction,
    UserPreference,
)

ALGORITHM_VERSION = 'hybrid-ml-v3'
ML_MODELS_USED = [
    'SentenceTransformer Multilingual Semantic Embedding (384-dim Vietnamese Cosine)',
    'TF-IDF Vectorizer + Cosine Similarity (Lexical Content-Based ML)',
    'TruncatedSVD Matrix Factorization + Top-N Item-Based Cosine CF (Collaborative Filtering)',
]

# Configurable behavior weights
BEHAVIOR_WEIGHTS: dict[str, float] = {
    UserInteraction.ActionType.VIEW: 1.0,
    UserInteraction.ActionType.CLICK: 1.5,
    UserInteraction.ActionType.SEARCH: 2.0,
    UserInteraction.ActionType.FAVORITE: 3.0,
    UserInteraction.ActionType.ADD_TO_CART: 3.5,
    UserInteraction.ActionType.REVIEW: 4.0,
    UserInteraction.ActionType.BOOKING: 5.0,
    UserInteraction.ActionType.PURCHASE: 5.0,
}

DEFAULT_ALPHA = 0.70
DEFAULT_BETA = 0.30
TIME_DECAY_HALF_LIFE_DAYS = 30.0
MAX_REPEAT_CAP = 3
CACHE_TTL_SECONDS = 180

# Vietnamese regional grouping for province-level location matching
VN_REGION_KEYWORDS: dict[str, list[str]] = {
    'mien bac': [
        'ha noi', 'bac ninh', 'hai duong', 'hai phong', 'hung yen', 'nam dinh',
        'ninh binh', 'thai binh', 'phu tho', 'lao cai', 'ha giang', 'quang ninh',
        'vinh phuc', 'bac giang', 'son la', 'hoa binh',
    ],
    'mien trung': [
        'thanh hoa', 'nghe an', 'ha tinh', 'quang binh', 'quang tri', 'hue',
        'thua thien', 'da nang', 'quang nam', 'hoi an', 'quang ngai', 'binh dinh',
        'phu yen', 'khanh hoa', 'ninh thuan', 'binh thuan',
    ],
    'tay nguyen': ['lam dong', 'da lat', 'dak lak', 'gia lai', 'kon tum', 'dak nong'],
    'mien nam': [
        'ho chi minh', 'sai gon', 'binh duong', 'dong nai', 'ba ria', 'vung tau',
        'tay ninh', 'long an', 'tien giang', 'ben tre', 'vinh long', 'tra vinh',
        'dong thap', 'an giang', 'can tho', 'kien giang', 'soc trang', 'bac lieu', 'ca mau',
    ],
}

# Canonical craft synonyms (unambiguous Vietnamese & English craft terms — no 2-char homonyms like 'su'/'da'/'to')
CRAFT_SYNONYMS: dict[str, list[str]] = {
    'gom su': ['gom', 'gom su', 'pottery', 'ceramics', 'bat trang', 'chu dau', 'thanh ha', 'men ngoc', 'men hoa bien'],
    'lua det': ['lua', 'to tam', 'det lua', 'det vai', 'theu tay', 'weaving', 'textile', 'silk', 'van phuc'],
    'may tre': ['may tre', 'tre dan', 'dan lat', 'chieu coi', 'bamboo', 'rattan', 'phu vinh', 'dinh yen'],
    'non la': ['non la', 'conical hat', 'lang chuong'],
    'dieu khac go': ['dieu khac go', 'cham khac go', 'go my nghe', 'lang moc', 'wood carving', 'woodworking'],
    'son mai': ['son mai', 'son ta', 'kham xa cu', 'lacquer', 'tuong binh hiep'],
    'da my nghe': ['da my nghe', 'dieu khac da', 'stone carving', 'non nuoc'],
    'huong tram': ['huong tram', 'se huong', 'chan huong', 'incense', 'thuy xuan'],
    'duc dong': ['duc dong', 'dong my nghe', 'bronze casting'],
    'tranh dan gian': ['tranh dan gian', 'dong ho', 'hang trong', 'folk painting'],
}


def normalize_vi(text: Optional[str]) -> str:
    if not text:
        return ''
    s = unicodedata.normalize('NFD', str(text))
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn')
    return s.replace('đ', 'd').replace('Đ', 'd').lower().strip()


def _has_phrase(norm_text: str, phrase: str) -> bool:
    """Whole-word/phrase boundary check on normalized text to prevent false substring hits."""
    if not norm_text or not phrase:
        return False
    padded_text = f' {norm_text} '
    padded_phrase = f' {phrase.strip()} '
    return padded_phrase in padded_text


def expand_craft_tokens(terms: list[str]) -> set[str]:
    tokens: set[str] = set()
    for raw in terms:
        norm = normalize_vi(raw)
        if not norm:
            continue
        tokens.add(norm)
        for group_key, syns in CRAFT_SYNONYMS.items():
            if _has_phrase(norm, group_key) or any(_has_phrase(norm, s) for s in syns):
                tokens.add(group_key)
                tokens.update(syns)
    return tokens


def province_matches(item_province: str, preferred_provinces: list[str]) -> Optional[str]:
    """Return the matched preferred province/region label if matched, else None."""
    norm_item = normalize_vi(item_province)
    if not norm_item or not preferred_provinces:
        return None
    for pref in preferred_provinces:
        norm_pref = normalize_vi(pref)
        if not norm_pref:
            continue
        if norm_pref in norm_item or norm_item in norm_pref:
            return pref
        for reg_key, provs in VN_REGION_KEYWORDS.items():
            if reg_key in norm_pref and any(p in norm_item for p in provs):
                return pref
    return None


def _time_decay(created_at, now) -> float:
    if not created_at:
        return 0.5
    age_days = max(0.0, (now - created_at).total_seconds() / 86400.0)
    return math.exp(-math.log(2.0) * age_days / TIME_DECAY_HALF_LIFE_DAYS)


def _user_cache_version_key(user_id: Optional[int]) -> str:
    return f'lc:rec:ver:{user_id or "anon"}'


def invalidate_user_recommendation_cache(user_id: Optional[int]) -> None:
    clear_ml_model_caches()
    if not user_id:
        return
    key = _user_cache_version_key(user_id)
    try:
        current = cache.get(key) or 1
        cache.set(key, int(current) + 1, timeout=86400)
    except Exception:
        pass


@dataclass
class InitialProfile:
    categories: list[str] = field(default_factory=list)
    activities: list[str] = field(default_factory=list)
    provinces: list[str] = field(default_factory=list)
    min_budget: Optional[float] = None
    max_budget: Optional[float] = None
    allow_behavior_personalization: bool = True
    category_tokens: set[str] = field(default_factory=set)
    activity_tokens: set[str] = field(default_factory=set)

    @property
    def has_initial(self) -> bool:
        return bool(
            self.categories
            or self.activities
            or self.provinces
            or self.min_budget is not None
            or self.max_budget is not None
        )


@dataclass
class BehaviorProfile:
    category_scores: dict[str, float] = field(default_factory=lambda: defaultdict(float))
    village_scores: dict[int, float] = field(default_factory=lambda: defaultdict(float))
    province_scores: dict[str, float] = field(default_factory=lambda: defaultdict(float))
    keyword_scores: dict[str, float] = field(default_factory=lambda: defaultdict(float))
    type_scores: dict[str, float] = field(default_factory=lambda: defaultdict(float))
    item_weights: dict[tuple[str, int], float] = field(default_factory=lambda: defaultdict(float))
    search_queries: list[str] = field(default_factory=list)
    raw_search_queries: list[str] = field(default_factory=list)
    favorited_items: set[tuple[str, int]] = field(default_factory=set)
    owned_items: set[tuple[str, int]] = field(default_factory=set)
    viewed_items: dict[tuple[str, int], int] = field(default_factory=lambda: defaultdict(int))
    not_interested_items: set[tuple[str, int]] = field(default_factory=set)
    total_signal_weight: float = 0.0
    dominant_action_by_category: dict[str, str] = field(default_factory=dict)

    @property
    def has_behavior(self) -> bool:
        return self.total_signal_weight > 0.01


def _compute_hybrid_weights(initial: InitialProfile, behavior: BehaviorProfile) -> tuple[float, float]:
    """Compute adaptive (alpha, beta) weights respecting privacy & data density."""
    if not initial.allow_behavior_personalization:
        return (1.0, 0.0) if initial.has_initial else (0.0, 0.0)

    if initial.has_initial and not behavior.has_behavior:
        return (1.0, 0.0)
    if not initial.has_initial and behavior.has_behavior:
        return (0.0, 1.0)
    if not initial.has_initial and not behavior.has_behavior:
        return (0.0, 0.0)

    # Both initial preferences and behavior exist:
    # Start at (0.70, 0.30) and smoothly shift toward (0.45, 0.55) as behavior confidence grows
    confidence = min(1.0, behavior.total_signal_weight / 40.0)
    beta = round(DEFAULT_BETA + 0.25 * confidence, 3)
    alpha = round(1.0 - beta, 3)
    return (alpha, beta)


def build_user_profiles(
    user,
    *,
    cutoff_at=None,
    exclude_items: Optional[set[tuple[str, int]]] = None,
) -> tuple[InitialProfile, BehaviorProfile]:
    """
    Step 1 & Step 2: Collect user data (without N+1) and build separated
    InitialProfile and BehaviorProfile.
    Supports optional `cutoff_at` and `exclude_items` for zero-leakage offline evaluation.
    """
    now = cutoff_at or timezone.now()
    excluded = exclude_items or set()
    initial = InitialProfile()
    behavior = BehaviorProfile()

    if not user or not getattr(user, 'is_authenticated', False):
        return initial, behavior

    # 1. Load Initial Preferences
    pref = UserPreference.objects.filter(user=user).first()
    if pref:
        cats = [str(c).strip() for c in (pref.preferred_categories or []) if str(c).strip()]
        acts = [str(a).strip() for a in (pref.preferred_activities or []) if str(a).strip()]
        provs = [str(p).strip() for p in (pref.preferred_provinces or []) if str(p).strip()]
        initial = InitialProfile(
            categories=cats,
            activities=acts,
            provinces=provs,
            min_budget=float(pref.min_budget) if pref.min_budget is not None else None,
            max_budget=float(pref.max_budget) if pref.max_budget is not None else None,
            allow_behavior_personalization=bool(pref.allow_behavior_personalization),
            category_tokens=expand_craft_tokens(cats),
            activity_tokens=expand_craft_tokens(acts),
        )

    # Always respect explicit NOT_INTERESTED feedback (even if behavior personalization is off)
    fb_rows = RecommendationFeedback.objects.filter(
        user=user,
        feedback_type=RecommendationFeedback.FeedbackType.NOT_INTERESTED,
    ).values_list('target_type', 'target_id')
    for t_type, t_id in fb_rows:
        behavior.not_interested_items.add((t_type, int(t_id)))

    if not initial.allow_behavior_personalization:
        return initial, behavior

    # 2. Collect Behavior Signals (capped to recent 180 days, bulk lookups -> zero N+1)
    since = now - timedelta(days=180)

    def _add_signal(
        action: str,
        target_type: str,
        target_id: Optional[int],
        cat_name: str,
        village_id: Optional[int],
        province: str,
        created_at,
        multiplier: float = 1.0,
    ):
        if target_id and target_id > 0 and (target_type, int(target_id)) in excluded:
            return
        w = BEHAVIOR_WEIGHTS.get(action, 1.0) * _time_decay(created_at, now) * multiplier
        if w <= 0:
            return
        behavior.total_signal_weight += w
        behavior.type_scores[target_type] += w
        if target_id and target_id > 0:
            behavior.item_weights[(target_type, int(target_id))] += w
        if cat_name:
            norm_cat = normalize_vi(cat_name)
            behavior.category_scores[norm_cat] += w
            # Track strongest action for accurate explanation
            prev_act = behavior.dominant_action_by_category.get(norm_cat)
            if not prev_act or BEHAVIOR_WEIGHTS.get(action, 0) >= BEHAVIOR_WEIGHTS.get(prev_act, 0):
                behavior.dominant_action_by_category[norm_cat] = action
        if village_id:
            behavior.village_scores[village_id] += w
        if province:
            behavior.province_scores[normalize_vi(province)] += w

    # 2a. UserInteraction (VIEW, CLICK, SEARCH, etc.) with anti-spam repeat cap
    interactions = list(
        UserInteraction.objects.filter(user=user, created_at__gte=since, created_at__lte=now)
        .order_by('-created_at')[:300]
    )
    prod_ids = {i.target_id for i in interactions if i.target_type == 'PRODUCT' and i.target_id}
    ws_ids = {i.target_id for i in interactions if i.target_type == 'WORKSHOP' and i.target_id}
    vil_ids = {i.target_id for i in interactions if i.target_type == 'VILLAGE' and i.target_id}

    # 2b. Favorites
    favs = list(Favorite.objects.filter(user=user, created_at__lte=now).order_by('-created_at')[:100])
    for f in favs:
        if (f.target_type, int(f.target_id)) in excluded:
            continue
        behavior.favorited_items.add((f.target_type, f.target_id))
        if f.target_type == 'PRODUCT':
            prod_ids.add(f.target_id)
        elif f.target_type == 'WORKSHOP':
            ws_ids.add(f.target_id)
        elif f.target_type == 'VILLAGE':
            vil_ids.add(f.target_id)

    # Bulk-resolve metadata for interaction + favorite targets in 3 queries max
    prod_meta = (
        {
            p.product_id: (
                p.category.category_name if p.category_id else '',
                p.village_id,
                p.village.province if p.village_id else '',
            )
            for p in Product.objects.filter(product_id__in=prod_ids).select_related('category', 'village')
        }
        if prod_ids
        else {}
    )
    ws_meta = (
        {
            w.workshop_id: (
                w.category.category_name if w.category_id else '',
                w.village_id,
                w.village.province if w.village_id else '',
            )
            for w in Workshop.objects.filter(workshop_id__in=ws_ids).select_related('category', 'village')
        }
        if ws_ids
        else {}
    )
    vil_meta = (
        {
            v.village_id: (
                (getattr(getattr(v, 'detail', None), 'craft_specialty', '') or ''),
                v.village_id,
                v.province or '',
            )
            for v in CraftVillage.objects.filter(village_id__in=vil_ids).select_related('detail')
        }
        if vil_ids
        else {}
    )

    repeat_counter: dict[tuple[str, str, int], int] = defaultdict(int)
    for inter in interactions:
        if inter.action_type == UserInteraction.ActionType.SEARCH:
            q_text = ''
            if isinstance(inter.metadata, dict):
                q_text = str(inter.metadata.get('query') or inter.metadata.get('keyword') or '').strip()
            if q_text:
                w = BEHAVIOR_WEIGHTS[UserInteraction.ActionType.SEARCH] * _time_decay(inter.created_at, now)
                behavior.total_signal_weight += w
                behavior.search_queries.append(normalize_vi(q_text))
                behavior.raw_search_queries.append(q_text)
                for tok in expand_craft_tokens([q_text]):
                    behavior.keyword_scores[tok] += w
            continue

        key = (inter.action_type, inter.target_type, int(inter.target_id))
        repeat_counter[key] += 1
        cnt = repeat_counter[key]
        if cnt > MAX_REPEAT_CAP:
            continue
        # Diminishing marginal weight on repeated views/clicks
        cap_mult = math.log1p(cnt) / cnt if cnt > 1 else 1.0

        if inter.action_type == UserInteraction.ActionType.VIEW:
            behavior.viewed_items[(inter.target_type, int(inter.target_id))] += 1

        meta = None
        if inter.target_type == 'PRODUCT':
            meta = prod_meta.get(inter.target_id)
        elif inter.target_type == 'WORKSHOP':
            meta = ws_meta.get(inter.target_id)
        elif inter.target_type == 'VILLAGE':
            meta = vil_meta.get(inter.target_id)
        if meta:
            _add_signal(inter.action_type, inter.target_type, inter.target_id, meta[0], meta[1], meta[2], inter.created_at, cap_mult)

    for fav in favs:
        meta = None
        if fav.target_type == 'PRODUCT':
            meta = prod_meta.get(fav.target_id)
        elif fav.target_type == 'WORKSHOP':
            meta = ws_meta.get(fav.target_id)
        elif fav.target_type == 'VILLAGE':
            meta = vil_meta.get(fav.target_id)
        if meta:
            _add_signal(UserInteraction.ActionType.FAVORITE, fav.target_type, fav.target_id, meta[0], meta[1], meta[2], fav.created_at)

    # 2c. Workshop Bookings (CONFIRMED / COMPLETED)
    bookings = (
        WorkshopBooking.objects.filter(
            user=user,
            status__in=[WorkshopBooking.BookingStatus.CONFIRMED, WorkshopBooking.BookingStatus.CHECKED_IN],
            created_at__lte=now,
        )
        .select_related('session__workshop__category', 'session__workshop__village')
        .order_by('-created_at')[:50]
    )
    for bk in bookings:
        ws = bk.session.workshop if bk.session_id and bk.session else None
        if not ws or ('WORKSHOP', ws.workshop_id) in excluded:
            continue
        behavior.owned_items.add(('WORKSHOP', ws.workshop_id))
        cat_name = ws.category.category_name if ws.category_id else ''
        prov = ws.village.province if ws.village_id else ''
        _add_signal(UserInteraction.ActionType.BOOKING, 'WORKSHOP', ws.workshop_id, cat_name, ws.village_id, prov, bk.created_at)

    # 2d. Product Orders (non-CANCELLED)
    order_items = (
        OrderItem.objects.filter(order__user=user, created_at__lte=now)
        .exclude(order__status=Order.OrderStatus.CANCELLED)
        .select_related('order', 'variant__product__category', 'variant__product__village')
        .order_by('-created_at')[:80]
    )
    for oi in order_items:
        prod = oi.variant.product if oi.variant_id and oi.variant else None
        if not prod or ('PRODUCT', prod.product_id) in excluded:
            continue
        behavior.owned_items.add(('PRODUCT', prod.product_id))
        cat_name = prod.category.category_name if prod.category_id else ''
        prov = prod.village.province if prod.village_id else ''
        _add_signal(UserInteraction.ActionType.PURCHASE, 'PRODUCT', prod.product_id, cat_name, prod.village_id, prov, oi.created_at)

    # 2e. Cart Items (strong intent)
    cart_items = (
        CartItem.objects.filter(cart__user=user, added_at__lte=now)
        .select_related('variant__product__category', 'variant__product__village')[:30]
    )
    for ci in cart_items:
        prod = ci.variant.product if ci.variant_id and ci.variant else None
        if not prod or ('PRODUCT', prod.product_id) in excluded:
            continue
        cat_name = prod.category.category_name if ci.variant_id and prod.category_id else ''
        prov = prod.village.province if prod.village_id else ''
        _add_signal(UserInteraction.ActionType.ADD_TO_CART, 'PRODUCT', prod.product_id, cat_name, prod.village_id, prov, ci.added_at)

    # 2f. Positive Reviews (rating >= 4)
    reviews = (
        Review.objects.filter(user=user, status=Review.ReviewStatus.VISIBLE, rating__gte=4, created_at__lte=now)
        .select_related('product__category', 'product__village', 'booking__session__workshop__category', 'booking__session__workshop__village')
        .order_by('-created_at')[:40]
    )
    for rv in reviews:
        if rv.product_id and rv.product:
            cat_name = rv.product.category.category_name if rv.product.category_id else ''
            prov = rv.product.village.province if rv.product.village_id else ''
            _add_signal(UserInteraction.ActionType.REVIEW, 'PRODUCT', rv.product_id, cat_name, rv.product.village_id, prov, rv.created_at)
        elif rv.booking_id and rv.booking and rv.booking.session_id:
            ws = rv.booking.session.workshop
            cat_name = ws.category.category_name if ws.category_id else ''
            prov = ws.village.province if ws.village_id else ''
            _add_signal(UserInteraction.ActionType.REVIEW, 'WORKSHOP', ws.workshop_id, cat_name, ws.village_id, prov, rv.created_at)

    return initial, behavior


def _score_initial_match(
    initial: InitialProfile,
    *,
    target_type: str,
    category_name: str,
    text_blob: str,
    province: str,
    price: Optional[float],
) -> tuple[float, list[str]]:
    """Compute InitialPreferenceScore in [0, 1] + grounded match reasons."""
    if not initial.has_initial:
        return 0.0, []

    score = 0.0
    max_possible = 0.0
    reasons: list[str] = []

    norm_cat = normalize_vi(category_name)
    norm_blob = normalize_vi(text_blob)

    # 1. Craft category match (weight 0.40) — match whole craft phrases on category & title
    if initial.categories:
        max_possible += 0.40
        matched_cat = None
        for pref_cat in initial.categories:
            pref_tokens = expand_craft_tokens([pref_cat])
            if (norm_cat and any(_has_phrase(norm_cat, t) for t in pref_tokens)) or any(
                _has_phrase(norm_blob, t) for t in pref_tokens
            ):
                matched_cat = pref_cat
                break
        if matched_cat:
            score += 0.40
            reasons.append(f'Được đề xuất vì bạn quan tâm đến {matched_cat}.')

    # 2. Province / region match (weight 0.25)
    if initial.provinces:
        max_possible += 0.25
        matched_prov = province_matches(province, initial.provinces)
        if matched_prov:
            score += 0.25
            reasons.append(f'Được đề xuất dựa trên khu vực {matched_prov} bạn lựa chọn.')

    # 3. Budget match (weight 0.20)
    if (initial.min_budget is not None or initial.max_budget is not None) and price is not None:
        max_possible += 0.20
        lo = initial.min_budget if initial.min_budget is not None else 0.0
        hi = initial.max_budget if initial.max_budget is not None else float('inf')
        if lo <= price <= hi:
            score += 0.20
            reasons.append('Phù hợp với mức ngân sách bạn đã thiết lập.')
        elif price <= hi * 1.15 and price >= lo * 0.85:
            score += 0.08

    # 4. Activity preference match (weight 0.15)
    if initial.activities:
        max_possible += 0.15
        acts_norm = ' '.join(normalize_vi(a) for a in initial.activities)
        act_hit = False
        if target_type == 'WORKSHOP' and any(k in acts_norm for k in ['workshop', 'trai nghiem', 'lam thu', 'thuc hanh', 'van hoa']):
            act_hit = True
        elif target_type == 'PRODUCT' and any(k in acts_norm for k in ['san pham', 'mua sam', 'qua tang', 'handmade', 'thu cong']):
            act_hit = True
        elif target_type == 'VILLAGE' and any(k in acts_norm for k in ['lang nghe', 'tham quan', 'tour', 'van hoa', 'kham pha']):
            act_hit = True
        if act_hit:
            score += 0.15
            if not reasons:
                reasons.append('Phù hợp với hoạt động trải nghiệm bạn đã chọn.')

    if max_possible <= 0:
        return 0.0, reasons
    return min(1.0, score / max_possible), reasons


def _score_behavior_match(
    behavior: BehaviorProfile,
    *,
    target_type: str,
    target_id: int,
    category_name: str,
    village_id: Optional[int],
    province: str,
    text_blob: str,
) -> tuple[float, list[str]]:
    """Compute BehaviorScore in [0, 1] + grounded match reasons."""
    if not behavior.has_behavior:
        return 0.0, []

    reasons: list[str] = []
    norm_cat = normalize_vi(category_name)
    norm_prov = normalize_vi(province)
    norm_blob = normalize_vi(text_blob)

    max_cat_w = max(behavior.category_scores.values(), default=1.0) or 1.0
    max_vil_w = max(behavior.village_scores.values(), default=1.0) or 1.0
    max_prov_w = max(behavior.province_scores.values(), default=1.0) or 1.0
    max_kw_w = max(behavior.keyword_scores.values(), default=1.0) or 1.0

    cat_affinity = 0.0
    if norm_cat and norm_cat in behavior.category_scores:
        cat_affinity = min(1.0, behavior.category_scores[norm_cat] / max_cat_w)
        dom_act = behavior.dominant_action_by_category.get(norm_cat, '')
        if dom_act == UserInteraction.ActionType.FAVORITE:
            reasons.append('Bạn có thể quan tâm vì đã yêu thích những nội dung thủ công tương tự.')
        elif dom_act in (UserInteraction.ActionType.BOOKING, UserInteraction.ActionType.PURCHASE):
            reasons.append(f'Tương đồng với dòng {category_name} bạn đã trải nghiệm trước đó.')
        else:
            reasons.append(
                'Phù hợp với các workshop bạn thường xem.'
                if target_type == 'WORKSHOP'
                else f'Phù hợp với danh mục {category_name} bạn thường khám phá.'
            )

    vil_affinity = 0.0
    if village_id and village_id in behavior.village_scores:
        vil_affinity = min(1.0, behavior.village_scores[village_id] / max_vil_w)
        if not reasons:
            reasons.append('Thuộc làng nghề bạn đã tương tác và quan tâm gần đây.')

    prov_affinity = 0.0
    if norm_prov and norm_prov in behavior.province_scores:
        prov_affinity = min(1.0, behavior.province_scores[norm_prov] / max_prov_w)

    kw_affinity = 0.0
    if behavior.keyword_scores:
        matched_kw_w = sum(w for tok, w in behavior.keyword_scores.items() if len(tok) >= 2 and tok in norm_blob)
        if matched_kw_w > 0:
            kw_affinity = min(1.0, matched_kw_w / (max_kw_w * 1.5))
            if not reasons:
                reasons.append('Khớp với từ khóa thủ công bạn vừa tìm kiếm.')

    raw_score = 0.45 * cat_affinity + 0.25 * vil_affinity + 0.15 * prov_affinity + 0.15 * kw_affinity

    # Freshness penalty for owned/repeatedly-viewed items is applied ONCE in _apply_ml_rescoring
    # to prevent double-penalizing rule_beh (0.45^2).
    return min(1.0, raw_score), reasons


def _pick_best_reason(
    initial_reasons: list[str],
    behavior_reasons: list[str],
    initial_score: float,
    behavior_score: float,
    alpha: float,
    beta: float,
    fallback_reason: str,
) -> str:
    if behavior_reasons and (beta * behavior_score > alpha * initial_score or not initial_reasons):
        return behavior_reasons[0]
    if initial_reasons:
        return initial_reasons[0]
    return fallback_reason


def _explore_jitter(seed_key: str, refresh: bool) -> float:
    if not refresh:
        return 0.0
    digest = hashlib.md5(seed_key.encode('utf-8')).hexdigest()
    return (int(digest[:4], 16) / 65535.0) * 0.06


def _matches_category_criterion(
    initial: InitialProfile, category_name: str, title_text: str
) -> bool:
    """Strict filter: if user selected craft categories, candidate category/title must match cleanly."""
    if not initial.categories:
        return True
    norm_cat = normalize_vi(category_name)
    norm_title = normalize_vi(title_text)
    for pref_cat in initial.categories:
        pref_tokens = expand_craft_tokens([pref_cat])
        if (norm_cat and any(_has_phrase(norm_cat, t) for t in pref_tokens)) or any(
            _has_phrase(norm_title, t) for t in pref_tokens
        ):
            return True
    return False


def _matches_province_criterion(
    initial: InitialProfile, province: str, extra_address: str = ''
) -> bool:
    """Strict filter: if user selected preferred provinces/regions, candidate must match."""
    if not initial.provinces:
        return True
    if province_matches(province, initial.provinces):
        return True
    if extra_address and province_matches(extra_address, initial.provinces):
        return True
    return False


def _matches_budget_criterion(
    initial: InitialProfile,
    price: float,
    min_override: Optional[float] = None,
    max_override: Optional[float] = None,
) -> bool:
    """
    Strict budget ceiling filter:
    - Always enforce max_budget (never recommend items exceeding user's budget limit).
    - Enforce min_override if explicitly passed via query parameter (?min_budget=...).
    - For UserPreference.min_budget, cheaper items under max_budget remain eligible
      (and items inside [min_budget, max_budget] receive a higher InitialScore).
    """
    hi = max_override if max_override is not None else initial.max_budget
    if min_override is not None and price < min_override:
        return False
    if hi is not None and price > hi:
        return False
    return True


def _allowed_types_from_activities(initial: InitialProfile) -> set[str]:
    """
    Map user's preferred_activities to eligible target types for mixed 'for_you' feed.
    If empty or includes broad cultural exploration, all 3 types are eligible.
    """
    all_types = {'WORKSHOP', 'PRODUCT', 'VILLAGE'}
    if not initial.activities:
        return all_types
    acts_norm = ' '.join(normalize_vi(a) for a in initial.activities)
    allowed: set[str] = set()
    if any(k in acts_norm for k in ['workshop', 'thuc hanh', 'lam thu', 'nan', 'nhuom', 'det', 've']):
        allowed.add('WORKSHOP')
    if any(k in acts_norm for k in ['san pham', 'mua', 'qua tang', 'handmade', 'suu tam', 'thu cong']):
        allowed.add('PRODUCT')
    if any(k in acts_norm for k in ['lang nghe', 'tham quan', 'tour', 'kham pha']):
        allowed.add('VILLAGE')
    if any(k in acts_norm for k in ['van hoa', 'trai nghiem', 'di san', 'cultural']):
        return all_types
    return allowed or all_types


def _get_workshop_candidates(
    initial: InitialProfile,
    behavior: BehaviorProfile,
    alpha: float,
    beta: float,
    *,
    location_filter: str = '',
    max_budget_filter: Optional[float] = None,
    min_budget_filter: Optional[float] = None,
    refresh_seed: str = '',
) -> list[dict[str, Any]]:
    now = timezone.now()
    # Keep session statuses synchronized (throttled every 60s via cache)
    if not cache.get('lc:rec:ws_synced'):
        try:
            sync_workshop_session_statuses()
            cache.set('lc:rec:ws_synced', 1, timeout=60)
        except Exception:
            pass

    open_sessions_qs = WorkshopSession.objects.filter(
        status=WorkshopSession.SessionStatus.OPEN,
        start_at__gt=now,
        booked_participants__lt=F('capacity'),
    ).order_by('start_at')

    qs = (
        Workshop.objects.filter(
            status=Workshop.WorkshopStatus.APPROVED,
            village__status=CraftVillage.VillageStatus.ACTIVE,
            sessions__status=WorkshopSession.SessionStatus.OPEN,
            sessions__start_at__gt=now,
            sessions__booked_participants__lt=F('sessions__capacity'),
        )
        .select_related('village', 'artisan', 'category', 'detail')
        .prefetch_related(Prefetch('sessions', queryset=open_sessions_qs, to_attr='open_upcoming_sessions'))
        .distinct()
    )

    if location_filter:
        qs = qs.filter(
            Q(village__province__icontains=location_filter)
            | Q(location_address__icontains=location_filter)
        )
    if min_budget_filter is not None:
        qs = qs.filter(price_per_person__gte=Decimal(str(min_budget_filter)))
    if max_budget_filter is not None:
        qs = qs.filter(price_per_person__lte=Decimal(str(max_budget_filter)))

    workshops = list(qs)
    if not workshops:
        return []

    ws_ids = [w.workshop_id for w in workshops]
    review_stats = {
        row['booking__session__workshop_id']: (float(row['avg'] or 0), int(row['cnt'] or 0))
        for row in Review.objects.filter(
            status=Review.ReviewStatus.VISIBLE,
            booking__session__workshop_id__in=ws_ids,
        )
        .values('booking__session__workshop_id')
        .annotate(avg=Avg('rating'), cnt=Count('review_id'))
    }
    booking_counts = {
        row['session__workshop_id']: int(row['cnt'] or 0)
        for row in WorkshopBooking.objects.filter(
            session__workshop_id__in=ws_ids,
            status__in=[WorkshopBooking.BookingStatus.CONFIRMED, WorkshopBooking.BookingStatus.CHECKED_IN],
        )
        .values('session__workshop_id')
        .annotate(cnt=Count('booking_id'))
    }
    max_bk = max(booking_counts.values(), default=1) or 1

    scored: list[dict[str, Any]] = []
    for w in workshops:
        if ('WORKSHOP', w.workshop_id) in behavior.not_interested_items:
            continue
        upcoming = getattr(w, 'open_upcoming_sessions', []) or []
        if not upcoming:
            continue
        next_sess = upcoming[0]
        remaining_seats = max(0, int(next_sess.capacity) - int(next_sess.booked_participants))
        if remaining_seats <= 0:
            continue

        cat_name = w.category.category_name if w.category_id else ''
        province = w.village.province if w.village_id else ''
        village_name = w.village.village_name if w.village_id else ''
        price = float(w.price_per_person or 0)
        blob = f'{w.workshop_name} {cat_name} {village_name} {province}'

        # Strict Step 3 Candidate Filtering against ALL user criteria (category, location, budget)
        if not _matches_category_criterion(initial, cat_name, w.workshop_name):
            continue
        if not _matches_province_criterion(initial, province, w.location_address or ''):
            continue
        if not _matches_budget_criterion(initial, price, min_budget_filter, max_budget_filter):
            continue

        init_score, init_reasons = _score_initial_match(
            initial,
            target_type='WORKSHOP',
            category_name=cat_name,
            text_blob=blob,
            province=province,
            price=price,
        )
        beh_score, beh_reasons = _score_behavior_match(
            behavior,
            target_type='WORKSHOP',
            target_id=w.workshop_id,
            category_name=cat_name,
            village_id=w.village_id,
            province=province,
            text_blob=blob,
        )

        avg_rating, rev_cnt = review_stats.get(w.workshop_id, (0.0, 0))
        bk_cnt = booking_counts.get(w.workshop_id, 0)
        quality_score = min(1.0, (avg_rating / 5.0) * 0.65 + (bk_cnt / max_bk) * 0.35)

        if alpha == 0.0 and beta == 0.0:
            hybrid = quality_score
        else:
            hybrid = min(1.0, alpha * init_score + beta * beh_score + 0.08 * quality_score)

        hybrid = round(min(1.0, hybrid + _explore_jitter(f'W:{w.workshop_id}:{refresh_seed}', bool(refresh_seed))), 4)
        fallback_reason = (
            f'Workshop nổi bật được đánh giá {avg_rating:.1f}★ tại {village_name or province}.'
            if avg_rating >= 4.0
            else f'Trải nghiệm thủ công còn {remaining_seats} chỗ trống tại {village_name or province}.'
        )
        reason = _pick_best_reason(init_reasons, beh_reasons, init_score, beh_score, alpha, beta, fallback_reason)

        scored.append({
            'id': w.workshop_id,
            'target_type': 'WORKSHOP',
            'slug': w.slug,
            'title': w.workshop_name,
            'subtitle': village_name,
            'category_name': cat_name,
            'village_id': w.village_id,
            'village_name': village_name,
            'artisan_name': w.artisan.display_name if w.artisan_id else '',
            'location': province or w.location_address or '',
            'price': price,
            'duration_minutes': w.duration_minutes,
            'remaining_seats': remaining_seats,
            'next_session_at': next_sess.start_at.isoformat() if next_sess.start_at else None,
            'average_rating': round(avg_rating, 1) if avg_rating else None,
            'review_count': rev_cnt,
            'image_url': w.cover_image_url or '',
            'detail_url': f'/workshops/{w.slug}',
            'reason': reason,
            'scores': {
                'hybrid': hybrid,
                'initial': round(init_score, 4),
                'behavior': round(beh_score, 4),
                'quality': round(quality_score, 4),
            },
        })

    scored.sort(key=lambda x: x['scores']['hybrid'], reverse=True)
    return scored


def _get_product_candidates(
    initial: InitialProfile,
    behavior: BehaviorProfile,
    alpha: float,
    beta: float,
    *,
    location_filter: str = '',
    max_budget_filter: Optional[float] = None,
    min_budget_filter: Optional[float] = None,
    refresh_seed: str = '',
) -> list[dict[str, Any]]:
    sellable_variants_qs = (
        ProductVariant.objects.filter(
            is_active=True,
            inventory__quantity__gt=F('inventory__reserved_quantity'),
        )
        .select_related('inventory')
        .order_by('price')
    )

    qs = (
        Product.objects.filter(
            status=Product.ProductStatus.APPROVED,
            village__status=CraftVillage.VillageStatus.ACTIVE,
            variants__is_active=True,
            variants__inventory__quantity__gt=F('variants__inventory__reserved_quantity'),
        )
        .select_related('village', 'artisan', 'category')
        .prefetch_related(Prefetch('variants', queryset=sellable_variants_qs, to_attr='sellable_variants'))
        .distinct()
    )

    if location_filter:
        qs = qs.filter(village__province__icontains=location_filter)
    if min_budget_filter is not None:
        qs = qs.filter(base_price__gte=Decimal(str(min_budget_filter)))
    if max_budget_filter is not None:
        qs = qs.filter(base_price__lte=Decimal(str(max_budget_filter)))

    products = list(qs)
    if not products:
        return []

    prod_ids = [p.product_id for p in products]
    review_stats = {
        row['product_id']: (float(row['avg'] or 0), int(row['cnt'] or 0))
        for row in Review.objects.filter(
            status=Review.ReviewStatus.VISIBLE,
            product_id__in=prod_ids,
        )
        .values('product_id')
        .annotate(avg=Avg('rating'), cnt=Count('review_id'))
    }
    sold_stats = {
        row['variant__product_id']: int(row['sold'] or 0)
        for row in OrderItem.objects.filter(variant__product_id__in=prod_ids)
        .exclude(order__status=Order.OrderStatus.CANCELLED)
        .values('variant__product_id')
        .annotate(sold=Sum('quantity'))
    }
    max_sold = max(sold_stats.values(), default=1) or 1

    scored: list[dict[str, Any]] = []
    for p in products:
        if ('PRODUCT', p.product_id) in behavior.not_interested_items:
            continue
        sellable = getattr(p, 'sellable_variants', []) or []
        if not sellable:
            continue

        cat_name = p.category.category_name if p.category_id else ''
        province = p.village.province if p.village_id else ''
        village_name = p.village.village_name if p.village_id else ''
        price = float(p.base_price or sellable[0].price or 0)
        blob = f'{p.product_name} {cat_name} {village_name} {province}'

        # Strict Step 3 Candidate Filtering against ALL user criteria (category, location, budget)
        if not _matches_category_criterion(initial, cat_name, p.product_name):
            continue
        if not _matches_province_criterion(initial, province):
            continue
        if not _matches_budget_criterion(initial, price, min_budget_filter, max_budget_filter):
            continue

        init_score, init_reasons = _score_initial_match(
            initial,
            target_type='PRODUCT',
            category_name=cat_name,
            text_blob=blob,
            province=province,
            price=price,
        )
        beh_score, beh_reasons = _score_behavior_match(
            behavior,
            target_type='PRODUCT',
            target_id=p.product_id,
            category_name=cat_name,
            village_id=p.village_id,
            province=province,
            text_blob=blob,
        )

        avg_rating, rev_cnt = review_stats.get(p.product_id, (0.0, 0))
        sold_cnt = sold_stats.get(p.product_id, 0)
        quality_score = min(1.0, (avg_rating / 5.0) * 0.65 + (sold_cnt / max_sold) * 0.35)

        if alpha == 0.0 and beta == 0.0:
            hybrid = quality_score
        else:
            hybrid = min(1.0, alpha * init_score + beta * beh_score + 0.08 * quality_score)

        hybrid = round(min(1.0, hybrid + _explore_jitter(f'P:{p.product_id}:{refresh_seed}', bool(refresh_seed))), 4)
        fallback_reason = (
            f'Tác phẩm thủ công được đánh giá {avg_rating:.1f}★ từ {village_name or province}.'
            if avg_rating >= 4.0
            else f'Tác phẩm tinh tuyển còn sẵn hàng từ {village_name or province}.'
        )
        reason = _pick_best_reason(init_reasons, beh_reasons, init_score, beh_score, alpha, beta, fallback_reason)

        scored.append({
            'id': p.product_id,
            'target_type': 'PRODUCT',
            'slug': p.slug,
            'title': p.product_name,
            'subtitle': village_name,
            'category_name': cat_name,
            'village_id': p.village_id,
            'village_name': village_name,
            'artisan_name': p.artisan.display_name if p.artisan_id else '',
            'location': province,
            'price': price,
            'in_stock': True,
            'average_rating': round(avg_rating, 1) if avg_rating else None,
            'review_count': rev_cnt,
            'image_url': p.cover_image_url or '',
            'detail_url': f'/products/{p.slug}',
            'reason': reason,
            'scores': {
                'hybrid': hybrid,
                'initial': round(init_score, 4),
                'behavior': round(beh_score, 4),
                'quality': round(quality_score, 4),
            },
        })

    scored.sort(key=lambda x: x['scores']['hybrid'], reverse=True)
    return scored


def _get_village_candidates(
    initial: InitialProfile,
    behavior: BehaviorProfile,
    alpha: float,
    beta: float,
    *,
    location_filter: str = '',
    refresh_seed: str = '',
) -> list[dict[str, Any]]:
    qs = (
        CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE)
        .select_related('detail')
        .annotate(
            live_product_count=Count(
                'products',
                filter=Q(products__status=Product.ProductStatus.APPROVED),
                distinct=True,
            ),
            live_workshop_count=Count(
                'workshops',
                filter=Q(workshops__status=Workshop.WorkshopStatus.APPROVED),
                distinct=True,
            ),
        )
    )
    if location_filter:
        qs = qs.filter(Q(province__icontains=location_filter) | Q(district__icontains=location_filter))

    villages = list(qs)
    if not villages:
        return []

    max_content = max((v.live_product_count + v.live_workshop_count for v in villages), default=1) or 1
    scored: list[dict[str, Any]] = []

    for v in villages:
        if ('VILLAGE', v.village_id) in behavior.not_interested_items:
            continue
        detail = getattr(v, 'detail', None)
        specialty = (detail.craft_specialty if detail else '') or ''
        tagline = (detail.tagline if detail else '') or ''
        blob = f'{v.village_name} {specialty} {tagline} {v.description or ""} {v.province or ""}'

        # Strict Step 3 Candidate Filtering against ALL user criteria (category, location)
        if not _matches_category_criterion(initial, specialty, blob):
            continue
        if not _matches_province_criterion(initial, v.province or '', v.district or ''):
            continue

        init_score, init_reasons = _score_initial_match(
            initial,
            target_type='VILLAGE',
            category_name=specialty,
            text_blob=blob,
            province=v.province or '',
            price=None,
        )
        beh_score, beh_reasons = _score_behavior_match(
            behavior,
            target_type='VILLAGE',
            target_id=v.village_id,
            category_name=specialty,
            village_id=v.village_id,
            province=v.province or '',
            text_blob=blob,
        )

        quality_score = min(1.0, (v.live_product_count + v.live_workshop_count) / max_content)
        if alpha == 0.0 and beta == 0.0:
            hybrid = quality_score
        else:
            hybrid = min(1.0, alpha * init_score + beta * beh_score + 0.10 * quality_score)

        hybrid = round(min(1.0, hybrid + _explore_jitter(f'V:{v.village_id}:{refresh_seed}', bool(refresh_seed))), 4)
        fallback_reason = (
            f'Làng nghề di sản tiêu biểu tại {v.province} với {v.live_product_count} tác phẩm & {v.live_workshop_count} workshop.'
        )
        reason = _pick_best_reason(init_reasons, beh_reasons, init_score, beh_score, alpha, beta, fallback_reason)

        scored.append({
            'id': v.village_id,
            'target_type': 'VILLAGE',
            'slug': v.slug,
            'title': v.village_name,
            'subtitle': specialty or tagline or v.province,
            'category_name': specialty,
            'village_id': v.village_id,
            'village_name': v.village_name,
            'location': f'{v.district}, {v.province}' if v.district else (v.province or ''),
            'price': None,
            'product_count': v.live_product_count,
            'workshop_count': v.live_workshop_count,
            'image_url': v.cover_image_url or '',
            'detail_url': f'/villages/{v.slug}',
            'reason': reason,
            'scores': {
                'hybrid': hybrid,
                'initial': round(init_score, 4),
                'behavior': round(beh_score, 4),
                'quality': round(quality_score, 4),
            },
        })

    scored.sort(key=lambda x: x['scores']['hybrid'], reverse=True)
    return scored


def _diversify_mixed_feed(
    workshops: list[dict[str, Any]],
    products: list[dict[str, Any]],
    villages: list[dict[str, Any]],
    limit: int,
) -> list[dict[str, Any]]:
    """Interleave top items across types while avoiding more than 2 items from the same village."""
    pool = sorted(workshops[:limit] + products[:limit] + villages[: max(2, limit // 2)], key=lambda x: x['scores']['hybrid'], reverse=True)
    selected: list[dict[str, Any]] = []
    village_cap: dict[int, int] = defaultdict(int)
    type_counts: dict[str, int] = defaultdict(int)

    for item in pool:
        if len(selected) >= limit:
            break
        vid = item.get('village_id') or 0
        if vid and village_cap[vid] >= 2 and len(pool) > limit:
            continue
        selected.append(item)
        if vid:
            village_cap[vid] += 1
        type_counts[item['target_type']] += 1

    # Guarantee at least one workshop & one product if available
    if len(selected) < limit:
        seen = {(s['target_type'], s['id']) for s in selected}
        for item in pool:
            if len(selected) >= limit:
                break
            if (item['target_type'], item['id']) not in seen:
                selected.append(item)
                seen.add((item['target_type'], item['id']))

    return selected


def _log_impressions(user, section: str, items: list[dict[str, Any]], alpha: float, beta: float) -> None:
    if not items:
        return
    try:
        uid = user if (user and getattr(user, 'is_authenticated', False)) else None
        logs = [
            RecommendationLog(
                user=uid,
                section=section,
                target_type=item['target_type'],
                target_id=item['id'],
                position=idx + 1,
                hybrid_score=item['scores']['hybrid'],
                initial_score=item['scores']['initial'],
                behavior_score=item['scores']['behavior'],
                alpha=alpha,
                beta=beta,
                reason=(item.get('reason') or '')[:255],
                algorithm_version=ALGORITHM_VERSION,
            )
            for idx, item in enumerate(items[:12])
        ]
        RecommendationLog.objects.bulk_create(logs)
    except Exception:
        pass


def _build_full_catalog_docs(use_cache: bool = True) -> dict[tuple[str, int], str]:
    """
    Build normalized TF-IDF corpus over the FULL eligible catalog (approved products,
    approved workshops, active villages) so IDF weights remain unbiased across users
    and historical interacted items are always present in TF-IDF space.
    """
    cache_key = 'lc:rec:full_catalog_docs:v1'
    if use_cache:
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

    docs: dict[tuple[str, int], str] = {}
    for p in (
        Product.objects.filter(
            status=Product.ProductStatus.APPROVED,
            village__status=CraftVillage.VillageStatus.ACTIVE,
        )
        .select_related('category', 'village')
        .only(
            'product_id', 'product_name',
            'category__category_name', 'village__village_name', 'village__province',
        )
    ):
        cat = p.category.category_name if p.category_id else ''
        vname = p.village.village_name if p.village_id else ''
        prov = p.village.province if p.village_id else ''
        docs[('PRODUCT', p.product_id)] = ' '.join(
            [normalize_vi(p.product_name), normalize_vi(cat), normalize_vi(vname), normalize_vi(prov)]
        ).strip() or 'localcraft'

    for w in (
        Workshop.objects.filter(
            status=Workshop.WorkshopStatus.APPROVED,
            village__status=CraftVillage.VillageStatus.ACTIVE,
        )
        .select_related('category', 'village')
        .only(
            'workshop_id', 'workshop_name', 'location_address',
            'category__category_name', 'village__village_name', 'village__province',
        )
    ):
        cat = w.category.category_name if w.category_id else ''
        vname = w.village.village_name if w.village_id else ''
        prov = w.village.province if w.village_id else ''
        docs[('WORKSHOP', w.workshop_id)] = ' '.join(
            [
                normalize_vi(w.workshop_name),
                normalize_vi(cat),
                normalize_vi(vname),
                normalize_vi(prov),
                normalize_vi(w.location_address),
            ]
        ).strip() or 'localcraft'

    for v in (
        CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE)
        .select_related('detail')
        .only('village_id', 'village_name', 'province', 'district', 'detail__craft_specialty', 'detail__tagline')
    ):
        detail = getattr(v, 'detail', None)
        spec = (detail.craft_specialty if detail else '') or ''
        tagline = (detail.tagline if detail else '') or ''
        docs[('VILLAGE', v.village_id)] = ' '.join(
            [
                normalize_vi(v.village_name),
                normalize_vi(spec),
                normalize_vi(tagline),
                normalize_vi(v.province),
                normalize_vi(v.district),
            ]
        ).strip() or 'localcraft'

    if use_cache:
        try:
            cache.set(cache_key, docs, timeout=120)
        except Exception:
            pass
    return docs


def _build_full_catalog_semantic_docs(use_cache: bool = True) -> dict[tuple[str, int], str]:
    """
    Build rich natural Vietnamese corpus (preserving diacritics + descriptions) over the FULL
    eligible catalog for SentenceTransformer Semantic Embeddings.
    """
    cache_key = 'lc:rec:full_catalog_semantic_docs:v1'
    if use_cache:
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

    docs: dict[tuple[str, int], str] = {}
    for p in (
        Product.objects.filter(
            status=Product.ProductStatus.APPROVED,
            village__status=CraftVillage.VillageStatus.ACTIVE,
        )
        .select_related('category', 'village')
        .only(
            'product_id', 'product_name', 'description',
            'category__category_name', 'village__village_name', 'village__province',
        )
    ):
        cat = p.category.category_name if p.category_id else ''
        vname = p.village.village_name if p.village_id else ''
        prov = p.village.province if p.village_id else ''
        desc = (p.description or '')[:240]
        docs[('PRODUCT', p.product_id)] = (
            f'Sản phẩm thủ công: {p.product_name}. Danh mục: {cat}. '
            f'Làng nghề: {vname}, {prov}. {desc}'
        ).strip()

    for w in (
        Workshop.objects.filter(
            status=Workshop.WorkshopStatus.APPROVED,
            village__status=CraftVillage.VillageStatus.ACTIVE,
        )
        .select_related('category', 'village')
        .only(
            'workshop_id', 'workshop_name', 'description', 'location_address',
            'category__category_name', 'village__village_name', 'village__province',
        )
    ):
        cat = w.category.category_name if w.category_id else ''
        vname = w.village.village_name if w.village_id else ''
        prov = w.village.province if w.village_id else ''
        desc = (w.description or '')[:240]
        docs[('WORKSHOP', w.workshop_id)] = (
            f'Workshop trải nghiệm thủ công: {w.workshop_name}. Nghề: {cat}. '
            f'Địa điểm: {vname}, {prov} ({w.location_address or ""}). {desc}'
        ).strip()

    for v in (
        CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE)
        .select_related('detail')
        .only(
            'village_id', 'village_name', 'province', 'district', 'description',
            'detail__craft_specialty', 'detail__tagline',
        )
    ):
        detail = getattr(v, 'detail', None)
        spec = (detail.craft_specialty if detail else '') or ''
        tagline = (detail.tagline if detail else '') or ''
        desc = (v.description or '')[:240]
        docs[('VILLAGE', v.village_id)] = (
            f'Làng nghề truyền thống: {v.village_name}. Đặc sản nghề: {spec}. '
            f'Địa phương: {v.district or ""}, {v.province or ""}. {tagline}. {desc}'
        ).strip()

    if use_cache:
        try:
            cache.set(cache_key, docs, timeout=120)
        except Exception:
            pass
    return docs


def _build_initial_semantic_query(initial: InitialProfile) -> str:
    """Build natural Vietnamese semantic query from user's onboarding/profile preferences."""
    parts: list[str] = []
    if initial.categories:
        parts.append('Nghề thủ công quan tâm: ' + ', '.join(initial.categories))
    if initial.activities:
        parts.append('Hoạt động yêu thích: ' + ', '.join(initial.activities))
    if initial.provinces:
        parts.append('Khu vực khám phá: ' + ', '.join(initial.provinces))
    return '. '.join(parts).strip()


def _apply_ml_rescoring(
    items_groups: list[list[dict[str, Any]]],
    initial: InitialProfile,
    behavior: BehaviorProfile,
    alpha: float,
    beta: float,
    user_id: Optional[int],
    refresh_seed: str = '',
) -> dict[str, Any]:
    """
    Apply real Machine Learning models across all filtered candidates:
    1. SentenceTransformer Multilingual Semantic Embedding (384-dim Vietnamese Cosine)
    2. TfidfVectorizer + Cosine Similarity (Full-Catalog Lexical Content-Based ML)
    3. TruncatedSVD + Top-N Normalized Item-Based Cosine CF (Collaborative Filtering ML)
    Returns ML telemetry dict for API meta.
    """
    all_candidates = [item for grp in items_groups for item in grp]
    if not all_candidates:
        return {
            'semantic_active': False,
            'semantic_model': '',
            'semantic_dim': 0,
            'tfidf_vocab_size': 0,
            'cf_active': False,
            'cf_components': 0,
        }

    # Build normalized TF-IDF corpus over the FULL eligible catalog (unbiased IDF + retains filtered history)
    item_docs = dict(_build_full_catalog_docs(use_cache=not bool(refresh_seed)))
    for item in all_candidates:
        key = (item['target_type'], int(item['id']))
        if key not in item_docs:
            doc = ' '.join(
                [
                    normalize_vi(item.get('title')),
                    normalize_vi(item.get('category_name')),
                    normalize_vi(item.get('village_name')),
                    normalize_vi(item.get('subtitle')),
                    normalize_vi(item.get('location')),
                ]
            ).strip()
            item_docs[key] = doc or 'localcraft'

    # 1. Fit TF-IDF Content-Based Model on full catalog
    tfidf_model = TfidfContentModel(item_docs)
    vocab_size = len(tfidf_model.vectorizer.vocabulary_) if tfidf_model.vectorizer else 0

    initial_query_text = ' '.join(
        list(initial.category_tokens)
        + [normalize_vi(p) for p in initial.provinces]
        + list(initial.activity_tokens)
    ).strip()
    tfidf_initial_map = tfidf_model.score_query_text(initial_query_text) if initial.has_initial else {}

    # 2. Multilingual Semantic Embedding Model on full Vietnamese catalog
    semantic_docs = dict(_build_full_catalog_semantic_docs(use_cache=not bool(refresh_seed)))
    for item in all_candidates:
        key = (item['target_type'], int(item['id']))
        if key not in semantic_docs:
            semantic_docs[key] = (
                f"{item.get('title') or ''}. {item.get('category_name') or ''}. "
                f"{item.get('village_name') or ''}, {item.get('location') or ''}."
            ).strip()

    sem_model = SemanticEmbeddingModel(semantic_docs, use_cache=not bool(refresh_seed))
    sem_active = sem_model.is_available
    sem_initial_map: dict[tuple[str, int], float] = {}
    sem_behavior_map: dict[tuple[str, int], float] = {}

    if sem_active and initial.has_initial:
        sem_query = _build_initial_semantic_query(initial)
        sem_initial_map = sem_model.score_query_text(sem_query)

    tfidf_behavior_map: dict[tuple[str, int], float] = {}
    cf_svd_map: dict[tuple[str, int], float] = {}
    cf_components = 0

    if initial.allow_behavior_personalization and behavior.has_behavior:
        tfidf_behavior_map = tfidf_model.score_behavior_centroid(
            behavior.item_weights,
            ' '.join(behavior.search_queries),
        )
        if sem_active:
            sem_behavior_map = sem_model.score_behavior_centroid(
                behavior.item_weights,
                ' '.join(behavior.raw_search_queries),
            )
        if user_id:
            cf_model = TruncatedSvdCfModel.get_or_fit(
                BEHAVIOR_WEIGHTS,
                TIME_DECAY_HALF_LIFE_DAYS,
                use_cache=not bool(refresh_seed),
            )
            cf_components = cf_model.n_components
            cf_svd_map = cf_model.predict_for_user(user_id)

    has_cf_signal = bool(cf_svd_map)

    for grp in items_groups:
        for item in grp:
            key = (item['target_type'], int(item['id']))
            s = item['scores']
            rule_init = float(s.get('initial', 0.0))
            rule_beh = float(s.get('behavior', 0.0))
            quality = float(s.get('quality', 0.0))

            tfidf_init = float(tfidf_initial_map.get(key, 0.0))
            tfidf_beh = float(tfidf_behavior_map.get(key, 0.0))
            sem_init = float(sem_initial_map.get(key, 0.0))
            sem_beh = float(sem_behavior_map.get(key, 0.0))
            cf_svd = float(cf_svd_map.get(key, 0.0))

            # Blend structured match + Semantic Embedding + TF-IDF Cosine for InitialScore
            if initial.has_initial:
                if sem_active:
                    blended_init = min(1.0, 0.45 * rule_init + 0.35 * sem_init + 0.20 * tfidf_init)
                else:
                    blended_init = min(1.0, 0.60 * rule_init + 0.40 * tfidf_init)
            else:
                blended_init = 0.0

            # Blend Semantic Behavior Centroid + TF-IDF Centroid + CF + Structured Affinity
            if initial.allow_behavior_personalization and behavior.has_behavior:
                if sem_active and has_cf_signal:
                    blended_beh = min(1.0, 0.35 * sem_beh + 0.20 * tfidf_beh + 0.30 * cf_svd + 0.15 * rule_beh)
                elif sem_active:
                    blended_beh = min(1.0, 0.45 * sem_beh + 0.25 * tfidf_beh + 0.30 * rule_beh)
                elif has_cf_signal:
                    blended_beh = min(1.0, 0.45 * tfidf_beh + 0.35 * cf_svd + 0.20 * rule_beh)
                else:
                    blended_beh = min(1.0, 0.65 * tfidf_beh + 0.35 * rule_beh)
                if key in behavior.owned_items:
                    blended_beh *= 0.45
                elif behavior.viewed_items.get(key, 0) >= 3:
                    blended_beh *= 0.80
            else:
                blended_beh = 0.0

            if alpha == 0.0 and beta == 0.0:
                hybrid = quality
            else:
                hybrid = min(1.0, alpha * blended_init + beta * blended_beh + 0.08 * quality)

            hybrid = round(
                min(1.0, hybrid + _explore_jitter(f'{key[0]}:{key[1]}:{refresh_seed}', bool(refresh_seed))),
                4,
            )

            # Enrich reason if collaborative filtering strongly recommends this item
            if cf_svd >= 0.45 and beta > 0 and 'nổi bật' in (item.get('reason') or '').lower():
                item['reason'] = 'Du khách có sở thích tương đồng với bạn cũng quan tâm mục này.'

            item['scores'] = {
                'hybrid': hybrid,
                'initial': round(blended_init, 4),
                'behavior': round(blended_beh, 4),
                'quality': round(quality, 4),
                'semantic_initial': round(sem_init, 4),
                'semantic_behavior': round(sem_beh, 4),
                'tfidf_initial': round(tfidf_init, 4),
                'tfidf_behavior': round(tfidf_beh, 4),
                'cf_svd': round(cf_svd, 4),
            }

        grp.sort(key=lambda x: x['scores']['hybrid'], reverse=True)

    return {
        'semantic_active': sem_active,
        'semantic_model': sem_model.model_name if sem_active else '',
        'semantic_dim': sem_model.embedding_dim if sem_active else 0,
        'tfidf_vocab_size': vocab_size,
        'cf_active': has_cf_signal,
        'cf_components': cf_components,
    }


def get_recommendations(
    user,
    *,
    section: str = 'personalized',
    limit: int = 8,
    page: int = 1,
    location: str = '',
    min_budget: Optional[float] = None,
    max_budget: Optional[float] = None,
    refresh: bool = False,
    log_impressions: bool = True,
) -> dict[str, Any]:
    """
    Main entrypoint for Hybrid ML Recommendation Engine (`hybrid-ml-v2`).
    section: 'personalized' | 'workshops' | 'products' | 'villages'
    """
    uid = user.user_id if (user and getattr(user, 'is_authenticated', False)) else None
    cache_ver = cache.get(_user_cache_version_key(uid)) or 1
    cache_key = (
        f'lc:rec:v{cache_ver}:{uid or "anon"}:{section}:{limit}:{page}:'
        f'{normalize_vi(location)}:{min_budget}:{max_budget}'
    )

    if not refresh:
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

    initial, behavior = build_user_profiles(user)
    alpha, beta = _compute_hybrid_weights(initial, behavior)
    refresh_seed = str(timezone.now().timestamp()) if refresh else ''

    # Determine personalization mode label for transparency
    if not uid:
        mode = 'cold_start_guest'
    elif not initial.allow_behavior_personalization:
        mode = 'initial_only_privacy' if initial.has_initial else 'popular_privacy'
    elif initial.has_initial and behavior.has_behavior:
        mode = 'hybrid'
    elif initial.has_initial:
        mode = 'initial_only'
    elif behavior.has_behavior:
        mode = 'behavior_only'
    else:
        mode = 'cold_start'

    meta = {
        'algorithm_version': ALGORITHM_VERSION,
        'models_used': ML_MODELS_USED,
        'mode': mode,
        'alpha': alpha,
        'beta': beta,
        'allow_behavior_personalization': initial.allow_behavior_personalization,
        'has_initial_preferences': initial.has_initial,
        'has_behavior_signals': behavior.has_behavior,
    }

    if section == 'workshops':
        all_items = _get_workshop_candidates(
            initial, behavior, alpha, beta,
            location_filter=location, min_budget_filter=min_budget, max_budget_filter=max_budget,
            refresh_seed=refresh_seed,
        )
        ml_stats = _apply_ml_rescoring([all_items], initial, behavior, alpha, beta, uid, refresh_seed)
        meta.update(ml_stats)
    elif section == 'products':
        all_items = _get_product_candidates(
            initial, behavior, alpha, beta,
            location_filter=location, min_budget_filter=min_budget, max_budget_filter=max_budget,
            refresh_seed=refresh_seed,
        )
        ml_stats = _apply_ml_rescoring([all_items], initial, behavior, alpha, beta, uid, refresh_seed)
        meta.update(ml_stats)
    elif section == 'villages':
        all_items = _get_village_candidates(
            initial, behavior, alpha, beta,
            location_filter=location, refresh_seed=refresh_seed,
        )
        ml_stats = _apply_ml_rescoring([all_items], initial, behavior, alpha, beta, uid, refresh_seed)
        meta.update(ml_stats)
    else:
        ws = _get_workshop_candidates(
            initial, behavior, alpha, beta,
            location_filter=location, min_budget_filter=min_budget, max_budget_filter=max_budget,
            refresh_seed=refresh_seed,
        )
        pr = _get_product_candidates(
            initial, behavior, alpha, beta,
            location_filter=location, min_budget_filter=min_budget, max_budget_filter=max_budget,
            refresh_seed=refresh_seed,
        )
        vi = _get_village_candidates(
            initial, behavior, alpha, beta,
            location_filter=location, refresh_seed=refresh_seed,
        )
        ml_stats = _apply_ml_rescoring([ws, pr, vi], initial, behavior, alpha, beta, uid, refresh_seed)
        meta.update(ml_stats)
        allowed_types = _allowed_types_from_activities(initial)
        for_you = _diversify_mixed_feed(
            ws if 'WORKSHOP' in allowed_types else [],
            pr if 'PRODUCT' in allowed_types else [],
            vi if 'VILLAGE' in allowed_types else [],
            limit=limit,
        )
        result = {
            'meta': meta,
            'for_you': for_you,
            'workshops': ws[:limit],
            'products': pr[:limit],
            'villages': vi[:limit],
            'totals': {
                'for_you': len(for_you),
                'workshops': len(ws),
                'products': len(pr),
                'villages': len(vi),
            },
        }
        if log_impressions:
            _log_impressions(user, 'personalized', for_you, alpha, beta)
        if not refresh:
            cache.set(cache_key, result, timeout=CACHE_TTL_SECONDS)
        return result

    total = len(all_items)
    safe_page = max(1, int(page))
    safe_limit = max(1, min(int(limit), 50))
    start = (safe_page - 1) * safe_limit
    paged_items = all_items[start : start + safe_limit]

    result = {
        'meta': meta,
        'section': section,
        'results': paged_items,
        'pagination': {
            'page': safe_page,
            'limit': safe_limit,
            'total': total,
            'total_pages': max(1, math.ceil(total / safe_limit)),
        },
    }
    if log_impressions:
        _log_impressions(user, section, paged_items, alpha, beta)
    if not refresh:
        cache.set(cache_key, result, timeout=CACHE_TTL_SECONDS)
    return result


def evaluate_recommendations_metrics(
    recommended_ids: list[tuple[str, int]],
    relevant_ids: set[tuple[str, int]],
    k: int = 5,
) -> dict[str, float]:
    """
    Standard IR offline evaluation helper computing Precision@K, Recall@K, F1@K, NDCG@K, HitRate@K.
    Precision@K strictly divides by K (not len(top_k)) to prevent inflation when fewer than K items are returned.
    """
    if k <= 0:
        return {
            'precision_at_k': 0.0,
            'recall_at_k': 0.0,
            'f1_at_k': 0.0,
            'ndcg_at_k': 0.0,
            'hit_rate_at_k': 0.0,
        }
    top_k = recommended_ids[:k]
    if not top_k:
        return {
            'precision_at_k': 0.0,
            'recall_at_k': 0.0,
            'f1_at_k': 0.0,
            'ndcg_at_k': 0.0,
            'hit_rate_at_k': 0.0,
        }
    hits = sum(1 for item in top_k if item in relevant_ids)
    precision = hits / float(k)
    recall = hits / float(len(relevant_ids)) if relevant_ids else 0.0
    f1 = (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    dcg = sum((1.0 / math.log2(idx + 2)) for idx, item in enumerate(top_k) if item in relevant_ids)
    idcg = sum((1.0 / math.log2(idx + 2)) for idx in range(min(k, len(relevant_ids))))
    ndcg = (dcg / idcg) if idcg > 0 else 0.0
    hit_rate = 1.0 if hits > 0 else 0.0
    return {
        'precision_at_k': round(precision, 4),
        'recall_at_k': round(recall, 4),
        'f1_at_k': round(f1, 4),
        'ndcg_at_k': round(ndcg, 4),
        'hit_rate_at_k': round(hit_rate, 4),
    }
