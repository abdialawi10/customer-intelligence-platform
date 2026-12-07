# Customer Intelligence & Revenue Growth Platform

A full-stack analytics platform that turns a rewards program's transaction and offer data into segments, inactivity-risk scores, promotion economics, a budget optimizer and a prioritized action plan. It also includes a revenue forecasting module.

> **Independent case study.** Built on the public, **simulated** Starbucks rewards-app dataset released for the Udacity Data Scientist Nanodegree, plus UCI Online Retail II for forecasting. It is not affiliated with or endorsed by Starbucks Corporation and uses no proprietary data. Projected impacts are scenario estimates. None of them has been achieved in the real world.

![Executive overview](screenshots/overview.png)

## What it does

| Page | Question it answers | Main methods |
|---|---|---|
| **Executive Overview** | How did the program perform, and what should we do first? | SQL KPIs with filters (days, gender, age, income, segment, join year), generated insights, top actions |
| **Customer Intelligence** | Who are the customers and how should each group be marketed to? | RFM, K-Means (k=6) with rule-based naming, 12-month CLV, profile explorer with search |
| **Predictive Analytics** | Who is likely to stop buying next week, and why? | Leakage-safe time split, logistic regression vs random forest vs gradient boosting, PR/ROC/calibration, SHAP |
| **Revenue Forecasting** | What revenue should we plan for over the next 12 weeks? | Seven methods compared on a 13-week holdout, empirical prediction intervals, scenarios |
| **Budget Optimization** | How should a budget be split across acquisition, retention and promotions? | Saturating response curves, SciPy SLSQP (profit, revenue or retention objective), ±20% sensitivity |
| **Promotion Intelligence** | Which offers work, for whom, and where does reward money leak? | View-before-complete attribution, break-even incrementality, segment × offer heatmap |
| **Strategic Recommendations** | What should the business do in the next 90 days? | Eight recommendations generated from the data, each with evidence, KPIs and an impact basis |
| **Methodology & Transparency** | Can I trust these numbers? | Cleaning log, data dictionary, leakage checks, assumptions, formulas, limitations |

Every data page has CSV export. All pages have metric tooltips and loading, empty and error states. The app works by keyboard and on mobile, and has light and dark themes. A downloadable [executive report](reports/executive_report.pdf) (5 pages) is generated from the same pipeline outputs.

<details>
<summary><b>More screenshots</b></summary>

| | |
|---|---|
| ![Customer segments](screenshots/customers.png) | ![Predictive analytics](screenshots/predictive.png) |
| Customer Intelligence | Predictive Analytics |
| ![Revenue forecasting](screenshots/forecast.png) | ![Budget optimization](screenshots/budget.png) |
| Revenue Forecasting | Budget Optimization |
| ![Promotions](screenshots/promotions.png) | ![Recommendations](screenshots/recommendations.png) |
| Promotion Intelligence | Strategic Recommendations |
| ![Methodology](screenshots/methodology.png) | ![Dark mode](screenshots/dark-budget.png) |
| Methodology & Transparency | Dark mode |

<img src="screenshots/mobile-overview.png" alt="Mobile layout" width="260" />

</details>

## Key findings (simulated data)

- **Revenue is concentrated.** The High-Value Loyal segment is 24% of members and 50% of revenue.
- **Reward spend leaks.** 30% of offer completions came from customers who never viewed the offer. That is $49,432 of $164,676 in rewards over 30 days that could not have influenced a purchase.
- **Channel mix matters.** Offers sent through social are viewed 92% of the time versus 48% without social. Offer design also differs between the two groups, so this needs a controlled test.
- **Inactivity is predictable, but only modestly.** The selected model reaches 0.27 PR-AUC on unseen customers against a 0.15 base rate. Its outreach lists are about 1.8× more efficient than random targeting.
- **Simple forecasting baselines win.** Seasonal naive with year-over-year growth (17.5% MAPE on the holdout) beat ARIMA (40.5%), Holt (43.3%) and harmonic regression (34.6%), because only the seasonal baselines anticipate the Q4 peak.
- **Promotions only pay back above 35% incrementality.** At the assumed 25%, the optimizer shifts budget to acquisition and retention. Projected net profit rises from $33,207 to $48,151, a scenario result that depends on the assumptions.

The full reasoning is in the [case study](docs/CASE_STUDY.md) and [methodology](docs/METHODOLOGY.md).

## Architecture

```mermaid
flowchart LR
  subgraph Sources
    A[Starbucks rewards JSON<br/>simulated, 30 days]
    B[UCI Online Retail II<br/>2 years, GBP]
  end
  subgraph Pipeline["Python pipeline (pipeline/)"]
    C[Clean + validate<br/>cleaning log]
    D[Offer attribution<br/>features]
    E[Segmentation<br/>K-Means, CLV]
    F[Inactivity model<br/>sklearn + SHAP]
    G[Promotion metrics]
    H[Forecast comparison<br/>statsmodels]
    I[Recommendations]
  end
  A --> C --> D --> E & F & G
  B --> C --> H
  E & F & G --> I
  E & F & G & H & I --> DB[(SQLite +<br/>JSON artifacts)]
  DB --> API[FastAPI<br/>backend/app]
  CORE[backend/core<br/>metrics + budget optimizer] --> API
  API --> UI[React + TypeScript<br/>frontend/]
  DB -.-> SNAP[Static snapshot<br/>demo mode] -.-> UI
  DB --> PDF[Executive report<br/>reportlab]
```

- **Pipeline** (`pipeline/`): reproducible scripts. They only use data before each cutoff, and every cleaning step is logged with row counts.
- **API** (`backend/`): FastAPI with a read-only SQLite connection, parameterized SQL, Pydantic validation and CSV exports. Financial formulas live in `backend/core/` and are unit-tested.
- **Frontend** (`frontend/`): Vite, React 19, TypeScript, Tailwind, Radix-based shadcn-style components, Recharts and Lucide icons. The budget simulator runs in the browser through a TypeScript mirror of the Python model, and a parity test checks the two agree.
- **Demo mode:** if the API is unreachable (for example a sleeping free-tier server), the app loads precomputed snapshots from `frontend/public/snapshot/`, shows a banner, and disables controls that need live queries.

## Quick start

Requirements: Python 3.12, Node 20+.

```bash
# 1. Python environment
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# 2. Download the public data and build the database, model and artifacts (~5 minutes)
python -m pipeline.build_all --download

# 3. Optional: executive report and demo snapshot
python -m reports.build_report
PYTHONPATH=. python scripts/build_snapshot.py

# 4. API on :8000
uvicorn backend.app.main:app --reload --port 8000

# 5. Frontend on :5173 (proxies /api to :8000)
cd frontend && npm install && npm run dev
```

**Docker (API and frontend in one container):**

```bash
docker compose up --build    # then open http://localhost:8000
```

The image build downloads the data and runs the pipeline, so the first build takes several minutes.

**Tests:**

```bash
pytest                      # 57 backend tests: metrics, optimizer, pipeline logic, API, SQL injection, exports
cd frontend && npm test     # 9 tests: budget simulator parity with Python, optimizer properties
cd frontend && npm run lint && npm run build
```

## Deployment

| Target | How |
|---|---|
| **Render** (API + frontend) | Create a Blueprint from `render.yaml`. It builds the `Dockerfile` and runs the pipeline at build time. Health check: `/api/health`. |
| **Netlify** (frontend) | Base directory `frontend`, which uses `frontend/netlify.toml`. Set `VITE_API_URL` to the Render URL and add the Netlify URL to `ALLOWED_ORIGINS` on Render. |
| **Vercel** (frontend) | Root directory `frontend`, which uses `frontend/vercel.json`. Same environment variables as Netlify. |
| **Static demo only** | Deploy `frontend/` without `VITE_API_URL`. Every page loads from the bundled snapshot. Filters are disabled, and the budget optimizer falls back to an in-browser grid search. |

Environment variables are listed in [`.env.example`](.env.example). No secrets are required.

## Data

| Dataset | Use | License / terms |
|---|---|---|
| Starbucks rewards app, simulated (`portfolio.json` 10 offers, `profile.json` 17,000 members, `transcript.json` 306,534 events) | Every page except forecasting | Published for the Udacity Data Scientist Nanodegree capstone. Downloaded from a public mirror by `pipeline/download_data.py` (the original Udacity repository folder is no longer available); row counts are verified on download. Not redistributed here. |
| [UCI Online Retail II](https://archive.ics.uci.edu/dataset/502/online+retail+ii) (1,067,371 invoice lines, Dec 2009 to Dec 2011) | Revenue forecasting only | CC BY 4.0 (Chen, 2019) |

The two datasets describe different businesses and are never joined. Raw and processed data are excluded from git; the pipeline rebuilds them. See [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md) for every table and column, and [docs/FEASIBILITY.md](docs/FEASIBILITY.md) for what the data can and cannot support.

## Repository structure

```
├── pipeline/            data download, cleaning, features, models, artifacts (python -m pipeline.build_all)
├── backend/
│   ├── core/            metrics.py (financial formulas), budget.py (simulator, optimizer, sensitivity)
│   └── app/             FastAPI app, routers, read-only SQLite access
├── frontend/            React + TypeScript app (8 pages), snapshot data, deploy configs
├── reports/             build_report.py and the generated executive_report.pdf
├── tests/               pytest suite and the Python/TypeScript parity fixture
├── scripts/             snapshot builder, parity fixture, data dictionary export
├── docs/                methodology, data dictionary, decisions, feasibility, case study, career kit
├── notebooks/           pointer to where each analysis lives
├── data/raw|processed/  created by the pipeline (git-ignored)
├── models/              trained model (git-ignored, rebuilt by the pipeline)
├── screenshots/
├── Dockerfile, docker-compose.yml, render.yaml, requirements.txt, .env.example
```

## Limitations

- The Starbucks data is simulated and covers 30 days. Findings describe the simulation, not real customers or company performance.
- There is no randomized control group, so offer lift, marketing ROI and CAC cannot be measured. The app shows them as "not measurable" and models them only as labeled scenarios.
- Thirty days is too short to observe churn. The model predicts 7-day inactivity instead, and its accuracy is modest.
- The segments have low silhouette scores. They simplify a continuum rather than describing distinct groups.
- CLV uses short-window retention, an assumed 30% margin and a 1% monthly discount rate, so it leans optimistic.
- Budget outputs depend on assumptions that no dataset contains: prospect conversion, save rate and incrementality.

## Documentation

- [Methodology](docs/METHODOLOGY.md): every model, metric formula and validation choice
- [Data dictionary](docs/DATA_DICTIONARY.md): tables, columns, cleaning log
- [Feasibility assessment](docs/FEASIBILITY.md): what the data supports
- [Decision log](docs/DECISIONS.md): key technical choices and alternatives
- [Development checklist](docs/DEVELOPMENT_CHECKLIST.md): build phases and QA results
- [Portfolio case study](docs/CASE_STUDY.md)
- [Career kit](docs/CAREER_KIT.md): resume bullets, LinkedIn post, interview Q&A

## License

Code: [MIT](LICENSE). Datasets remain under their own terms (see above).
