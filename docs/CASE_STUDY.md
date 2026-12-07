# Case study: Customer Intelligence & Revenue Growth Platform

**Type:** Independent portfolio project · **Stack:** Python (pandas, scikit-learn, SHAP, statsmodels, SciPy), FastAPI, SQLite, React + TypeScript, Tailwind, Recharts, Docker
**Data:** Public, simulated Starbucks rewards-app data (Udacity), plus UCI Online Retail II for forecasting. Not affiliated with Starbucks.

## The question

A rewards program sends offers to millions of members. Marketing leadership wants to know four things:

- Which customers matter most?
- Who is about to drift away?
- Which promotions actually pay for themselves?
- How should next quarter's budget be split?

The goal was to build one tool that answers all of these with evidence a CFO would accept. That means showing what the data *cannot* prove as clearly as what it can.

## The constraint that shaped everything

The dataset covers **30 days** and is **simulated**. It has no store, product, cost, acquisition-spend or control-group data. A feasibility pass before any modeling ruled out several requested features as stated:

| Requested | Problem | What I built instead |
|---|---|---|
| Churn prediction | Churn isn't observable in 30 days | 7-day inactivity prediction with a time-forward, customer-disjoint test |
| Revenue forecast | 30 days has no seasonality | A labeled second case study on 2 years of UK retail data |
| ROMI and CAC | No spend data, no control group | Shown as "not measurable"; modeled only as labeled scenarios |
| Offer ROI | No randomized holdout | Break-even incrementality: what the offer *would need* to cause |

## Approach

**1. Clean and attribute.** Every cleaning step is logged with row counts:

- the `age = 118` sentinel
- two spellings of the offer key
- 397 duplicate completions, which turned out to be legitimate and were kept
- 478 large transactions, flagged rather than dropped

The trickiest part was offer attribution. Customers received the same offer several times, so each view and completion had to be matched to the right receipt by validity window. That attribution revealed the project's biggest finding: **30% of completed offers were never viewed.**

**2. Segment.** K-Means on log RFM, offer-influence rate and tenure. Silhouette scores were flat across k (about 0.2), which says the behavior is a continuum. I chose k = 6 because it isolates new members, who need a distinct onboarding action, and named clusters with deterministic rules so names survive refits. A 12-month CLV estimate ranks segments. An infinite-horizon formula gave absurd values (about $6,700 for a 30-day customer), so I bounded it.

**3. Predict inactivity.** Training uses one set of customers and a time window. Testing uses *different customers* in a *later week*. Five automated leakage checks run with the pipeline. Three models were tuned by cross-validated PR-AUC, and selection was fixed in advance on CV score, not test. The result is honest: test PR-AUC 0.27 against a 0.15 base rate, so outreach lists are about 1.8× more efficient than random. SHAP explains each customer's score.

**4. Measure promotions.** Each offer gets view, completion and influenced-conversion rates, plus **break-even incrementality**: reward cost ÷ (margin × redeemers' window spend). D3 (a $2 reward on a $10 spend over 10 days) breaks even if just 12% of redeemer spend is incremental. The two $10 BOGO offers need 80%, which is unlikely.

**5. Forecast (separate dataset).** Seven methods on a 13-week holdout. Seasonal naive with year-over-year growth won (17.5% MAPE), and ARIMA and Holt lagged badly (40–43%) because only last year's pattern anticipates the Q4 peak. Intervals come from holdout errors, and the horizon is capped at the holdout length.

**6. Optimize budget.** Each lever (acquisition, retention, promotions) has diminishing returns. SciPy SLSQP optimizes for profit, revenue, or retention under a profit floor. Every input is labeled as observed, derived or assumed, and a ±20% sensitivity analysis shows which assumptions flip the recommendation. A TypeScript copy of the model runs in the browser for instant slider feedback; a parity test keeps it identical to Python.

**7. Recommend.** Eight recommendations are generated from the numbers. Each has evidence, an action, KPIs, and an impact estimate labeled by type: observed upper bound, scenario, needs a test, or enabler. They are arranged into a 30/60/90-day plan that fixes leakage and sets up measurement first.

## Findings (simulated data)

1. **Revenue is concentrated:** 24% of members (High-Value Loyal) produce 50% of revenue.
2. **Reward leakage:** $49,432 of $164,676 in rewards went to customers who never saw the offer. Requiring in-app activation is the first recommendation; the figure is an upper bound on savings.
3. **Channel:** offers sent through social are viewed 92% of the time vs 48% without social. Offer design also differs, so the next step is a controlled channel test.
4. **Promotions vs other levers:** at an assumed 25% incrementality, promotions fall below their 35% break-even. Under default assumptions the optimizer shifts budget to acquisition and retention, and projected net profit moves from $33,207 to $48,151. Sensitivity shows retention and margin assumptions matter most.

None of these outcomes has been achieved; they are estimates to validate with randomized holdouts, which is itself a recommendation.

## What I built

- A reproducible pipeline: one command downloads public data, cleans it, trains models and writes SQLite plus JSON artifacts.
- A FastAPI backend: read-only SQLite, parameterized SQL, validation, CSV exports, report download.
- An eight-page React + TypeScript app with these features:
  - filters, search and exports
  - tooltips with formulas
  - dark mode and keyboard access
  - a mobile layout
  - a demo mode that serves precomputed snapshots when the free-tier API is asleep
- A 5-page executive PDF generated from the same artifacts, so the report and the dashboard never disagree.
- 66 automated tests (57 backend, 9 frontend), including optimizer vs brute force, SQL-injection inertness and Python/TypeScript parity.
- Docker, Render, Netlify and Vercel configs.

## Trade-offs and what I'd do with real data

- **Measure lift directly.** With a randomized holdout, break-even incrementality becomes measured incrementality, and ROMI becomes reportable.
- **Longer history** would allow real churn modeling (survival analysis), cohort retention curves and a forecast on the business's own data.
- **Uplift modeling** (who changes behavior *because of* an offer) would replace propensity scores for targeting.
- **Fairness review** of the inactivity model across demographic groups before any production use. Demographics are currently features because they are in the data.

## What I learned

- A feasibility pass before modeling saved the project from claims the data couldn't support.
- The most valuable finding (reward leakage) came from careful data engineering, not modeling.
- Simple baselines deserve a seat in every comparison; here they won.
- Labeling every number by its source (observed, derived, assumed) made the budget tool more credible, not less.
