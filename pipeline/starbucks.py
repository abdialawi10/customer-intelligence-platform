"""Load, validate and clean the Starbucks simulated rewards-app dataset, and
attribute offer events to individual offer instances.

Output tables
-------------
offers        one row per offer template (10)
customers     one row per member profile (17,000)
transactions  one row per purchase event
offer_events  received / viewed / completed events, with a unified offer_id
offer_instances  one row per offer *receipt*, with the view and completion
                 attributed to that receipt and spend inside its validity window
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List

import numpy as np
import pandas as pd

from . import config as C


@dataclass
class CleaningLog:
    steps: List[Dict] = field(default_factory=list)

    def add(self, table: str, issue: str, action: str, rows_affected: int, detail: str = "") -> None:
        self.steps.append({"table": table, "issue": issue, "action": action,
                           "rows_affected": int(rows_affected), "detail": detail})


def _band(value, bands):
    if pd.isna(value):
        return None
    for lo, hi, label in bands:
        if lo <= value <= hi:
            return label
    return None


def offer_label(row) -> str:
    kind = {"bogo": "BOGO", "discount": "Discount", "informational": "Informational"}[row.offer_type]
    if row.offer_type == "informational":
        return f"{kind} · {row.duration_days}d"
    return f"{kind} ${row.reward} off ${row.difficulty} · {row.duration_days}d"


def load_raw():
    d = C.STARBUCKS_DIR
    portfolio = pd.read_json(d / "portfolio.json", lines=True)
    profile = pd.read_json(d / "profile.json", lines=True)
    transcript = pd.read_json(d / "transcript.json", lines=True)
    return portfolio, profile, transcript


def clean_offers(portfolio: pd.DataFrame, log: CleaningLog) -> pd.DataFrame:
    o = portfolio.rename(columns={"id": "offer_id", "duration": "duration_days"}).copy()
    o["duration_days"] = o["duration_days"].astype(int)
    o["duration_hours"] = o["duration_days"] * 24
    for ch in ["email", "mobile", "social", "web"]:
        o[f"ch_{ch}"] = o["channels"].apply(lambda c, ch=ch: int(ch in c))
    o["n_channels"] = o["channels"].apply(len)
    o = o.drop(columns=["channels"])
    # Stable short codes ordered by type, difficulty and duration for readable charts.
    o = o.sort_values(["offer_type", "difficulty", "reward", "duration_days"]).reset_index(drop=True)
    prefix = {"bogo": "B", "discount": "D", "informational": "I"}
    counters: Dict[str, int] = {}
    codes = []
    for t in o["offer_type"]:
        counters[t] = counters.get(t, 0) + 1
        codes.append(f"{prefix[t]}{counters[t]}")
    o["offer_code"] = codes
    o["offer_label"] = o.apply(offer_label, axis=1)
    log.add("portfolio", "Channels stored as a list", "Expanded to one indicator column per channel", len(o))
    return o


def clean_customers(profile: pd.DataFrame, log: CleaningLog) -> pd.DataFrame:
    p = profile.rename(columns={"id": "customer_id"}).copy()
    sentinel = p["age"] == C.AGE_SENTINEL
    log.add("profile", f"age = {C.AGE_SENTINEL} used as a missing-value sentinel",
            "Set age to null; flagged demographics_missing", sentinel.sum(),
            "The same 2,175 profiles also have null gender and income.")
    p.loc[sentinel, "age"] = np.nan
    p["demographics_missing"] = (sentinel | p["gender"].isna() | p["income"].isna()).astype(int)
    missing_gender = p["gender"].isna().sum()
    p["gender"] = p["gender"].fillna("Unknown").replace({"M": "Male", "F": "Female", "O": "Other"})
    log.add("profile", "gender null", "Labelled 'Unknown' (kept for behavioral analysis, excluded from demographic cuts)",
            missing_gender)
    p["member_since"] = pd.to_datetime(p["became_member_on"].astype(str), format="%Y%m%d")
    log.add("profile", "became_member_on stored as integer YYYYMMDD", "Parsed to a date", len(p))
    start = pd.Timestamp(C.ASSUMED_STUDY_START)
    p["tenure_days"] = (start - p["member_since"]).dt.days
    p["cohort_year"] = p["member_since"].dt.year
    p["age_band"] = p["age"].apply(lambda v: _band(v, C.AGE_BANDS))
    p["income_band"] = p["income"].apply(lambda v: _band(v, C.INCOME_BANDS))
    p = p.sort_values("member_since").reset_index(drop=True)
    p["customer_key"] = np.arange(1, len(p) + 1)
    p["display_id"] = p["customer_id"].str[:8]
    return p[["customer_key", "customer_id", "display_id", "gender", "age", "age_band", "income",
              "income_band", "member_since", "tenure_days", "cohort_year", "demographics_missing"]]


def clean_transcript(transcript: pd.DataFrame, log: CleaningLog):
    t = transcript.rename(columns={"person": "customer_id", "time": "hour"}).copy()
    key_variants = t["value"].apply(lambda v: "offer id" in v).sum()
    t["offer_id"] = t["value"].apply(lambda v: v.get("offer id", v.get("offer_id")))
    log.add("transcript", "Offer key spelled both 'offer id' and 'offer_id'", "Unified into offer_id",
            key_variants, "'offer id' on received/viewed events, 'offer_id' on completed events.")
    t["amount"] = t["value"].apply(lambda v: v.get("amount"))
    t["reward"] = t["value"].apply(lambda v: v.get("reward"))
    t["day"] = (t["hour"] // 24).astype(int)
    t = t.drop(columns=["value"])

    exact_dups = t.duplicated(keep="first")
    log.add("transcript", "Exact duplicate rows", "Investigated and retained", exact_dups.sum(),
            "All are 'offer completed' events where the customer held two open copies of the same offer, "
            "so one purchase legitimately completed both. They are resolved during offer attribution.")

    tx = t[t["event"] == "transaction"][["customer_id", "hour", "day", "amount"]].copy()
    tx["is_large"] = (tx["amount"] > C.LARGE_TXN_THRESHOLD).astype(int)
    log.add("transcript", f"Transactions above ${C.LARGE_TXN_THRESHOLD:.0f} (99th percentile is ~$40)",
            "Kept and flagged is_large; robust statistics (median) reported alongside means",
            tx["is_large"].sum(),
            f"{tx['is_large'].sum()} transactions make up "
            f"{tx.loc[tx.is_large == 1, 'amount'].sum() / tx['amount'].sum():.1%} of revenue.")
    tx = tx.sort_values(["customer_id", "hour"]).reset_index(drop=True)
    tx["transaction_id"] = np.arange(1, len(tx) + 1)

    ev = t[t["event"] != "transaction"][["customer_id", "event", "offer_id", "hour", "day", "reward"]].copy()
    ev["event"] = ev["event"].str.replace("offer ", "", regex=False)
    return tx, ev


def attribute_offers(events: pd.DataFrame, offers: pd.DataFrame, tx: pd.DataFrame, log: CleaningLog) -> pd.DataFrame:
    """Assign each view/completion to exactly one offer receipt.

    For every (customer, offer) pair, receipts are processed in time order. A
    view or completion is assigned to the earliest receipt whose validity
    window [received, received + duration] contains it and which does not
    already have one. Events that cannot be assigned are counted and dropped.

    A completion only counts as *influenced* if the customer viewed the offer
    before completing it. Completions without a prior view still cost the
    reward but were not driven by the offer, which matters for ROI.
    """
    dur = offers.set_index("offer_id")["duration_hours"].to_dict()
    rec = events[events.event == "received"].sort_values("hour")
    views = events[events.event == "viewed"].sort_values("hour")
    comps = events[events.event == "completed"].sort_values("hour")

    view_map = views.groupby(["customer_id", "offer_id"])["hour"].apply(list).to_dict()
    comp_map = comps.groupby(["customer_id", "offer_id"])["hour"].apply(list).to_dict()

    rows = []
    unassigned_views = unassigned_comps = 0
    for (cust, oid), grp in rec.groupby(["customer_id", "offer_id"], sort=False):
        v_list = list(view_map.get((cust, oid), []))
        c_list = list(comp_map.get((cust, oid), []))
        for r_hour in sorted(grp["hour"]):
            expiry = r_hour + dur[oid]
            vh = next((h for h in v_list if r_hour <= h <= expiry), None)
            if vh is not None:
                v_list.remove(vh)
            ch = next((h for h in c_list if r_hour <= h <= expiry), None)
            if ch is not None:
                c_list.remove(ch)
            rows.append((cust, oid, r_hour, expiry, vh, ch))
        unassigned_views += len(v_list)
        unassigned_comps += len(c_list)

    inst = pd.DataFrame(rows, columns=["customer_id", "offer_id", "received_hour", "expiry_hour",
                                       "viewed_hour", "completed_hour"])
    for col in ("viewed_hour", "completed_hour"):
        inst[col] = pd.to_numeric(inst[col], errors="coerce").astype(float)
    log.add("transcript", "View/completion events not inside any receipt's validity window",
            "Dropped from offer attribution", unassigned_views + unassigned_comps,
            f"{unassigned_views} views and {unassigned_comps} completions could not be matched.")

    inst = inst.merge(offers[["offer_id", "offer_type", "reward", "difficulty", "offer_code"]], on="offer_id")
    inst["viewed"] = inst["viewed_hour"].notna().astype(int)
    inst["completed"] = inst["completed_hour"].notna().astype(int)
    inst["viewed_before_completion"] = (
        inst["viewed"].astype(bool) & inst["completed"].astype(bool) & (inst["viewed_hour"] <= inst["completed_hour"])
    ).astype(int)

    # Spend inside each offer's validity window and after the view (for informational offers).
    tx_by_cust = {c: g[["hour", "amount"]].to_numpy() for c, g in tx.groupby("customer_id")}
    window_spend, window_txns, post_view_txns = [], [], []
    for cust, r, e, vh in inst[["customer_id", "received_hour", "expiry_hour", "viewed_hour"]].itertuples(index=False):
        arr = tx_by_cust.get(cust)
        if arr is None:
            window_spend.append(0.0); window_txns.append(0); post_view_txns.append(0)
            continue
        m = (arr[:, 0] >= r) & (arr[:, 0] <= e)
        window_spend.append(float(arr[m, 1].sum()))
        window_txns.append(int(m.sum()))
        post_view_txns.append(int(((arr[:, 0] >= vh) & (arr[:, 0] <= e)).sum()) if not pd.isna(vh) else 0)
    inst["window_spend"] = window_spend
    inst["window_transactions"] = window_txns
    inst["post_view_transactions"] = post_view_txns

    # Unified "converted" flag: influenced completion for BOGO/discount,
    # any purchase after viewing (within validity) for informational offers.
    info = inst["offer_type"] == "informational"
    inst["converted"] = np.where(info, (inst["post_view_transactions"] > 0).astype(int),
                                 inst["viewed_before_completion"])
    inst["reward_cost"] = np.where(inst["completed"] == 1, inst["reward"], 0)
    inst["outcome"] = np.select(
        [info & (inst.converted == 1), info & (inst.viewed == 1), info,
         inst.viewed_before_completion == 1, (inst.completed == 1) & (inst.viewed_before_completion == 0),
         inst.viewed == 1],
        ["Purchased after viewing", "Viewed, no purchase", "Not viewed",
         "Influenced completion", "Completed without viewing", "Viewed, not completed"],
        default="Not viewed")
    inst = inst.sort_values(["customer_id", "received_hour"]).reset_index(drop=True)
    inst["instance_id"] = np.arange(1, len(inst) + 1)
    return inst


def build():
    log = CleaningLog()
    portfolio, profile, transcript = load_raw()
    raw_counts = {"portfolio": len(portfolio), "profile": len(profile), "transcript": len(transcript)}
    offers = clean_offers(portfolio, log)
    customers = clean_customers(profile, log)
    tx, events = clean_transcript(transcript, log)
    no_txn = len(set(customers.customer_id) - set(tx.customer_id))
    log.add("profile", "Members with no transactions in the 30-day window",
            "Kept; assigned to the Inactive segment by rule (recency undefined)", no_txn)
    instances = attribute_offers(events, offers, tx, log)
    return {"offers": offers, "customers": customers, "transactions": tx, "offer_events": events,
            "offer_instances": instances, "log": log, "raw_counts": raw_counts}
