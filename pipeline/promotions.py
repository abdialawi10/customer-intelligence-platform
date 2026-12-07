"""Promotional offer performance (Starbucks dataset).

Important caveat: every comparison here is observational. Offers were not
randomly withheld from a control group, so a higher spend among customers who
viewed an offer may reflect who chooses to open offers rather than the offer
itself. We therefore report:

* funnel rates (view, completion, influenced completion);
* reward cost that went to completions without a prior view, which is cost
  with no plausible influence;
* a *break-even incrementality* per offer: the share of converted spend that
  would need to be truly incremental for the reward cost to pay back at the
  assumed margin. This avoids inventing a lift number while still showing which
  offers are easiest to justify.
"""
from __future__ import annotations

from typing import Dict

import numpy as np
import pandas as pd

from backend.core import metrics as M
from . import config as C


def _funnel(g: pd.DataFrame) -> Dict:
    n = len(g)
    promo = g[g.offer_type != "informational"]
    completed = int(promo["completed"].sum())
    converted = g[g.converted == 1]
    reward = float(g["reward_cost"].sum())
    unviewed_reward = float(promo.loc[(promo.completed == 1) & (promo.viewed_before_completion == 0), "reward_cost"].sum())
    conv_spend = float(converted["window_spend"].sum())
    viewed = g[g.viewed == 1]
    not_viewed = g[g.viewed == 0]
    return {
        "received": n,
        "view_rate": float(g["viewed"].mean()) if n else None,
        "completion_rate": float(promo["completed"].mean()) if len(promo) else None,
        "conversion_rate": float(g["converted"].mean()) if n else None,
        "conversions": int(g["converted"].sum()),
        "completions": completed,
        "unviewed_completion_share": M.safe_div(
            float(((promo.completed == 1) & (promo.viewed_before_completion == 0)).sum()), completed),
        "reward_cost": reward,
        "unviewed_reward_cost": unviewed_reward,
        "cost_per_conversion": M.safe_div(reward, float(g["converted"].sum())),
        "converted_window_spend": conv_spend,
        "spend_per_reward_dollar": M.safe_div(conv_spend, reward),
        "break_even_incrementality": M.safe_div(reward, conv_spend * C.ASSUMED_CONTRIBUTION_MARGIN),
        "purchase_rate_viewed": float((viewed["window_transactions"] > 0).mean()) if len(viewed) else None,
        "purchase_rate_not_viewed": float((not_viewed["window_transactions"] > 0).mean()) if len(not_viewed) else None,
        "avg_window_spend_viewed": float(viewed["window_spend"].mean()) if len(viewed) else None,
        "avg_window_spend_not_viewed": float(not_viewed["window_spend"].mean()) if len(not_viewed) else None,
    }


def run(instances: pd.DataFrame, offers: pd.DataFrame, customer_features: pd.DataFrame,
        customers: pd.DataFrame) -> Dict:
    inst = instances.merge(customer_features[["customer_id", "segment"]], on="customer_id", how="left") \
        .merge(customers[["customer_id", "gender", "age_band", "income_band", "demographics_missing"]],
               on="customer_id", how="left")

    by_offer = []
    for oid, g in inst.groupby("offer_id"):
        o = offers.set_index("offer_id").loc[oid]
        row = {"offer_id": oid, "offer_code": o.offer_code, "offer_label": o.offer_label,
               "offer_type": o.offer_type, "reward": int(o.reward), "difficulty": int(o.difficulty),
               "duration_days": int(o.duration_days),
               "channels": [c for c in ["email", "mobile", "social", "web"] if o[f"ch_{c}"] == 1]}
        row.update(_funnel(g))
        by_offer.append(row)
    by_offer.sort(key=lambda r: r["offer_code"])

    by_type = [{"offer_type": t, **_funnel(g)} for t, g in inst.groupby("offer_type")]

    # Channel comparison: social vs no social (confounded with offer design; labelled as such).
    inst = inst.merge(offers[["offer_id", "ch_social", "ch_web"]], on="offer_id")
    by_channel = []
    for ch in ["ch_social", "ch_web"]:
        for flag, g in inst.groupby(ch):
            by_channel.append({"channel": ch.replace("ch_", ""), "included": bool(flag), **_funnel(g)})

    known = inst[inst.demographics_missing == 0]
    demo = {}
    for dim in ["gender", "age_band", "income_band"]:
        rows = []
        for (val, t), g in known.groupby([dim, "offer_type"]):
            rows.append({"group": val, "offer_type": t, "received": len(g),
                         "view_rate": float(g.viewed.mean()), "conversion_rate": float(g.converted.mean())})
        demo[dim] = rows

    seg_offer = []
    for (seg, code), g in inst.groupby(["segment", "offer_id"]):
        o = offers.set_index("offer_id").loc[code]
        seg_offer.append({"segment": seg, "offer_code": o.offer_code, "offer_label": o.offer_label,
                          "offer_type": o.offer_type, "received": len(g),
                          "view_rate": float(g.viewed.mean()), "conversion_rate": float(g.converted.mean()),
                          "unviewed_completion_share": M.safe_div(
                              float(((g.completed == 1) & (g.viewed_before_completion == 0)).sum()),
                              float(g.completed.sum())),
                          "break_even_incrementality": M.safe_div(
                              float(g.reward_cost.sum()),
                              float(g.loc[g.converted == 1, "window_spend"].sum()) * C.ASSUMED_CONTRIBUTION_MARGIN)})

    seg_type = [{"segment": s, "offer_type": t, **_funnel(g)} for (s, t), g in inst.groupby(["segment", "offer_type"])]

    # Best offer per segment: highest conversion among reward-bearing offers with enough volume,
    # tie-broken by lowest break-even incrementality.
    best = []
    sdf = pd.DataFrame(seg_offer)
    for seg, g in sdf[(sdf.offer_type != "informational") & (sdf.received >= 200)].groupby("segment"):
        top = g.sort_values(["conversion_rate"], ascending=False).iloc[0]
        cheapest = g.dropna(subset=["break_even_incrementality"]).sort_values("break_even_incrementality").iloc[0]
        best.append({"segment": seg, "highest_conversion_offer": top.offer_code,
                     "highest_conversion_rate": float(top.conversion_rate),
                     "most_efficient_offer": cheapest.offer_code,
                     "most_efficient_break_even": float(cheapest.break_even_incrementality)})

    totals = _funnel(inst)
    return {
        "artifact": {
            "totals": totals,
            "by_offer": by_offer,
            "by_type": by_type,
            "by_channel": by_channel,
            "by_demographic": demo,
            "by_segment_offer": seg_offer,
            "by_segment_type": seg_type,
            "best_offer_by_segment": best,
            "assumed_margin": C.ASSUMED_CONTRIBUTION_MARGIN,
            "definitions": {
                "view_rate": "Offers viewed within their validity window / offers received",
                "completion_rate": "BOGO and discount offers completed / received (informational offers cannot be completed)",
                "conversion_rate": "BOGO/discount: viewed then completed within validity. Informational: viewed, then any "
                                   "purchase before expiry.",
                "unviewed_completion_share": "Completions with no prior view / all completions. These rewards were paid "
                                             "to customers who did not know about the offer.",
                "break_even_incrementality": "Reward cost / (assumed margin x spend by converted customers in the offer "
                                             "window). If at least this share of that spend is truly incremental, the "
                                             "offer pays back. Lower is easier to justify.",
            },
            "causal_caveat": "Observational data with no randomized holdout. Differences between viewers and non-viewers "
                             "include self-selection and should not be read as causal lift.",
        },
        "instances": inst,
    }
