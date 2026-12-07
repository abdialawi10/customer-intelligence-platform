"""Turn analytical outputs into executive recommendations.

Every recommendation is assembled from numbers computed earlier in the
pipeline. Where an impact estimate needs an assumption, the assumption is
stated in ``impact_basis`` and the estimate is labelled as a scenario.
"""
from __future__ import annotations

from typing import Dict, List

from backend.core import budget as B


def _pct(x, digits=0):
    return f"{x * 100:.{digits}f}%"


def _usd(x):
    return f"${x:,.0f}"


def build(seg: Dict, promo: Dict, model: Dict, budget_defaults: Dict, overview: Dict) -> Dict:
    segs = {s["segment"]: s for s in seg["segments"]}
    t = promo["totals"]
    recs: List[Dict] = []

    # 1. Promotional effectiveness: rewards paid on completions nobody viewed.
    recs.append({
        "id": "promo-unviewed-rewards",
        "category": "Promotional effectiveness",
        "title": "Stop paying rewards on offers customers never saw",
        "problem": f"{_pct(t['unviewed_completion_share'])} of offer completions happened without the customer "
                   f"viewing the offer first. Those rewards went to purchases the offer could not have influenced.",
        "supporting_data": [
            f"{t['completions']:,} completions; {_pct(t['unviewed_completion_share'])} had no prior view",
            f"{_usd(t['unviewed_reward_cost'])} of {_usd(t['reward_cost'])} total reward cost "
            f"({_pct(t['unviewed_reward_cost'] / t['reward_cost'])}) went to unviewed completions in the 30-day sample",
        ],
        "action": "Require in-app offer activation (a tap to 'add to card') before a reward can be earned, starting "
                  "with discount offers that are completed most often without a view.",
        "estimated_impact": f"Up to {_usd(t['unviewed_reward_cost'])} of reward cost per 30 days in this sample",
        "impact_basis": "Observed upper bound: assumes none of the unviewed completers would activate. Real savings "
                        "will be lower because some customers will activate offers they would have used anyway.",
        "impact_type": "observed_upper_bound",
        "difficulty": "Medium",
        "priority": "High",
        "kpis": ["Unviewed completion share", "Reward cost per influenced conversion", "Offer view rate"],
        "phase": 30,
    })

    # 2. Channel reach: offers without social have lower view rates.
    ch = {(r["channel"], r["included"]): r for r in promo["by_channel"]}
    s_yes, s_no = ch[("social", True)], ch[("social", False)]
    received_no_social = s_no["received"]
    gain = (s_yes["view_rate"] - s_no["view_rate"]) * received_no_social
    recs.append({
        "id": "promo-social-channel",
        "category": "Promotional effectiveness",
        "title": "Add social delivery to offers that currently skip it",
        "problem": f"Offers sent without social had a {_pct(s_no['view_rate'])} view rate versus "
                   f"{_pct(s_yes['view_rate'])} for offers that included social.",
        "supporting_data": [
            f"{received_no_social:,} offers were sent without social",
            f"Conversion rate: {_pct(s_yes['conversion_rate'])} with social vs {_pct(s_no['conversion_rate'])} without",
        ],
        "action": "Run a controlled test that adds the social channel to the lowest-view offers and compare against "
                  "the current channel mix.",
        "estimated_impact": f"About {gain:,.0f} additional offer views per 30 days if the view-rate gap closed fully",
        "impact_basis": "Scenario: channel mix is confounded with offer design in this data, so the observed gap is an "
                        "upper bound to be validated by the test, not a causal effect.",
        "impact_type": "scenario",
        "difficulty": "Low",
        "priority": "Medium",
        "kpis": ["View rate by channel", "Influenced conversion rate", "Cost per view"],
        "phase": 30,
    })

    # 3. Retention: model-targeted outreach.
    test = model["models"][model["selected_model"]]["test"]
    base_rate = model["design"]["test"]["positive_rate"]
    lift = test["precision"] / base_rate
    at_risk = budget_defaults["values"]["ret_at_risk_customers"]
    recs.append({
        "id": "retention-risk-targeting",
        "category": "Customer retention",
        "title": "Prioritize retention outreach with the inactivity risk score",
        "problem": f"About {_pct(base_rate)} of active customers make no purchase in a given week. Contacting everyone "
                   f"wastes budget on customers who would have returned anyway.",
        "supporting_data": [
            f"{at_risk:,} customers score at or above the model's decision threshold",
            f"On held-out customers, {_pct(test['precision'])} of flagged customers lapsed vs {_pct(base_rate)} "
            f"base rate ({lift:.1f}x more efficient than random targeting)",
            f"Model recall {_pct(test['recall'])}, ROC-AUC {test['roc_auc']:.2f}",
        ],
        "action": "Send a low-cost reactivation offer to customers above the threshold each week, with a 10-20% "
                  "random holdout to measure true retention lift.",
        "estimated_impact": "Use the budget simulator: impact depends on the save rate, which must be measured with "
                            "the holdout.",
        "impact_basis": "Model precision is measured; the share of flagged customers an offer actually saves is not "
                        "observable in this data.",
        "impact_type": "requires_test",
        "difficulty": "Medium",
        "priority": "High",
        "kpis": ["7-day reactivation rate vs holdout", "Cost per retained customer", "Model precision (monitor weekly)"],
        "phase": 60,
    })

    # 4. Revenue growth: potential loyalists' ticket gap.
    if "Potential Loyalists" in segs and "High-Value Loyal" in segs:
        pl, hv = segs["Potential Loyalists"], segs["High-Value Loyal"]
        monthly_gain_per_dollar = pl["customers"] * pl["avg_frequency"]
        recs.append({
            "id": "growth-ticket-size",
            "category": "Revenue growth",
            "title": "Grow basket size among frequent, low-ticket customers",
            "problem": f"Potential Loyalists purchase {pl['avg_frequency']:.1f} times per 30 days, close to High-Value "
                       f"Loyal customers ({hv['avg_frequency']:.1f}), but spend {_usd(pl['avg_ticket'])} per visit "
                       f"versus {_usd(hv['avg_ticket'])}.",
            "supporting_data": [
                f"{pl['customers']:,} customers ({_pct(pl['customer_share'])} of members), "
                f"{_pct(pl['revenue_share'])} of revenue",
                f"Offer influence rate {_pct(pl['influence_rate'])} vs {_pct(hv['influence_rate'])} for High-Value Loyal",
            ],
            "action": "Use spend-threshold offers set just above current ticket size, plus add-on prompts at checkout. "
                      "Measure average ticket, not visit count.",
            "estimated_impact": f"Each +$1 in average ticket = about {_usd(monthly_gain_per_dollar)} revenue per 30 days "
                                f"in this sample",
            "impact_basis": "Arithmetic scenario: customers x observed purchase frequency x $1. Assumes frequency does "
                            "not change.",
            "impact_type": "scenario",
            "difficulty": "Low",
            "priority": "High",
            "kpis": ["Average ticket (segment)", "Purchase frequency (guardrail)", "Offer cost per incremental $"],
            "phase": 30,
        })

    # 5. Customer experience: onboarding new members.
    if "New Members" in segs:
        nm = segs["New Members"]
        avg_view = sum(s["view_rate"] * s["customers"] for s in seg["segments"]) / sum(s["customers"] for s in seg["segments"])
        recs.append({
            "id": "cx-onboarding",
            "category": "Customer experience",
            "title": "Build a structured first-30-days onboarding journey",
            "problem": f"New Members ({nm['customers']:,} customers, median tenure {nm['median_tenure_days']:.0f} days) "
                       f"spend {_usd(nm['avg_spend'])} per 30 days on average, against {_usd(overview['revenue_per_customer'])} "
                       f"for all members.",
            "supporting_data": [
                f"Offer view rate {_pct(nm['view_rate'])} vs {_pct(avg_view)} across all segments",
                f"Estimated monthly retention {_pct(nm['monthly_retention_est'] or 0)} (derived from 15-day repeat activity)",
            ],
            "action": "Trigger a welcome offer in-app on day 1 and a second-visit offer within 7 days; track 30-day "
                      "repeat rate for each sign-up cohort.",
            "estimated_impact": "Not estimated: requires a cohort test",
            "impact_basis": "The 30-day window cannot show how onboarding changes long-term behavior.",
            "impact_type": "requires_test",
            "difficulty": "Medium",
            "priority": "Medium",
            "kpis": ["30-day repeat purchase rate (new cohorts)", "Time to second purchase", "Offer view rate (new members)"],
            "phase": 60,
        })

    # 6. Offer-driven segment: reward depth.
    if "Offer-Driven" in segs:
        od = segs["Offer-Driven"]
        best = next((b for b in promo["best_offer_by_segment"] if b["segment"] == "Offer-Driven"), None)
        recs.append({
            "id": "promo-offer-driven-depth",
            "category": "Promotional effectiveness",
            "title": "Test lower reward depth for Offer-Driven customers",
            "problem": f"Offer-Driven customers generate {_pct(od['revenue_share'])} of revenue with an offer influence "
                       f"rate of {_pct(od['influence_rate'])}, and received {_usd(od['reward_cost'])} in rewards in "
                       f"30 days.",
            "supporting_data": [
                f"Most efficient offer for this segment: {best['most_efficient_offer']} (break-even incrementality "
                f"{_pct(best['most_efficient_break_even'])})" if best else "No offer met the volume threshold",
                f"Highest-converting offer: {best['highest_conversion_offer']} ({_pct(best['highest_conversion_rate'])})"
                if best else "",
            ],
            "action": "Split-test the current reward against a lower reward on the same threshold with a no-offer "
                      "holdout, and shift volume to the offer with the lowest break-even incrementality if lift holds.",
            "estimated_impact": "Not estimated: incrementality must be measured",
            "impact_basis": "Break-even incrementality is computed from observed spend and reward cost at an assumed "
                            "30% margin.",
            "impact_type": "requires_test",
            "difficulty": "Medium",
            "priority": "Medium",
            "kpis": ["Incremental revenue vs holdout", "Reward cost / revenue", "Segment purchase frequency"],
            "phase": 60,
        })

    # 7. Budget efficiency: optimizer vs equal split.
    a = B.Assumptions.from_dict(budget_defaults["values"])
    equal = B.simulate(B.Allocation(*(3 * [a.media_budget() / 3])), a)
    opt = B.optimize(a, "profit")
    diff = opt["result"]["net_profit"] - equal["net_profit"]
    alloc = opt["allocation"]
    recs.append({
        "id": "budget-reallocation",
        "category": "Marketing budget efficiency",
        "title": "Rebalance spend toward the lever with the best marginal return",
        "problem": "Splitting budget evenly ignores that each lever saturates at a different rate.",
        "supporting_data": [
            f"Default scenario: optimizer allocates {_usd(alloc['acquisition'])} acquisition, {_usd(alloc['retention'])} "
            f"retention, {_usd(alloc['promotions'])} promotions of a {_usd(a.media_budget())} media budget",
            f"Projected net profit {_usd(opt['result']['net_profit'])} vs {_usd(equal['net_profit'])} for an equal split",
        ],
        "action": "Use the optimizer allocation as the starting plan, then rerun it monthly as measured conversion and "
                  "save rates replace the assumptions.",
        "estimated_impact": f"{_usd(diff)} more projected net profit over {a.horizon_months} months than an equal split",
        "impact_basis": "Scenario model: depends on assumed response rates, costs and margin (see Budget Optimization).",
        "impact_type": "scenario",
        "difficulty": "Low",
        "priority": "Medium",
        "kpis": ["Marketing ROI by lever", "Cost per incremental conversion", "Marginal ROI at current spend"],
        "phase": 90,
    })

    # 8. Measurement foundation.
    recs.append({
        "id": "measurement-holdouts",
        "category": "Marketing budget efficiency",
        "title": "Make randomized holdouts standard for every campaign",
        "problem": "No offer in the data had a randomized control group, so true incremental lift cannot be measured. "
                   "Every ROI estimate in this platform relies on an assumed incrementality.",
        "supporting_data": [
            f"Viewers vs non-viewers purchase rate in offer window: {_pct(t['purchase_rate_viewed'])} vs "
            f"{_pct(t['purchase_rate_not_viewed'])} (confounded by self-selection)",
        ],
        "action": "Hold out 10% of eligible customers from each campaign and report lift against the holdout.",
        "estimated_impact": "Enables measured ROI; replaces the incrementality assumption",
        "impact_basis": "Process change; no direct revenue estimate.",
        "impact_type": "enabler",
        "difficulty": "Low",
        "priority": "High",
        "kpis": ["Share of campaigns with holdouts", "Measured incremental lift", "Measured save rate"],
        "phase": 30,
    })

    roadmap = {p: [r["id"] for r in recs if r["phase"] == p] for p in (30, 60, 90)}
    return {"recommendations": recs, "roadmap": {
        "30": {"title": "Days 1-30: fix leakage and set up measurement", "items": roadmap[30]},
        "60": {"title": "Days 31-60: targeted retention and segment tests", "items": roadmap[60]},
        "90": {"title": "Days 61-90: reallocate budget on measured results", "items": roadmap[90]},
    }}
