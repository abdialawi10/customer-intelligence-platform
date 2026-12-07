"""API integration tests (require the pipeline database)."""
import pytest
from fastapi.testclient import TestClient

from backend.app.db import DB_PATH
from backend.app.main import app

pytestmark = pytest.mark.skipif(not DB_PATH.exists(), reason="run the pipeline first")
client = TestClient(app)


@pytest.mark.parametrize("path", ["/api/health", "/api/meta", "/api/overview", "/api/segments", "/api/customers",
                                  "/api/model", "/api/forecast", "/api/promotions", "/api/recommendations",
                                  "/api/methodology", "/api/budget/defaults"])
def test_get_endpoints(path):
    assert client.get(path).status_code == 200


def test_overview_totals_match_raw_data():
    k = client.get("/api/overview").json()["kpis"]
    assert k["transactions"] == 138_953
    assert k["members"] == 17_000
    assert k["revenue"] == pytest.approx(1_775_451.97, abs=0.01)
    assert k["cac"] is None and k["romi"] is None


def test_overview_filter_reduces_population():
    full = client.get("/api/overview").json()["kpis"]
    f = client.get("/api/overview", params={"gender": "Female", "day_start": 0, "day_end": 9}).json()["kpis"]
    assert f["members"] < full["members"] and f["revenue"] < full["revenue"]


def test_overview_rejects_bad_range():
    assert client.get("/api/overview", params={"day_start": 10, "day_end": 2}).status_code == 422


def test_segments_sum_to_members():
    segs = client.get("/api/segments").json()["segments"]
    assert sum(s["customers"] for s in segs) == 17_000
    assert sum(s["revenue_share"] for s in segs) == pytest.approx(1.0)


def test_customer_search_and_detail():
    rows = client.get("/api/customers", params={"page_size": 5, "sort": "risk"}).json()["rows"]
    cid = rows[0]["customer_id"]
    found = client.get("/api/customers", params={"search": cid[:8]}).json()
    assert any(r["customer_id"] == cid for r in found["rows"])
    detail = client.get(f"/api/customers/{cid}").json()
    assert detail["customer"]["customer_id"] == cid
    assert client.get("/api/customers/not-a-real-id").status_code == 404


def test_sql_injection_is_inert():
    r = client.get("/api/customers", params={"search": "' OR 1=1 --"})
    assert r.status_code == 200 and r.json()["total"] == 0


def test_budget_endpoints_and_validation():
    sim = client.post("/api/budget/simulate", json={"allocation": {"acquisition": 10000, "retention": 5000}})
    assert sim.status_code == 200
    assert client.post("/api/budget/simulate", json={"allocation": {"acquisition": 1e7}}).status_code == 422
    assert client.post("/api/budget/simulate", json={"assumptions": {"contribution_margin": 1.5},
                                                     "allocation": {}}).status_code == 422
    for obj in ("revenue", "profit", "retention"):
        assert client.post("/api/budget/optimize", json={"objective": obj}).status_code == 200
    assert client.post("/api/budget/optimize", json={"constraints": {"min_share": {"acquisition": 0.9,
                                                     "retention": 0.9}}}).status_code == 422


@pytest.mark.parametrize("name", ["customers", "segments", "offers", "at_risk", "forecast", "recommendations"])
def test_csv_exports(name):
    r = client.get(f"/api/export/{name}.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert len(r.text.splitlines()) > 1


def test_model_has_no_leakage_failures():
    m = client.get("/api/model").json()
    assert all(c["passed"] for c in m["leakage_checks"])
    assert m["design"]["test"]["label_days"][0] > m["design"]["train"]["label_days"][1]
