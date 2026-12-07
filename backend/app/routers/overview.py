"""Executive overview: KPIs, trends, segment mix and generated insights."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from backend.core import metrics as M
from ..db import artifact, customer_filter_sql, query, query_one

router = APIRouter(prefix="/api", tags=["overview"])


def _kpis(day_start: int, day_end: int, where: str, params: list) -> dict:
    base = f"""
        WITH fc AS (
            SELECT c.customer_id FROM customers c JOIN customer_features f ON f.customer_id = c.customer_id
            WHERE 1=1 {where}
        )
    """
    tx = query_one(base + """
        SELECT COALESCE(SUM(t.amount), 0) AS revenue, COUNT(*) AS transactions,
               COUNT(DISTINCT t.customer_id) AS buyers
        FROM transactions t JOIN fc ON fc.customer_id = t.customer_id
        WHERE t.day BETWEEN ? AND ?""", params + [day_start, day_end])
    repeat = query_one(base + """
        SELECT COUNT(*) AS repeaters FROM (
            SELECT t.customer_id FROM transactions t JOIN fc ON fc.customer_id = t.customer_id
            WHERE t.day BETWEEN ? AND ? GROUP BY t.customer_id HAVING COUNT(*) >= 2)""",
                       params + [day_start, day_end])
    members = query_one(base + "SELECT COUNT(*) AS n FROM fc", params)["n"]

    mid = day_start + (day_end - day_start + 1) // 2
    halves = query_one(base + """
        SELECT
          SUM(CASE WHEN t.day BETWEEN ? AND ? THEN t.amount ELSE 0 END) AS first_rev,
          SUM(CASE WHEN t.day BETWEEN ? AND ? THEN t.amount ELSE 0 END) AS second_rev
        FROM transactions t JOIN fc ON fc.customer_id = t.customer_id""",
                       params + [day_start, mid - 1, mid, day_end])
    ret = query_one(base + """
        , a AS (SELECT DISTINCT t.customer_id FROM transactions t JOIN fc ON fc.customer_id = t.customer_id
                WHERE t.day BETWEEN ? AND ?),
          b AS (SELECT DISTINCT t.customer_id FROM transactions t JOIN fc ON fc.customer_id = t.customer_id
                WHERE t.day BETWEEN ? AND ?)
        SELECT (SELECT COUNT(*) FROM a) AS first_active,
               (SELECT COUNT(*) FROM a JOIN b ON a.customer_id = b.customer_id) AS retained""",
                    params + [day_start, mid - 1, mid, day_end])
    promo = query_one(base + """
        SELECT COUNT(*) AS received, COALESCE(SUM(i.converted), 0) AS converted,
               COALESCE(SUM(i.reward_cost), 0) AS reward_cost
        FROM offer_instances i JOIN fc ON fc.customer_id = i.customer_id
        WHERE i.received_hour BETWEEN ? AND ?""", params + [day_start * 24, day_end * 24 + 23])
    feats = query_one(base + """
        SELECT AVG(f.clv_estimate) AS clv, AVG(f.risk_score) AS risk,
               AVG(CASE WHEN f.risk_tier = 'High' THEN 1.0 ELSE 0 END) AS high_risk_share,
               SUM(CASE WHEN f.risk_tier IN ('High', 'Lapsed') THEN 1 ELSE 0 END) AS at_risk_count
        FROM customer_features f JOIN fc ON fc.customer_id = f.customer_id""", params)

    days = day_end - day_start + 1
    revenue = tx["revenue"] or 0.0
    return {
        "revenue": revenue,
        "transactions": tx["transactions"],
        "members": members,
        "purchasing_customers": tx["buyers"],
        "aov": M.average_order_value(revenue, tx["transactions"]),
        "revenue_per_day": revenue / days,
        "repeat_purchase_rate": M.repeat_purchase_rate(repeat["repeaters"], tx["buyers"]),
        "retention_rate": M.retention_rate(ret["retained"], ret["first_active"]) if days >= 2 else None,
        "revenue_growth": M.revenue_growth((halves["second_rev"] or 0) / max(day_end - mid + 1, 1),
                                           (halves["first_rev"] or 0) / max(mid - day_start, 1)) if days >= 2 else None,
        "promo_offers_received": promo["received"],
        "promo_conversion_rate": M.safe_div(promo["converted"], promo["received"]),
        "reward_cost": promo["reward_cost"],
        "reward_cost_share": M.safe_div(promo["reward_cost"], revenue),
        "clv_estimate": feats["clv"],
        "avg_risk_score": feats["risk"],
        "high_risk_share": feats["high_risk_share"],
        "at_risk_count": feats["at_risk_count"],
        "cac": None,
        "cac_note": "Not available: the dataset contains no acquisition spend or new-customer source data. "
                    "Use the Budget Optimization page to model CAC under explicit assumptions.",
        "romi": None,
        "romi_note": "Not measurable: there is no randomized control group, so incremental revenue is unknown. "
                     "Reward cost as a share of revenue is shown instead.",
    }


@router.get("/overview")
def overview(
    day_start: int = Query(0, ge=0, le=29), day_end: int = Query(29, ge=0, le=29),
    gender: Optional[str] = None, age_band: Optional[str] = None, income_band: Optional[str] = None,
    segment: Optional[str] = None, cohort_year: Optional[int] = None,
):
    if day_end < day_start:
        raise HTTPException(status_code=422, detail="day_end must be on or after day_start")
    where, params = customer_filter_sql(gender, age_band, income_band, segment, cohort_year)
    k = _kpis(day_start, day_end, where, params)
    all_k = _kpis(day_start, day_end, "", []) if where else k

    base = f"""WITH fc AS (SELECT c.customer_id FROM customers c JOIN customer_features f
               ON f.customer_id = c.customer_id WHERE 1=1 {where})"""
    daily = query(base + """
        SELECT t.day, SUM(t.amount) AS revenue, COUNT(*) AS transactions, COUNT(DISTINCT t.customer_id) AS customers
        FROM transactions t JOIN fc ON fc.customer_id = t.customer_id
        WHERE t.day BETWEEN ? AND ? GROUP BY t.day ORDER BY t.day""", params + [day_start, day_end])
    offers_daily = query(base + """
        SELECT CAST(i.received_hour / 24 AS INTEGER) AS day, COUNT(*) AS offers
        FROM offer_instances i JOIN fc ON fc.customer_id = i.customer_id
        WHERE i.received_hour BETWEEN ? AND ? GROUP BY day""", params + [day_start * 24, day_end * 24 + 23])
    od = {r["day"]: r["offers"] for r in offers_daily}
    for r in daily:
        r["offers_received"] = od.get(r["day"], 0)

    seg_mix = query(base + """
        SELECT f.segment, COUNT(DISTINCT f.customer_id) AS customers, COALESCE(SUM(t.amount), 0) AS revenue
        FROM customer_features f JOIN fc ON fc.customer_id = f.customer_id
        LEFT JOIN transactions t ON t.customer_id = f.customer_id AND t.day BETWEEN ? AND ?
        GROUP BY f.segment ORDER BY revenue DESC""", params + [day_start, day_end])
    tiers = query(base + """
        SELECT f.risk_tier AS tier, COUNT(*) AS customers FROM customer_features f
        JOIN fc ON fc.customer_id = f.customer_id GROUP BY f.risk_tier""", params)

    insights = _insights(k, all_k, daily, seg_mix, bool(where))
    recs = artifact("recommendations")["recommendations"]
    top = [r for r in recs if r["priority"] == "High"][:3]
    return {
        "filters": {"day_start": day_start, "day_end": day_end, "gender": gender, "age_band": age_band,
                    "income_band": income_band, "segment": segment, "cohort_year": cohort_year},
        "kpis": k,
        "benchmark": all_k if where else None,
        "daily": daily,
        "segment_mix": seg_mix,
        "risk_tiers": tiers,
        "insights": insights,
        "recommended_actions": [{"id": r["id"], "title": r["title"], "category": r["category"],
                                 "action": r["action"], "estimated_impact": r["estimated_impact"],
                                 "impact_type": r["impact_type"]} for r in top],
        "data_note": "Starbucks rewards-app data is SIMULATED (published for the Udacity Data Scientist Nanodegree). "
                     "Revenue figures describe the simulated sample, not Starbucks Corporation.",
    }


def _insights(k: dict, all_k: dict, daily: list, seg_mix: list, filtered: bool) -> list:
    out = []
    total_rev = sum(s["revenue"] for s in seg_mix) or 1
    if seg_mix:
        top = seg_mix[0]
        cust_total = sum(s["customers"] for s in seg_mix) or 1
        out.append(f"{top['segment']} customers are {top['customers'] / cust_total:.0%} of the selection but "
                   f"generate {top['revenue'] / total_rev:.0%} of its revenue.")
    if k["revenue_growth"] is not None:
        direction = "higher" if k["revenue_growth"] >= 0 else "lower"
        out.append(f"Daily revenue in the second half of the selected period was {abs(k['revenue_growth']):.0%} "
                   f"{direction} than in the first half. In this dataset, revenue moves with offer send waves "
                   f"(days 0, 7, 14, 17, 21, 24), so growth should not be read as organic.")
    if k["reward_cost_share"] is not None:
        out.append(f"Rewards cost {k['reward_cost_share']:.1%} of revenue in the period; "
                   f"{k['promo_conversion_rate']:.0%} of offers received led to an influenced conversion."
                   if k["promo_conversion_rate"] is not None else
                   f"Rewards cost {k['reward_cost_share']:.1%} of revenue in the period.")
    if k["at_risk_count"]:
        out.append(f"{k['at_risk_count']:,} customers are High risk or already lapsed (no purchase in the last 14 days).")
    if filtered and all_k["aov"] and k["aov"]:
        diff = k["aov"] / all_k["aov"] - 1
        out.append(f"Average transaction value for this selection is {abs(diff):.0%} "
                   f"{'above' if diff >= 0 else 'below'} the all-member average (${all_k['aov']:.2f}).")
    return out


@router.get("/meta")
def meta():
    m = artifact("meta")
    return {**m, "overview_stats": artifact("overview_stats")}
