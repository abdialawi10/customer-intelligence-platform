"""Point-in-time customer features.

``snapshot_features(cutoff_day)`` only uses events strictly before the cutoff
day, which is what prevents leakage: the label window starts at the cutoff.
Offers received in the label window are deliberately ignored, even though they
would be predictive, because they are not known at prediction time.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import config as C

FEATURE_DESCRIPTIONS = {
    "recency_days": "Days since the customer's most recent purchase before the cutoff",
    "txn_14d": "Number of purchases in the 14 days before the cutoff",
    "txn_7d": "Number of purchases in the 7 days before the cutoff",
    "txn_trend": "Purchases in the latest 7 days minus purchases in the 7 days before that",
    "spend_14d": "Total spend in the 14 days before the cutoff",
    "avg_ticket_14d": "Average purchase value in the 14 days before the cutoff",
    "active_days_14d": "Distinct days with a purchase in the 14 days before the cutoff",
    "offers_received_14d": "Offers received in the 14 days before the cutoff",
    "offer_view_rate_14d": "Share of offers received in the lookback that were viewed",
    "offers_completed_14d": "Offers completed in the 14 days before the cutoff",
    "open_offer_at_cutoff": "1 if an offer received before the cutoff is still valid at the cutoff",
    "tenure_days": "Days since joining the rewards program",
    "age": "Age (median-imputed where missing)",
    "income": "Income (median-imputed where missing)",
    "gender_female": "1 if gender is Female",
    "gender_other": "1 if gender is Other",
    "demographics_missing": "1 if the profile has no age, gender or income",
}
FEATURES = list(FEATURE_DESCRIPTIONS)


def snapshot_features(cutoff_day: int, customers: pd.DataFrame, tx: pd.DataFrame,
                      instances: pd.DataFrame) -> pd.DataFrame:
    lb_start = cutoff_day - C.LOOKBACK_DAYS
    cutoff_hour = cutoff_day * 24
    hist = tx[tx.day < cutoff_day]
    lb = hist[hist.day >= lb_start]
    last7 = lb[lb.day >= cutoff_day - 7]
    prev7 = lb[lb.day < cutoff_day - 7]

    f = pd.DataFrame(index=customers.customer_id)
    last_day = hist.groupby("customer_id")["day"].max()
    f["recency_days"] = (cutoff_day - last_day).reindex(f.index)
    f["recency_days"] = f["recency_days"].fillna(cutoff_day + 1)  # never purchased: longer than history
    f["txn_14d"] = lb.groupby("customer_id").size().reindex(f.index).fillna(0)
    f["txn_7d"] = last7.groupby("customer_id").size().reindex(f.index).fillna(0)
    f["txn_trend"] = f["txn_7d"] - prev7.groupby("customer_id").size().reindex(f.index).fillna(0)
    f["spend_14d"] = lb.groupby("customer_id")["amount"].sum().reindex(f.index).fillna(0)
    f["avg_ticket_14d"] = (f["spend_14d"] / f["txn_14d"].replace(0, np.nan)).fillna(0)
    f["active_days_14d"] = lb.groupby("customer_id")["day"].nunique().reindex(f.index).fillna(0)

    inst = instances[(instances.received_hour < cutoff_hour) & (instances.received_hour >= lb_start * 24)]
    f["offers_received_14d"] = inst.groupby("customer_id").size().reindex(f.index).fillna(0)
    viewed = inst[inst.viewed_hour < cutoff_hour].groupby("customer_id").size().reindex(f.index).fillna(0)
    f["offer_view_rate_14d"] = (viewed / f["offers_received_14d"].replace(0, np.nan)).fillna(0)
    f["offers_completed_14d"] = inst[inst.completed_hour < cutoff_hour].groupby("customer_id").size() \
        .reindex(f.index).fillna(0)
    open_offer = instances[(instances.received_hour < cutoff_hour) & (instances.expiry_hour >= cutoff_hour)]
    f["open_offer_at_cutoff"] = f.index.isin(open_offer.customer_id).astype(int)

    cust = customers.set_index("customer_id")
    f["tenure_days"] = cust["tenure_days"] + cutoff_day
    f["age"] = cust["age"].fillna(cust["age"].median())
    f["income"] = cust["income"].fillna(cust["income"].median())
    f["gender_female"] = (cust["gender"] == "Female").astype(int)
    f["gender_other"] = (cust["gender"] == "Other").astype(int)
    f["demographics_missing"] = cust["demographics_missing"]
    return f[FEATURES]


def labelled_snapshot(cutoff_day: int, customers, tx, instances) -> pd.DataFrame:
    """Features + label for customers who purchased at least once in the lookback
    window (the population a retention team would monitor)."""
    f = snapshot_features(cutoff_day, customers, tx, instances)
    f = f[f.txn_14d > 0].copy()
    window = tx[(tx.day >= cutoff_day) & (tx.day < cutoff_day + C.LABEL_DAYS)]
    active_next = set(window.customer_id)
    f["inactive_next_7d"] = (~f.index.isin(active_next)).astype(int)
    return f
