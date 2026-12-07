# Feasibility assessment

What the available public data can and cannot support. This assessment was made before building the analytics and determined the scope of every page.

## Datasets considered

| Dataset | What it contains | Verdict |
|---|---|---|
| **Starbucks rewards app (Udacity, simulated)** | 10 offer templates, 17,000 profiles (age, gender, income, join date), 306,534 events over 30 days (offer received / viewed / completed, transactions with amount) | **Primary dataset.** Rich offer funnel and transaction data, but simulated, short and single-product. |
| **UCI Online Retail II** | 1,067,371 invoice lines from a UK online gift retailer, Dec 2009 to Dec 2011 | **Forecasting only.** Two years of real transactions are enough for weekly seasonality and holdout testing. It is a different business, so it is never joined with the Starbucks data. |
| Store-level or menu-level coffee data | Not publicly available at customer level | Not used |

The original Udacity repository folder for the Starbucks files is no longer online. The files are downloaded from a public GitHub mirror, and the canonical row counts (10 / 17,000 / 306,534) and file sizes are checked on download.

## Requirement-by-requirement

| Requirement | Supported? | How it is handled |
|---|---|---|
| KPIs, revenue, AOV, repeat rate | Yes | Directly from transactions |
| Revenue growth | Partly | Only within 30 days; growth follows offer send waves, and the app says so |
| RFM and K-Means segmentation | Yes | 30-day RFM plus offer response and tenure |
| Customer lifetime value | Partly | 12-month estimate from short-window retention and assumed margin and discount rate; labeled as an estimate |
| Churn prediction | **No** (window too short) | Replaced by 7-day inactivity prediction with a time-based, customer-disjoint split |
| SHAP explainability | Yes | TreeExplainer on the selected model |
| Revenue forecasting | **No** on Starbucks (30 days) | Done on UCI Online Retail II as a labeled separate case study |
| Promotion effectiveness | Yes, observationally | Funnel and break-even incrementality; no causal lift (no holdout) |
| Marketing ROI / ROMI | **No** | Shown as "not measurable"; modeled only as scenarios in the budget simulator |
| Customer acquisition cost | **No** (no spend or acquisition data) | Shown as "not in data"; modeled under assumptions |
| Channel effectiveness | Partly | Offers have fixed channel mixes, so channel comparisons are confounded with offer design |
| Budget optimization | Yes, as a scenario model | Observed inputs where available, labeled assumptions elsewhere |
| Demographic analysis | Yes, with care | 2,175 profiles lack demographics; shown as Unknown and excluded from demographic cuts |

## Risks accepted

- Every Starbucks finding describes a simulation. The UI, report and docs say so wherever results appear.
- Model performance is modest because short-term purchase behavior in the simulation is noisy. This is reported rather than tuned away.
- Budget recommendations depend on assumptions. Each input is labeled with its source, and sensitivity analysis shows which assumptions change the recommendation.
