"""
Unit Tests for LocalCraft AI Recommendation Experimental Evaluation Framework.
Covers Popularity-Based scoring, weight validation, Precision@5, Relative Improvement,
Temporal Leave-Last-K-Out zero-leakage splitting, and 7-point synthetic data validation.
"""

from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone as dt_tz

from apps.recommendations.evaluation.metrics import (
    UserEvaluationResult,
    compute_comparison_summary,
    compute_precision_at_k,
    compute_relative_improvement,
)
from apps.recommendations.evaluation.popularity import (
    PopularityItem,
    PopularityWeights,
    rank_by_popularity,
)
from apps.recommendations.evaluation.runner import _temporal_leave_last_k_out
from apps.recommendations.evaluation.synthetic_data import (
    EvalCatalogItem,
    EvalInteractionEvent,
    EvalUserProfile,
    SyntheticDatasetBundle,
    validate_synthetic_dataset,
)


class PopularityScoringTests(unittest.TestCase):
    def test_weights_must_sum_to_one(self):
        w = PopularityWeights(0.40, 0.25, 0.15, 0.20)
        self.assertAlmostEqual(sum(w.to_dict().values()), 1.0)

        with self.assertRaises(ValueError):
            PopularityWeights(0.50, 0.25, 0.15, 0.20)

        with self.assertRaises(ValueError):
            PopularityWeights(-0.10, 0.50, 0.30, 0.30)

    def test_popularity_ranking_and_type_isolation(self):
        candidates = [
            PopularityItem(1, 'PRODUCT', 'Ấm chén Bát Tràng', 'Gốm sứ', 'Hà Nội', 450000, 10, 8, 5, 4.8),
            PopularityItem(2, 'PRODUCT', 'Khăn lụa Vạn Phúc', 'Lụa dệt', 'Hà Nội', 380000, 2, 2, 1, 4.0),
            PopularityItem(3, 'PRODUCT', 'Đèn đất nung Thanh Hà', 'Gốm sứ', 'Quảng Nam', 310000, 0, 0, 0, None),
            PopularityItem(4, 'PRODUCT', 'Hết hàng', 'Gốm sứ', 'Hà Nội', 200000, 99, 99, 99, 5.0, is_eligible=False),
            PopularityItem(10, 'WORKSHOP', 'Workshop Gốm', 'Gốm sứ', 'Hà Nội', 300000, 50, 40, 20, 5.0),
        ]

        top_products, meta = rank_by_popularity(candidates, item_type='PRODUCT', top_k=5)
        self.assertEqual(meta['eligible_count'], 3)
        # Ineligible product #4 and WORKSHOP #10 must be excluded
        ids = [r['item_id'] for r in top_products]
        self.assertEqual(ids, [1, 2, 3])
        # Top item (max across all 4 signals, rating 4.8/5=0.96): 0.40*1 + 0.25*1 + 0.15*1 + 0.20*0.96 = 0.992
        self.assertAlmostEqual(top_products[0]['popularity_score'], 0.992, places=4)

    def test_missing_signal_renormalization(self):
        # Reviews & average_rating unavailable (0 / None) -> purchase (0.40) and favorite (0.25) re-normalize to 1.0
        candidates = [
            PopularityItem(1, 'WORKSHOP', 'WS A', 'Gốm sứ', 'Hà Nội', 300000, 5, 4, 0, None),
            PopularityItem(2, 'WORKSHOP', 'WS B', 'Gốm sứ', 'Hà Nội', 300000, 0, 0, 0, None),
        ]
        ranked, meta = rank_by_popularity(candidates, item_type='WORKSHOP', top_k=5)
        self.assertEqual(meta['available_signals'], ['purchase_or_booking', 'favorite'])
        self.assertAlmostEqual(sum(meta['effective_weights'].values()), 1.0, places=3)
        self.assertAlmostEqual(ranked[0]['popularity_score'], 1.0, places=4)
        self.assertAlmostEqual(ranked[1]['popularity_score'], 0.0, places=4)


class PrecisionAndComparisonMetricsTests(unittest.TestCase):
    def test_precision_at_5_fixed_denominator_and_dedup(self):
        p5, hits = compute_precision_at_k([10, 20, 30, 40, 50, 60], {20, 40, 60}, k=5)
        self.assertEqual(hits, [20, 40])
        self.assertAlmostEqual(p5, 0.4, places=6)

        # Fewer than 5 candidates still uses fixed denominator 5
        p5_short, hits_short = compute_precision_at_k([10, 20], {10, 20}, k=5)
        self.assertEqual(hits_short, [10, 20])
        self.assertAlmostEqual(p5_short, 0.4, places=6)

        # Duplicates in recommendation list are ignored
        p5_dup, hits_dup = compute_precision_at_k([10, 10, 10, 20, 30], {10}, k=5)
        self.assertEqual(hits_dup, [10])
        self.assertAlmostEqual(p5_dup, 0.2, places=6)

    def test_relative_improvement(self):
        self.assertEqual(compute_relative_improvement(0.30, 0.20), 50.0)
        self.assertEqual(compute_relative_improvement(0.10, 0.20), -50.0)
        self.assertIsNone(compute_relative_improvement(0.20, 0.0))

    def test_comparison_summary_aggregation(self):
        rows = [
            UserEvaluationResult(1, 'u1', 'PRODUCT', 10, [1, 2], [1, 3, 4, 5, 6], [], [3, 4, 5, 6, 7], [], [1], [], 0.2, 0.0),
            UserEvaluationResult(2, 'u2', 'PRODUCT', 4, [2], [2, 3, 4, 5], [], [2, 4, 5, 6], [], [2], [2], 0.2, 0.2),
        ]
        s = compute_comparison_summary(rows, mode='synthetic', item_type='PRODUCT', total_catalog_size=10, k=5)
        self.assertEqual(s.evaluated_users, 2)
        self.assertEqual(s.users_with_at_least_k_candidates, 1)
        self.assertEqual(s.candidate_coverage_rate, 50.0)
        self.assertAlmostEqual(s.avg_ai_precision_at_k, 0.2, places=4)
        self.assertAlmostEqual(s.avg_popularity_precision_at_k, 0.1, places=4)
        self.assertAlmostEqual(s.absolute_difference, 0.1, places=4)
        self.assertEqual(s.relative_improvement_pct, 100.0)
        self.assertEqual(s.ai_wins, 1)
        self.assertEqual(s.popularity_wins, 0)
        self.assertEqual(s.ties, 1)


class ZeroLeakageAndValidationTests(unittest.TestCase):
    def test_temporal_leave_last_k_out_split_is_disjoint_and_chronological(self):
        ts_map = {
            1: {101: 100.0, 102: 200.0, 103: 300.0, 104: 400.0},
            2: {201: 50.0},  # Only 1 item -> skipped
        }
        splits = _temporal_leave_last_k_out(ts_map, holdout_ratio=0.25)
        self.assertIn(1, splits)
        self.assertNotIn(2, splits)
        train_ids, test_ids = splits[1]
        self.assertEqual(train_ids, {101, 102, 103})
        self.assertEqual(test_ids, {104})
        self.assertEqual(train_ids & test_ids, set())

    def test_7_point_synthetic_validation(self):
        now = datetime.now(dt_tz.utc)
        villages = {1: {'village_id': 1, 'village_name': 'Làng Gốm Bát Tràng', 'province': 'Hà Nội', 'is_synthetic': False}}
        products = [
            EvalCatalogItem(1, 'PRODUCT', 'Ấm trà Bát Tràng', 'Gốm sứ', 'Mô tả', 1, 'Làng Gốm Bát Tràng', 'Hà Nội', 450000.0),
            EvalCatalogItem(2, 'PRODUCT', 'Bình hoa Bát Tràng', 'Gốm sứ', 'Mô tả', 1, 'Làng Gốm Bát Tràng', 'Hà Nội', 650000.0),
        ]
        workshops = [
            EvalCatalogItem(10, 'WORKSHOP', 'Workshop Vuốt Gốm', 'Gốm sứ', 'Mô tả', 1, 'Làng Gốm Bát Tràng', 'Hà Nội', 300000.0),
            EvalCatalogItem(11, 'WORKSHOP', 'Workshop Vẽ Men Lam', 'Gốm sứ', 'Mô tả', 1, 'Làng Gốm Bát Tràng', 'Hà Nội', 350000.0),
        ]
        users = [
            EvalUserProfile(90001, 'U1', ['Gốm sứ'], ['Workshop'], ['Hà Nội'], 200000.0, 800000.0),
            EvalUserProfile(90002, 'U2', ['Gốm sứ'], ['Mua sắm'], ['Hà Nội'], 200000.0, 800000.0),
        ]
        interactions = [
            EvalInteractionEvent(90001, 'PRODUCT', 1, 'PURCHASE', now - timedelta(days=5)),
            EvalInteractionEvent(90001, 'PRODUCT', 2, 'VIEW', now - timedelta(days=2)),
            EvalInteractionEvent(90001, 'WORKSHOP', 10, 'BOOKING', now - timedelta(days=4)),
            EvalInteractionEvent(90001, 'WORKSHOP', 11, 'FAVORITE', now - timedelta(days=1)),
            EvalInteractionEvent(90002, 'PRODUCT', 1, 'FAVORITE', now - timedelta(days=6)),
            EvalInteractionEvent(90002, 'PRODUCT', 2, 'PURCHASE', now - timedelta(days=3)),
            EvalInteractionEvent(90002, 'PRODUCT', 1, 'VIEW', now - timedelta(days=1)),
            EvalInteractionEvent(90002, 'WORKSHOP', 10, 'VIEW', now - timedelta(days=5)),
            EvalInteractionEvent(90002, 'WORKSHOP', 11, 'BOOKING', now - timedelta(days=2)),
        ]
        bundle = SyntheticDatasetBundle(
            seed=42,
            data_source='test',
            villages=villages,
            products=products,
            workshops=workshops,
            users=users,
            interactions=interactions,
            provenance={},
            validation_report={},
        )
        report = validate_synthetic_dataset(bundle)
        self.assertTrue(report['all_passed'], msg=f"Validation issues: {report}")
