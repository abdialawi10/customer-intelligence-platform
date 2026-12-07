"""Offer attribution and leakage protection on small hand-built examples."""
import pandas as pd
import pytest

from pipeline import features, starbucks


@pytest.fixture
def offers():
    return pd.DataFrame({"offer_id": ["o1", "o2"], "duration_hours": [72, 72], "offer_type": ["bogo", "informational"],
                         "reward": [5, 0], "difficulty": [5, 0], "offer_code": ["B1", "I1"]})


def _ev(rows):
    return pd.DataFrame(rows, columns=["customer_id", "event", "offer_id", "hour"])


def test_completion_without_view_is_not_influenced(offers):
    ev = _ev([("c1", "received", "o1", 0), ("c1", "completed", "o1", 10), ("c1", "viewed", "o1", 20)])
    tx = pd.DataFrame({"customer_id": ["c1"], "hour": [10], "amount": [6.0]})
    inst = starbucks.attribute_offers(ev, offers, tx, starbucks.CleaningLog())
    row = inst.iloc[0]
    assert row.completed == 1 and row.viewed == 1 and row.viewed_before_completion == 0
    assert row.outcome == "Completed without viewing" and row.converted == 0 and row.reward_cost == 5


def test_duplicate_completion_assigned_to_two_open_receipts(offers):
    ev = _ev([("c1", "received", "o1", 0), ("c1", "received", "o1", 24), ("c1", "viewed", "o1", 1),
              ("c1", "viewed", "o1", 25), ("c1", "completed", "o1", 30), ("c1", "completed", "o1", 30)])
    tx = pd.DataFrame({"customer_id": ["c1"], "hour": [30], "amount": [12.0]})
    inst = starbucks.attribute_offers(ev, offers, tx, starbucks.CleaningLog())
    assert inst.completed.sum() == 2 and inst.viewed_before_completion.sum() == 2


def test_events_outside_validity_are_not_attributed(offers):
    ev = _ev([("c1", "received", "o1", 0), ("c1", "viewed", "o1", 100)])
    log = starbucks.CleaningLog()
    inst = starbucks.attribute_offers(ev, offers, pd.DataFrame(columns=["customer_id", "hour", "amount"]), log)
    assert inst.viewed.sum() == 0
    assert log.steps[-1]["rows_affected"] == 1


def test_informational_conversion_requires_purchase_after_view(offers):
    ev = _ev([("c1", "received", "o2", 0), ("c1", "viewed", "o2", 10)])
    tx = pd.DataFrame({"customer_id": ["c1", "c1"], "hour": [5, 50], "amount": [3.0, 4.0]})
    inst = starbucks.attribute_offers(ev, offers, tx, starbucks.CleaningLog())
    assert inst.iloc[0].converted == 1 and inst.iloc[0].post_view_transactions == 1


def test_snapshot_features_ignore_future_events():
    customers = pd.DataFrame({"customer_id": ["a", "b"], "tenure_days": [100, 200], "age": [30, None],
                              "income": [50000, None], "gender": ["Female", "Unknown"], "demographics_missing": [0, 1]})
    tx = pd.DataFrame({"customer_id": ["a", "a", "b"], "day": [5, 20, 25], "hour": [120, 480, 600],
                       "amount": [10.0, 99.0, 5.0]})
    inst = pd.DataFrame(columns=["customer_id", "received_hour", "expiry_hour", "viewed_hour", "completed_hour"])
    f = features.snapshot_features(16, customers, tx, inst)
    assert f.loc["a", "spend_14d"] == 10.0  # day-20 purchase is after the cutoff
    assert f.loc["b", "txn_14d"] == 0
    assert f.loc["a", "recency_days"] == 11


def test_labelled_snapshot_label_window():
    customers = pd.DataFrame({"customer_id": ["a", "b"], "tenure_days": [1, 1], "age": [30, 40],
                              "income": [1, 1], "gender": ["Male", "Male"], "demographics_missing": [0, 0]})
    tx = pd.DataFrame({"customer_id": ["a", "b", "a"], "day": [10, 10, 18], "hour": [240, 240, 432],
                       "amount": [1.0, 1.0, 1.0]})
    inst = pd.DataFrame(columns=["customer_id", "received_hour", "expiry_hour", "viewed_hour", "completed_hour"])
    snap = features.labelled_snapshot(16, customers, tx, inst)
    assert snap.loc["a", "inactive_next_7d"] == 0 and snap.loc["b", "inactive_next_7d"] == 1
