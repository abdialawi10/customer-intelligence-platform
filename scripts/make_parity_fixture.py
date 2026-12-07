"""Generate tests/fixtures/budget_parity.json: Python simulator outputs that the
TypeScript mirror (frontend/src/lib/budget.ts) must reproduce exactly.

    PYTHONPATH=. python scripts/make_parity_fixture.py
"""
import json
from dataclasses import asdict, replace
from pathlib import Path

from backend.core import budget as B

base = B.Assumptions()
cases = [
    (base, B.Allocation(20_000, 10_000, 5_000)),
    (base, B.Allocation(0, 0, 0)),
    (replace(base, horizon_months=1, monthly_retention=0.5), B.Allocation(1_000, 40_000, 2_000)),
    (replace(base, promo_incrementality=0.9, contribution_margin=0.6), B.Allocation(0, 0, 47_000)),
    (replace(base, acq_audience=0, ret_at_risk_customers=10), B.Allocation(5_000, 5_000, 5_000)),
    (replace(base, total_budget=1_000, fixed_campaign_costs=2_000), B.Allocation(0, 0, 0)),
]
out = [{"assumptions": asdict(a), "allocation": asdict(al), "result": B.simulate(al, a)} for a, al in cases]
path = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "budget_parity.json"
path.write_text(json.dumps(out, indent=1))
print(f"wrote {len(out)} cases to {path}")
