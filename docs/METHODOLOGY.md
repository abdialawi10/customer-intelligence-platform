# Methodology

This document explains how each number in the platform is produced. Code references point to the module that implements each step. All constants (cutoffs, thresholds, assumptions) are in `pipeline/config.py`.

## 1. Data and cleaning

**Starbucks rewards data (simulated).** It has three files: 10 offer templates, 17,000 member profiles and 306,534 events (offer received, viewed, completed; transactions) over a 30-day window. Event time is in hours (0–714). The app shows days 1–30.

The cleaning steps (`pipeline/starbucks.py`) are logged with row counts in `cleaning_log` and on the Methodology page:

- `age = 118` is a missing-value sentinel used by 2,175 profiles. The same profiles also lack gender and income. Age is set to null, gender becomes "Unknown", and the rows are kept for behavioral analysis but excluded from demographic cuts.
- The offer key appears as both `offer id` and `offer_id`, so the two are unified.
- 397 exact duplicate rows were **kept**. All are "offer completed" events where one purchase completed two open copies of the same offer, so they are legitimate.
- 478 transactions above $100 (the 99th percentile is about $40) are kept and flagged `is_large`. They are 11.7% of revenue, so medians are reported alongside means.
- 422 members with no transactions are kept and assigned to the Inactive segment.

**UCI Online Retail II** (`pipeline/forecasting.py`). The pipeline drops exact duplicates (including the overlap between the two yearly sheets), cancellation invoices, non-positive quantities or prices, and non-merchandise stock codes (postage, fees, manual adjustments). Revenue is quantity × unit price in GBP. The data is aggregated to 104 full Monday-start weeks (2009-12-07 to 2011-11-28).

## 2. Offer attribution

Offers are tracked per receipt (`attribute_offers`). Each "viewed" and "completed" event is assigned to the earliest open receipt of the same offer whose validity window contains it. This matters because many customers received the same offer more than once.

| Outcome | Definition |
|---|---|
| Viewed | A view inside the receipt's validity window |
| Completed | A completion inside the window (BOGO and discount only) |
| **Influenced conversion** | BOGO/discount: viewed *before* completion. Informational: viewed, then any purchase before expiry |
| Completed without viewing | Completed with no prior view. The reward was paid, but the offer could not have influenced the purchase |

`window_spend` is the customer's spend between receipt and expiry, used for break-even incrementality.

## 3. Customer segmentation and CLV

`pipeline/segmentation.py`

**Features.** Five features feed the clustering: log recency, log frequency, log monetary, offer influence rate (influenced completions ÷ BOGO/discount offers received), and log tenure. They are standardized, and K-Means runs only on customers with at least one purchase.

**Choosing k.** k = 3–8 was evaluated using silhouette, inertia and the size of the smallest cluster. Silhouette is low and flat (about 0.19–0.22), which means behavior is a continuum. k = 6 is the smallest value that separates new members, whose onboarding action differs from every other group, while keeping every cluster above 5% of customers. Stability: refits on five bootstrap samples (80%, with replacement) gave adjusted Rand index 0.61–0.92 against the full fit.

**Naming.** Clusters are named by deterministic rules applied to cluster medians, in order:

1. The smallest median tenure (under 90 days) becomes New Members.
2. The highest median spend becomes High-Value Loyal.
3. The longest median recency becomes Inactive.
4. The highest frequency becomes Potential Loyalists.
5. The highest influence rate becomes Offer-Driven.
6. Remaining clusters become At-Risk or Occasional, depending on risk score.

Non-purchasers are assigned to Inactive.

**CLV (12-month contribution estimate).**

```
monthly_retention = half_month_retention²
CLV = Σ_{t=0}^{11} monthly_spend × margin × r^t / (1 + d)^t
```

- **Half-month retention:** the share of a segment's customers active in days 1–15 who were also active in days 16–30.
- **Margin:** 30%, an assumption.
- **d:** 1% monthly, an assumption.

The squaring assumes a constant churn hazard. A finite 12-month horizon is used because the short-window retention rates are close to 1, which would make an infinite-horizon formula explode. Values lean optimistic and should be used to rank segments.

## 4. Inactivity prediction

`pipeline/features.py`, `pipeline/propensity.py`

**Target.** Thirty days is too short to observe churn. The model predicts whether a customer who bought in the last 14 days makes **no purchase in the next 7 days**.

**Design (no leakage).**

| Split | Customers | Features from | Label from | Positive rate |
|---|---|---|---|---|
| Train | 75% of customers (11,392 eligible) | days 3–16 | days 17–23 | 12.8% |
| Test | the other 25%, never seen in training (3,977 eligible) | days 10–23 | days 24–30 | 14.7% |
| Scoring | all active customers (16,273) | days 17–30 | the unobserved next week | – |

The test set uses both new customers and a later time window, so it measures generalization to people and to time. Features use only events before each cutoff. Offers received during the label window are excluded.

**Features (17).**

- Recency.
- Purchases in the last 7 and 14 days, plus the trend between the two weeks.
- 14-day spend and average ticket.
- Active days.
- Offers received, viewed and completed in the lookback, and whether an offer is still open at the cutoff.
- Tenure, age, income and gender indicators, with a missing-demographics flag.

The demographic features are in the model because they are in the dataset. A production version should test whether removing them costs accuracy, and should compare error rates across groups.

**Models and selection.** Three models were compared:

- Logistic regression: scaled, class-balanced, C ∈ {0.01, 0.1, 1, 10}.
- Random forest: 300 trees, balanced subsample, min_samples_leaf ∈ {10, 30, 60}, max_depth ∈ {8, None}.
- Gradient boosting: n_estimators ∈ {150, 300}, learning_rate ∈ {0.03, 0.1}, max_depth ∈ {2, 3}, subsample 0.8.

Hyperparameters were tuned by 5-fold stratified CV on training rows using PR-AUC. The final model is the one with the best CV PR-AUC, which was gradient boosting. The test set was used only for reporting. Random forest scored slightly higher on test (0.279 vs 0.271), but choosing on test results would leak information.

**Threshold.** The F1-maximizing threshold on out-of-fold training predictions. Risk tiers for outreach are Low < 15%, Medium 15–30%, High ≥ 30%. Customers with no purchase in the last 14 days are labeled Lapsed rather than scored.

**Results on the test set.**

| Model | CV PR-AUC | Test PR-AUC | ROC-AUC | Precision | Recall |
|---|---|---|---|---|---|
| Logistic regression | 0.255 | 0.270 | 0.687 | 26% | 52% |
| Random forest | 0.281 | 0.279 | 0.697 | 26% | 52% |
| **Gradient boosting** | **0.282** | 0.271 | 0.688 | 26% | 51% |
| Rule: last purchase ≥ 2 days ago | – | 0.154 | 0.528 | 16% | 75% |

PR-AUC is the headline metric because only about 1 in 7 customers is positive. Predicting "active" for everyone scores 85% accuracy and is useless. At the chosen threshold, 26% of flagged customers lapse against a 15% base rate, so outreach lists are about 1.8× more efficient than random targeting.

**Explanations.** SHAP TreeExplainer values for test rows are shown as a beeswarm plot, and each scored customer gets their top three SHAP reasons. The page also shows permutation importance and calibration curves. Membership tenure is the strongest driver, which likely reflects how the simulation generates behavior. SHAP explains the model's predictions, not causes.

## 5. Promotion metrics

`pipeline/promotions.py`, `/api/promotions`

| Metric | Formula |
|---|---|
| View rate | viewed ÷ received |
| Completion rate | completed ÷ received (BOGO/discount) |
| Influenced conversion rate | influenced conversions ÷ received |
| Completed without viewing | unviewed completions ÷ completions |
| Reward cost per conversion | rewards paid ÷ influenced conversions |
| **Break-even incrementality** | rewards paid ÷ (margin × converted customers' offer-window spend) |

Break-even incrementality answers how much of the redeemers' spend the offer must have *caused* for the reward to pay back. Below 40% is easier to justify; above 60% is unlikely to pay back. Without a randomized holdout, the true incrementality is unknown, so every comparison on this page is observational.

## 6. Revenue forecasting

`pipeline/forecasting.py`

- **Train/test:** 91 weeks to train, 13 weeks held out (5 Sep to 28 Nov 2011, which includes the pre-holiday peak). The forecast horizon is 12 weeks, no longer than the holdout used to validate it.
- **Methods:**
  - naive (last week)
  - 8-week moving average
  - seasonal naive (same week last year)
  - seasonal naive × trailing year-over-year growth
  - Holt with damped trend
  - ARIMA (order chosen by AIC)
  - harmonic regression (Fourier terms + ARMA errors)
- **Christmas closure:** the retailer closes for the Christmas weeks. Those weeks are treated as missing when fitting and forecast as zero by rule.
- **Selection:** lowest holdout MAPE. Seasonal naive × growth won (17.5% MAPE, +2.8% bias), ahead of seasonal naive (17.7%) and harmonic regression (34.6%). ARIMA, Holt and the moving average lagged the Q4 ramp (38–45% MAPE, strongly negative bias).
- **Intervals:** for the selected method, empirical quantiles of the holdout percentage errors applied to the point forecast (80% and 95%). With only 13 errors, interval coverage is uncertain.
- **Scenarios:** conservative is the 80% lower bound, expected is the point forecast, optimistic is the 80% upper bound.

## 7. Budget simulator and optimizer

`backend/core/budget.py`, mirrored in `frontend/src/lib/budget.ts` (parity-tested)

Each lever reaches its audience with diminishing returns:

```
reach(spend) = audience × (1 − exp(−spend / (audience × unit_cost)))
```

| Lever | Outcome | Revenue credited |
|---|---|---|
| Acquisition | new customers = reach × conversion rate | new × orders/month × AOV × Σ r^m over the horizon |
| Retention | saved = contacted at-risk × save rate | saved × orders/month × AOV × Σ r^m |
| Promotions | redemptions = sends × redemption rate. Unit cost = delivery + redemption rate × reward | redemptions × incrementality × spend per redemption |

```
gross profit = incremental revenue × margin
net profit   = gross profit − (media spend + fixed costs)
ROI          = net profit ÷ total spend
break-even revenue = total spend ÷ margin
margin of safety   = 1 − total spend ÷ gross profit
promo break-even incrementality = unit cost ÷ (redemption rate × spend per redemption × margin)
```

**Inputs and sources** (also shown with badges in the app):

- **Observed:** AOV ($12.78), baseline revenue, active customers, purchase frequency for new members (5.35/month) and at-risk customers (5.02/month), the at-risk count (5,925 above the model threshold), the redemption rate (38.5%), reward cost ($4.90) and spend per redemption ($52.85).
- **Derived:** monthly retention (observed 15-day repeat-activity rate squared) and the save rate (model precision of 26% × an assumed 35% intervention efficacy = 9.3%).
- **Assumptions:** budget, fixed costs, horizon, margin, prospect audience, cost per reach, prospect conversion, contact cost, delivery cost and incrementality.

**Optimizer.** SciPy SLSQP from several starting points, subject to spend ≤ media budget and optional per-lever minimum and maximum shares. There are three objectives:

- Maximize net profit (may leave budget unspent).
- Maximize incremental revenue.
- Maximize customers saved subject to net profit ≥ 0.

A unit test compares the optimizer with a brute-force grid search.

**Sensitivity.** Each of 10 key assumptions is moved ±20% one at a time. The tool reports the change in net profit at the current allocation and whether the optimizer's recommended allocation changes.

## 8. Executive metrics

Implemented in `backend/core/metrics.py` and tested in `tests/test_metrics.py`.

| Metric | Formula |
|---|---|
| Average transaction value | revenue ÷ transactions |
| Repeat purchase rate | customers with 2+ purchases ÷ purchasing customers |
| Period retention | customers active in both halves ÷ active in first half |
| Revenue growth | (daily revenue, 2nd half − 1st half) ÷ 1st half |
| Contribution | revenue × margin |
| CAC | acquisition spend ÷ new customers (scenario only; no spend data) |
| Marketing ROI | (incremental gross profit − spend) ÷ spend (scenario only; no control group) |

## 9. What the analysis cannot claim

- That any result applies to real Starbucks customers or business performance.
- That any offer *caused* the purchases following it.
- That projected budget impacts will be realized. They are scenarios under assumptions that must be validated with randomized tests.
