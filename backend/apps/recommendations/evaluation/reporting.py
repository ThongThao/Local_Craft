"""
CSV, JSON, and Matplotlib Visualization Exporters for LocalCraft Recommendation Evaluation.

Exports thesis-ready artifacts to the specified output directory (default: `docs/recommendation_evaluation/`).
"""

from __future__ import annotations

import csv
import json
import logging
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


def _write_csv_utf8_bom(path: Path, fieldnames: list[str], rows: list[dict[str, Any]]) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', newline='', encoding='utf-8-sig') as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow(row)
    return path


def export_experiment_artifacts(
    report: dict[str, Any],
    output_dir: str | Path,
) -> dict[str, str]:
    """
    Export:
    1. `experiment_report.json` — Complete structured evaluation output.
    2. `summary_comparison.csv` — High-level Precision@5 comparison table across modes & item types.
    3. `<mode>_<item_type>_comparison.csv` — Per-user Top-5 & Precision@5 comparison tables.
    4. `precision_at_5_comparison.png` — Bar chart comparing Average Precision@5 (AI vs Popularity).
    """
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    exported: dict[str, str] = {}

    # 1. Full JSON report
    json_path = out / 'experiment_report.json'
    with json_path.open('w', encoding='utf-8') as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2)
    exported['json_report'] = str(json_path)

    # 2. Summary comparison CSV & Per-user CSVs
    summary_rows: list[dict[str, Any]] = []
    results = report.get('results', {})

    for mode, type_map in results.items():
        for item_type, payload in type_map.items():
            s = payload.get('summary', {})
            summary_rows.append(
                {
                    'Mode': 'Real DB (Read-Only)' if mode == 'real' else 'Synthetic (Seed=42)',
                    'Item_Type': item_type,
                    'Evaluated_Users': s.get('evaluated_users', 0),
                    'Avg_Eligible_Candidates': s.get('avg_eligible_candidates', 0.0),
                    'Candidate_Coverage_Rate_Pct': s.get('candidate_coverage_rate', 0.0),
                    'Avg_AI_Precision_at_5': s.get('avg_ai_precision_at_k', 0.0),
                    'Avg_Popularity_Precision_at_5': s.get('avg_popularity_precision_at_k', 0.0),
                    'Absolute_Difference': s.get('absolute_difference', 0.0),
                    'Relative_Improvement_Pct': (
                        s['relative_improvement_pct']
                        if s.get('relative_improvement_pct') is not None
                        else 'N/A'
                    ),
                    'AI_Wins': s.get('ai_wins', 0),
                    'Popularity_Wins': s.get('popularity_wins', 0),
                    'Ties': s.get('ties', 0),
                    'AI_Catalog_Coverage_Pct': s.get('ai_catalog_coverage_pct', 0.0),
                    'Popularity_Catalog_Coverage_Pct': s.get('popularity_catalog_coverage_pct', 0.0),
                }
            )

            per_user_rows: list[dict[str, Any]] = []
            for r in payload.get('per_user_results', []):
                per_user_rows.append(
                    {
                        'User_ID': r['user_id'],
                        'User_Profile': r['user_label'],
                        'Is_Synthetic': r['is_synthetic'],
                        'Eligible_Candidates': r['eligible_candidate_count'],
                        'Held_Out_Relevant_IDs': ', '.join(map(str, r['relevant_item_ids'])),
                        'AI_Top5_IDs': ', '.join(map(str, r['ai_top_k_ids'])),
                        'AI_Top5_Names': ' | '.join(r['ai_top_k_names']),
                        'Popularity_Top5_IDs': ', '.join(map(str, r['popularity_top_k_ids'])),
                        'Popularity_Top5_Names': ' | '.join(r['popularity_top_k_names']),
                        'AI_Relevant_Hits': ', '.join(map(str, r['ai_relevant_hits'])),
                        'Popularity_Relevant_Hits': ', '.join(map(str, r['popularity_relevant_hits'])),
                        'AI_Precision_at_5': r['ai_precision_at_k'],
                        'Popularity_Precision_at_5': r['popularity_precision_at_k'],
                    }
                )

            csv_name = f'{mode}_{item_type.lower()}s_comparison.csv'
            csv_path = _write_csv_utf8_bom(
                out / csv_name,
                [
                    'User_ID',
                    'User_Profile',
                    'Is_Synthetic',
                    'Eligible_Candidates',
                    'Held_Out_Relevant_IDs',
                    'AI_Top5_IDs',
                    'AI_Top5_Names',
                    'Popularity_Top5_IDs',
                    'Popularity_Top5_Names',
                    'AI_Relevant_Hits',
                    'Popularity_Relevant_Hits',
                    'AI_Precision_at_5',
                    'Popularity_Precision_at_5',
                ],
                per_user_rows,
            )
            exported[f'{mode}_{item_type.lower()}_csv'] = str(csv_path)

    summary_csv_path = _write_csv_utf8_bom(
        out / 'summary_comparison.csv',
        [
            'Mode',
            'Item_Type',
            'Evaluated_Users',
            'Avg_Eligible_Candidates',
            'Candidate_Coverage_Rate_Pct',
            'Avg_AI_Precision_at_5',
            'Avg_Popularity_Precision_at_5',
            'Absolute_Difference',
            'Relative_Improvement_Pct',
            'AI_Wins',
            'Popularity_Wins',
            'Ties',
            'AI_Catalog_Coverage_Pct',
            'Popularity_Catalog_Coverage_Pct',
        ],
        summary_rows,
    )
    exported['summary_csv'] = str(summary_csv_path)

    # 3. Bar Chart comparing Average Precision@5
    chart_path = _render_precision_bar_chart(report, out / 'precision_at_5_comparison.png')
    if chart_path:
        exported['comparison_chart'] = str(chart_path)

    return exported


def _render_precision_bar_chart(report: dict[str, Any], output_path: Path) -> Path | None:
    try:
        import matplotlib

        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        import numpy as np
    except Exception as exc:
        logger.warning('Matplotlib unavailable; skipping chart export: %s', exc)
        return None

    results = report.get('results', {})
    labels: list[str] = []
    ai_vals: list[float] = []
    pop_vals: list[float] = []
    rel_labels: list[str] = []

    for mode, mode_label in (('real', 'Real DB'), ('synthetic', 'Synthetic (n=24)')):
        type_map = results.get(mode, {})
        for item_type, type_label in (('PRODUCT', 'Products'), ('WORKSHOP', 'Workshops')):
            payload = type_map.get(item_type)
            if not payload:
                continue
            s = payload.get('summary', {})
            n_users = s.get('evaluated_users', 0)
            labels.append(f'{mode_label}\n{type_label}\n(u={n_users})')
            ai_v = float(s.get('avg_ai_precision_at_k', 0.0))
            pop_v = float(s.get('avg_popularity_precision_at_k', 0.0))
            ai_vals.append(ai_v)
            pop_vals.append(pop_v)
            rel = s.get('relative_improvement_pct')
            if rel is not None:
                sign = '+' if rel >= 0 else ''
                rel_labels.append(f'{sign}{rel:.1f}%')
            else:
                rel_labels.append('Baseline=0')

    if not labels:
        return None

    x = np.arange(len(labels))
    width = 0.34

    fig, ax = plt.subplots(figsize=(10.5, 5.8), dpi=180)
    fig.patch.set_facecolor('#FCF9F3')
    ax.set_facecolor('#FFFFFF')

    bars_ai = ax.bar(
        x - width / 2,
        ai_vals,
        width,
        label='AI Recommendation (hybrid-ml-v3)',
        color='#173D35',
        edgecolor='#002720',
        linewidth=0.8,
    )
    bars_pop = ax.bar(
        x + width / 2,
        pop_vals,
        width,
        label='Popularity-Based Baseline',
        color='#C87D55',
        edgecolor='#8C4E2E',
        linewidth=0.8,
    )

    max_y = max(ai_vals + pop_vals + [0.25])
    ax.set_ylim(0, min(1.08, max_y * 1.28))
    ax.set_ylabel('Average Precision@5', fontsize=11, fontweight='bold', color='#002720')
    ax.set_title(
        'LocalCraft Recommendation Evaluation: AI (hybrid-ml-v3) vs Popularity-Based (Precision@5)',
        fontsize=12.5,
        fontweight='bold',
        color='#002720',
        pad=16,
    )
    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=10, color='#002720')
    ax.grid(axis='y', linestyle='--', alpha=0.45, color='#B8B2A6')
    ax.set_axisbelow(True)
    ax.spines['top'].set_visible(False)
    ax.spines['right'].set_visible(False)

    for bar in bars_ai:
        h = bar.get_height()
        ax.annotate(
            f'{h:.4f}',
            xy=(bar.get_x() + bar.get_width() / 2, h),
            xytext=(0, 4),
            textcoords='offset points',
            ha='center',
            va='bottom',
            fontsize=9.5,
            fontweight='bold',
            color='#173D35',
        )

    for bar in bars_pop:
        h = bar.get_height()
        ax.annotate(
            f'{h:.4f}',
            xy=(bar.get_x() + bar.get_width() / 2, h),
            xytext=(0, 4),
            textcoords='offset points',
            ha='center',
            va='bottom',
            fontsize=9.5,
            fontweight='bold',
            color='#8C4E2E',
        )

    for idx_b, rel_txt in enumerate(rel_labels):
        top_h = max(ai_vals[idx_b], pop_vals[idx_b])
        ax.text(
            x[idx_b],
            top_h + max_y * 0.13,
            f'Δ vs Pop: {rel_txt}',
            ha='center',
            va='bottom',
            fontsize=8.5,
            color='#2D4A43',
            bbox=dict(boxstyle='round,pad=0.25', facecolor='#F4EFE6', edgecolor='#D6CFC2', linewidth=0.7),
        )

    ax.legend(frameon=True, facecolor='#FCF9F3', edgecolor='#D6CFC2', fontsize=10, loc='upper right')
    fig.tight_layout()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(output_path, dpi=180)
    plt.close(fig)
    return output_path
