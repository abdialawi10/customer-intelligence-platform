"""RFM + offer-response customer segmentation.

Method
------
1. Build one row per purchasing customer over the full 30-day window:
   recency (days since last purchase), frequency (purchases), monetary
   (spend), offer influence rate (share of BOGO/discount offers received that
   were viewed *before* being completed) and membership tenure.
2. Log-transform the skewed variables, standardize, and run K-Means.
3. Name clusters with transparent rules applied to cluster medians (see
   ``name_clusters``), so names do not depend on arbitrary cluster numbers.
4. Members with no purchase in the window cannot be placed on the recency axis
   and are assigned to "Inactive" by rule.

K-Means silhouette scores on this data are low (~0.2-0.3) for every k: customer
behavior is a continuum, not a set of natural islands. We use k = 6 because it
is the smallest k that isolates new members (who need a distinct onboarding
action) while keeping every segment above 5% of customers. Stability is
checked by refitting on bootstrap samples (adjusted Rand index).
"""
from __future__ import annotations

from typing import Dict

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.metrics import adjusted_rand_score, silhouette_score
from sklearn.preprocessing import StandardScaler

from backend.core import metrics as M
from . import config as C

SEGMENT_PLAYBOOK = {
    "High-Value Loyal": {
        "description": "Frequent, recent, high-spend customers who also respond to offers they open.",
        "why_it_matters": "The smallest group that drives the largest share of revenue. Losing a few of them "
                          "costs more than losing many low-value customers.",
        "strategy": "Protect, don't discount. Recognition and early access instead of blanket offers; "
                    "suppress offers they would complete anyway; monitor risk score weekly.",
        "color": "#1f4d3a",
    },
    "Potential Loyalists": {
        "description": "Visit as often as the best customers but spend far less per visit.",
        "why_it_matters": "Habit is already formed; the gap is basket size. Moving average ticket up is "
                          "cheaper than creating a new habit.",
        "strategy": "Spend-threshold offers set just above the current ticket (e.g. spend $10 get $2), "
                    "bundles and add-on prompts. Measure ticket size, not visits.",
        "color": "#4f7f68",
    },
    "Offer-Driven": {
        "description": "Mid-to-high spend that is concentrated around offers; purchases slow between offers.",
        "why_it_matters": "Revenue is real but partly bought with rewards. Margin depends on whether offers are "
                          "incremental for this group.",
        "strategy": "Keep offers but lower reward depth and test frequency caps with a holdout group to "
                    "measure true incremental lift before scaling.",
        "color": "#b7791f",
    },
    "New Members": {
        "description": "Joined the program in the last ~3 months; behavior not yet established.",
        "why_it_matters": "Early experiences set long-term habits; this is the cheapest moment to build frequency.",
        "strategy": "Structured onboarding: a welcome offer viewed in-app, then a second-visit offer within 7 days. "
                    "Track 30-day repeat rate.",
        "color": "#2b6cb0",
    },
    "At-Risk": {
        "description": "Low frequency and low spend with weak response to offers; highest predicted inactivity "
                     "among active customers.",
        "why_it_matters": "These customers are still purchasing but are the most likely to lapse next week.",
        "strategy": "Low-cost reactivation: informational and low-difficulty offers through the channels they view "
                    "(mobile/social). Prioritize by model risk score and cap spend per customer.",
        "color": "#c05621",
    },
    "Occasional": {
        "description": "Low frequency and low spend with weak response to offers.",
        "why_it_matters": "Large group with limited near-term value; over-investing here destroys ROI.",
        "strategy": "Low-cost automated touches only; test whether informational content moves frequency.",
        "color": "#718096",
    },
    "Inactive": {
        "description": "Long gap since the last purchase, or no purchase at all in the 30-day window.",
        "why_it_matters": "Win-back is expensive and response is low; spend here should be capped and tested.",
        "strategy": "One win-back test with a holdout; stop contacting non-responders to protect margin.",
        "color": "#a0aec0",
    },
}


def customer_rfm(customers: pd.DataFrame, tx: pd.DataFrame, instances: pd.DataFrame) -> pd.DataFrame:
    g = tx.groupby("customer_id")
    df = pd.DataFrame({
        "frequency": g.size(),
        "monetary": g["amount"].sum(),
        "median_ticket": g["amount"].median(),
        "last_hour": g["hour"].max(),
        "active_days": g["day"].nunique(),
    })
    df["recency_days"] = (C.STUDY_LAST_HOUR - df["last_hour"]) / 24
    df["avg_ticket"] = df["monetary"] / df["frequency"]
    df = df.reindex(customers.customer_id)
    df.index.name = "customer_id"

    promo = instances[instances.offer_type != "informational"]
    ig = instances.groupby("customer_id")
    pg = promo.groupby("customer_id")
    df["offers_received"] = ig.size().reindex(df.index).fillna(0).astype(int)
    df["offers_viewed"] = ig["viewed"].sum().reindex(df.index).fillna(0).astype(int)
    df["offers_completed"] = pg["completed"].sum().reindex(df.index).fillna(0).astype(int)
    df["influenced_completions"] = pg["viewed_before_completion"].sum().reindex(df.index).fillna(0).astype(int)
    df["unviewed_completions"] = (df["offers_completed"] - df["influenced_completions"]).clip(lower=0)
    df["reward_cost"] = ig["reward_cost"].sum().reindex(df.index).fillna(0)
    promo_received = pg.size().reindex(df.index).fillna(0)
    df["influence_rate"] = (df["influenced_completions"] / promo_received.replace(0, np.nan)).fillna(0)
    df["view_rate"] = (df["offers_viewed"] / df["offers_received"].replace(0, np.nan)).fillna(0)

    first_half = set(tx[tx.day < 15].customer_id)
    second_half = set(tx[tx.day >= 15].customer_id)
    df["active_first_half"] = df.index.isin(first_half).astype(int)
    df["active_both_halves"] = df.index.isin(first_half & second_half).astype(int)
    df = df.join(customers.set_index("customer_id")[["tenure_days"]])
    for col in ["frequency", "monetary", "active_days"]:
        df[col] = df[col].fillna(0)
    return df


def _feature_matrix(df: pd.DataFrame) -> np.ndarray:
    return np.column_stack([
        np.log1p(df["recency_days"]), np.log1p(df["frequency"]), np.log1p(df["monetary"]),
        df["influence_rate"], np.log1p(df["tenure_days"].clip(lower=0)),
    ])


def name_clusters(profile: pd.DataFrame) -> Dict[int, str]:
    """Deterministic naming rules applied to cluster medians, in this order:
    1. smallest median tenure (if < NEW_MEMBER_MAX_TENURE_DAYS) -> New Members
    2. highest median spend -> High-Value Loyal
    3. longest median recency -> Inactive
    4. highest median frequency -> Potential Loyalists
    5. highest mean offer influence rate -> Offer-Driven
    6. remaining clusters -> At-Risk if mean risk score is above the active-customer
       average, otherwise Occasional
    """
    names: Dict[int, str] = {}
    remaining = profile.copy()

    def take(idx, name):
        names[int(idx)] = name
        return remaining.drop(index=idx)

    newest = remaining["tenure"].idxmin()
    if remaining.loc[newest, "tenure"] < C.NEW_MEMBER_MAX_TENURE_DAYS:
        remaining = take(newest, "New Members")
    remaining = take(remaining["monetary"].idxmax(), "High-Value Loyal")
    remaining = take(remaining["recency"].idxmax(), "Inactive")
    remaining = take(remaining["frequency"].idxmax(), "Potential Loyalists")
    remaining = take(remaining["influence"].idxmax(), "Offer-Driven")
    overall_risk = profile["risk"].mean()
    for idx in remaining.index:
        names[int(idx)] = "At-Risk" if remaining.loc[idx, "risk"] >= overall_risk else "Occasional"
    return names


def run(customers: pd.DataFrame, tx: pd.DataFrame, instances: pd.DataFrame, scores: pd.DataFrame) -> Dict:
    df = customer_rfm(customers, tx, instances)
    df = df.join(scores.set_index("customer_id"))
    buyers = df[df.frequency > 0].copy()
    X = StandardScaler().fit_transform(_feature_matrix(buyers))

    k_selection = []
    for k in C.K_RANGE:
        km = KMeans(n_clusters=k, n_init=10, random_state=C.RANDOM_STATE).fit(X)
        sil = silhouette_score(X, km.labels_, sample_size=6000, random_state=0)
        k_selection.append({"k": k, "silhouette": float(sil), "inertia": float(km.inertia_),
                            "min_cluster_share": float(np.bincount(km.labels_).min() / len(X))})

    km = KMeans(n_clusters=C.N_SEGMENTS, n_init=20, random_state=C.RANDOM_STATE).fit(X)
    buyers["cluster"] = km.labels_

    # Stability: refit on bootstrap samples, compare assignments of all customers.
    rng = np.random.default_rng(C.RANDOM_STATE)
    aris = []
    for seed in range(5):
        idx = rng.choice(len(X), size=int(0.8 * len(X)), replace=True)
        km_b = KMeans(n_clusters=C.N_SEGMENTS, n_init=10, random_state=seed).fit(X[idx])
        aris.append(adjusted_rand_score(km.labels_, km_b.predict(X)))

    prof = buyers.groupby("cluster").agg(
        tenure=("tenure_days", "median"), monetary=("monetary", "median"),
        recency=("recency_days", "median"), frequency=("frequency", "median"),
        influence=("influence_rate", "mean"), risk=("risk_score", "mean"))
    names = name_clusters(prof)
    buyers["segment"] = buyers["cluster"].map(names)

    df["cluster"] = buyers["cluster"]
    df["segment"] = buyers["segment"]
    df.loc[df.frequency == 0, "segment"] = "Inactive"
    df["recency_days"] = df["recency_days"].fillna(C.STUDY_DAYS)
    df["avg_ticket"] = df["avg_ticket"].fillna(0)
    df["median_ticket"] = df["median_ticket"].fillna(0)

    # Segment-level retention proxy and CLV.
    seg_rows = []
    total_rev = df["monetary"].sum()
    total_cust = len(df)
    centroid_cols = ["recency_days", "frequency", "monetary", "influence_rate", "tenure_days"]
    zref = df[centroid_cols].agg(["mean", "std"])
    cust_demo = customers.set_index("customer_id")
    for seg, g in df.groupby("segment"):
        first = g["active_first_half"].sum()
        half_ret = M.retention_rate(int(g["active_both_halves"].sum()), int(first))
        monthly_ret = M.monthly_retention_from_half_month(half_ret)
        monthly_spend = g["monetary"].mean()  # 30-day window ~ one month
        clv = M.customer_lifetime_value(monthly_spend, C.ASSUMED_CONTRIBUTION_MARGIN, monthly_ret,
                                        C.ASSUMED_MONTHLY_DISCOUNT_RATE) if monthly_ret is not None else None
        demo = cust_demo.loc[g.index]
        known = demo[demo.demographics_missing == 0]
        pb = SEGMENT_PLAYBOOK[seg]
        seg_rows.append({
            "segment": seg,
            "customers": int(len(g)),
            "customer_share": len(g) / total_cust,
            "revenue": float(g["monetary"].sum()),
            "revenue_share": float(g["monetary"].sum() / total_rev),
            "avg_spend": float(monthly_spend),
            "median_spend": float(g["monetary"].median()),
            "avg_frequency": float(g["frequency"].mean()),
            "median_recency_days": float(g["recency_days"].median()),
            "avg_ticket": float(g.loc[g.frequency > 0, "avg_ticket"].mean()) if (g.frequency > 0).any() else 0.0,
            "influence_rate": float(g["influence_rate"].mean()),
            "view_rate": float(g["view_rate"].mean()),
            "unviewed_completion_share": float(g["unviewed_completions"].sum() / max(g["offers_completed"].sum(), 1)),
            "reward_cost": float(g["reward_cost"].sum()),
            "half_month_retention": half_ret,
            "monthly_retention_est": monthly_ret,
            "clv_estimate": clv,
            "mean_risk_score": float(g["risk_score"].mean()) if g["risk_score"].notna().any() else None,
            "high_risk_share": float((g["risk_tier"] == "High").mean()),
            "median_tenure_days": float(g["tenure_days"].median()),
            "median_age": float(known["age"].median()) if len(known) else None,
            "median_income": float(known["income"].median()) if len(known) else None,
            "female_share": float((known["gender"] == "Female").mean()) if len(known) else None,
            "centroid_z": {c: float((g[c].mean() - zref.loc["mean", c]) / zref.loc["std", c]) for c in centroid_cols},
            **pb,
        })
        df.loc[g.index, "clv_estimate"] = (
            M.customer_lifetime_value(1.0, C.ASSUMED_CONTRIBUTION_MARGIN, monthly_ret, C.ASSUMED_MONTHLY_DISCOUNT_RATE)
            * g["monetary"] if monthly_ret is not None else np.nan)

    seg_rows.sort(key=lambda r: r["revenue"], reverse=True)
    artifact = {
        "method": "K-Means (k=6) on standardized log recency, log frequency, log monetary, offer influence rate "
                  "and log tenure; rule-based naming on cluster medians; non-purchasers assigned to Inactive.",
        "k_selection": k_selection,
        "chosen_k": C.N_SEGMENTS,
        "k_rationale": "Silhouette is low and flat across k (behavior is a continuum). k=6 is the smallest value that "
                       "separates new members, whose onboarding action differs from every other group, while every "
                       "cluster stays above 5% of customers.",
        "stability_ari": [float(a) for a in aris],
        "naming_rules": name_clusters.__doc__,
        "clv_assumptions": {
            "contribution_margin": C.ASSUMED_CONTRIBUTION_MARGIN,
            "monthly_discount_rate": C.ASSUMED_MONTHLY_DISCOUNT_RATE,
            "retention": "Per segment: share of customers active in days 1-15 who were also active in days 16-30, "
                         "squared to approximate a monthly rate (assumes constant churn hazard).",
            "horizon_months": 12,
            "caveat": "Retention measured inside a 30-day simulated window is likely higher than long-run retention, "
                      "so CLV estimates lean optimistic. Use them to rank segments, not as forecasts.",
        },
        "segments": seg_rows,
    }
    return {"artifact": artifact, "customer_features": df.reset_index()}
