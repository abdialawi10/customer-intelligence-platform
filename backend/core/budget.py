"""Marketing budget simulator and optimizer.

Model
-----
The budget (net of fixed campaign costs) is split across three levers. Each
lever has a saturating response curve, so the first dollars reach the easiest
audience and each additional dollar buys less:

    reach(spend) = audience x (1 - exp(-spend / (audience x unit_cost)))

At low spend, reach ~= spend / unit_cost; reach can never exceed the audience.
The concave curve is what makes a non-trivial optimal allocation exist.

* Acquisition: reach prospects -> conversion rate -> new customers.
* Retention:   contact at-risk customers -> save rate -> customers kept
               who would otherwise lapse.

New and saved customers are valued at AOV x their group's observed purchase
frequency x expected active months over the horizon (monthly retention).
* Promotions:  send offers to active customers -> redemption rate ->
               incrementality share -> incremental redemptions, each worth the
               observed spend per redemption. Unit cost includes the expected
               reward paid on every redemption, incremental or not.

Every input is a scenario assumption. Defaults that come from observed data
(AOV, purchase frequency, at-risk count, redemption rate, reward cost) are
labelled as such by the API; the rest are labelled as assumptions.
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field, replace
from typing import Dict, List, Literal, Optional

import numpy as np
from scipy.optimize import minimize

from . import metrics

Objective = Literal["revenue", "profit", "retention"]
LEVERS = ("acquisition", "retention", "promotions")


@dataclass
class Assumptions:
    total_budget: float = 50_000.0
    fixed_campaign_costs: float = 3_000.0
    horizon_months: int = 6
    average_order_value: float = 12.78
    contribution_margin: float = 0.30
    monthly_retention: float = 0.97
    baseline_monthly_revenue: float = 1_775_452.0
    active_customers: int = 16_578
    # acquisition
    acq_audience: int = 200_000
    acq_cost_per_reach: float = 1.00
    acq_conversion_rate: float = 0.02
    acq_orders_per_month: float = 5.4
    # retention
    ret_at_risk_customers: int = 5_900
    ret_cost_per_contact: float = 4.00
    ret_save_rate: float = 0.09
    ret_orders_per_month: float = 5.0
    # promotions
    promo_audience: int = 16_578
    promo_delivery_cost: float = 0.25
    promo_reward_cost: float = 4.90
    promo_redemption_rate: float = 0.385
    promo_incrementality: float = 0.25
    promo_spend_per_redemption: float = 52.85

    def media_budget(self) -> float:
        return max(self.total_budget - self.fixed_campaign_costs, 0.0)

    @classmethod
    def from_dict(cls, data: Optional[Dict]) -> "Assumptions":
        base = cls()
        if not data:
            return base
        valid = {k: v for k, v in data.items() if k in asdict(base) and v is not None}
        return replace(base, **valid)


@dataclass
class Allocation:
    acquisition: float = 0.0
    retention: float = 0.0
    promotions: float = 0.0

    def total(self) -> float:
        return self.acquisition + self.retention + self.promotions

    def as_array(self) -> np.ndarray:
        return np.array([self.acquisition, self.retention, self.promotions], dtype=float)

    @classmethod
    def from_array(cls, x) -> "Allocation":
        return cls(*(max(float(v), 0.0) for v in x))


def saturating_reach(spend: float, audience: float, unit_cost: float) -> float:
    """audience x (1 - exp(-spend / (audience x unit_cost))). Zero if any input is non-positive."""
    if spend <= 0 or audience <= 0 or unit_cost <= 0:
        return 0.0
    return audience * (1.0 - math.exp(-spend / (audience * unit_cost)))


def simulate(alloc: Allocation, a: Assumptions) -> Dict:
    """Project outcomes for one allocation. Pure function, no side effects."""
    # Revenue credited per customer over the horizon, using each group's own
    # observed purchase frequency and the monthly retention assumption.
    value_per_new = metrics.expected_orders(a.acq_orders_per_month, a.monthly_retention,
                                            a.horizon_months) * a.average_order_value
    value_per_saved = metrics.expected_orders(a.ret_orders_per_month, a.monthly_retention,
                                              a.horizon_months) * a.average_order_value

    # Acquisition
    acq_reach = saturating_reach(alloc.acquisition, a.acq_audience, a.acq_cost_per_reach)
    new_customers = acq_reach * a.acq_conversion_rate
    acq_revenue = new_customers * value_per_new

    # Retention
    contacted = saturating_reach(alloc.retention, a.ret_at_risk_customers, a.ret_cost_per_contact)
    saved = contacted * a.ret_save_rate
    ret_revenue = saved * value_per_saved

    # Promotions: expected cost per send includes the reward paid on redemptions.
    promo_unit_cost = a.promo_delivery_cost + a.promo_redemption_rate * a.promo_reward_cost
    sends = saturating_reach(alloc.promotions, a.promo_audience, promo_unit_cost)
    redemptions = sends * a.promo_redemption_rate
    # Only the incremental share of redeemers' spend counts as revenue the offer created.
    incremental_orders = redemptions * a.promo_incrementality
    promo_revenue = incremental_orders * a.promo_spend_per_redemption

    media_spend = alloc.total()
    total_spend = media_spend + a.fixed_campaign_costs
    incremental_revenue = acq_revenue + ret_revenue + promo_revenue
    gross_profit = incremental_revenue * a.contribution_margin
    net_profit = gross_profit - total_spend
    baseline_revenue = a.baseline_monthly_revenue * a.horizon_months

    def lever(spend, revenue, conversions, conversion_label):
        gp = revenue * a.contribution_margin
        return {
            "spend": spend,
            "incremental_revenue": revenue,
            "gross_profit": gp,
            "net_profit": gp - spend,
            "roi": metrics.safe_div(gp - spend, spend),
            "conversions": conversions,
            "conversion_label": conversion_label,
            "cost_per_conversion": metrics.safe_div(spend, conversions),
        }

    retention_lift_pp = metrics.safe_div(saved, a.active_customers)
    return {
        "allocation": asdict(alloc),
        "media_spend": media_spend,
        "fixed_costs": a.fixed_campaign_costs,
        "total_spend": total_spend,
        "unallocated": max(a.media_budget() - media_spend, 0.0),
        "baseline_revenue": baseline_revenue,
        "incremental_revenue": incremental_revenue,
        "projected_revenue": baseline_revenue + incremental_revenue,
        "gross_profit": gross_profit,
        "net_profit": net_profit,
        "roi": metrics.safe_div(net_profit, total_spend),
        "break_even_revenue": metrics.break_even_revenue(total_spend, a.contribution_margin),
        # How far every response rate could fall (proportionally) before profit hits 0.
        "break_even_margin_of_safety": (1 - total_spend / gross_profit) if gross_profit > 0 else None,
        "incremental_conversions": new_customers + saved + incremental_orders,
        "cost_per_incremental_conversion": metrics.safe_div(total_spend, new_customers + saved + incremental_orders),
        "new_customers": new_customers,
        "cac": metrics.customer_acquisition_cost(alloc.acquisition, new_customers),
        "customers_saved": saved,
        "retention_lift_pp": retention_lift_pp,
        "at_risk_retained_share": metrics.safe_div(saved, a.ret_at_risk_customers),
        "incremental_orders": incremental_orders,
        # Incrementality at which the first promo dollars pay back (before saturation).
        "promo_break_even_incrementality": metrics.safe_div(
            promo_unit_cost, a.promo_redemption_rate * a.promo_spend_per_redemption * a.contribution_margin),
        "value_per_new_customer": value_per_new,
        "value_per_saved_customer": value_per_saved,
        "levers": {
            "acquisition": lever(alloc.acquisition, acq_revenue, new_customers, "new customers"),
            "retention": lever(alloc.retention, ret_revenue, saved, "customers saved"),
            "promotions": lever(alloc.promotions, promo_revenue, incremental_orders, "incremental redemptions"),
        },
    }


def _objective_value(result: Dict, objective: Objective) -> float:
    if objective == "revenue":
        return result["incremental_revenue"]
    if objective == "profit":
        return result["net_profit"]
    return result["customers_saved"]


@dataclass
class Constraints:
    min_share: Dict[str, float] = field(default_factory=lambda: {k: 0.0 for k in LEVERS})
    max_share: Dict[str, float] = field(default_factory=lambda: {k: 1.0 for k in LEVERS})
    min_net_profit: float = 0.0  # used by the retention objective


def optimize(a: Assumptions, objective: Objective = "profit", constraints: Optional[Constraints] = None) -> Dict:
    """Find the allocation that maximizes the objective with SciPy SLSQP.

    * revenue   - maximize incremental revenue; budget may be fully spent.
    * profit    - maximize net profit; leaving budget unspent is allowed when
                  the marginal dollar no longer pays back.
    * retention - maximize customers saved subject to net profit >= min_net_profit
                  ("improve retention without losing money").

    Several starting points are tried because SLSQP is a local method; the
    response curves are concave so the problem is well behaved, but the
    multi-start makes the result robust to the profit constraint.
    """
    c = constraints or Constraints()
    budget = a.media_budget()
    if budget <= 0:
        res = simulate(Allocation(), a)
        return {"objective": objective, "status": "no_budget", "message": "Fixed costs consume the full budget.",
                "result": res, "allocation": res["allocation"]}

    lo = np.array([c.min_share.get(k, 0.0) * budget for k in LEVERS])
    hi = np.array([c.max_share.get(k, 1.0) * budget for k in LEVERS])
    if lo.sum() > budget + 1e-6 or np.any(lo > hi):
        raise ValueError("Infeasible constraints: minimum shares exceed the budget or maximum shares.")

    scale = max(budget, 1.0)
    # Normalize the objective so SLSQP's tolerances behave the same whether the
    # objective is measured in dollars or in customers.
    ref = max(abs(_objective_value(simulate(Allocation(*(np.full(3, budget / 3))), a), objective)), 1.0)

    def f(x):
        r = simulate(Allocation.from_array(x * scale), a)
        return -_objective_value(r, objective) / ref

    cons = [{"type": "ineq", "fun": lambda x: budget / scale - np.sum(x)}]
    if objective == "revenue":
        cons = [{"type": "eq", "fun": lambda x: budget / scale - np.sum(x)}] if hi.sum() >= budget else cons
    if objective == "retention":
        cons.append({"type": "ineq",
                     "fun": lambda x: (simulate(Allocation.from_array(x * scale), a)["net_profit"] - c.min_net_profit) / scale})

    bounds = list(zip(lo / scale, hi / scale))
    starts = [
        np.clip(np.full(3, budget / 3), lo, hi) / scale,
        np.clip(np.array([0.6, 0.2, 0.2]) * budget, lo, hi) / scale,
        np.clip(np.array([0.2, 0.6, 0.2]) * budget, lo, hi) / scale,
        np.clip(np.array([0.2, 0.2, 0.6]) * budget, lo, hi) / scale,
        lo / scale,
    ]
    best = None
    for x0 in starts:
        out = minimize(f, x0, method="SLSQP", bounds=bounds, constraints=cons,
                       options={"maxiter": 300, "ftol": 1e-9})
        x = np.clip(out.x, lo / scale, hi / scale)
        if np.sum(x) * scale > budget * (1 + 1e-6):
            x = x * (budget / scale) / np.sum(x)
        r = simulate(Allocation.from_array(x * scale), a)
        feasible = objective != "retention" or r["net_profit"] >= c.min_net_profit - 1.0
        score = _objective_value(r, objective)
        if feasible and (best is None or score > best[0]):
            best = (score, r)

    if best is None:
        # Retention target infeasible: fall back to the allocation that loses the least money.
        fallback = optimize(a, "profit", c)
        fallback["status"] = "profit_constraint_infeasible"
        fallback["objective"] = objective
        fallback["message"] = ("No allocation keeps net profit above the floor; showing the "
                               "profit-maximizing allocation instead.")
        return fallback

    result = best[1]
    return {
        "objective": objective,
        "status": "optimal",
        "message": None,
        "allocation": result["allocation"],
        "shares": {k: metrics.safe_div(result["allocation"][k], budget) for k in LEVERS},
        "result": result,
    }


SENSITIVITY_PARAMS: List[str] = [
    "average_order_value", "contribution_margin", "monthly_retention",
    "acq_conversion_rate", "acq_cost_per_reach", "ret_save_rate",
    "ret_cost_per_contact", "promo_redemption_rate", "promo_incrementality",
    "promo_spend_per_redemption",
]


def sensitivity(a: Assumptions, alloc: Allocation, objective: Objective = "profit", delta: float = 0.2) -> Dict:
    """One-at-a-time sensitivity (tornado) analysis.

    For each assumption, move it down and up by ``delta`` (default 20%) and
    report (1) net profit at the *current* allocation and (2) the allocation the
    optimizer would recommend instead. Retention probabilities are capped below 1.
    """
    base = simulate(alloc, a)
    base_opt = optimize(a, objective)
    rows = []
    for p in SENSITIVITY_PARAMS:
        v = getattr(a, p)
        entry = {"parameter": p, "base_value": v}
        for label, factor in (("low", 1 - delta), ("high", 1 + delta)):
            nv = v * factor
            if p in ("monthly_retention", "contribution_margin", "acq_conversion_rate",
                     "ret_save_rate", "promo_redemption_rate", "promo_incrementality"):
                nv = min(nv, 0.99)
            a2 = replace(a, **{p: nv})
            sim = simulate(alloc, a2)
            opt = optimize(a2, objective)
            entry[label] = {
                "value": nv,
                "net_profit": sim["net_profit"],
                "net_profit_change": sim["net_profit"] - base["net_profit"],
                "recommended_allocation": opt["allocation"],
            }
        entry["swing"] = abs(entry["high"]["net_profit"] - entry["low"]["net_profit"])
        rows.append(entry)
    rows.sort(key=lambda r: r["swing"], reverse=True)
    return {"delta": delta, "base_net_profit": base["net_profit"],
            "base_recommended_allocation": base_opt["allocation"], "rows": rows}
