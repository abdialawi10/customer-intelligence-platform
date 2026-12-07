"""Customer segments, customer explorer and customer profiles."""
from __future__ import annotations

import json
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Query

from ..db import artifact, customer_filter_sql, query, query_one

router = APIRouter(prefix="/api", tags=["customers"])

SORTS = {
    "monetary": "f.monetary DESC",
    "frequency": "f.frequency DESC",
    "recency": "f.recency_days ASC",
    "risk": "f.risk_score IS NULL, f.risk_score DESC",
    "clv": "f.clv_estimate DESC",
    "tenure": "f.tenure_days DESC",
}

CUSTOMER_COLUMNS = """
    c.customer_key, c.customer_id, c.display_id, c.gender, c.age, c.age_band, c.income, c.income_band,
    c.member_since, c.tenure_days, c.cohort_year, c.demographics_missing,
    f.segment, f.frequency, f.monetary, f.avg_ticket, f.recency_days, f.active_days,
    f.offers_received, f.offers_viewed, f.offers_completed, f.influenced_completions, f.unviewed_completions,
    f.influence_rate, f.view_rate, f.reward_cost, f.clv_estimate, f.risk_score, f.risk_tier
"""


@router.get("/segments")
def segments(sample: int = Query(1500, ge=100, le=5000)):
    seg = artifact("segmentation")
    # Deterministic pseudo-random sample for the scatter plot (stable across requests).
    points = query(f"""
        SELECT f.customer_id, c.display_id, f.segment, f.frequency, f.monetary, f.recency_days,
               f.influence_rate, f.risk_score
        FROM customer_features f JOIN customers c ON c.customer_id = f.customer_id
        ORDER BY (c.customer_key * 2654435761) % 4294967296
        LIMIT ?""", (sample,))
    return {**seg, "scatter": points}


@router.get("/customers")
def list_customers(
    search: Optional[str] = Query(None, max_length=40),
    segment: Optional[str] = None, risk_tier: Optional[str] = None, gender: Optional[str] = None,
    age_band: Optional[str] = None, income_band: Optional[str] = None,
    sort: Literal["monetary", "frequency", "recency", "risk", "clv", "tenure"] = "monetary",
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=5, le=100),
):
    where, params = customer_filter_sql(gender, age_band, income_band, segment, None, risk_tier)
    if search:
        where += " AND (c.customer_id LIKE ? OR CAST(c.customer_key AS TEXT) = ?)"
        params += [f"{search.strip().lower()}%", search.strip()]
    total = query_one(f"""SELECT COUNT(*) AS n FROM customers c JOIN customer_features f
                          ON f.customer_id = c.customer_id WHERE 1=1 {where}""", params)["n"]
    rows = query(f"""
        SELECT {CUSTOMER_COLUMNS}
        FROM customers c JOIN customer_features f ON f.customer_id = c.customer_id
        WHERE 1=1 {where}
        ORDER BY {SORTS[sort]}, c.customer_key
        LIMIT ? OFFSET ?""", params + [page_size, (page - 1) * page_size])
    return {"total": total, "page": page, "page_size": page_size, "rows": rows}


@router.get("/customers/{customer_id}")
def customer_detail(customer_id: str):
    row = query_one(f"""
        SELECT {CUSTOMER_COLUMNS}, f.risk_reasons
        FROM customers c JOIN customer_features f ON f.customer_id = c.customer_id
        WHERE c.customer_id = ? OR c.display_id = ?""", (customer_id, customer_id))
    if not row:
        raise HTTPException(status_code=404, detail="Customer not found")
    cid = row["customer_id"]
    row["risk_reasons"] = json.loads(row["risk_reasons"] or "[]")
    daily = query("""SELECT day, COUNT(*) AS transactions, SUM(amount) AS spend
                     FROM transactions WHERE customer_id = ? GROUP BY day ORDER BY day""", (cid,))
    offers = query("""
        SELECT i.offer_code, o.offer_label, i.offer_type, i.received_hour, i.expiry_hour, i.viewed_hour,
               i.completed_hour, i.outcome, i.reward_cost, i.window_spend
        FROM offer_instances i JOIN offers o ON o.offer_id = i.offer_id
        WHERE i.customer_id = ? ORDER BY i.received_hour""", (cid,))
    seg = next((s for s in artifact("segmentation")["segments"] if s["segment"] == row["segment"]), None)
    features = {f["feature"]: f["description"] for f in artifact("model")["features"]}
    for r in row["risk_reasons"]:
        r["description"] = features.get(r["feature"], r["feature"])
    return {"customer": row, "daily": daily, "offers": offers,
            "segment": {k: seg[k] for k in ("segment", "description", "strategy", "avg_spend", "avg_frequency")}
            if seg else None}
