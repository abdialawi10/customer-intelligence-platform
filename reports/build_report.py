"""Build the executive report (PDF) from pipeline outputs.

Every number in the report is read from ``data/processed`` at build time, so
the report always matches the dashboard. Run after the pipeline:

    python -m reports.build_report

Writes ``reports/executive_report.pdf`` and copies it to
``frontend/public/executive_report.pdf`` for the static (snapshot) deployment.
"""
from __future__ import annotations

import io
import json
import re
import shutil
import sqlite3
from datetime import date
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from reportlab.lib import colors  # noqa: E402
from reportlab.lib.enums import TA_LEFT  # noqa: E402
from reportlab.lib.pagesizes import LETTER  # noqa: E402
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet  # noqa: E402
from reportlab.lib.units import inch  # noqa: E402
from reportlab.platypus import (Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer,  # noqa: E402
                                Table, TableStyle)

from backend.core import budget as B  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "data" / "processed" / "artifacts"
DB = ROOT / "data" / "processed" / "cip.sqlite"
OUT = ROOT / "reports" / "executive_report.pdf"
PUBLIC = ROOT / "frontend" / "public" / "executive_report.pdf"

GREEN = colors.HexColor("#16794f")
CHARCOAL = colors.HexColor("#1f2328")
MUTED = colors.HexColor("#5f6670")
RULE = colors.HexColor("#d9dcd6")
SOFT = colors.HexColor("#f3f4f1")
AMBER = colors.HexColor("#9a6a00")
SEG_COLORS = {"High-Value Loyal": "#16794f", "Potential Loyalists": "#3a78c2", "Offer-Driven": "#e07b39",
              "New Members": "#8b5fbf", "Inactive": "#d4a106", "At-Risk": "#c2415a"}
SEG_ORDER = list(SEG_COLORS)


def load(name: str):
    return json.loads((ART / f"{name}.json").read_text())


def usd(v, d=0):
    return "n/a" if v is None else f"${v:,.{d}f}"


def gbp(v, d=0):
    return "n/a" if v is None else f"£{v:,.{d}f}"


def pct(v, d=0):
    return "n/a" if v is None else f"{v * 100:.{d}f}%"


# ---------------------------------------------------------------- styles
ss = getSampleStyleSheet()
S = {
    "title": ParagraphStyle("t", parent=ss["Title"], fontName="Helvetica-Bold", fontSize=20, leading=24,
                            textColor=CHARCOAL, alignment=TA_LEFT, spaceAfter=4),
    "sub": ParagraphStyle("s", parent=ss["Normal"], fontSize=10, leading=14, textColor=MUTED, spaceAfter=10),
    "h1": ParagraphStyle("h1", parent=ss["Heading2"], fontName="Helvetica-Bold", fontSize=13, leading=17,
                         textColor=GREEN, spaceBefore=10, spaceAfter=5),
    "h2": ParagraphStyle("h2", parent=ss["Heading3"], fontName="Helvetica-Bold", fontSize=10.5, leading=14,
                         textColor=CHARCOAL, spaceBefore=6, spaceAfter=3),
    "body": ParagraphStyle("b", parent=ss["Normal"], fontSize=9.5, leading=13.5, textColor=CHARCOAL, spaceAfter=5),
    "small": ParagraphStyle("sm", parent=ss["Normal"], fontSize=8, leading=11, textColor=MUTED, spaceAfter=4),
    "bullet": ParagraphStyle("bl", parent=ss["Normal"], fontSize=9.5, leading=13.5, textColor=CHARCOAL,
                             leftIndent=12, bulletIndent=2, spaceAfter=3),
    "cell": ParagraphStyle("c", parent=ss["Normal"], fontSize=8.3, leading=10.5, textColor=CHARCOAL),
    "cellb": ParagraphStyle("cb", parent=ss["Normal"], fontName="Helvetica-Bold", fontSize=8.3, leading=10.5,
                            textColor=CHARCOAL),
    "kpi": ParagraphStyle("k", parent=ss["Normal"], fontSize=8.3, leading=16, textColor=CHARCOAL),
    "note": ParagraphStyle("n", parent=ss["Normal"], fontSize=8.5, leading=12, textColor=CHARCOAL,
                           backColor=colors.HexColor("#fbf6e9"), borderColor=colors.HexColor("#ead9a8"),
                           borderWidth=0.5, borderPadding=6, spaceBefore=4, spaceAfter=8),
}


def P(text, style="body"):
    return Paragraph(text, S[style])


def bullets(items):
    return [Paragraph(t, S["bullet"], bulletText="•") for t in items]


def first_sentence(text: str) -> str:
    return re.split(r"(?<!e\.g)(?<!i\.e)\.\s+(?=[A-Z])", text.strip())[0].rstrip(".") + "."


def table(rows, widths, header=True, align_right_from=1, left_cols=()):
    data = [[P(str(c), "cellb" if (header and i == 0) else "cell") for c in r] for i, r in enumerate(rows)]
    t = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    style = [
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ("LEFTPADDING", (0, 0), (-1, -1), 3),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3),
    ]
    if header:
        style += [("LINEBELOW", (0, 0), (-1, 0), 0.8, CHARCOAL)]
    t.setStyle(TableStyle(style))
    for r in data:
        for j, c in enumerate(r):
            if j >= align_right_from and j not in left_cols:
                c.style = ParagraphStyle("r", parent=c.style, alignment=2)
    return t


def kpi_strip(items):
    cells = [[P(f"<font size=7.5 color='#5f6670'>{label}</font><br/><font size=13><b>{value}</b></font>"
                f"<br/><font size=7 color='#5f6670'>{sub}</font>", "kpi") for label, value, sub in items]]
    t = Table(cells, colWidths=[7.0 * inch / len(items)] * len(items))
    t.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.5, RULE), ("INNERGRID", (0, 0), (-1, -1), 0.5, RULE),
                           ("BACKGROUND", (0, 0), (-1, -1), SOFT), ("TOPPADDING", (0, 0), (-1, -1), 6),
                           ("BOTTOMPADDING", (0, 0), (-1, -1), 6), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return t


def fig_image(fig, width_in):
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=200, bbox_inches="tight")
    plt.close(fig)
    buf.seek(0)
    w, h = fig.get_size_inches()
    return Image(buf, width=width_in * inch, height=width_in * inch * h / w)


def _style_axes(ax):
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.spines["left"].set_color("#c9ccc5")
    ax.spines["bottom"].set_color("#c9ccc5")
    ax.tick_params(colors="#5f6670", labelsize=7)
    ax.yaxis.grid(True, color="#ecede9", linewidth=0.6)
    ax.set_axisbelow(True)


# ---------------------------------------------------------------- charts
def chart_segments(segs):
    segs = sorted(segs, key=lambda s: SEG_ORDER.index(s["segment"]))
    names = [s["segment"] for s in segs]
    x = range(len(names))
    fig, ax = plt.subplots(figsize=(6.6, 1.75))
    ax.bar([i - 0.2 for i in x], [s["customer_share"] for s in segs], width=0.38, color="#c9ccc5", label="Share of customers")
    ax.bar([i + 0.2 for i in x], [s["revenue_share"] for s in segs], width=0.38,
           color=[SEG_COLORS[n] for n in names], label="Share of revenue")
    ax.set_xticks(list(x), [n.replace(" ", "\n", 1) if len(n) > 12 else n for n in names], fontsize=6.5)
    ax.yaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0, decimals=0))
    ax.legend(fontsize=7, frameon=False, loc="upper right")
    _style_axes(ax)
    return fig


def chart_forecast(fc):
    wk = fc["weekly"][-52:]
    f = fc["forecast"]
    fig, ax = plt.subplots(figsize=(6.6, 2.3))
    ax.plot([w["week"] for w in wk], [w["revenue"] for w in wk], color="#3a78c2", linewidth=1.3, label="Actual weekly revenue")
    xs = [r["week"] for r in f]
    ax.fill_between(xs, [r["lower80"] for r in f], [r["upper80"] for r in f], color="#16794f", alpha=0.18,
                    linewidth=0, label="80% interval")
    ax.plot(xs, [r["expected"] for r in f], color="#16794f", linewidth=1.6, label="Forecast")
    ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"£{v / 1000:.0f}k"))
    ticks = list(range(0, len(wk) + len(f), 8))
    labels = [(wk + f)[i]["week"][:7] for i in ticks]
    allx = [w["week"] for w in wk] + xs
    ax.set_xticks([allx[i] for i in ticks], labels, fontsize=6.5)
    ax.legend(fontsize=7, frameon=False, loc="upper left")
    _style_axes(ax)
    return fig


def chart_offers(by_offer):
    rows = sorted([o for o in by_offer if o["offer_type"] != "informational"], key=lambda o: o["break_even_incrementality"])
    fig, ax = plt.subplots(figsize=(3.3, 2.4))
    names = [f"{o['offer_code']}" for o in rows]
    vals = [o["break_even_incrementality"] for o in rows]
    cols = ["#16794f" if v < 0.4 else "#c2415a" if v > 0.6 else "#d4a106" for v in vals]
    ax.barh(names, vals, color=cols, height=0.6)
    ax.invert_yaxis()
    ax.xaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0, decimals=0))
    ax.set_xlabel("Break-even incrementality (lower is better)", fontsize=7, color="#5f6670")
    _style_axes(ax)
    ax.yaxis.grid(False)
    ax.xaxis.grid(True, color="#ecede9", linewidth=0.6)
    return fig


# ---------------------------------------------------------------- report
def build() -> Path:
    meta, ov = load("meta"), load("overview_stats")
    seg, model, promo = load("segmentation"), load("model"), load("promotions")
    fc, recs, bd = load("forecast"), load("recommendations"), load("budget_defaults")

    con = sqlite3.connect(DB)
    tiers = dict(con.execute("SELECT risk_tier, COUNT(*) FROM customer_features GROUP BY risk_tier").fetchall())
    con.close()

    sel = model["models"][model["selected_model"]]
    test = sel["test"]
    base_rate = model["design"]["test"]["positive_rate"]
    t = promo["totals"]
    segs = {s["segment"]: s for s in seg["segments"]}
    hvl = segs["High-Value Loyal"]
    social_in = next(c for c in promo["by_channel"] if c["channel"] == "social" and c["included"])
    social_out = next(c for c in promo["by_channel"] if c["channel"] == "social" and not c["included"])
    best_fc = next(c for c in fc["comparison"] if c["method"] == fc["final_method"])
    sc = fc["scenarios"]

    a = B.Assumptions.from_dict(bd["values"])
    mb = a.media_budget()
    current = B.simulate(B.Allocation(mb * 0.5, mb * 0.3, mb * 0.2), a)
    opt = B.optimize(a, "profit")
    sens = B.sensitivity(a, B.Allocation(**opt["allocation"]), "profit")
    top_sens = sens["rows"][:3]

    doc = SimpleDocTemplate(str(OUT), pagesize=LETTER, leftMargin=0.75 * inch, rightMargin=0.75 * inch,
                            topMargin=0.7 * inch, bottomMargin=0.7 * inch,
                            title="Customer Intelligence & Revenue Growth: Executive Report",
                            author="Independent portfolio case study")

    def footer(canvas, d):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(0.75 * inch, 0.45 * inch, "Independent case study on public, simulated Starbucks rewards data "
                                                    "and UCI Online Retail II. Not affiliated with Starbucks Corporation.")
        canvas.drawRightString(LETTER[0] - 0.75 * inch, 0.45 * inch, f"Page {d.page}")
        canvas.restoreState()

    st = []
    # ---- page 1: summary
    st += [P("Customer Intelligence &amp; Revenue Growth", "title"),
           P(f"Executive report · Rewards program case study · Generated {date.today():%B %d, %Y} from the pipeline "
             f"built {meta['built_at'][:10]}", "sub"),
           P("<b>Read this first.</b> The Starbucks dataset is a <b>simulated</b> 30-day rewards-app dataset published for "
             "the Udacity Data Scientist Nanodegree. Findings describe that simulation, not real customers or company "
             "performance. Projected impacts are estimates under stated assumptions and have not been achieved. The "
             "forecasting section uses a different public dataset (UK online retailer, GBP).", "note"),
           kpi_strip([("Observed revenue", usd(ov["revenue"] / 1e6, 2) + "M", f"{ov['transactions']:,} transactions"),
                      ("Members", f"{ov['members']:,}", f"{ov['purchasing_customers']:,} purchased"),
                      ("Avg transaction", usd(ov["aov"], 2), f"median {usd(ov['median_ticket'], 2)}"),
                      ("Offer conversion", pct(ov["promo_conversion_rate"], 1), "viewed, then completed"),
                      ("Rewards paid", usd(ov["reward_cost"]), pct(ov["reward_cost"] / ov["revenue"], 1) + " of revenue")]),
           Spacer(1, 8),
           P("Key findings", "h1")]
    st += bullets([
        f"<b>Revenue is concentrated.</b> The High-Value Loyal segment is {pct(hvl['customer_share'])} of members and "
        f"{pct(hvl['revenue_share'])} of revenue ({usd(hvl['avg_spend'])} average 30-day spend).",
        f"<b>Reward spend leaks.</b> {pct(t['unviewed_completion_share'])} of offer completions happened without the "
        f"customer viewing the offer, so {usd(t['unviewed_reward_cost'])} of {usd(t['reward_cost'])} in rewards could not "
        f"have influenced the purchase. On offers sent without social it reaches {pct(social_out['unviewed_completion_share'])}.",
        f"<b>Channel mix matters.</b> Offers that include social are viewed {pct(social_in['view_rate'])} of the time "
        f"versus {pct(social_out['view_rate'])} without it, and convert at {pct(social_in['conversion_rate'])} versus "
        f"{pct(social_out['conversion_rate'])}. Offer design also differs, so this needs a controlled test.",
        f"<b>Inactivity can be predicted, modestly.</b> A gradient-boosting model flags customers likely to make no "
        f"purchase next week with {pct(test['precision'])} precision against a {pct(base_rate)} base rate "
        f"(about {test['precision'] / base_rate:.1f}× better than random), catching {pct(test['recall'])} of lapses.",
        f"<b>Budget mix.</b> Under the default assumptions the optimizer moves spend toward acquisition and retention "
        f"and away from promotions, raising projected net profit from {usd(current['net_profit'])} (50/30/20 split) to "
        f"{usd(opt['result']['net_profit'])}. The result is most sensitive to "
        f"{' and '.join(r['parameter'].replace('_', ' ') for r in top_sens[:2])}.",
        f"<b>Forecast (separate retailer).</b> A seasonal-naive-with-growth baseline beat ARIMA, Holt and harmonic "
        f"regression on a 13-week holdout ({pct(best_fc['mape'], 1)} MAPE) and projects {gbp(sc['expected']['total'])} "
        f"for the next 12 weeks (80% range {gbp(sc['conservative']['total'])} to {gbp(sc['optimistic']['total'])}).",
    ])
    st += [P("Top recommendations", "h1")]
    high = [r for r in recs["recommendations"] if r["priority"] == "High"]
    st += [table([["Recommendation", "Estimated impact", "Basis"]] +
                 [[f"<b>{r['title']}</b>", r["estimated_impact"], r["impact_type"].replace("_", " ")] for r in high],
                 [3.0 * inch, 2.7 * inch, 1.3 * inch], align_right_from=3)]

    # ---- page 2: customers
    st += [PageBreak(), P("1. Customer segments", "h1"),
           P(f"{seg['method']} Silhouette scores are low (behavior is a continuum), so treat segments as a practical "
             f"simplification for targeting."),
           fig_image(chart_segments(seg["segments"]), 6.8),
           table([["Segment", "Members", "Revenue share", "Avg 30-day spend", "Offer influence", "12-mo value*", "Strategy"]] +
                 [[s["segment"], f"{s['customers']:,}", pct(s["revenue_share"]), usd(s["avg_spend"]),
                   pct(s["influence_rate"]), usd(s["clv_estimate"]), first_sentence(s["strategy"])]
                  for s in sorted(seg["segments"], key=lambda s: SEG_ORDER.index(s["segment"]))],
                 [1.15 * inch, 0.7 * inch, 0.65 * inch, 0.75 * inch, 0.65 * inch, 0.65 * inch, 2.45 * inch],
                 align_right_from=1, left_cols=(6,)),
           P("* 12-month contribution estimate: Σ monthly spend × 30% assumed margin × retention<super>t</super> ÷ "
             "1.01<super>t</super>. Retention is measured within a 30-day simulated window, so values lean optimistic; "
             "use them to rank segments, not as forecasts.", "small"),
           P("2. Inactivity risk", "h1"),
           P(f"Because 30 days cannot show churn, the model predicts whether an active customer makes no purchase in the "
             f"next 7 days. It trains on one time window and is tested on a later window with customers it never saw "
             f"(all {sum(c['passed'] for c in model['leakage_checks'])} leakage checks pass). Logistic regression, random "
             f"forest and gradient boosting were compared by cross-validated PR-AUC; gradient boosting was selected."),
           table([["Model", "CV PR-AUC", "Test PR-AUC", "ROC-AUC", "Precision", "Recall", "F1"]] +
                 [[m["label"], f"{m['cv_pr_auc']:.3f}", f"{m['test']['pr_auc']:.3f}", f"{m['test']['roc_auc']:.3f}",
                   pct(m["test"]["precision"]), pct(m["test"]["recall"]), f"{m['test']['f1']:.3f}"]
                  for m in model["models"].values()] +
                 [[model["baseline"]["label"], "–", f"{model['baseline']['pr_auc']:.3f}", f"{model['baseline']['roc_auc']:.3f}",
                   pct(model["baseline"]["precision"]), pct(model["baseline"]["recall"]), f"{model['baseline']['f1']:.3f}"]],
                 [2.2 * inch, 0.8 * inch, 0.8 * inch, 0.8 * inch, 0.8 * inch, 0.8 * inch, 0.8 * inch]),
           Spacer(1, 4),
           P(f"Scored at the end of the window: <b>{tiers.get('High', 0):,}</b> high-risk, {tiers.get('Medium', 0):,} "
             f"medium and {tiers.get('Low', 0):,} low-risk active customers, plus {tiers.get('Lapsed', 0):,} already lapsed. "
             f"Strongest drivers (mean |SHAP|): "
             f"{', '.join(s['description'].lower() for s in model['shap_summary'][:3])}."),
           ]

    # ---- page 3: promotions
    offers = sorted(promo["by_offer"], key=lambda o: o["offer_code"])
    st += [PageBreak(), P("3. Promotional effectiveness", "h1"),
           P(f"{t['received']:,} offers were sent across 10 templates. An offer counts as converted only if the customer "
             f"viewed it before completing it. <b>Break-even incrementality</b> is the share of converted customers' "
             f"offer-window spend that must be caused by the offer for the reward to pay back at an assumed 30% margin."),
           table([["Offer", "Sent", "Viewed", "Converted", "Unviewed compl.", "Reward / conv.", "Break-even"]] +
                 [[f"{o['offer_code']} {o['offer_label']}", f"{o['received']:,}", pct(o["view_rate"]), pct(o["conversion_rate"], 1),
                   "–" if o["offer_type"] == "informational" else pct(o["unviewed_completion_share"]),
                   "–" if o["offer_type"] == "informational" else usd(o["cost_per_conversion"], 2),
                   "–" if o["offer_type"] == "informational" else pct(o["break_even_incrementality"])] for o in offers],
                 [2.1 * inch, 0.7 * inch, 0.7 * inch, 0.8 * inch, 0.95 * inch, 0.9 * inch, 0.85 * inch]),
           Spacer(1, 6)]
    best = sorted([o for o in offers if o["offer_type"] != "informational"], key=lambda o: o["break_even_incrementality"])
    left = [P("What the offer data says", "h2")] + bullets([
        f"Most efficient: <b>{best[0]['offer_code']}</b> and <b>{best[1]['offer_code']}</b> (break-even "
        f"{pct(best[0]['break_even_incrementality'])} and {pct(best[1]['break_even_incrementality'])}): small rewards "
        f"(${best[0]['reward']} and ${best[1]['reward']}) relative to what converted customers spend in the window.",
        f"Least efficient: <b>{best[-1]['offer_code']}</b> and <b>{best[-2]['offer_code']}</b>: rewards would pay back "
        f"only if most redeemers' spend were caused by the offer.",
        f"Customers who viewed an offer purchased in the window {pct(t['purchase_rate_viewed'])} of the time versus "
        f"{pct(t['purchase_rate_not_viewed'])} for non-viewers. Viewers are more engaged to begin with, so this gap "
        f"overstates the true effect.",
        "There is no randomized holdout, so no offer's causal lift or ROI can be measured from this data.",
    ])
    st += [Table([[left, fig_image(chart_offers(offers), 3.2)]], colWidths=[3.7 * inch, 3.3 * inch],
                 style=[("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)])]

    # ---- page 4: budget + forecast
    alloc = opt["allocation"]
    st += [PageBreak(), P("4. Marketing budget scenario", "h1"),
           P(f"A response model with diminishing returns splits a {usd(a.total_budget)} budget ({usd(a.fixed_campaign_costs)} "
             f"fixed costs) across acquisition, retention and promotions over a {a.horizon_months}-month horizon. AOV, "
             f"purchase frequency and promotion economics are observed; prospect conversion, contact costs and "
             f"incrementality are <b>assumptions</b> (see the dashboard's Budget page to change them)."),
           table([["Allocation", "Acquisition", "Retention", "Promotions", "Incr. revenue", "Net profit", "ROI"],
                  ["50 / 30 / 20 split", usd(current["allocation"]["acquisition"]), usd(current["allocation"]["retention"]),
                   usd(current["allocation"]["promotions"]), usd(current["incremental_revenue"]), usd(current["net_profit"]),
                   pct(current["roi"])],
                  ["Optimizer (max profit)", usd(alloc["acquisition"]), usd(alloc["retention"]), usd(alloc["promotions"]),
                   usd(opt["result"]["incremental_revenue"]), usd(opt["result"]["net_profit"]), pct(opt["result"]["roi"])]],
                 [1.5 * inch, 0.9 * inch, 0.9 * inch, 0.9 * inch, 1.0 * inch, 0.9 * inch, 0.9 * inch]),
           Spacer(1, 4),
           P(f"Promotions pay back only if at least {pct(current['promo_break_even_incrementality'])} of redeemers' "
             f"offer-window spend is incremental; the default assumes {pct(a.promo_incrementality)}, which is why the "
             f"optimizer cuts them. Largest profit swings for a ±20% change: " +
             "; ".join(f"{r['parameter'].replace('_', ' ')} ({usd(r['swing'])})" for r in top_sens) + ".", "body"),
           P("5. Revenue forecast (separate case study: UK online retailer)", "h1"),
           P(f"{fc['dataset']}. {fc['disclaimer']} Seven methods were compared on the last 13 weeks; simple seasonal "
             f"baselines won because only they anticipate the Q4 peak. Intervals are {fc['interval_method']}."),
           fig_image(chart_forecast(fc), 6.8),
           table([["Scenario (next 12 weeks)", "Revenue", "vs same weeks last year"]] +
                 [[sc[k]["label"], gbp(sc[k]["total"]), f"{(sc[k]['total'] / sc['same_period_last_year'] - 1) * 100:+.1f}%"]
                  for k in ("conservative", "expected", "optimistic")],
                 [3.0 * inch, 2.0 * inch, 2.0 * inch])]

    # ---- page 5: roadmap + limitations
    by_id = {r["id"]: r for r in recs["recommendations"]}
    st += [PageBreak(), P("6. 30 / 60 / 90-day roadmap", "h1")]
    for phase in ("30", "60", "90"):
        p = recs["roadmap"][phase]
        st += [P(p["title"], "h2")]
        st += [table([["Action", "KPIs", "Impact basis"]] +
                     [[f"<b>{by_id[i]['title']}.</b> {by_id[i]['action']}", ", ".join(by_id[i]["kpis"]),
                       by_id[i]["impact_type"].replace("_", " ")] for i in p["items"]],
                     [4.2 * inch, 1.8 * inch, 1.0 * inch], align_right_from=3)]
    st += [KeepTogether([P("7. Limitations", "h1")] + bullets([
        "Simulated data over 30 days: patterns reflect the simulation's design, not real customers.",
        "No control group: offer effects, ROMI and CAC cannot be measured. Every promotion comparison is observational.",
        "Churn is not observable in 30 days; the model predicts 7-day inactivity and its accuracy is modest.",
        "Budget results depend on assumptions not present in any dataset (prospect conversion, save rate, incrementality).",
        "CLV uses short-window retention and assumed margin and discount rate, so it leans optimistic.",
        "The forecast covers a different business and is validated on a single 13-week holdout.",
    ]) + [P("Method details, data dictionary, cleaning log and formulas are in the dashboard's Methodology page and "
            "the repository's docs/ folder.", "small")])]

    doc.build(st, onFirstPage=footer, onLaterPages=footer)
    PUBLIC.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(OUT, PUBLIC)
    return OUT


if __name__ == "__main__":
    path = build()
    print(f"Wrote {path.relative_to(ROOT)} and copied it to frontend/public/")
