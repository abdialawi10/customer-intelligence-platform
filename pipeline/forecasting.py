"""Weekly revenue forecasting on UCI Online Retail II.

This is a SEPARATE case study. The Starbucks data covers only 30 days, which
cannot support a revenue forecast, so we demonstrate the forecasting workflow on
a real UK online retailer (Dec 2009 - Dec 2011). The two datasets are never
combined or presented as the same business.

Workflow
--------
1. Clean: drop exact duplicates (including rows repeated across the two Excel
   sheets), cancellations (invoice prefix 'C'), non-positive quantity/price and
   non-merchandise codes (postage, fees, manual adjustments).
2. Aggregate gross merchandise revenue to Monday-start weeks; drop the partial
   first and last weeks.
3. Hold out the last 13 weeks (Sep-Nov 2011, including the pre-holiday peak) and
   compare methods on it.
4. Refit the best method on all data and forecast 12 weeks ahead, which is no
   longer than the holdout used to validate it.
"""
from __future__ import annotations

import re
import warnings
from typing import Dict

import numpy as np
import pandas as pd
from statsmodels.tsa.holtwinters import ExponentialSmoothing
from statsmodels.tsa.statespace.sarimax import SARIMAX

from . import config as C

NON_MERCH = re.compile(r"^(POST|DOT|M|C2|D|S|B|CRUK|PADS|BANK CHARGES|AMAZONFEE|ADJUST\d?|TEST\d+|gift_\d+_\d+)$",
                       re.IGNORECASE)


def load_and_clean(log) -> pd.DataFrame:
    sheets = pd.read_excel(C.RETAIL_DIR / "online_retail_II.xlsx", sheet_name=None,
                           dtype={"Invoice": str, "StockCode": str})
    df = pd.concat(sheets.values(), ignore_index=True)
    raw = len(df)
    dups = df.duplicated()
    log.add("online_retail_ii", "Exact duplicate rows (incl. overlap between the two yearly sheets)", "Dropped", dups.sum())
    df = df[~dups]
    cancel = df["Invoice"].str.startswith("C")
    log.add("online_retail_ii", "Cancellation invoices (prefix 'C')", "Excluded from gross revenue", cancel.sum())
    df = df[~cancel]
    bad = (df["Quantity"] <= 0) | (df["Price"] <= 0)
    log.add("online_retail_ii", "Non-positive quantity or price (adjustments, write-offs)", "Excluded", bad.sum())
    df = df[~bad]
    nm = df["StockCode"].astype(str).str.match(NON_MERCH)
    log.add("online_retail_ii", "Non-merchandise stock codes (postage, fees, manual adjustments)", "Excluded", nm.sum())
    df = df[~nm].copy()
    df["revenue"] = df["Quantity"] * df["Price"]
    log.add("online_retail_ii", "Missing Customer ID", "Kept for revenue forecasting (not needed at the aggregate level)",
            df["Customer ID"].isna().sum())
    df.attrs["raw_rows"] = raw
    return df


def weekly_series(df: pd.DataFrame) -> pd.Series:
    daily = df.set_index("InvoiceDate")["revenue"].resample("D").sum()
    weekly = daily.resample("W-SUN").sum()  # weeks end Sunday -> start Monday
    first_full = (daily.index.min() + pd.offsets.Week(weekday=0)).normalize()
    last_full_end = (daily.index.max() - pd.offsets.Week(weekday=6)).normalize()
    weekly = weekly[(weekly.index - pd.Timedelta(days=6) >= first_full) & (weekly.index <= last_full_end)]
    weekly.index = weekly.index - pd.Timedelta(days=6)  # label by week start (Monday)
    weekly.index.freq = "W-MON"
    return weekly


def _fourier(index: pd.DatetimeIndex, k: int, period: float = 52.18) -> pd.DataFrame:
    t = ((index - pd.Timestamp("2009-01-05")).days / 7.0).to_numpy()
    cols = {}
    for i in range(1, k + 1):
        cols[f"sin{i}"] = np.sin(2 * np.pi * i * t / period)
        cols[f"cos{i}"] = np.cos(2 * np.pi * i * t / period)
    return pd.DataFrame(cols, index=index)


def _errors(actual: np.ndarray, pred: np.ndarray) -> Dict:
    err = pred - actual
    return {"mae": float(np.mean(np.abs(err))), "rmse": float(np.sqrt(np.mean(err ** 2))),
            "mape": float(np.mean(np.abs(err) / np.abs(actual))), "bias": float(np.mean(err) / np.mean(actual))}


def _fit_predict(name: str, y: pd.Series, h: int, future_index: pd.DatetimeIndex, alpha: float = 0.2):
    """Return (point forecast, lower, upper) arrays. Lower/upper may be None."""
    if name == "naive":
        return np.repeat(y.iloc[-1], h), None, None
    if name == "moving_average":
        return np.repeat(y.iloc[-8:].mean(), h), None, None
    if name == "seasonal_naive":
        vals = [y.get(d - pd.Timedelta(weeks=52), np.nan) for d in future_index]
        return np.array(vals, dtype=float), None, None
    if name == "holt":
        m = ExponentialSmoothing(y, trend="add", damped_trend=True, initialization_method="estimated").fit()
        return m.forecast(h).to_numpy(), None, None
    if name == "arima":
        best = None
        for p in range(3):
            for q in range(3):
                try:
                    r = SARIMAX(y, order=(p, 1, q), trend="n").fit(disp=False)
                    if best is None or r.aic < best[0]:
                        best = (r.aic, r, (p, 1, q))
                except Exception:  # noqa: BLE001 - some orders fail to converge
                    continue
        fc = best[1].get_forecast(h)
        ci = fc.conf_int(alpha=alpha)
        return fc.predicted_mean.to_numpy(), ci.iloc[:, 0].to_numpy(), ci.iloc[:, 1].to_numpy()
    if name == "seasonal_naive_growth":
        # Same week last year x trailing 13-week year-over-year growth ratio.
        recent = y.iloc[-13:]
        prior = np.array([y.get(d - pd.Timedelta(weeks=52), np.nan) for d in recent.index])
        growth = float(recent.sum() / np.nansum(prior)) if np.nansum(prior) > 0 else 1.0
        vals = np.array([y.get(d - pd.Timedelta(weeks=52), np.nan) for d in future_index], dtype=float)
        return vals * growth, None, None
    if name == "harmonic_regression":
        # Dynamic harmonic regression on log revenue: Fourier terms for yearly
        # seasonality + ARMA errors. Works with fewer than two seasonal cycles,
        # unlike Holt-Winters with a 52-week season (needs 104+ training weeks).
        # The Christmas closure week (zero sales in both years) is treated as
        # missing during fitting and forecast as zero by rule.
        best = None
        ly = np.log(y.where(~_closure(y.index)))
        for k in (2, 3, 4, 6):
            X = _fourier(y.index, k)
            for order in [(1, 0, 0), (1, 0, 1), (2, 0, 0)]:
                try:
                    r = SARIMAX(ly, exog=X, order=order, trend="ct").fit(disp=False)
                    if np.isfinite(r.aic) and (best is None or r.aic < best[0]):
                        best = (r.aic, r, k)
                except Exception:  # noqa: BLE001
                    continue
        r, k = best[1], best[2]
        fc = r.get_forecast(h, exog=_fourier(future_index, k))
        ci = fc.conf_int(alpha=alpha)
        closed = _closure(future_index)
        out = [np.where(closed, 0.0, np.exp(v)) for v in
               (fc.predicted_mean.to_numpy(), ci.iloc[:, 0].to_numpy(), ci.iloc[:, 1].to_numpy())]
        return out[0], out[1], out[2]
    raise ValueError(name)


def _closure(index: pd.DatetimeIndex) -> np.ndarray:
    """Weeks starting Dec 24-31 contain the retailer's Christmas closure (zero sales in 2009 and 2010)."""
    return np.array([d.month == 12 and d.day >= 24 for d in index])


METHODS = {
    "naive": "Naive (last week)",
    "moving_average": "8-week moving average",
    "seasonal_naive": "Seasonal naive (same week last year)",
    "seasonal_naive_growth": "Seasonal naive x trailing YoY growth",
    "holt": "Holt exponential smoothing (damped trend)",
    "arima": "ARIMA (order by AIC)",
    "harmonic_regression": "Seasonal harmonic regression (Fourier + ARMA errors)",
}


def run(log) -> Dict:
    warnings.filterwarnings("ignore")
    df = load_and_clean(log)
    y = weekly_series(df)
    hold = C.FORECAST_HOLDOUT_WEEKS
    train, test = y.iloc[:-hold], y.iloc[-hold:]

    comparison = []
    holdout_preds = {}
    for key, label in METHODS.items():
        pred, lo, hi = _fit_predict(key, train, hold, test.index)
        e = _errors(test.to_numpy(), pred)
        coverage = float(np.mean((test.to_numpy() >= lo) & (test.to_numpy() <= hi))) if lo is not None else None
        comparison.append({"method": key, "label": label, **e, "interval_coverage_80": coverage})
        holdout_preds[key] = pred
    comparison.sort(key=lambda r: r["mape"])
    best = comparison[0]["method"]

    # Prefer a method with prediction intervals for the final forecast if it is within 10% of the best MAPE.
    with_pi = [r for r in comparison if r["interval_coverage_80"] is not None]
    final_method = best
    if comparison[0]["interval_coverage_80"] is None and with_pi and with_pi[0]["mape"] <= comparison[0]["mape"] * 1.1:
        final_method = with_pi[0]["method"]

    h = C.FORECAST_HORIZON_WEEKS
    future_idx = pd.date_range(y.index[-1] + pd.Timedelta(weeks=1), periods=h, freq="W-MON")
    point, lo80, hi80 = _fit_predict(final_method, y, h, future_idx, alpha=0.2)
    _, lo95, hi95 = _fit_predict(final_method, y, h, future_idx, alpha=0.05)
    interval_method = "model-based"
    if lo80 is None:
        # Empirical intervals: apply the distribution of the method's own holdout
        # percentage errors to the point forecast.
        pct_err = (test.to_numpy() - holdout_preds[final_method]) / holdout_preds[final_method]
        q = {p: np.quantile(pct_err, p) for p in (0.025, 0.10, 0.90, 0.975)}
        lo80, hi80 = point * (1 + q[0.10]), point * (1 + q[0.90])
        lo95, hi95 = point * (1 + q[0.025]), point * (1 + q[0.975])
        interval_method = "empirical (quantiles of holdout percentage errors)"

    same_weeks_last_year = np.array([y.get(d - pd.Timedelta(weeks=52), np.nan) for d in future_idx])
    ly_total = float(np.nansum(same_weeks_last_year))

    monthly = df.set_index("InvoiceDate")["revenue"].resample("MS").sum()
    monthly = monthly[(monthly.index >= "2009-12-01") & (monthly.index < "2011-12-01")]
    yoy_cur = float(monthly["2010-12-01":"2011-11-01"].sum())
    yoy_prev = float(monthly["2009-12-01":"2010-11-01"].sum())
    dow = df.assign(dow=df.InvoiceDate.dt.day_name()).groupby("dow")["revenue"].sum()
    dow = dow.reindex(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]).fillna(0)
    m_idx = monthly.groupby(monthly.index.month).mean()
    seasonal_index = (m_idx / m_idx.mean()).round(3)

    artifact = {
        "dataset": "UCI Online Retail II (UK online gift retailer, Dec 2009 - Dec 2011), CC BY 4.0",
        "disclaimer": "Separate case study. Not Starbucks data; used because the Starbucks dataset covers only 30 days.",
        "cleaning": {"raw_rows": int(df.attrs["raw_rows"]), "clean_rows": int(len(df)),
                     "revenue_definition": "Gross merchandise revenue (quantity x unit price) excluding cancellations, "
                                           "returns, postage, fees and manual adjustments. GBP."},
        "currency": "GBP",
        "weekly": [{"week": d.strftime("%Y-%m-%d"), "revenue": float(v)} for d, v in y.items()],
        "holdout": {"start": test.index[0].strftime("%Y-%m-%d"), "end": test.index[-1].strftime("%Y-%m-%d"),
                    "weeks": hold, "train_weeks": len(train),
                    "predictions": {k: [float(v) for v in p] for k, p in holdout_preds.items()},
                    "weeks_index": [d.strftime("%Y-%m-%d") for d in test.index]},
        "comparison": comparison,
        "best_holdout_method": best,
        "final_method": final_method,
        "final_method_reason": ("Lowest holdout MAPE." if final_method == best else
                                "Within 10% of the best holdout MAPE and, unlike the best method, provides "
                                "model-based prediction intervals."),
        "forecast": [{"week": d.strftime("%Y-%m-%d"), "expected": float(p), "lower80": float(a), "upper80": float(b),
                      "lower95": float(c), "upper95": float(e), "same_week_last_year": float(s) if not np.isnan(s) else None}
                     for d, p, a, b, c, e, s in zip(future_idx, point, lo80, hi80, lo95, hi95, same_weeks_last_year)],
        "scenarios": {
            "conservative": {"label": "Conservative (80% lower bound)", "total": float(np.sum(lo80))},
            "expected": {"label": "Expected (point forecast)", "total": float(np.sum(point))},
            "optimistic": {"label": "Optimistic (80% upper bound)", "total": float(np.sum(hi80))},
            "same_period_last_year": ly_total,
        },
        "interval_method": interval_method,
        "horizon_weeks": h,
        "horizon_rationale": f"Forecasts are limited to {h} weeks, no longer than the {hold}-week holdout used to "
                             f"validate the method.",
        "monthly": [{"month": d.strftime("%Y-%m"), "revenue": float(v)} for d, v in monthly.items()],
        "yoy_growth": {"current_12m": yoy_cur, "prior_12m": yoy_prev, "growth": (yoy_cur - yoy_prev) / yoy_prev,
                       "periods": "Dec 2010-Nov 2011 vs Dec 2009-Nov 2010"},
        "seasonal_index": [{"month": int(k), "index": float(v)} for k, v in seasonal_index.items()],
        "day_of_week": [{"day": k, "revenue": float(v)} for k, v in dow.items()],
    }
    return {"artifact": artifact, "weekly": y, "monthly": monthly}
