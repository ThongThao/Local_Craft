"""
Precision@K and Comparative Evaluation Metrics for LocalCraft Recommendation Experiments.

Fixed-denominator standard Precision@5:
    Precision@5(user) = |Top5(user) ∩ Relevant(user)| / 5

Handles users with fewer than 5 eligible candidates consistently using denominator 5
and reports candidate_coverage separately.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Optional, Sequence


@dataclass
class UserEvaluationResult:
    user_id: int
    user_label: str
    item_type: str  # 'PRODUCT' or 'WORKSHOP'
    eligible_candidate_count: int
    relevant_item_ids: list[int]
    ai_top_k_ids: list[int]
    ai_top_k_names: list[str]
    popularity_top_k_ids: list[int]
    popularity_top_k_names: list[str]
    ai_relevant_hits: list[int]
    popularity_relevant_hits: list[int]
    ai_precision_at_k: float
    popularity_precision_at_k: float
    is_synthetic: bool = False
    user_profile_summary: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class ComparisonSummary:
    mode: str  # 'real' or 'synthetic'
    item_type: str  # 'PRODUCT' or 'WORKSHOP'
    k: int
    evaluated_users: int
    users_with_at_least_k_candidates: int
    candidate_coverage_rate: float
    avg_eligible_candidates: float
    avg_ai_precision_at_k: float
    avg_popularity_precision_at_k: float
    absolute_difference: float
    relative_improvement_pct: Optional[float]
    ai_wins: int
    popularity_wins: int
    ties: int
    ai_catalog_coverage_pct: float
    popularity_catalog_coverage_pct: float

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def compute_precision_at_k(
    recommended_ids: Sequence[int],
    relevant_ids: set[int],
    k: int = 5,
) -> tuple[float, list[int]]:
    """
    Compute standard Precision@K with fixed denominator K (default K=5).
    Deduplicates recommended_ids while preserving ranking order.
    """
    if k <= 0:
        raise ValueError(f'k must be positive, got {k}')

    seen: set[int] = set()
    top_k: list[int] = []
    for item_id in recommended_ids:
        if item_id not in seen:
            seen.add(item_id)
            top_k.append(item_id)
        if len(top_k) >= k:
            break

    hits = [item_id for item_id in top_k if item_id in relevant_ids]
    precision = len(hits) / float(k)
    return round(precision, 6), hits


def compute_relative_improvement(
    ai_score: float,
    baseline_score: float,
) -> Optional[float]:
    """
    Relative Improvement (%) = (AI - Popularity) / Popularity * 100.
    Returns None when baseline_score == 0 to avoid division by zero.
    """
    if baseline_score <= 0.0:
        return None
    return round(((ai_score - baseline_score) / baseline_score) * 100.0, 2)


def compute_comparison_summary(
    user_results: Sequence[UserEvaluationResult],
    *,
    mode: str,
    item_type: str,
    total_catalog_size: int,
    k: int = 5,
) -> ComparisonSummary:
    n = len(user_results)
    if n == 0:
        return ComparisonSummary(
            mode=mode,
            item_type=item_type,
            k=k,
            evaluated_users=0,
            users_with_at_least_k_candidates=0,
            candidate_coverage_rate=0.0,
            avg_eligible_candidates=0.0,
            avg_ai_precision_at_k=0.0,
            avg_popularity_precision_at_k=0.0,
            absolute_difference=0.0,
            relative_improvement_pct=None,
            ai_wins=0,
            popularity_wins=0,
            ties=0,
            ai_catalog_coverage_pct=0.0,
            popularity_catalog_coverage_pct=0.0,
        )

    avg_ai = sum(r.ai_precision_at_k for r in user_results) / float(n)
    avg_pop = sum(r.popularity_precision_at_k for r in user_results) / float(n)
    abs_diff = avg_ai - avg_pop
    rel_imp = compute_relative_improvement(avg_ai, avg_pop)

    at_least_k = sum(1 for r in user_results if r.eligible_candidate_count >= k)
    avg_cands = sum(r.eligible_candidate_count for r in user_results) / float(n)

    ai_wins = sum(1 for r in user_results if r.ai_precision_at_k > r.popularity_precision_at_k)
    pop_wins = sum(1 for r in user_results if r.popularity_precision_at_k > r.ai_precision_at_k)
    ties = n - ai_wins - pop_wins

    ai_covered = {iid for r in user_results for iid in r.ai_top_k_ids[:k]}
    pop_covered = {iid for r in user_results for iid in r.popularity_top_k_ids[:k]}
    denom = float(total_catalog_size) if total_catalog_size > 0 else 1.0

    return ComparisonSummary(
        mode=mode,
        item_type=item_type,
        k=k,
        evaluated_users=n,
        users_with_at_least_k_candidates=at_least_k,
        candidate_coverage_rate=round(at_least_k / float(n) * 100.0, 2),
        avg_eligible_candidates=round(avg_cands, 2),
        avg_ai_precision_at_k=round(avg_ai, 4),
        avg_popularity_precision_at_k=round(avg_pop, 4),
        absolute_difference=round(abs_diff, 4),
        relative_improvement_pct=rel_imp,
        ai_wins=ai_wins,
        popularity_wins=pop_wins,
        ties=ties,
        ai_catalog_coverage_pct=round(len(ai_covered) / denom * 100.0, 2),
        popularity_catalog_coverage_pct=round(len(pop_covered) / denom * 100.0, 2),
    )
