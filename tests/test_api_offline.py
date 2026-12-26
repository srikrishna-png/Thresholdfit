"""Offline in-memory fallback & upgrade regression tests (zero 503s when MongoDB is unavailable)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.api import routes_analytics, routes_batches, routes_optimize, routes_runs, routes_system
from backend.db import memory_store
from backend.main import app


@pytest.fixture()
def offline_client(monkeypatch):
    """Force MongoDB offline across every API router to test deterministic fallback."""
    offline_health = {
        "connected": False,
        "target": "Offline Test",
        "db_name": "thresholdfit",
        "error": "Simulated MongoDB outage",
    }
    monkeypatch.setattr(routes_system, "check_health", lambda: offline_health)
    for mod in (routes_analytics, routes_batches, routes_optimize, routes_runs):
        monkeypatch.setattr(mod, "try_get_db", lambda: None)

    with TestClient(app) as tc:
        yield tc


def test_health_reports_memory_mode(offline_client: TestClient):
    r = offline_client.get("/api/health")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "ok"
    assert data["storage_mode"] == "memory"
    assert data["mongodb"]["connected"] is False


def test_batches_crud_and_order_trap_seed(offline_client: TestClient):
    listed = offline_client.get("/api/batches")
    assert listed.status_code == 200
    assert listed.json()["storage_mode"] == "memory"
    ids = {b["batch_id"] for b in listed.json()["batches"]}
    assert "batch-spec-sample-1" in ids
    assert "batch-order-trap" in ids

    created = offline_client.post(
        "/api/batches",
        json={"name": "Offline Test Batch", "weights": [12, 18, 25], "default_days": 2},
    )
    assert created.status_code == 200
    bid = created.json()["batch"]["batch_id"]
    assert created.json()["batch"]["version"] == 1

    updated = offline_client.put(
        f"/api/batches/{bid}",
        json={"name": "Offline Edited", "weights": [10, 40, 10], "default_days": 2},
    )
    assert updated.status_code == 200
    assert updated.json()["batch"]["name"] == "Offline Edited"
    assert updated.json()["batch"]["total_weight"] == 60
    assert updated.json()["batch"]["version"] == 2

    deleted = offline_client.delete(f"/api/batches/{bid}")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True


def test_optimize_sorted_compare_timing_compare_and_analytics(offline_client: TestClient):
    opt = offline_client.post(
        "/api/optimize",
        json={
            "batch_id": "batch-order-trap",
            "days": 2,
            "algorithm": "binary",
            "compare_linear": True,
            "persist": True,
            "measure_memory": True,
        },
    )
    assert opt.status_code == 200
    assert "server-timing" in {k.lower() for k in opt.headers}
    body = opt.json()
    assert body["status"] == "OPTIMAL"
    assert body["optimal"] == 70
    assert body["storage_mode"] == "memory"
    sc = body["sorted_compare"]
    assert sc["ordered_capacity"] == 70
    assert sc["sorted_asc_capacity"] == 50
    assert sc["illegal_savings"] == 20
    assert sc["order_matters"] is True
    assert body["result"]["min_check_ms"] >= 0
    assert body["result"]["max_check_ms"] >= body["result"]["min_check_ms"]
    run1 = body["run_id"]
    assert run1

    run_detail = offline_client.get(f"/api/runs/{run1}")
    assert run_detail.status_code == 200
    assert "min_check_ms" in run_detail.json()
    assert "max_check_ms" in run_detail.json()

    # Inline multi-scenario endpoint works offline + sets Server-Timing header
    scn = offline_client.post(
        "/api/scenarios/batch",
        json={"weights": [10, 20, 30, 40, 50], "days_list": [2, 3, 5], "persist": True},
    )
    assert scn.status_code == 200
    assert "server-timing" in {k.lower() for k in scn.headers}
    rows = scn.json()["scenarios"]
    assert [r["optimal_capacity"] for r in rows] == [90, 60, 50]
    run2 = rows[1]["run_id"]

    # Side-by-side comparison works offline
    cmp_r = offline_client.post("/api/runs/compare", json={"run_ids": [run1, run2]})
    assert cmp_r.status_code == 200
    assert cmp_r.json()["baseline_run_id"] == run1

    # Analytics includes avg_peak_mem_kb in memory mode
    an = offline_client.get("/api/analytics?range=all")
    assert an.status_code == 200
    assert an.json()["storage_mode"] == "memory"
    assert an.json()["summary"]["total_runs"] >= 4
    assert an.json()["summary"]["avg_peak_mem_kb"] is not None

    # Clean up test runs so shared memory_store stays tidy
    for rid in [run1, *(r["run_id"] for r in rows)]:
        if rid:
            memory_store.delete_run(rid)


def test_offline_validation_and_csv_injection_safety(offline_client: TestClient):
    # Non-finite JSON (NaN/Infinity) must return clean 422
    r_nan = offline_client.post(
        "/api/optimize",
        content='{"weights":[10,NaN],"days":2}',
        headers={"Content-Type": "application/json"},
    )
    assert r_nan.status_code in (400, 422)

    # Boolean/float coercion must be blocked by StrictInt
    r_bool = offline_client.post("/api/optimize", json={"weights": [True, 20], "days": 2})
    assert r_bool.status_code == 422

    # CSV export helper & endpoint must neutralize leading formula characters
    assert routes_runs._csv_safe("=SUM(A1:A2)") == "'=SUM(A1:A2)"
    assert routes_runs._csv_safe("+1+2") == "'+1+2"
    assert routes_runs._csv_safe("-1+2") == "'-1+2"
    assert routes_runs._csv_safe("@cmd") == "'@cmd"

    opt = offline_client.post(
        "/api/optimize",
        json={"weights": [10, 20, 30], "days": 2, "persist": True},
    )
    assert opt.status_code == 200
    rid = opt.json()["run_id"]
    with memory_store._lock:
        for r in memory_store._runs:
            if r.get("run_id") == rid:
                r["reason"] = "=SUM(A1:A2)"
    exp = offline_client.get(f"/api/runs/{rid}/export?format=csv")
    assert exp.status_code == 200
    assert "'=SUM(A1:A2)" in exp.text
    memory_store.delete_run(rid)
