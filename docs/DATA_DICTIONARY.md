# Data dictionary

Generated from the pipeline output by `scripts/export_data_dictionary.py`. Pipeline build: 2026-12-07.

All tables live in `data/processed/cip.sqlite`. Starbucks tables come from the **simulated** Udacity rewards dataset; `retail_weekly` comes from UCI Online Retail II (separate business, GBP). Days are stored 0-29 internally and shown as days 1-30 in the app.

## Raw inputs

| File | Rows | Source |
|---|---:|---|
| portfolio.json | 10 | Offer templates |
| profile.json | 17,000 | Member demographics |
| transcript.json | 306,534 | Offer events and transactions |
| online_retail_II.xlsx | 1,067,371 | UK online retailer invoices, Dec 2009 - Dec 2011 |

## Cleaning log

| Source | Issue | Action | Rows |
|---|---|---|---:|
| portfolio | Channels stored as a list | Expanded to one indicator column per channel | 10 |
| profile | age = 118 used as a missing-value sentinel | Set age to null; flagged demographics_missing The same 2,175 profiles also have null gender and income. | 2,175 |
| profile | gender null | Labelled 'Unknown' (kept for behavioral analysis, excluded from demographic cuts) | 2,175 |
| profile | became_member_on stored as integer YYYYMMDD | Parsed to a date | 17,000 |
| transcript | Offer key spelled both 'offer id' and 'offer_id' | Unified into offer_id 'offer id' on received/viewed events, 'offer_id' on completed events. | 134,002 |
| transcript | Exact duplicate rows | Investigated and retained All are 'offer completed' events where the customer held two open copies of the same offer, so one purchase legitimately completed both. They are resolved during offer attribution. | 397 |
| transcript | Transactions above $100 (99th percentile is ~$40) | Kept and flagged is_large; robust statistics (median) reported alongside means 478 transactions make up 11.7% of revenue. | 478 |
| profile | Members with no transactions in the 30-day window | Kept; assigned to the Inactive segment by rule (recency undefined) | 422 |
| transcript | View/completion events not inside any receipt's validity window | Dropped from offer attribution 1158 views and 0 completions could not be matched. | 1,158 |
| online_retail_ii | Exact duplicate rows (incl. overlap between the two yearly sheets) | Dropped | 34,335 |
| online_retail_ii | Cancellation invoices (prefix 'C') | Excluded from gross revenue | 19,104 |
| online_retail_ii | Non-positive quantity or price (adjustments, write-offs) | Excluded | 6,019 |
| online_retail_ii | Non-merchandise stock codes (postage, fees, manual adjustments) | Excluded | 4,573 |
| online_retail_ii | Missing Customer ID | Kept for revenue forecasting (not needed at the aggregate level) | 226,761 |

## `offers` (10 rows)

Offer templates from portfolio.json (Starbucks simulated data).

| Column | Type | Nulls | Description |
|---|---|---:|---|
| `reward` | int64 | 0 | Reward value in dollars granted on completion |
| `difficulty` | int64 | 0 | Minimum spend in dollars required to complete the offer |
| `duration_days` | int64 | 0 | Validity period in days |
| `offer_type` | object | 0 | bogo, discount or informational |
| `offer_id` | object | 0 | Original 32-character offer identifier |
| `duration_hours` | int64 | 0 | Validity period in hours (duration_days x 24) |
| `ch_email` | int64 | 0 | 1 if delivered by email |
| `ch_mobile` | int64 | 0 | 1 if delivered in the mobile app |
| `ch_social` | int64 | 0 | 1 if delivered through social media |
| `ch_web` | int64 | 0 | 1 if delivered on the web |
| `n_channels` | int64 | 0 | Number of delivery channels |
| `offer_code` | object | 0 | Short code assigned in this project: B=BOGO, D=discount, I=informational |
| `offer_label` | object | 0 | Readable description: type, reward, spend threshold, validity |

## `customers` (17,000 rows)

Rewards members from profile.json, cleaned.

| Column | Type | Nulls | Description |
|---|---|---:|---|
| `customer_key` | int64 | 0 | Integer surrogate key assigned in this project (ordered by join date) |
| `customer_id` | object | 0 | Original anonymized 32-character member id |
| `display_id` | object | 0 | First 8 characters of customer_id, used in the UI |
| `gender` | object | 0 | Male, Female, Other or Unknown (missing) |
| `age` | float64 | 2,175 | Age in years; null where the source used the 118 sentinel |
| `age_band` | object | 2,175 | Age group |
| `income` | float64 | 2,175 | Annual income in dollars (null where missing) |
| `income_band` | object | 2,175 | Income group |
| `member_since` | datetime64[ns] | 0 | Date the customer joined the rewards program |
| `tenure_days` | int64 | 0 | Days between joining and the assumed study start (2018-07-27) |
| `cohort_year` | int32 | 0 | Year the customer joined |
| `demographics_missing` | int64 | 0 | 1 if age, gender and income are all missing (2,175 profiles) |

## `transactions` (138,953 rows)

Purchase events from transcript.json.

| Column | Type | Nulls | Description |
|---|---|---:|---|
| `customer_id` | object | 0 | Member id |
| `hour` | int64 | 0 | Hours since the start of the test (0-714) |
| `day` | int64 | 0 | Day index (hour // 24, 0-29) |
| `amount` | float64 | 0 | Purchase amount in dollars |
| `is_large` | int64 | 0 | 1 if amount > $100 (flagged outlier, kept in totals) |
| `transaction_id` | int64 | 0 | Integer surrogate key |

## `offer_events` (167,581 rows)

Offer received/viewed/completed events from transcript.json.

| Column | Type | Nulls | Description |
|---|---|---:|---|
| `customer_id` | object | 0 | Member id |
| `event` | object | 0 | received, viewed or completed |
| `offer_id` | object | 0 | Offer id |
| `hour` | int64 | 0 | Hours since test start |
| `day` | int64 | 0 | Day index |
| `reward` | float64 | 134,002 | Reward paid (completed events only) |

## `offer_instances` (76,277 rows)

One row per offer receipt, with the view and completion attributed to that receipt (built in this project; see pipeline/starbucks.py:attribute_offers).

| Column | Type | Nulls | Description |
|---|---|---:|---|
| `customer_id` | object | 0 | Member id |
| `offer_id` | object | 0 | Offer id |
| `received_hour` | int64 | 0 | Hour the offer was received |
| `expiry_hour` | int64 | 0 | received_hour + validity |
| `viewed_hour` | float64 | 19,710 | Hour of the attributed view (null if not viewed in the window) |
| `completed_hour` | float64 | 42,698 | Hour of the attributed completion (null if not completed) |
| `offer_type` | object | 0 | Offer type |
| `reward` | int64 | 0 | Offer reward value |
| `difficulty` | int64 | 0 | Offer spend threshold |
| `offer_code` | object | 0 | Short offer code |
| `viewed` | int64 | 0 | 1 if viewed within validity |
| `completed` | int64 | 0 | 1 if completed within validity |
| `viewed_before_completion` | int64 | 0 | 1 if the view happened before the completion (influenced completion) |
| `window_spend` | float64 | 0 | Customer spend during the validity window |
| `window_transactions` | int64 | 0 | Purchases during the validity window |
| `post_view_transactions` | int64 | 0 | Purchases after the view and before expiry |
| `converted` | int64 | 0 | Influenced completion (BOGO/discount) or purchase after viewing (informational) |
| `reward_cost` | int64 | 0 | Reward paid for this instance (0 if not completed) |
| `outcome` | object | 0 | Readable outcome category |
| `instance_id` | int64 | 0 | Integer surrogate key |
| `segment` | object | 0 | Customer segment |
| `gender` | object | 0 | Customer gender |
| `age_band` | object | 9,776 | Customer age band |
| `income_band` | object | 9,776 | Customer income band |
| `demographics_missing` | int64 | 0 | 1 if demographics are missing |
| `ch_social` | int64 | 0 | 1 if the offer used social |
| `ch_web` | int64 | 0 | 1 if the offer used web |

## `customer_features` (17,000 rows)

One row per member: RFM, offer response, segment, CLV estimate and inactivity risk.

| Column | Type | Nulls | Description |
|---|---|---:|---|
| `customer_id` | object | 0 | Member id |
| `frequency` | float64 | 0 | Purchases in the 30-day window |
| `monetary` | float64 | 0 | Spend in the 30-day window |
| `median_ticket` | float64 | 0 | Median purchase value |
| `last_hour` | float64 | 422 | Hour of the last purchase |
| `active_days` | float64 | 0 | Distinct days with a purchase |
| `recency_days` | float64 | 0 | Days from last purchase to end of window (30 if never purchased) |
| `avg_ticket` | float64 | 0 | Mean purchase value |
| `offers_received` | int64 | 0 | Offers received |
| `offers_viewed` | int64 | 0 | Offers viewed |
| `offers_completed` | int64 | 0 | BOGO/discount offers completed |
| `influenced_completions` | int64 | 0 | Completions that followed a view |
| `unviewed_completions` | int64 | 0 | Completions without a prior view |
| `reward_cost` | float64 | 0 | Rewards paid to the customer |
| `influence_rate` | float64 | 0 | Influenced completions / BOGO+discount offers received |
| `view_rate` | float64 | 0 | Offers viewed / offers received |
| `active_first_half` | int64 | 0 | 1 if purchased in days 1-15 |
| `active_both_halves` | int64 | 0 | 1 if purchased in days 1-15 and 16-30 |
| `tenure_days` | int64 | 0 | Days in program at study start |
| `risk_score` | float64 | 727 | Predicted probability of no purchase in the next 7 days (null if already lapsed) |
| `risk_tier` | object | 0 | Low / Medium / High / Lapsed |
| `risk_reasons` | object | 0 | JSON list of the top features pushing this customer's risk up (SHAP) |
| `cluster` | float64 | 422 | K-Means cluster number (null for non-purchasers) |
| `segment` | object | 0 | Named segment |
| `clv_estimate` | float64 | 0 | Estimated customer lifetime value (assumption-based) |

## `retail_weekly` (104 rows)

UCI Online Retail II weekly gross merchandise revenue (separate case study, GBP).

| Column | Type | Nulls | Description |
|---|---|---:|---|
| `week` | datetime64[ns] | 0 | Week start date (Monday) |
| `revenue` | float64 | 0 | Gross merchandise revenue in GBP |
