"""
Django management command to execute the LocalCraft AI Recommendation vs
Popularity-Based Baseline experiment and export thesis-ready CSV, JSON, and PNG reports.

Usage:
    python manage.py run_recommendation_experiment
    python manage.py run_recommendation_experiment --mode both --item-type both --seed 42
    python manage.py run_recommendation_experiment --output-dir "d:\\Local Craft\\docs\\recommendation_evaluation"
"""

from __future__ import annotations

from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.recommendations.evaluation.popularity import PopularityWeights
from apps.recommendations.evaluation.reporting import export_experiment_artifacts
from apps.recommendations.evaluation.runner import run_full_experiment


class Command(BaseCommand):
    help = (
        'Run read-only LocalCraft AI Recommendation vs Popularity-Based Baseline '
        'evaluation (Precision@5) and export CSV, JSON, and bar chart artifacts.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--mode',
            choices=['real', 'synthetic', 'both'],
            default='both',
            help='Evaluation dataset mode (default: both).',
        )
        parser.add_argument(
            '--item-type',
            choices=['PRODUCT', 'WORKSHOP', 'both'],
            default='both',
            help='Evaluate Products, Workshops, or both separately (default: both).',
        )
        parser.add_argument(
            '--k',
            type=int,
            default=5,
            help='Top-K cutoff for Precision@K (default: 5).',
        )
        parser.add_argument(
            '--seed',
            type=int,
            default=42,
            help='Fixed random seed for reproducible synthetic dataset (default: 42).',
        )
        parser.add_argument(
            '--num-users',
            type=int,
            default=24,
            help='Number of synthetic tourist profiles (default: 24).',
        )
        parser.add_argument(
            '--holdout-ratio',
            type=float,
            default=0.25,
            help='Temporal Leave-Last-K-Out holdout ratio per user (default: 0.25).',
        )
        parser.add_argument(
            '--no-semantic',
            action='store_true',
            help='Disable SentenceTransformer semantic embeddings (faster offline debug).',
        )
        parser.add_argument(
            '--output-dir',
            type=str,
            default='',
            help='Directory for CSV, JSON, and PNG exports (default: <project_root>/docs/recommendation_evaluation).',
        )
        parser.add_argument(
            '--w-purchase',
            type=float,
            default=0.40,
            help='Popularity weight for purchase/booking count (default: 0.40).',
        )
        parser.add_argument(
            '--w-favorite',
            type=float,
            default=0.25,
            help='Popularity weight for favorite count (default: 0.25).',
        )
        parser.add_argument(
            '--w-review',
            type=float,
            default=0.15,
            help='Popularity weight for review count (default: 0.15).',
        )
        parser.add_argument(
            '--w-rating',
            type=float,
            default=0.20,
            help='Popularity weight for average rating (default: 0.20).',
        )

    def handle(self, *args, **options):
        try:
            weights = PopularityWeights(
                purchase_or_booking=float(options['w_purchase']),
                favorite=float(options['w_favorite']),
                review_count=float(options['w_review']),
                average_rating=float(options['w_rating']),
            )
        except ValueError as exc:
            raise CommandError(str(exc)) from exc

        default_out = Path(settings.BASE_DIR).parent / 'docs' / 'recommendation_evaluation'
        output_dir = Path(options['output_dir']) if options['output_dir'] else default_out

        self.stdout.write(
            self.style.MIGRATE_HEADING(
                '=== LocalCraft AI Recommendation vs Popularity-Based Evaluation (Precision@5) ==='
            )
        )

        report = run_full_experiment(
            mode=options['mode'],
            item_type=options['item_type'],
            seed=int(options['seed']),
            num_users=int(options['num_users']),
            k=int(options['k']),
            holdout_ratio=float(options['holdout_ratio']),
            weights=weights,
            use_semantic=not bool(options['no_semantic']),
        )

        exported = export_experiment_artifacts(report, output_dir)

        if 'synthetic_validation' in report:
            val = report['synthetic_validation']
            status_str = 'PASSED' if val.get('all_passed') else 'FAILED'
            self.stdout.write(f'Synthetic 7-Point Data Validation: {status_str}')

        header = (
            f'{"Mode":<11} | {"Type":<9} | {"Users":>5} | {"AvgCand":>7} | '
            f'{"AI P@5":>8} | {"Pop P@5":>8} | {"AbsDiff":>8} | {"RelImp%":>8} | {"AI/Pop/Tie":>10}'
        )
        self.stdout.write('')
        self.stdout.write(header)
        self.stdout.write('-' * len(header))

        for mode, type_map in report.get('results', {}).items():
            for item_type, payload in type_map.items():
                s = payload['summary']
                rel = (
                    f"{s['relative_improvement_pct']:+.2f}%"
                    if s['relative_improvement_pct'] is not None
                    else 'N/A'
                )
                wlt = f"{s['ai_wins']}/{s['popularity_wins']}/{s['ties']}"
                self.stdout.write(
                    f"{mode:<11} | {item_type:<9} | {s['evaluated_users']:>5} | "
                    f"{s['avg_eligible_candidates']:>7.1f} | {s['avg_ai_precision_at_k']:>8.4f} | "
                    f"{s['avg_popularity_precision_at_k']:>8.4f} | {s['absolute_difference']:>+8.4f} | "
                    f"{rel:>8} | {wlt:>10}"
                )

        self.stdout.write('')
        self.stdout.write(self.style.SUCCESS(f'Exported artifacts to: {output_dir}'))
        for key, path_str in exported.items():
            self.stdout.write(f'  - {key}: {path_str}')
