"""Predictive model, forecasting, promotions, recommendations and methodology."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter

from backend.core import metrics as M
from ..db import artifact, customer_filter_sql, query

router = APIRouter(prefix="/api", tags=["analytics"])


@router.get("/model")
def model():
    m = artifact("model")
    hist = query("""
        SELECT CAST(risk_score * 20 AS INTEGER) AS bin, COUNT(*) AS customers
        FROM customer_features WHERE risk_score IS NOT NULL GROUP BY bin ORDER BY bin""")
    histogram = [{"bin_start": h["bin"] / 20, "bin_end": (h["bin"] + 1) / 20, "customers": h["customers"]} for h in hist]
    by_segment = query("""
        SELECT segment, risk_tier, COUNT(*) AS customers FROM customer_features
        GROUP BY segment, risk_tier""")
    top = query("""
        SELECT c.display_id, c.customer_id, f.segment, f.risk_score, f.risk_tier, f.recency_days,
               f.frequency, f.monetary, f.clv_estimate, f.risk_reasons
        FROM customer_features f JOIN customers c ON c.customer_id = f.customer_id
        WHERE f.risk_score IS NOT NULL ORDER BY f.risk_score DESC LIMIT 25""")
    tiers = query("""SELECT risk_tier AS tier, COUNT(*) AS customers, AVG(monetary) AS avg_spend,
                     SUM(monetary) AS revenue FROM customer_features GROUP BY risk_tier""")
    return {**m, "risk_histogram": histogram, "risk_by_segment": by_segment, "top_at_risk": top, "tier_summary": tiers}


@router.get("/forecast")
def forecast():
    return artifact("forecast")


@router.get("/promotions")
def promotions(segment: Optional[str] = None, gender: Optional[str] = None,
               age_band: Optional[str] = None, income_band: Optional[str] = None):
    p = artifact("promotions")
    where, params = customer_filter_sql(gender, age_band, income_band, None, None, None, alias_c="i", alias_f="i")
    if segment not in (None, "", "all"):
        where += " AND i.segment = ?"
        params.append(segment)
    rows = query(f"""
        SELECT o.offer_code, o.offer_label, o.offer_type, o.reward, o.difficulty, o.duration_days,
               COUNT(*) AS received,
               AVG(i.viewed) AS view_rate,
               AVG(CASE WHEN i.offer_type != 'informational' THEN i.completed END) AS completion_rate,
               AVG(i.converted) AS conversion_rate,
               SUM(i.converted) AS conversions,
               SUM(i.completed) AS completions,
               SUM(CASE WHEN i.completed = 1 AND i.viewed_before_completion = 0 THEN 1 ELSE 0 END) AS unviewed_completions,
               SUM(i.reward_cost) AS reward_cost,
               SUM(CASE WHEN i.converted = 1 THEN i.window_spend ELSE 0 END) AS converted_window_spend
        FROM offer_instances i JOIN offers o ON o.offer_id = i.offer_id
        WHERE 1=1 {where}
        GROUP BY o.offer_code ORDER BY o.offer_code""", params)
    margin = p["assumed_margin"]
    for r in rows:
        r["unviewed_completion_share"] = M.safe_div(r["unviewed_completions"], r["completions"])
        r["cost_per_conversion"] = M.safe_div(r["reward_cost"], r["conversions"])
        r["break_even_incrementality"] = M.safe_div(r["reward_cost"], (r["converted_window_spend"] or 0) * margin) \
            if r["offer_type"] != "informational" else None
    filtered = any(v not in (None, "", "all") for v in (segment, gender, age_band, income_band))
    return {**p, "filtered_by_offer": rows, "is_filtered": filtered}


@router.get("/recommendations")
def recommendations():
    return artifact("recommendations")


@router.get("/methodology")
def methodology():
    model = artifact("model")
    seg = artifact("segmentation")
    fc = artifact("forecast")
    return {
        "meta": artifact("meta"),
        "cleaning_log": artifact("cleaning_log"),
        "data_quality": artifact("data_quality"),
        "model_design": model["design"],
        "leakage_checks": model["leakage_checks"],
        "model_summary": [{"model": v["label"], "cv_pr_auc": v["cv_pr_auc"], **{k: v["test"][k] for k in
                           ("roc_auc", "pr_auc", "precision", "recall", "f1", "accuracy")}}
                          for v in model["models"].values()],
        "selected_model": model["selected_model"],
        "segmentation": {k: seg[k] for k in ("method", "k_selection", "chosen_k", "k_rationale", "stability_ari",
                                              "naming_rules", "clv_assumptions")},
        "forecast": {k: fc[k] for k in ("dataset", "disclaimer", "cleaning", "comparison", "final_method",
                                         "final_method_reason", "interval_method", "horizon_rationale")},
        "budget_assumptions": artifact("budget_defaults"),
    }
