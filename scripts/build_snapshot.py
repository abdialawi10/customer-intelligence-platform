"""Write precomputed API responses for the frontend's demo (snapshot) mode.

If the live API is unreachable, the frontend loads these files from
``frontend/public/snapshot/<key>.json`` for unfiltered views. Run after the
pipeline:

    PYTHONPATH=. python scripts/build_snapshot.py
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.main import app

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "public" / "snapshot"

PATHS = ["/api/overview", "/api/meta", "/api/segments", "/api/customers", "/api/model", "/api/forecast",
         "/api/promotions", "/api/recommendations", "/api/methodology", "/api/budget/defaults"]


def key(path: str) -> str:
    """Must match snapshotKey() in frontend/src/lib/api.ts."""
    return re.sub(r"[^a-z0-9]+", "_", re.sub(r"^/api/", "", path), flags=re.I)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for f in OUT.glob("*.json"):
        f.unlink()
    client = TestClient(app)
    responses = {}
    for p in PATHS:
        r = client.get(p)
        r.raise_for_status()
        responses[p] = r.json()

    # Customer profiles reachable from default views (explorer first page, top at-risk table).
    ids = {row["customer_id"] for row in responses["/api/customers"]["rows"]}
    ids |= {row["customer_id"] for row in responses["/api/model"].get("top_at_risk", [])}
    for cid in sorted(ids):
        p = f"/api/customers/{cid}"
        r = client.get(p)
        r.raise_for_status()
        responses[p] = r.json()

    total = 0
    for p, body in responses.items():
        path = OUT / f"{key(p)}.json"
        path.write_text(json.dumps(body, separators=(",", ":")))
        total += path.stat().st_size
    print(f"Wrote {len(responses)} snapshot files ({total / 1e6:.1f} MB) to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
