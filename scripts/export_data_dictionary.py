"""Write docs/DATA_DICTIONARY.md from the pipeline's data-quality artifact.

    PYTHONPATH=. python scripts/export_data_dictionary.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "data" / "processed" / "artifacts"


def main() -> None:
    dq = json.loads((ART / "data_quality.json").read_text())
    log = json.loads((ART / "cleaning_log.json").read_text())
    meta = json.loads((ART / "meta.json").read_text())
    out = ["# Data dictionary", "",
           "Generated from the pipeline output by `scripts/export_data_dictionary.py`. "
           f"Pipeline build: {meta['built_at'][:10]}.", "",
           "All tables live in `data/processed/cip.sqlite`. Starbucks tables come from the **simulated** Udacity "
           "rewards dataset; `retail_weekly` comes from UCI Online Retail II (separate business, GBP). "
           "Days are stored 0-29 internally and shown as days 1-30 in the app.", "",
           "## Raw inputs", "",
           "| File | Rows | Source |", "|---|---:|---|",
           f"| portfolio.json | {meta['raw_counts']['portfolio']:,} | Offer templates |",
           f"| profile.json | {meta['raw_counts']['profile']:,} | Member demographics |",
           f"| transcript.json | {meta['raw_counts']['transcript']:,} | Offer events and transactions |",
           "| online_retail_II.xlsx | 1,067,371 | UK online retailer invoices, Dec 2009 - Dec 2011 |", "",
           "## Cleaning log", "",
           "| Source | Issue | Action | Rows |", "|---|---|---|---:|"]
    out += [f"| {c['table']} | {c['issue']} | {c['action']}{' ' + c['detail'] if c['detail'] else ''} | "
            f"{c['rows_affected']:,} |" for c in log]
    for t in dq:
        out += ["", f"## `{t['table']}` ({t['rows']:,} rows)", "", t["description"], "",
                "| Column | Type | Nulls | Description |", "|---|---|---:|---|"]
        out += [f"| `{c['name']}` | {c['dtype']} | {c['nulls']:,} | {c['description']} |" for c in t["columns"]]
    path = ROOT / "docs" / "DATA_DICTIONARY.md"
    path.write_text("\n".join(out) + "\n")
    print(f"Wrote {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
