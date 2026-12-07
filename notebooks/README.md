# Notebooks

The analysis lives in tested, importable Python modules rather than notebooks, so every number in the app, report and docs comes from one reproducible run (`python -m pipeline.build_all`).

| Analysis | Module |
|---|---|
| Cleaning, offer attribution | `pipeline/starbucks.py` |
| Point-in-time features | `pipeline/features.py` |
| Inactivity model, SHAP | `pipeline/propensity.py` |
| Segmentation, CLV | `pipeline/segmentation.py` |
| Promotion metrics | `pipeline/promotions.py` |
| Forecast comparison | `pipeline/forecasting.py` |
| Recommendations | `pipeline/recommendations.py` |

To explore interactively, load the outputs in a notebook:

```python
import sqlite3, pandas as pd, json
con = sqlite3.connect("data/processed/cip.sqlite")
features = pd.read_sql("SELECT * FROM customer_features", con)
model = json.load(open("data/processed/artifacts/model.json"))
```
