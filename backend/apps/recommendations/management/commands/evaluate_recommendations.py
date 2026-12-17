"""
Independent Zero-Leakage Offline Benchmark for LocalCraft Recommendation Models.

Evaluates 4 models on the EXACT SAME held-out behavioral Ground Truth & unseen candidate pool:
1. Popularity-Based (Baseline)
2. Content-Based (Full-Catalog TF-IDF Cosine Similarity)
3. Collaborative Filtering (Regularized TruncatedSVD + Top-N Normalized Item-CF)
4. Hybrid (`hybrid-ml-v2`: Initial + TF-IDF + CF + Quality)

Zero-Leakage Guarantees:
- Ground Truth is strictly held-out real behavioral interactions (Temporal Leave-Last-K-Out),
  NEVER generated from engine filter rules (`_matches_*_criterion`).
- Held-out test pairs are excluded from TruncatedSvdCfModel, BehaviorProfile, and Popularity counts.
- Items already seen in each user's Train split are removed from the candidate pool before ranking.
- `log_impressions` is NEVER triggered during offline evaluation.

Usage:
    python manage.py evaluate_recommendations
"""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Any

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.accounts.models import User
from apps.bookings.models import WorkshopBooking
from apps.orders.models import Order, OrderItem
from apps.products.models import Product
from apps.recommendations.engine import (
    ALGORITHM_VERSION,
    BEHAVIOR_WEIGHTS,
    TIME_DECAY_HALF_LIFE_DAYS,
    _build_full_catalog_docs,
    _build_full_catalog_semantic_docs,
    _build_initial_semantic_query,
    _compute_hybrid_weights,
    _score_behavior_match,
    _score_initial_match,
    build_user_profiles,
    evaluate_recommendations_metrics,
    normalize_vi,
)
from apps.recommendations.ml_models import (
    ItemKey,
    SemanticEmbeddingModel,
    TfidfContentModel,
    TruncatedSvdCfModel,
)
from apps.recommendations.models import (
    Favorite,
    RecommendationFeedback,
    RecommendationLog,
    UserInteraction,
)
from apps.reviews.models import Review
from apps.villages.models import CraftVillage
from apps.workshops.models import Workshop


def _compute_ap_and_rr(recommended: list[ItemKey], relevant: set[ItemKey], k: int) -> tuple[float, float]:
    """Compute Average Precision@K (AP@K) and Reciprocal Rank@K (RR@K)."""
    top_k = recommended[:k]
    hits = 0
    prec_sum = 0.0
    rr = 0.0
    for idx, item in enumerate(top_k, start=1):
        if item in relevant:
            hits += 1
            prec_sum += hits / float(idx)
            if rr == 0.0:
                rr = 1.0 / float(idx)
    denom = min(k, len(relevant))
    ap = (prec_sum / float(denom)) if denom > 0 else 0.0
    return ap, rr


class Command(BaseCommand):
    help = 'Run zero-leakage Temporal Hold-out 4-model benchmark (Popularity vs Content vs CF vs Hybrid).'

    def add_arguments(self, parser):
        parser.add_argument(
            '--holdout-ratio',
            type=float,
            default=0.25,
            help='Fraction of each user interactions held out for Test (default: 0.25, min 1 item).',
        )

    def handle(self, *args, **options):
        holdout_ratio = max(0.1, min(0.5, float(options['holdout_ratio'])))
        self.stdout.write(
            self.style.MIGRATE_HEADING(
                f'=== LocalCraft Independent Zero-Leakage 4-Model Benchmark ({ALGORITHM_VERSION}) ==='
            )
        )

        # 1. Load Full Eligible Public Catalog
        products = list(
            Product.objects.filter(
                status=Product.ProductStatus.APPROVED,
                village__status=CraftVillage.VillageStatus.ACTIVE,
            ).select_related('category', 'village')
        )
        workshops = list(
            Workshop.objects.filter(
                status=Workshop.WorkshopStatus.APPROVED,
                village__status=CraftVillage.VillageStatus.ACTIVE,
            ).select_related('category', 'village')
        )
        villages = list(
            CraftVillage.objects.filter(status=CraftVillage.VillageStatus.ACTIVE).select_related('detail')
        )

        catalog_meta: dict[ItemKey, dict[str, Any]] = {}
        for p in products:
            cat = p.category.category_name if p.category_id else ''
            prov = p.village.province if p.village_id else ''
            vname = p.village.village_name if p.village_id else ''
            catalog_meta[('PRODUCT', p.product_id)] = {
                'target_type': 'PRODUCT',
                'id': p.product_id,
                'category_name': cat,
                'village_id': p.village_id,
                'province': prov,
                'price': float(p.base_price or 0),
                'blob': f'{p.product_name} {cat} {vname} {prov}',
            }
        for w in workshops:
            cat = w.category.category_name if w.category_id else ''
            prov = w.village.province if w.village_id else ''
            vname = w.village.village_name if w.village_id else ''
            catalog_meta[('WORKSHOP', w.workshop_id)] = {
                'target_type': 'WORKSHOP',
                'id': w.workshop_id,
                'category_name': cat,
                'village_id': w.village_id,
                'province': prov,
                'price': float(w.price_per_person or 0),
                'blob': f'{w.workshop_name} {cat} {vname} {prov}',
            }
        for v in villages:
            detail = getattr(v, 'detail', None)
            spec = (detail.craft_specialty if detail else '') or ''
            tagline = (detail.tagline if detail else '') or ''
            catalog_meta[('VILLAGE', v.village_id)] = {
                'target_type': 'VILLAGE',
                'id': v.village_id,
                'category_name': spec,
                'village_id': v.village_id,
                'province': v.province or '',
                'price': None,
                'blob': f'{v.village_name} {spec} {tagline} {v.description or ""} {v.province or ""}',
            }

        catalog_keys = set(catalog_meta.keys())
        universe_size = len(catalog_keys)

        # 2. Collect real user behavioral history with timestamps (strictly inside active catalog)
        # Priority/timestamp map: user_id -> item_key -> (latest_ts, strength)
        user_events: dict[int, dict[ItemKey, tuple[float, float]]] = defaultdict(dict)

        def record_event(uid: int, key: ItemKey, dt, strength: float):
            if not uid or key not in catalog_keys:
                return
            ts = dt.timestamp() if dt else 0.0
            prev = user_events[uid].get(key)
            if prev is None or ts > prev[0] or (ts == prev[0] and strength > prev[1]):
                user_events[uid][key] = (ts, max(strength, prev[1] if prev else 0.0))

        for uid, t_type, t_id, action, dt in UserInteraction.objects.filter(
            user_id__isnull=False, target_id__gt=0
        ).values_list('user_id', 'target_type', 'target_id', 'action_type', 'created_at'):
            record_event(int(uid), (t_type, int(t_id)), dt, BEHAVIOR_WEIGHTS.get(action, 1.0))

        for uid, t_type, t_id, dt in Favorite.objects.values_list(
            'user_id', 'target_type', 'target_id', 'created_at'
        ):
            record_event(int(uid), (t_type, int(t_id)), dt, 3.0)

        for uid, ws_id, dt in WorkshopBooking.objects.filter(
            status__in=[WorkshopBooking.BookingStatus.CONFIRMED, WorkshopBooking.BookingStatus.CHECKED_IN]
        ).values_list('user_id', 'session__workshop_id', 'created_at'):
            if uid and ws_id:
                record_event(int(uid), ('WORKSHOP', int(ws_id)), dt, 5.0)

        for uid, prod_id, dt in OrderItem.objects.exclude(
            order__status=Order.OrderStatus.CANCELLED
        ).values_list('order__user_id', 'variant__product_id', 'created_at'):
            if uid and prod_id:
                record_event(int(uid), ('PRODUCT', int(prod_id)), dt, 5.0)

        for uid, prod_id, ws_id, dt in Review.objects.filter(
            status=Review.ReviewStatus.VISIBLE, rating__gte=4
        ).values_list('user_id', 'product_id', 'booking__session__workshop_id', 'created_at'):
            if uid and prod_id:
                record_event(int(uid), ('PRODUCT', int(prod_id)), dt, 4.0)
            elif uid and ws_id:
                record_event(int(uid), ('WORKSHOP', int(ws_id)), dt, 4.0)

        # 3. Temporal Leave-Last-K-Out Split per user (users with >= 2 distinct catalog items)
        splits: dict[int, tuple[set[ItemKey], set[ItemKey]]] = {}
        exclude_pairs: set[tuple[int, ItemKey]] = set()
        for uid, item_map in sorted(user_events.items()):
            if len(item_map) < 2:
                continue
            # Sort oldest -> newest (deterministic tie-break on item_key)
            ordered = sorted(item_map.items(), key=lambda kv: (kv[1][0], kv[0]))
            n_test = max(1, int(round(len(ordered) * holdout_ratio)))
            if n_test >= len(ordered):
                n_test = len(ordered) - 1
            train_items = {k for k, _ in ordered[:-n_test]}
            test_items = {k for k, _ in ordered[-n_test:]}
            splits[uid] = (train_items, test_items)
            for tk in test_items:
                exclude_pairs.add((uid, tk))

        if not splits:
            self.stdout.write(self.style.WARNING('Not enough multi-item user interactions for hold-out evaluation.'))
            return

        # 4. Fit Train-Only Popularity, Full-Catalog TF-IDF, and Train-Only CF Model (ZERO LEAKAGE)
        pop_counts: dict[ItemKey, float] = defaultdict(float)
        for uid, prod_id, qty in OrderItem.objects.exclude(
            order__status=Order.OrderStatus.CANCELLED
        ).values_list('order__user_id', 'variant__product_id', 'quantity'):
            if uid and prod_id and (int(uid), ('PRODUCT', int(prod_id))) not in exclude_pairs:
                pop_counts[('PRODUCT', int(prod_id))] += float(qty or 1)
        for uid, ws_id in WorkshopBooking.objects.filter(
            status__in=[WorkshopBooking.BookingStatus.CONFIRMED, WorkshopBooking.BookingStatus.CHECKED_IN]
        ).values_list('user_id', 'session__workshop_id'):
            if uid and ws_id and (int(uid), ('WORKSHOP', int(ws_id))) not in exclude_pairs:
                pop_counts[('WORKSHOP', int(ws_id))] += 1.0
        for uid, t_type, t_id in Favorite.objects.values_list('user_id', 'target_type', 'target_id'):
            if (int(uid), (t_type, int(t_id))) not in exclude_pairs:
                pop_counts[(t_type, int(t_id))] += 0.5

        max_pop = max(pop_counts.values(), default=1.0) or 1.0
        quality_scores: dict[ItemKey, float] = {
            k: min(1.0, pop_counts.get(k, 0.0) / max_pop) for k in catalog_keys
        }

        full_docs = _build_full_catalog_docs(use_cache=False)
        tfidf_model = TfidfContentModel(full_docs)
        tfidf_vocab = len(tfidf_model.vectorizer.vocabulary_) if tfidf_model.vectorizer else 0

        semantic_docs = _build_full_catalog_semantic_docs(use_cache=False)
        sem_model = SemanticEmbeddingModel(semantic_docs, use_cache=False)
        sem_active = sem_model.is_available

        cf_model = TruncatedSvdCfModel(
            BEHAVIOR_WEIGHTS,
            TIME_DECAY_HALF_LIFE_DAYS,
            exclude_pairs=exclude_pairs,
        )

        # 5. Evaluate all 5 models on the EXACT SAME unseen candidate pool & held-out Ground Truth
        users_by_id = User.objects.in_bulk(list(splits.keys()))
        model_names = ['Popularity', 'Content-TFIDF', 'Content-Semantic', 'CF-SVD+ItemCF', 'Hybrid-ML-v3']
        ks = (5, 10)
        results: dict[str, dict[int, list[tuple[float, float, float, float, float, float, float]]]] = {
            m: {k: [] for k in ks} for m in model_names
        }
        covered: dict[str, dict[int, set[ItemKey]]] = {
            m: {k: set() for k in ks} for m in model_names
        }
        warm_users = 0
        cold_cf_users = 0

        for uid, (train_items, test_items) in splits.items():
            user = users_by_id.get(uid)
            if not user:
                continue
            initial, behavior = build_user_profiles(user, exclude_items=test_items)
            alpha, beta = _compute_hybrid_weights(initial, behavior)

            # Unseen candidate pool (exclude items already in Train split)
            candidates = sorted(catalog_keys - train_items)

            # Content TF-IDF scores (Initial + Train Behavior Centroid)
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

            # Semantic Embedding scores (Initial + Train Behavior Centroid)
            sem_init_map = (
                sem_model.score_query_text(_build_initial_semantic_query(initial))
                if (sem_active and initial.has_initial)
                else {}
            )
            sem_beh_map = (
                sem_model.score_behavior_centroid(behavior.item_weights, ' '.join(behavior.raw_search_queries))
                if (sem_active and initial.allow_behavior_personalization and behavior.has_behavior)
                else {}
            )

            # CF scores (Train-only)
            cf_map = (
                cf_model.predict_for_user(uid)
                if (initial.allow_behavior_personalization and behavior.has_behavior)
                else {}
            )
            has_cf = bool(cf_map)
            if has_cf:
                warm_users += 1
            else:
                cold_cf_users += 1

            # Rank candidates for each of the 4 models
            scores_by_model: dict[str, list[tuple[float, ItemKey]]] = {m: [] for m in model_names}

            for key in candidates:
                meta = catalog_meta[key]
                q_score = quality_scores.get(key, 0.0)
                t_init = tfidf_init_map.get(key, 0.0)
                t_beh = tfidf_beh_map.get(key, 0.0)
                s_init = sem_init_map.get(key, 0.0)
                s_beh = sem_beh_map.get(key, 0.0)
                cf_s = cf_map.get(key, 0.0)

                rule_init, _ = _score_initial_match(
                    initial,
                    target_type=meta['target_type'],
                    category_name=meta['category_name'],
                    text_blob=meta['blob'],
                    province=meta['province'],
                    price=meta['price'],
                )
                rule_beh, _ = _score_behavior_match(
                    behavior,
                    target_type=meta['target_type'],
                    target_id=meta['id'],
                    category_name=meta['category_name'],
                    village_id=meta['village_id'],
                    province=meta['province'],
                    text_blob=meta['blob'],
                )

                # 1. Popularity
                pop_score = q_score

                # 2. Content-Based (Pure TF-IDF)
                if alpha == 0.0 and beta == 0.0:
                    content_score = t_init
                else:
                    content_score = alpha * t_init + beta * t_beh

                # 3. Content-Based (Pure Multilingual Semantic Embedding)
                if alpha == 0.0 and beta == 0.0:
                    semantic_score = s_init
                else:
                    semantic_score = alpha * s_init + beta * s_beh

                # 4. Collaborative Filtering (Pure SVD + Item-CF)
                cf_only_score = cf_s

                # 5. Hybrid (`hybrid-ml-v3`)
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
                    hybrid_score = q_score
                else:
                    hybrid_score = min(1.0, alpha * blended_init + beta * blended_beh + 0.08 * q_score)

                scores_by_model['Popularity'].append((pop_score, key))
                scores_by_model['Content-TFIDF'].append((content_score, key))
                scores_by_model['Content-Semantic'].append((semantic_score, key))
                scores_by_model['CF-SVD+ItemCF'].append((cf_only_score, key))
                scores_by_model['Hybrid-ML-v3'].append((hybrid_score, key))

            for m in model_names:
                ranked = [k for _, k in sorted(scores_by_model[m], key=lambda x: (-x[0], x[1]))]
                for k in ks:
                    ev = evaluate_recommendations_metrics(ranked, test_items, k=k)
                    ap, rr = _compute_ap_and_rr(ranked, test_items, k=k)
                    results[m][k].append((
                        ev['precision_at_k'],
                        ev['recall_at_k'],
                        ev['f1_at_k'],
                        ev['ndcg_at_k'],
                        ev['hit_rate_at_k'],
                        ap,
                        rr,
                    ))
                    for item in ranked[:k]:
                        covered[m][k].add(item)

        # 6. Print Comprehensive Zero-Leakage Report
        n_eval = len(splits)
        total_held_out = len(exclude_pairs)
        self.stdout.write(
            f'Split: Temporal Leave-Last-{int(holdout_ratio*100)}%-Out | '
            f'Evaluated Users={n_eval} (Warm CF={warm_users}, Cold-CF={cold_cf_users}) | '
            f'Catalog={universe_size} | Held-out Test Pairs={total_held_out} | '
            f'Semantic={sem_model.embedding_dim}d ({sem_active}) | '
            f'TF-IDF Vocab={tfidf_vocab} | SVD Components={cf_model.n_components}'
        )
        self.stdout.write('')

        for k in ks:
            self.stdout.write(self.style.SUCCESS(f'--- Ranking Benchmark @K={k} (Macro-Average across {n_eval} users) ---'))
            header = (
                f'{"Model":<16} | {"Prec@K":>7} | {"Rec@K":>7} | {"F1(u)":>7} | {"F1(HM)":>7} | '
                f'{"NDCG@K":>7} | {"MAP@K":>7} | {"MRR@K":>7} | {"Hit@K":>7} | {"Cov@K":>8}'
            )
            self.stdout.write(header)
            self.stdout.write('-' * len(header))
            for m in model_names:
                rows = results[m][k]
                cnt = len(rows) or 1
                mp = sum(r[0] for r in rows) / cnt
                mr = sum(r[1] for r in rows) / cnt
                mf1 = sum(r[2] for r in rows) / cnt
                hm_f1 = (2 * mp * mr / (mp + mr)) if (mp + mr) > 0 else 0.0
                mndcg = sum(r[3] for r in rows) / cnt
                mhr = sum(r[4] for r in rows) / cnt
                mmap = sum(r[5] for r in rows) / cnt
                mmrr = sum(r[6] for r in rows) / cnt
                cov = (len(covered[m][k]) / universe_size * 100.0) if universe_size else 0.0
                self.stdout.write(
                    f'{m:<16} | {mp:>7.4f} | {mr:>7.4f} | {mf1:>7.4f} | {hm_f1:>7.4f} | '
                    f'{mndcg:>7.4f} | {mmap:>7.4f} | {mmrr:>7.4f} | {mhr:>7.4f} | {cov:>7.2f}%'
                )
            self.stdout.write('')

        # Clean Online Telemetry snapshot (read-only; offline eval logged 0 impressions)
        impressions_v2 = RecommendationLog.objects.filter(algorithm_version=ALGORITHM_VERSION).count()
        clicked_all = RecommendationFeedback.objects.filter(
            feedback_type=RecommendationFeedback.FeedbackType.CLICKED
        ).count()
        self.stdout.write(
            f'Online Telemetry (Read-Only, 0 impressions logged by eval): '
            f'v2_impressions={impressions_v2}, clicked_feedbacks={clicked_all}'
        )
