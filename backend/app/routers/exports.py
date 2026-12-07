"""CSV exports and the executive report download."""
from __future__ import annotations

import csv
import io
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, StreamingResponse

from ..db import ROOT, artifact, customer_filter_sql, query

router = APIRouter(prefix="/api", tags=["exports"])

REPORT_PATH = ROOT / "reports" / "executive_report.pdf"


def _csv(rows, filename: str, columns=None) -> StreamingResponse:
    buf = io.StringIO()
    if rows:
        cols = columns or list(rows[0].keys())
        w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({k: (round(v, 4) if isinstance(v, float) else v) for k, v in r.items()})
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/export/{name}.csv")
def export(name: str, segment: Optional[str] = None, risk_tier: Optional[str] = None,
           gender: Optional[str] = None, age_band: Optional[str] = None, income_band: Optional[str] = None):
    if name == "customers":
        where, params = customer_filter_sql(gender, age_band, income_band, segment, None, risk_tier)
        rows = query(f"""
            SELECT c.display_id, c.customer_id, c.gender, c.age, c.income, c.member_since, f.segment,
                   f.frequency, f.monetary, f.avg_ticket, f.recency_days, f.offers_received, f.offers_viewed,
                   f.influenced_completions, f.unviewed_completions, f.reward_cost, f.clv_estimate,
                   f.risk_score, f.risk_tier
            FROM customers c JOIN customer_features f ON f.customer_id = c.customer_id
            WHERE 1=1 {where} ORDER BY f.monetary DESC""", params)
        return _csv(rows, "customers.csv")
    if name == "segments":
        segs = artifact("segmentation")["segments"]
        cols = ["segment", "customers", "customer_share", "revenue", "revenue_share", "avg_spend", "avg_frequency",
                "avg_ticket", "median_recency_days", "influence_rate", "view_rate", "unviewed_completion_share",
                "reward_cost", "clv_estimate", "mean_risk_score", "high_risk_share", "strategy"]
        return _csv(segs, "segments.csv", cols)
    if name == "offers":
        rows = artifact("promotions")["by_offer"]
        cols = ["offer_code", "offer_label", "offer_type", "reward", "difficulty", "duration_days", "received",
                "view_rate", "completion_rate", "conversion_rate", "unviewed_completion_share", "reward_cost",
                "unviewed_reward_cost", "cost_per_conversion", "break_even_incrementality"]
        return _csv(rows, "offers.csv", cols)
    if name == "at_risk":
        rows = query("""
            SELECT c.display_id, c.customer_id, f.segment, f.risk_score, f.risk_tier, f.recency_days,
                   f.frequency, f.monetary, f.clv_estimate
            FROM customer_features f JOIN customers c ON c.customer_id = f.customer_id
            WHERE f.risk_tier IN ('High', 'Medium') ORDER BY f.risk_score DESC""")
        return _csv(rows, "at_risk_customers.csv")
    if name == "forecast":
        return _csv(artifact("forecast")["forecast"], "revenue_forecast.csv")
    if name == "recommendations":
        recs = artifact("recommendations")["recommendations"]
        rows = [{**r, "supporting_data": " | ".join(r["supporting_data"]), "kpis": " | ".join(r["kpis"])} for r in recs]
        cols = ["category", "title", "priority", "difficulty", "phase", "problem", "supporting_data", "action",
                "estimated_impact", "impact_basis", "kpis"]
        return _csv(rows, "recommendations.csv", cols)
    raise HTTPException(status_code=404, detail=f"Unknown export '{name}'")


@router.get("/report/executive.pdf")
def executive_report():
    if not REPORT_PATH.exists():
        raise HTTPException(status_code=404, detail="Report not built. Run `python -m reports.build_report`.")
    return FileResponse(REPORT_PATH, media_type="application/pdf", filename="executive_report.pdf")
