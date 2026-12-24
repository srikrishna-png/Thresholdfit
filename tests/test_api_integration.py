"""FastAPI + MongoDB integration tests using an isolated temporary test database."""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pymongo.errors import WriteError

from backend.db import config, connection
from backend.db.schema import ensure_schema
from backend.main import app

TEST_DB_NAME = "thresholdfit_test_suite"
FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"


@pytest.fixture(scope="module")
def client():
    orig_db = config.settings.mongodb_db
    os.environ["MONGODB_DB"] = TEST_DB_NAME
    # Mutate frozen dataclass safely via object.__setattr__ for isolated test run.
    object.__setattr__(config.settings, "mongodb_db", TEST_DB_NAME)
    connection.reset_client_for_tests()

    health = connection.check_health(TEST_DB_NAME)
    if not health["connected"]:
        object.__setattr__(config.settings, "mongodb_db", orig_db)
        pytest.skip(f"MongoDB not reachable for integration tests: {health['error']}")

    db = connection.get_db(TEST_DB_NAME)
    connection.get_client().drop_database(TEST_DB_NAME)
    ensure_schema(db, force=True)

    with TestClient(app) as tc:
        yield tc

    connection.get_client().drop_database(TEST_DB_NAME)
    object.__setattr__(config.settings, "mongodb_db", orig_db)
    connection.reset_client_for_tests()


def test_health_and_seed_lifecycle(client: TestClient):
    r = client.get("/api/health")
    assert r.status_code == 200
    data = r.json()
    assert data["mongodb"]["connected"] is True

    sr = client.post("/api/batches/seed", json={})
    assert sr.status_code == 200

    bl = client.get("/api/batches")
    assert bl.status_code == 200
    assert len(bl.json()["batches"]) >= 5


def test_json_schema_rejects_negative_weight(client: TestClient):
    db = connection.get_db(TEST_DB_NAME)
    with pytest.raises(WriteError):
        db["parcels"].insert_one(
            {
                "batch_id": "bad-batch",
                "seq": 0,
                "parcel_id": "NEG-1",
                "weight": -10,
                "zone": "North",
                "priority": "Standard",
            }
        )


def test_optimize_compare_analytics_export_and_delete(client: TestClient):
    opt = client.post(
        "/api/optimize",
        json={
            "batch_id": "batch-spec-sample-1",
            "days": 3,
            "lo": 50,
            "hi": 150,
            "compare_linear": True,
            "persist": True,
        },
    )
    assert opt.status_code == 200
    payload = opt.json()
    assert payload["status"] == "OPTIMAL"
    assert payload["optimal"] == 60
    assert payload["linear_result"]["feasible_calls"] == 11
    assert payload["proof"]["proven"] is True
    assert payload["run_id"] is not None
    run1_id = payload["run_id"]

    opt2 = client.post(
        "/api/optimize",
        json={
            "batch_id": "batch-spec-sample-1",
            "days": 3,
            "lo": 50,
            "hi": 150,
            "algorithm": "linear",
            "compare_linear": False,
            "persist": True,
        },
    )
    assert opt2.status_code == 200
    run2_id = opt2.json()["run_id"]

    # Compare both runs (GrowthBook-style endpoint)
    cmp_r = client.post("/api/runs/compare", json={"run_ids": [run2_id, run1_id]})
    assert cmp_r.status_code == 200
    cmp_data = cmp_r.json()
    assert cmp_data["winner_run_id"] == run1_id
    assert cmp_data["check_speedup_x"] > 1.0

    # What-if & Sensitivity
    wi = client.post("/api/what-if", json={"batch_id": "batch-spec-sample-1", "days": 3, "capacity": 59})
    assert wi.status_code == 200 and wi.json()["feasible"] is False

    sens = client.post("/api/sensitivity", json={"batch_id": "batch-spec-sample-1", "max_d": 5})
    assert sens.status_code == 200 and len(sens.json()["points"]) == 5

    # Analytics
    an = client.get("/api/analytics?range=all")
    assert an.status_code == 200 and an.json()["summary"]["total_runs"] >= 2

    # Export JSON & CSV
    ex_j = client.get(f"/api/runs/{run1_id}/export?format=json")
    assert ex_j.status_code == 200 and "optimal_capacity" in ex_j.text
    ex_c = client.get(f"/api/runs/{run1_id}/export?format=csv")
    assert ex_c.status_code == 200 and "trace" in ex_c.text

    # Delete run
    dl = client.delete(f"/api/runs/{run2_id}")
    assert dl.status_code == 200 and dl.json()["deleted"] is True


def test_csv_upload_validation_and_anomalies(client: TestClient):
    with open(FIXTURES_DIR / "sample_valid.csv", "rb") as f:
        r_ok = client.post("/api/batches/upload", files={"file": ("sample_valid.csv", f, "text/csv")}, data={"default_days": "3"})
    assert r_ok.status_code == 200
    bid = r_ok.json()["batch"]["batch_id"]
    assert r_ok.json()["batch"]["parcel_count"] == 5

    with open(FIXTURES_DIR / "sample_invalid.csv", "rb") as f:
        r_bad = client.post("/api/batches/upload", files={"file": ("sample_invalid.csv", f, "text/csv")})
    assert r_bad.status_code == 400

    with open(FIXTURES_DIR / "sample_anomalies.csv", "rb") as f:
        r_anom = client.post("/api/batches/upload", files={"file": ("sample_anomalies.csv", f, "text/csv")})
    assert r_anom.status_code == 400  # duplicate ID blocked by default

    assert client.delete(f"/api/batches/{bid}").status_code == 200


def test_generate_edge_cases_and_fuzz_endpoints(client: TestClient):
    gen = client.post(
        "/api/batches/generate",
        json={"count": 80, "distribution": "skewed_outliers", "min_w": 5, "max_w": 30, "save": True},
    )
    assert gen.status_code == 200
    assert gen.json()["anomalies"]["outlier_count"] >= 1
    bid = gen.json()["batch"]["batch_id"]

    anom = client.get(f"/api/batches/{bid}/anomalies")
    assert anom.status_code == 200 and anom.json()["anomalies"]["outlier_count"] >= 1

    ec = client.post("/api/edge-cases/run", json={})
    assert ec.status_code == 200 and ec.json()["all_passed"] is True

    fz = client.post("/api/edge-cases/fuzz", json={"num_cases": 50, "seed": 123})
    assert fz.status_code == 200 and fz.json()["all_passed"] is True

    client.delete(f"/api/batches/{bid}")
