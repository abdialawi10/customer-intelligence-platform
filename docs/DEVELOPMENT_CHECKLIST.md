# Development checklist

Status of each build phase and the QA performed. "Verified" means checked directly (test run, browser check or recomputation), not assumed.

## Phases

- [x] **1. Feasibility:** datasets assessed; scope adjusted where data cannot support a requirement ([FEASIBILITY.md](FEASIBILITY.md))
- [x] **2. Repository and data:** structure, download script with row-count verification, `.gitignore` for data
- [x] **3. Cleaning and features:** logged cleaning steps, offer attribution, point-in-time features
- [x] **4. Analytics:** segmentation and CLV, inactivity model with SHAP, promotion metrics, forecast comparison, recommendations
- [x] **5. Backend:** FastAPI routers, read-only SQLite, validation, CSV exports, report endpoint
- [x] **6. Financial core:** metrics and budget optimizer in `backend/core`, unit-tested
- [x] **7. Frontend:** eight pages, filters, search, exports, tooltips, states, dark mode, demo mode
- [x] **8. Report and docs:** 5-page executive report generated from pipeline outputs; methodology, data dictionary, decisions
- [x] **9. Deployment config:** Dockerfile, docker-compose, Render blueprint, Netlify and Vercel configs, `.env.example`
- [x] **10. QA:** see below

## QA results

| Check | Result |
|---|---|
| Backend unit and API tests (`pytest`) | 57 passed |
| Frontend tests (`npm test`) | 9 passed (Python/TypeScript budget parity on 6 cases, optimizer properties) |
| TypeScript build (`npm run build`) | Passes |
| ESLint (`npm run lint`) | No errors or warnings |
| Leakage checks (5) | All pass and are shown in the app |
| Optimizer correctness | SLSQP result matches or beats a brute-force grid in tests |
| SQL injection | Filter and search inputs are bound parameters; injection strings are tested to be inert |
| Every page in the browser (desktop 1440px) | Rendered and interacted with: filters, optimizer, sensitivity, profile drawer, sorting, hash links |
| Mobile (375px) | No horizontal overflow on any page after fixes; tables scroll inside cards |
| Dark mode | Checked on Forecast, Promotions and Budget |
| Keyboard | Skip link, focusable table rows and heatmap cells, Radix controls, Escape closes drawers |
| Console | No errors after fixing a nested-button warning on the Promotions page |
| Demo mode | Snapshot fallback tested with the API stopped |
| Numbers in docs and report | Cross-checked against pipeline artifacts |

## Issues found and fixed during QA

- Budget assumption values clipped at desktop width; KPI labels truncated. Layout changed.
- Card header actions overflowed on mobile on four pages. The shared header now wraps.
- Info tooltip nested inside a sort button (invalid HTML). Moved outside.
- Day numbering was mixed (0-based in some model text, 1-based in the UI). Everything user-facing is now days 1–30.
- The ethics section claimed demographics were not model features; they are. The text was corrected.
- The executive report labeled informational offers as "most efficient" (they pay no reward). Excluded from that ranking.
- The forecast page claimed no Saturday sales; there is £9.8k over two years. Reworded to "almost no".

## Known limitations not fixed

- Recharts makes the main JavaScript bundle about 430 kB (115 kB gzipped). Acceptable for a dashboard; code-split by route.
- Demo mode cannot run filtered queries; filters are disabled with an explanation.
