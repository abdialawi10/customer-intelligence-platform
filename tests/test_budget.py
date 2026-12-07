"""Budget simulator and optimizer: correctness, edge cases and optimality checks."""
import itertools

import numpy as np
import pytest

from backend.core import budget as B


@pytest.fixture
def a():
    return B.Assumptions()


def test_zero_spend_has_only_fixed_cost(a):
    r = B.simulate(B.Allocation(), a)
    assert r["incremental_revenue"] == 0
    assert r["net_profit"] == pytest.approx(-a.fixed_campaign_costs)
    assert r["cac"] is None


def test_reach_is_saturating_and_bounded():
    small = B.saturating_reach(100, 1000, 1.0)
    assert small == pytest.approx(100, rel=0.06)  # ~linear at low spend
    assert B.saturating_reach(1e9, 1000, 1.0) == pytest.approx(1000)
    assert B.saturating_reach(-5, 1000, 1.0) == 0
    assert B.saturating_reach(100, 0, 1.0) == 0


def test_simulation_identities(a):
    r = B.simulate(B.Allocation(20_000, 10_000, 5_000), a)
    levers = r["levers"]
    assert r["incremental_revenue"] == pytest.approx(sum(l["incremental_revenue"] for l in levers.values()))
    assert r["gross_profit"] == pytest.approx(r["incremental_revenue"] * a.contribution_margin)
    assert r["net_profit"] == pytest.approx(r["gross_profit"] - r["total_spend"])
    assert r["total_spend"] == pytest.approx(35_000 + a.fixed_campaign_costs)
    assert r["roi"] == pytest.approx(r["net_profit"] / r["total_spend"])
    assert r["projected_revenue"] == pytest.approx(r["baseline_revenue"] + r["incremental_revenue"])
    assert r["unallocated"] == pytest.approx(a.media_budget() - 35_000)


def test_promo_break_even_incrementality_is_exact_at_low_volume(a):
    # Break-even incrementality is defined for the first dollars (before audience saturation):
    # at that incrementality, gross profit per dollar of promo spend -> 1.
    from dataclasses import replace
    be = B.simulate(B.Allocation(promotions=1), a)["promo_break_even_incrementality"]
    lever = B.simulate(B.Allocation(promotions=1), replace(a, promo_incrementality=be))["levers"]["promotions"]
    assert lever["gross_profit"] / lever["spend"] == pytest.approx(1.0, rel=1e-3)


def test_more_spend_never_reduces_revenue(a):
    prev = -1
    for s in np.linspace(0, a.media_budget(), 10):
        rev = B.simulate(B.Allocation(acquisition=s), a)["incremental_revenue"]
        assert rev >= prev
        prev = rev


def _grid_best(a, objective, step=1000):
    budget = a.media_budget()
    best = -np.inf
    for x, y in itertools.product(np.arange(0, budget + 1, step), repeat=2):
        if x + y > budget:
            continue
        for z in ([budget - x - y] if objective == "revenue" else np.arange(0, budget - x - y + 1, step)):
            r = B.simulate(B.Allocation(x, y, z), a)
            if objective == "retention" and r["net_profit"] < 0:
                continue
            v = {"revenue": r["incremental_revenue"], "profit": r["net_profit"], "retention": r["customers_saved"]}[objective]
            best = max(best, v)
    return best


@pytest.mark.parametrize("objective", ["revenue", "profit", "retention"])
def test_optimizer_matches_or_beats_grid_search(objective):
    a = B.Assumptions(total_budget=20_000, fixed_campaign_costs=2_000)
    out = B.optimize(a, objective)
    key = {"revenue": "incremental_revenue", "profit": "net_profit", "retention": "customers_saved"}[objective]
    assert out["result"][key] >= _grid_best(a, objective) * 0.999 - 1e-6
    assert sum(out["allocation"].values()) <= a.media_budget() + 1


def test_optimizer_respects_share_constraints(a):
    c = B.Constraints(min_share={"acquisition": 0, "retention": 0, "promotions": 0.2},
                      max_share={"acquisition": 0.5, "retention": 1, "promotions": 1})
    out = B.optimize(a, "profit", c)
    budget = a.media_budget()
    assert out["allocation"]["promotions"] >= 0.2 * budget - 1
    assert out["allocation"]["acquisition"] <= 0.5 * budget + 1


def test_infeasible_constraints_raise(a):
    c = B.Constraints(min_share={"acquisition": 0.7, "retention": 0.7, "promotions": 0})
    with pytest.raises(ValueError):
        B.optimize(a, "profit", c)


def test_fixed_costs_exceed_budget(a):
    from dataclasses import replace
    out = B.optimize(replace(a, total_budget=1000, fixed_campaign_costs=5000), "profit")
    assert out["status"] == "no_budget"


def test_retention_objective_falls_back_when_unprofitable(a):
    from dataclasses import replace
    bad = replace(a, contribution_margin=0.01)
    out = B.optimize(bad, "retention")
    assert out["status"] == "profit_constraint_infeasible"


def test_unprofitable_levers_get_no_profit_budget(a):
    from dataclasses import replace
    out = B.optimize(replace(a, promo_incrementality=0.0), "profit")
    assert out["allocation"]["promotions"] == pytest.approx(0, abs=1.0)


def test_sensitivity_rows_sorted_and_symmetric(a):
    s = B.sensitivity(a, B.Allocation(20_000, 10_000, 5_000))
    swings = [r["swing"] for r in s["rows"]]
    assert swings == sorted(swings, reverse=True)
    margin = next(r for r in s["rows"] if r["parameter"] == "contribution_margin")
    assert margin["low"]["net_profit"] < s["base_net_profit"] < margin["high"]["net_profit"]


def test_from_dict_ignores_unknown_and_none():
    a = B.Assumptions.from_dict({"total_budget": 123, "nonsense": 1, "horizon_months": None})
    assert a.total_budget == 123 and a.horizon_months == B.Assumptions().horizon_months
