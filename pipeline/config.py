"""Central configuration for the analytics pipeline.

Every analytical constant that affects a result lives here so it can be
reviewed in one place and cited in the methodology documentation.
"""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
STARBUCKS_DIR = RAW_DIR / "starbucks"
RETAIL_DIR = RAW_DIR / "online_retail_ii"
PROCESSED_DIR = ROOT / "data" / "processed"
ARTIFACTS_DIR = PROCESSED_DIR / "artifacts"
MODELS_DIR = ROOT / "models"
DB_PATH = PROCESSED_DIR / "cip.sqlite"

RANDOM_STATE = 42

# --- Starbucks simulated rewards-app dataset -------------------------------
# Event timestamps are hours since the start of the test (0..714).
STUDY_LAST_HOUR = 714
STUDY_DAYS = 30  # day index 0..29 (hour 714 falls on day 29)

# The dataset gives no calendar date for hour 0. The latest membership date in
# profile.json is 2018-07-26, so we treat 2018-07-27 as the study start when
# computing tenure. This is an ASSUMPTION and is documented as such.
ASSUMED_STUDY_START = "2018-07-27"

# Age 118 is a sentinel value used for every profile with missing demographics.
AGE_SENTINEL = 118

AGE_BANDS = [(18, 24, "18-24"), (25, 34, "25-34"), (35, 44, "35-44"),
             (45, 54, "45-54"), (55, 64, "55-64"), (65, 200, "65+")]
INCOME_BANDS = [(0, 49_999, "<$50k"), (50_000, 74_999, "$50-75k"),
                (75_000, 99_999, "$75-100k"), (100_000, 10**9, "$100k+")]

# Transactions above this value are kept but flagged: they sit far above the
# 99th percentile ($40) and look like group/bulk orders.
LARGE_TXN_THRESHOLD = 100.0

# --- Inactivity propensity model --------------------------------------------
# Day-based snapshots. Features use a 14-day lookback ending the day before
# the cutoff; the label is "no transaction in the 7 days starting at cutoff".
LOOKBACK_DAYS = 14
LABEL_DAYS = 7
TRAIN_CUTOFF_DAY = 16   # features days 2-15, label days 16-22
TEST_CUTOFF_DAY = 23    # features days 9-22, label days 23-29
SCORING_CUTOFF_DAY = 30  # features days 16-29, predicts the unobserved next week
TEST_CUSTOMER_SHARE = 0.25

# Risk tiers on predicted probability of a 7-day lapse. The test-set base rate
# is ~15%, so Medium = at or above base rate, High = roughly 2x base rate.
RISK_TIERS = [(0.0, 0.15, "Low"), (0.15, 0.30, "Medium"), (0.30, 1.01, "High")]

# --- Segmentation -------------------------------------------------------------
N_SEGMENTS = 6
K_RANGE = range(3, 9)
NEW_MEMBER_MAX_TENURE_DAYS = 90

# --- Forecasting (UCI Online Retail II, separate case study) -----------------
FORECAST_HOLDOUT_WEEKS = 13
FORECAST_HORIZON_WEEKS = 12

# --- Business assumptions used for CLV --------------------------------------
# These are NOT observed in either dataset. They appear in the UI with an
# "Assumption" label and can be changed in the budget simulator.
ASSUMED_CONTRIBUTION_MARGIN = 0.30
ASSUMED_MONTHLY_DISCOUNT_RATE = 0.01
