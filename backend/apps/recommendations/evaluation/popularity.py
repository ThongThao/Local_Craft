"""
Popularity-Based Recommendation Baseline for LocalCraft Evaluation.

Calculates a normalized weighted popularity score for eligible candidate items:
    PopularityScore(i) =
        w_purchase * NormalizedPurchaseOrBookingCount(i)
      + w_favorite * NormalizedFavoriteCount(i)
      + w_review   * NormalizedReviewCount(i)
      + w_rating   * NormalizedAverageRating(i)

Default weights: 0.40, 0.25, 0.15, 0.20 (configurable, must sum to 1.0).
Applies the exact same mandatory eligibility filters as AI Recommendation and
ranks Handmade Products and Craft Workshops strictly separately.
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from typing import Any, Optional, Sequence

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PopularityWeights:
    purchase_or_booking: float = 0.40
    favorite: float = 0.25
    review_count: float = 0.15
    average_rating: float = 0.20

    def __post_init__(self) -> None:
        values = (
            self.purchase_or_booking,
            self.favorite,
            self.review_count,
            self.average_rating,
        )
        if any(v < 0.0 for v in values):
            raise ValueError('Popularity weights must be non-negative.')
        total = sum(values)
        if not math.isclose(total, 1.0, rel_tol=1e-6, abs_tol=1e-6):
            raise ValueError(f'Popularity weights must sum to 1.0 (got {total:.6f}).')

    def to_dict(self) -> dict[str, float]:
        return {
            'purchase_or_booking': self.purchase_or_booking,
            'favorite': self.favorite,
            'review_count': self.review_count,
            'average_rating': self.average_rating,
        }


DEFAULT_POPULARITY_WEIGHTS = PopularityWeights()


@dataclass(frozen=True)
class PopularityItem:
    """
    Canonical representation of an eligible candidate item (PRODUCT or WORKSHOP)
    with train-only popularity signals (zero held-out leakage).
    """

    item_id: int
    item_type: str  # 'PRODUCT' or 'WORKSHOP'
    name: str
    category: str
    location: str
    price: float
    purchase_or_booking_count: float = 0.0
    favorite_count: float = 0.0
    review_count: float = 0.0
    average_rating: Optional[float] = None
    is_eligible: bool = True
    is_synthetic: bool = False


def _min_max_normalize(values: Sequence[float]) -> list[float]:
    """
    Normalize non-negative numerical values into [0, 1].
    - If all values are 0, returns all 0.0 (signal unavailable/empty).
    - If max == min > 0 (all items tied at a positive value), returns 1.0 for each.
    - Otherwise uses standard (v - min) / (max - min) scaling.
    """
    if not values:
        return []
    lo = min(values)
    hi = max(values)
    if hi <= 0.0:
        return [0.0 for _ in values]
    if math.isclose(hi, lo, rel_tol=1e-9, abs_tol=1e-9):
        return [1.0 for _ in values]
    span = hi - lo
    return [max(0.0, min(1.0, (v - lo) / span)) for v in values]


def rank_by_popularity(
    candidates: Sequence[PopularityItem],
    *,
    item_type: str,
    weights: PopularityWeights = DEFAULT_POPULARITY_WEIGHTS,
    top_k: int = 5,
    min_budget: Optional[float] = None,
    max_budget: Optional[float] = None,
    location_matcher=None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """
    Rank eligible candidate items of a SINGLE item_type ('PRODUCT' or 'WORKSHOP')
    by weighted normalized popularity score in descending order and return Top-K.

    Signal unavailability policy:
    - If a signal has no positive values across all eligible candidates, its normalized
      contribution is 0.0 and active weights of available signals are re-normalized so
      the effective weights still sum to 1.0 (or 0.0 if all four signals are absent).
    - Average rating is scaled on [0, 5] -> [0, 1] when present, and 0.0 when None.
    """
    expected_type = item_type.upper().strip()
    if expected_type not in ('PRODUCT', 'WORKSHOP'):
        raise ValueError(f"item_type must be 'PRODUCT' or 'WORKSHOP', got {item_type!r}")

    eligible: list[PopularityItem] = []
    for item in candidates:
        if item.item_type.upper() != expected_type:
            continue
        if not item.is_eligible:
            continue
        if min_budget is not None and item.price < min_budget:
            continue
        if max_budget is not None and item.price > max_budget:
            continue
        if location_matcher is not None and not location_matcher(item.location):
            continue
        eligible.append(item)

    if not eligible:
        return [], {
            'item_type': expected_type,
            'eligible_count': 0,
            'available_signals': [],
            'effective_weights': weights.to_dict(),
        }

    raw_purchases = [max(0.0, float(it.purchase_or_booking_count or 0.0)) for it in eligible]
    raw_favorites = [max(0.0, float(it.favorite_count or 0.0)) for it in eligible]
    raw_reviews = [max(0.0, float(it.review_count or 0.0)) for it in eligible]
    raw_ratings = [
        max(0.0, min(5.0, float(it.average_rating))) / 5.0
        if it.average_rating is not None and it.average_rating > 0
        else 0.0
        for it in eligible
    ]

    norm_purchases = _min_max_normalize(raw_purchases)
    norm_favorites = _min_max_normalize(raw_favorites)
    norm_reviews = _min_max_normalize(raw_reviews)
    # Average rating is already naturally bounded in [0, 1] via rating / 5.0
    norm_ratings = raw_ratings

    signal_flags = {
        'purchase_or_booking': any(v > 0.0 for v in raw_purchases),
        'favorite': any(v > 0.0 for v in raw_favorites),
        'review_count': any(v > 0.0 for v in raw_reviews),
        'average_rating': any(v > 0.0 for v in raw_ratings),
    }

    raw_w = weights.to_dict()
    available_w_sum = sum(w for key, w in raw_w.items() if signal_flags[key])
    if available_w_sum > 0.0:
        eff_w = {
            key: (w / available_w_sum if signal_flags[key] else 0.0)
            for key, w in raw_w.items()
        }
    else:
        eff_w = {key: 0.0 for key in raw_w}

    scored: list[dict[str, Any]] = []
    for idx, item in enumerate(eligible):
        score = (
            eff_w['purchase_or_booking'] * norm_purchases[idx]
            + eff_w['favorite'] * norm_favorites[idx]
            + eff_w['review_count'] * norm_reviews[idx]
            + eff_w['average_rating'] * norm_ratings[idx]
        )
        scored.append(
            {
                'item_id': item.item_id,
                'item_type': expected_type,
                'name': item.name,
                'category': item.category,
                'location': item.location,
                'price': item.price,
                'popularity_score': round(float(score), 6),
                'signals': {
                    'purchase_or_booking': raw_purchases[idx],
                    'favorite': raw_favorites[idx],
                    'review_count': raw_reviews[idx],
                    'average_rating': round(float(item.average_rating or 0.0), 2),
                },
                'normalized_signals': {
                    'purchase_or_booking': round(norm_purchases[idx], 4),
                    'favorite': round(norm_favorites[idx], 4),
                    'review_count': round(norm_reviews[idx], 4),
                    'average_rating': round(norm_ratings[idx], 4),
                },
            }
        )

    # Deterministic descending sort (tie-break by purchase count, average rating, item_id)
    scored.sort(
        key=lambda row: (
            -row['popularity_score'],
            -row['signals']['purchase_or_booking'],
            -row['signals']['average_rating'],
            row['item_id'],
        )
    )

    meta = {
        'item_type': expected_type,
        'eligible_count': len(eligible),
        'available_signals': [k for k, ok in signal_flags.items() if ok],
        'effective_weights': {k: round(v, 4) for k, v in eff_w.items()},
    }
    return scored[: max(0, int(top_k))], meta
