"""Marketing budget simulator, optimizer and sensitivity analysis."""
from __future__ import annotations

from typing import Dict, Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator

from backend.core import budget as B
from ..db import artifact

router = APIRouter(prefix="/api/budget", tags=["budget"])

Rate = Field(None, ge=0, le=1)
Money = Field(None, ge=0, le=1e9)


class AssumptionsIn(BaseModel):
    total_budget: Optional[float] = Field(None, ge=0, le=1e8)
    fixed_campaign_costs: Optional[float] = Money
    horizon_months: Optional[int] = Field(None, ge=1, le=36)
    average_order_value: Optional[float] = Field(None, gt=0, le=1e4)
    contribution_margin: Optional[float] = Rate
    monthly_retention: Optional[float] = Rate
    baseline_monthly_revenue: Optional[float] = Money
    active_customers: Optional[int] = Field(None, ge=0, le=1e9)
    acq_audience: Optional[int] = Field(None, ge=0, le=1e9)
    acq_cost_per_reach: Optional[float] = Field(None, gt=0, le=1e4)
    acq_conversion_rate: Optional[float] = Rate
    acq_orders_per_month: Optional[float] = Field(None, ge=0, le=100)
    ret_at_risk_customers: Optional[int] = Field(None, ge=0, le=1e9)
    ret_cost_per_contact: Optional[float] = Field(None, gt=0, le=1e4)
    ret_save_rate: Optional[float] = Rate
    ret_orders_per_month: Optional[float] = Field(None, ge=0, le=100)
    promo_audience: Optional[int] = Field(None, ge=0, le=1e9)
    promo_delivery_cost: Optional[float] = Field(None, ge=0, le=1e4)
    promo_reward_cost: Optional[float] = Field(None, ge=0, le=1e4)
    promo_redemption_rate: Optional[float] = Rate
    promo_incrementality: Optional[float] = Rate
    promo_spend_per_redemption: Optional[float] = Field(None, ge=0, le=1e5)


class AllocationIn(BaseModel):
    acquisition: float = Field(0, ge=0)
    retention: float = Field(0, ge=0)
    promotions: float = Field(0, ge=0)


class ConstraintsIn(BaseModel):
    min_share: Dict[str, float] = Field(default_factory=dict)
    max_share: Dict[str, float] = Field(default_factory=dict)
    min_net_profit: float = 0.0

    @model_validator(mode="after")
    def check(self):
        for d in (self.min_share, self.max_share):
            for k, v in d.items():
                if k not in B.LEVERS:
                    raise ValueError(f"Unknown lever '{k}'")
                if not 0 <= v <= 1:
                    raise ValueError("Shares must be between 0 and 1")
        return self


def _assumptions(a: Optional[AssumptionsIn]) -> B.Assumptions:
    defaults = artifact("budget_defaults")["values"]
    merged = {**defaults, **(a.model_dump(exclude_none=True) if a else {})}
    return B.Assumptions.from_dict(merged)


class SimulateIn(BaseModel):
    assumptions: Optional[AssumptionsIn] = None
    allocation: AllocationIn


class OptimizeIn(BaseModel):
    assumptions: Optional[AssumptionsIn] = None
    objective: Literal["revenue", "profit", "retention"] = "profit"
    constraints: Optional[ConstraintsIn] = None


class SensitivityIn(BaseModel):
    assumptions: Optional[AssumptionsIn] = None
    allocation: AllocationIn
    objective: Literal["revenue", "profit", "retention"] = "profit"
    delta: float = Field(0.2, gt=0, le=0.9)


@router.get("/defaults")
def defaults():
    return artifact("budget_defaults")


@router.post("/simulate")
def simulate(body: SimulateIn):
    a = _assumptions(body.assumptions)
    alloc = B.Allocation(**body.allocation.model_dump())
    if alloc.total() > a.media_budget() + 0.01:
        raise HTTPException(status_code=422, detail=f"Allocation (${alloc.total():,.0f}) exceeds the media budget "
                                                    f"(${a.media_budget():,.0f} after fixed costs).")
    return B.simulate(alloc, a)


@router.post("/optimize")
def optimize(body: OptimizeIn):
    a = _assumptions(body.assumptions)
    c = B.Constraints()
    if body.constraints:
        c.min_share.update(body.constraints.min_share)
        c.max_share.update(body.constraints.max_share)
        c.min_net_profit = body.constraints.min_net_profit
    try:
        out = B.optimize(a, body.objective, c)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    equal = B.simulate(B.Allocation(*(3 * [a.media_budget() / 3])), a)
    return {**out, "equal_split": equal}


@router.post("/sensitivity")
def sensitivity(body: SensitivityIn):
    a = _assumptions(body.assumptions)
    return B.sensitivity(a, B.Allocation(**body.allocation.model_dump()), body.objective, body.delta)
