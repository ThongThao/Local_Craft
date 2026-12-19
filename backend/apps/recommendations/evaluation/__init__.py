"""
LocalCraft AI Recommendation Experimental Evaluation Framework.

Strictly read-only against production MySQL tables and separated from
production recommendation logic (`engine.py` / `ml_models.py`).
"""

from .metrics import (
    ComparisonSummary,
    UserEvaluationResult,
    compute_comparison_summary,
    compute_precision_at_k,
    compute_relative_improvement,
)
from .popularity import (
    DEFAULT_POPULARITY_WEIGHTS,
    PopularityItem,
    PopularityWeights,
    rank_by_popularity,
)

__all__ = [
    'ComparisonSummary',
    'DEFAULT_POPULARITY_WEIGHTS',
    'PopularityItem',
    'PopularityWeights',
    'UserEvaluationResult',
    'compute_comparison_summary',
    'compute_precision_at_k',
    'compute_relative_improvement',
    'rank_by_popularity',
]
