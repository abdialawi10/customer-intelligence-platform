# Decision log

Key technical and analytical choices, the alternatives considered, and why.

| # | Decision | Alternatives | Reason |
|---|---|---|---|
| 1 | Predict **7-day inactivity** instead of churn | Label "churn" as no purchase in the last N days of the window | 30 days cannot show churn. A short, honest target with a forward-looking label is defensible; a renamed recency rule is not. |
| 2 | **Customer-disjoint and time-forward** test set (train cutoff day 17, test cutoff day 24) | Random row split | A random split leaks customers and time. This design measures generalization to new people and a later week. |
| 3 | Select the model on **CV PR-AUC**, not test | Pick the best test score | Choosing on test inflates reported performance. Random forest scored slightly higher on test, but gradient boosting won in CV, and the rule was fixed in advance. |
| 4 | PR-AUC as the headline metric; F1-optimal threshold from out-of-fold predictions | Accuracy; 0.5 threshold | Only 13–15% of customers are positive. Accuracy rewards predicting "active" for everyone. |
| 5 | Report a **rule baseline** (days since last purchase) | Compare only ML models | Shows whether ML adds anything over the obvious heuristic (it does: 0.27 vs 0.15 PR-AUC). |
| 6 | **View-before-complete** attribution | Count all completions as conversions | 30% of completions were never viewed; counting them overstates offer performance and hides reward leakage. |
| 7 | **Break-even incrementality** instead of offer ROI | Report ROI from redeemer spend | Without a control group, ROI is unknowable. Break-even incrementality states what the offer would need to achieve. |
| 8 | K-Means k = 6 with **rule-based naming** | Higher-silhouette k = 3; manual labels | Silhouette is flat across k. k = 6 isolates new members (a distinct action) with all clusters above 5%. Rules make names reproducible after refits. |
| 9 | **12-month finite CLV** | Infinite-horizon formula | Short-window retention near 1 made the infinite formula produce implausible values (e.g. $6,669 per High-Value customer). |
| 10 | Forecast on a **separate dataset** (UCI Online Retail II) | Forecast 30 days of Starbucks data | Thirty days cannot support a seasonal forecast. Using a clearly labeled second dataset demonstrates the method honestly. |
| 11 | Choose forecast method by **holdout MAPE**, including simple baselines | Default to ARIMA or Prophet | Seasonal naive with growth beat every statistical model on the holdout; the simpler method is the right answer here. |
| 12 | **Empirical** prediction intervals from holdout errors | Model-based intervals only | The winning method has no native intervals; model-based intervals from the losing methods were poorly calibrated. |
| 13 | Saturating **response curves** in the budget model | Linear returns | Linear returns put all budget into one lever. Saturation creates realistic trade-offs and an interior optimum. |
| 14 | Promotions credited with **incrementality × spend per redemption** | One order per redemption at AOV | Redeemers spend $52.85 in the offer window, far above one $12.78 order. Only the incremental share counts. |
| 15 | **TypeScript mirror** of the budget simulator with a parity test | Call the API on every slider move | Instant feedback and an offline demo. The parity fixture ensures both implementations match to 6 decimals. |
| 16 | **SQLite + precomputed artifacts** | Postgres; compute on request | The data fits in one file, needs no server, and makes deployment free. Heavy models run once in the pipeline. |
| 17 | **Snapshot demo mode** | Show an error when the API is down | Free-tier backends sleep. Recruiters still see a working app, with a banner explaining the limits. |
| 18 | Pin **pandas 2.2.3** | Latest pandas | A crosstab regression in a newer version broke the pipeline. |
