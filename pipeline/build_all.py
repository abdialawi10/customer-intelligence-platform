"""Run the full analytics pipeline and write data/processed/cip.sqlite.

    python -m pipeline.build_all            # uses data/raw (download first)
    python -m pipeline.build_all --download # download raw data if missing, then build
"""
from __future__ import annotations

import json
import sqlite3
import sys
import time
from datetime import datetime, timezone

import numpy as np
import pandas as pd

from backend.core import metrics as M
from . import config as C
from . import data_dictionary, forecasting, promotions, propensity, recommendations, segmentation, starbucks


def _jsonable(obj):
    if isinstance(obj, dict):
        return {str(k): _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_jsonable(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        return None if (obj != obj or obj in (float("inf"), float("-inf"))) else float(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, (pd.Timestamp, datetime)):
        return obj.isoformat()
    return obj


def overview_stats(customers, tx, instances) -> dict:
    n_members = len(customers)
    buyers = tx.customer_id.nunique()
    per_cust = tx.groupby("customer_id").size()
    first, second = set(tx[tx.day < 15].customer_id), set(tx[tx.day >= 15].customer_id)
    return {
        "revenue": float(tx.amount.sum()),
        "transactions": int(len(tx)),
        "members": n_members,
        "purchasing_customers": int(buyers),
        "aov": M.average_order_value(float(tx.amount.sum()), len(tx)),
        "median_ticket": float(tx.amount.median()),
        "repeat_purchase_rate": M.repeat_purchase_rate(int((per_cust >= 2).sum()), int(buyers)),
        "half_month_retention": M.retention_rate(len(first & second), len(first)),
        "orders_per_customer": float(per_cust.mean()),
        "revenue_per_customer": float(tx.amount.sum() / n_members),
        "promo_conversion_rate": float(instances.converted.mean()),
        "reward_cost": float(instances.reward_cost.sum()),
    }


def budget_defaults(ov: dict, model_art: dict, scores: pd.DataFrame, instances: pd.DataFrame,
                    cf: pd.DataFrame) -> dict:
    sel = model_art["models"][model_art["selected_model"]]["test"]
    threshold = sel["threshold"]
    at_risk_ids = scores.loc[scores.risk_score >= threshold, "customer_id"]
    at_risk = int(len(at_risk_ids))
    ret_freq = float(cf.loc[cf.customer_id.isin(at_risk_ids), "frequency"].mean())
    new_freq = float(cf.loc[cf.segment == "New Members", "frequency"].mean()) if (cf.segment == "New Members").any() \
        else float(cf.frequency.mean())
    promo = instances[instances.offer_type != "informational"]
    redemption = float(promo.viewed_before_completion.mean())
    reward_per_completion = float(promo.loc[promo.completed == 1, "reward"].mean())
    spend_per_redemption = float(promo.loc[promo.viewed_before_completion == 1, "window_spend"].mean())
    monthly_ret = M.monthly_retention_from_half_month(ov["half_month_retention"])
    assumed_efficacy = 0.35
    values = {
        "total_budget": 50_000.0, "fixed_campaign_costs": 3_000.0, "horizon_months": 6,
        "average_order_value": round(ov["aov"], 2),
        "contribution_margin": C.ASSUMED_CONTRIBUTION_MARGIN,
        "monthly_retention": round(monthly_ret, 3),
        "baseline_monthly_revenue": round(ov["revenue"], 2),
        "active_customers": ov["purchasing_customers"],
        "acq_audience": 200_000, "acq_cost_per_reach": 1.00, "acq_conversion_rate": 0.02,
        "acq_orders_per_month": round(new_freq, 2),
        "ret_at_risk_customers": at_risk, "ret_cost_per_contact": 4.0,
        "ret_save_rate": round(sel["precision"] * assumed_efficacy, 3),
        "ret_orders_per_month": round(ret_freq, 2),
        "promo_audience": ov["purchasing_customers"], "promo_delivery_cost": 0.25,
        "promo_reward_cost": round(reward_per_completion, 2),
        "promo_redemption_rate": round(redemption, 3), "promo_incrementality": 0.25,
        "promo_spend_per_redemption": round(spend_per_redemption, 2),
    }
    O, A, D = "observed", "assumption", "derived"
    meta = {
        "total_budget": (A, "Total marketing budget for the planning horizon"),
        "fixed_campaign_costs": (A, "Creative, tooling and agency costs that do not scale with reach"),
        "horizon_months": (A, "Months of customer revenue credited to the campaign"),
        "average_order_value": (O, "Mean transaction value in the Starbucks sample"),
        "contribution_margin": (A, "Share of revenue left after cost of goods; not in the data"),
        "monthly_retention": (D, "Observed 15-day repeat-activity rate squared (constant-hazard assumption)"),
        "baseline_monthly_revenue": (O, "Observed revenue in the 30-day window (simulated dataset)"),
        "active_customers": (O, "Members with at least one purchase in the window"),
        "acq_audience": (A, "Prospects the acquisition campaign can reach; no acquisition data available"),
        "acq_cost_per_reach": (A, "Media cost to reach one prospect"),
        "acq_conversion_rate": (A, "Share of reached prospects who join and purchase"),
        "acq_orders_per_month": (O, "Mean purchases per 30 days among New Members (proxy for newly acquired customers)"),
        "ret_at_risk_customers": (O, "Customers at or above the inactivity model's decision threshold"),
        "ret_cost_per_contact": (A, "Cost of one retention touch including the incentive"),
        "ret_orders_per_month": (O, "Mean purchases per 30 days among customers above the risk threshold"),
        "ret_save_rate": (D, f"Model precision ({sel['precision']:.0%}) x assumed intervention efficacy "
                             f"({assumed_efficacy:.0%}): share of contacted customers kept who would have lapsed"),
        "promo_audience": (O, "Active customers eligible for offers"),
        "promo_delivery_cost": (A, "Cost to deliver one offer"),
        "promo_reward_cost": (O, "Mean reward paid per BOGO/discount completion"),
        "promo_redemption_rate": (O, "Share of BOGO/discount offers viewed then completed"),
        "promo_incrementality": (A, "Share of redeemers' offer-window spend that would not have happened without "
                                    "the offer; not measurable without a holdout"),
        "promo_spend_per_redemption": (O, "Mean spend in the offer window by customers who viewed then completed"),
    }
    return {"values": values, "meta": {k: {"source": s, "note": n} for k, (s, n) in meta.items()},
            "model_threshold": threshold}


def data_quality(tables: dict) -> list:
    out = []
    for name, df in tables.items():
        cols = data_dictionary.TABLES[name]["columns"]
        out.append({
            "table": name, "rows": int(len(df)), "description": data_dictionary.TABLES[name]["description"],
            "columns": [{"name": c, "dtype": str(df[c].dtype), "nulls": int(df[c].isna().sum()),
                         "description": cols.get(c, ""),
                         "example": None if df[c].dropna().empty else str(df[c].dropna().iloc[0])[:40]}
                        for c in df.columns],
        })
    return out


def write_db(tables: dict, artifacts: dict) -> None:
    C.PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    if C.DB_PATH.exists():
        C.DB_PATH.unlink()
    con = sqlite3.connect(C.DB_PATH)
    for name, df in tables.items():
        out = df.copy()
        for c in out.columns:
            if pd.api.types.is_datetime64_any_dtype(out[c]):
                out[c] = out[c].dt.strftime("%Y-%m-%d")
        out.to_sql(name, con, index=False)
    con.execute("CREATE TABLE artifacts (name TEXT PRIMARY KEY, json TEXT NOT NULL)")
    con.executemany("INSERT INTO artifacts VALUES (?, ?)",
                    [(k, json.dumps(_jsonable(v))) for k, v in artifacts.items()])
    for stmt in [
        "CREATE INDEX ix_tx_customer ON transactions(customer_id)",
        "CREATE INDEX ix_tx_day ON transactions(day)",
        "CREATE UNIQUE INDEX ix_cf_customer ON customer_features(customer_id)",
        "CREATE INDEX ix_cf_segment ON customer_features(segment)",
        "CREATE UNIQUE INDEX ix_cust_id ON customers(customer_id)",
        "CREATE INDEX ix_inst_customer ON offer_instances(customer_id)",
    ]:
        con.execute(stmt)
    con.commit()
    con.execute("VACUUM")
    con.close()


def main() -> None:
    t0 = time.time()
    if "--download" in sys.argv:
        from . import download_data
        download_data.main()

    print("[1/7] Cleaning Starbucks data and attributing offers")
    sb = starbucks.build()
    log = sb["log"]
    customers, tx, inst, offers = sb["customers"], sb["transactions"], sb["offer_instances"], sb["offers"]

    print("[2/7] Training inactivity propensity models")
    prop = propensity.run(customers, tx, inst)

    print("[3/7] Segmenting customers")
    seg = segmentation.run(customers, tx, inst, prop["scores"])
    cf = seg["customer_features"]

    print("[4/7] Analyzing promotions")
    promo = promotions.run(inst, offers, cf, customers)

    print("[5/7] Forecasting (UCI Online Retail II case study)")
    fc = forecasting.run(log)

    print("[6/7] Building recommendations")
    ov = overview_stats(customers, tx, inst)
    bd = budget_defaults(ov, prop["artifact"], prop["scores"], inst, cf)
    recs = recommendations.build(seg["artifact"], promo["artifact"], prop["artifact"], bd, ov)

    print("[7/7] Writing SQLite database")
    retail_weekly = fc["weekly"].rename("revenue").rename_axis("week").reset_index()
    tables = {
        "offers": offers, "customers": customers, "transactions": tx,
        "offer_events": sb["offer_events"], "offer_instances": promo["instances"],
        "customer_features": cf, "retail_weekly": retail_weekly,
    }
    meta = {
        "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "raw_counts": sb["raw_counts"],
        "study": {"days": C.STUDY_DAYS, "last_hour": C.STUDY_LAST_HOUR, "assumed_start": C.ASSUMED_STUDY_START},
        "filters": {
            "gender": sorted(customers.gender.unique().tolist()),
            "age_band": [b[2] for b in C.AGE_BANDS],
            "income_band": [b[2] for b in C.INCOME_BANDS],
            "segment": sorted(cf.segment.dropna().unique().tolist()),
            "risk_tier": ["High", "Medium", "Low", "Lapsed"],
            "cohort_year": sorted(int(y) for y in customers.cohort_year.unique()),
        },
        "pipeline_seconds": None,
    }
    artifacts = {
        "meta": meta,
        "overview_stats": ov,
        "cleaning_log": log.steps,
        "data_quality": data_quality({k: v for k, v in tables.items()}),
        "segmentation": seg["artifact"],
        "model": prop["artifact"],
        "promotions": promo["artifact"],
        "forecast": fc["artifact"],
        "budget_defaults": bd,
        "recommendations": recs,
    }
    meta["pipeline_seconds"] = round(time.time() - t0, 1)
    write_db(tables, artifacts)
    C.ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    for name, payload in artifacts.items():
        (C.ARTIFACTS_DIR / f"{name}.json").write_text(json.dumps(_jsonable(payload), indent=1))
    print(f"Done in {time.time() - t0:.0f}s -> {C.DB_PATH.relative_to(C.ROOT)}")


if __name__ == "__main__":
    main()
