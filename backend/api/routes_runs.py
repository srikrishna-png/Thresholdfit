"""Run audit history, GrowthBook-style comparison, and JSON/CSV report exports."""

from __future__ import annotations

import csv
import io
import json
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pymongo.errors import PyMongoError

from backend.db import memory_store
from backend.db.connection import try_get_db
from backend.db.repositories import delete_run, get_run, get_runs_by_ids, list_runs

from .schemas import CompareRunsRequest

router = APIRouter(prefix="/api/runs", tags=["Runs"])


def _csv_safe(val):
    if val is None:
        return ""
    s = str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


@router.get("")
def api_list_runs(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    status: str | None = None,
    algorithm: str | None = None,
    batch_id: str | None = None,
) -> dict:
    db = try_get_db()
    if db is not None:
        try:
            items, total = list_runs(
                db,
                limit=limit,
                offset=offset,
                status=status,
                algorithm=algorithm,
                batch_id=batch_id,
            )
            return {"runs": items, "total": total, "limit": limit, "offset": offset, "storage_mode": "mongo"}
        except PyMongoError:
            pass
    items, total = memory_store.list_runs(
        limit=limit,
        offset=offset,
        status=status,
        algorithm=algorithm,
        batch_id=batch_id,
    )
    return {"runs": items, "total": total, "limit": limit, "offset": offset, "storage_mode": "memory"}


@router.post("/compare")
def api_compare_runs(req: CompareRunsRequest) -> dict:
    db = try_get_db()
    runs = None
    if db is not None:
        try:
            runs = get_runs_by_ids(db, req.run_ids)
        except PyMongoError:
            runs = None
    if runs is None:
        runs = memory_store.get_runs_by_ids(req.run_ids)
    if len(runs) < 2:
        raise HTTPException(status_code=404, detail="Need at least 2 valid saved run_ids to compare.")

    baseline = runs[0]
    comparisons = []
    for run in runs:
        b_checks = baseline.get("feasible_calls") or 0
        r_checks = run.get("feasible_calls") or 0
        b_ms = baseline.get("total_solve_ms") or 0.0
        r_ms = run.get("total_solve_ms") or 0.0
        b_cap = baseline.get("optimal_capacity")
        r_cap = run.get("optimal_capacity")

        check_delta_pct = round(((r_checks - b_checks) / b_checks) * 100.0, 2) if b_checks > 0 else 0.0
        time_delta_pct = round(((r_ms - b_ms) / b_ms) * 100.0, 2) if b_ms > 0 else 0.0
        cap_delta_pct = (
            round(((r_cap - b_cap) / b_cap) * 100.0, 2)
            if (isinstance(b_cap, (int, float)) and isinstance(r_cap, (int, float)) and b_cap > 0)
            else None
        )
        comparisons.append(
            {
                "run_id": run["run_id"],
                "batch_name": run.get("batch_name"),
                "parcel_count": run.get("parcel_count"),
                "days_limit": run.get("days_limit"),
                "algorithm": run.get("algorithm"),
                "status": run.get("status"),
                "optimal_capacity": r_cap,
                "feasible_calls": r_checks,
                "total_solve_ms": r_ms,
                "compute_ms": run.get("compute_ms"),
                "db_load_ms": run.get("db_load_ms"),
                "p95_check_ms": run.get("p95_check_ms"),
                "solves_per_sec": run.get("solves_per_sec"),
                "peak_mem_kb": run.get("peak_mem_kb"),
                "utilization_pct": run.get("utilization_pct"),
                "total_slack": run.get("total_slack"),
                "check_delta_pct": check_delta_pct,
                "time_delta_pct": time_delta_pct,
                "cap_delta_pct": cap_delta_pct,
            }
        )

    best_checks = min(comparisons, key=lambda c: c["feasible_calls"] if c["feasible_calls"] > 0 else 10**18)
    worst_checks = max(comparisons, key=lambda c: c["feasible_calls"])
    speedup_x = (
        round(worst_checks["feasible_calls"] / best_checks["feasible_calls"], 2)
        if best_checks["feasible_calls"] > 0
        else 1.0
    )
    return {
        "baseline_run_id": baseline["run_id"],
        "winner_run_id": best_checks["run_id"],
        "check_speedup_x": speedup_x,
        "comparisons": comparisons,
    }


@router.get("/{run_id}")
def api_get_run(run_id: str) -> dict:
    db = try_get_db()
    doc = None
    if db is not None:
        try:
            doc = get_run(db, run_id)
        except PyMongoError:
            doc = None
    if doc is None:
        doc = memory_store.get_run(run_id)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Run '{run_id}' not found.")
    return doc


@router.get("/{run_id}/export")
def api_export_run(run_id: str, format: Literal["json", "csv"] = Query(default="json")) -> Response:
    db = try_get_db()
    doc = None
    if db is not None:
        try:
            doc = get_run(db, run_id)
        except PyMongoError:
            doc = None
    if doc is None:
        doc = memory_store.get_run(run_id)
    if doc is None:
        raise HTTPException(status_code=404, detail=f"Run '{run_id}' not found.")

    if format == "json":
        body = json.dumps(doc, indent=2)
        return Response(
            content=body,
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="thresholdfit_{run_id}.json"'},
        )

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["section", "step_or_day", "lo_or_load", "hi_or_capacity", "mid_or_slack", "feasible_or_util_pct", "check_ms_or_parcels", "peak_mem_kb", "detail"])
    writer.writerow(["summary", _csv_safe(doc.get("run_id")), doc.get("lo"), doc.get("hi"), doc.get("optimal_capacity"), _csv_safe(doc.get("status")), doc.get("total_solve_ms"), doc.get("peak_mem_kb"), _csv_safe(doc.get("reason", ""))])
    for step in doc.get("trace") or []:
        writer.writerow(["trace", step.get("step"), step.get("lo"), step.get("hi"), step.get("mid"), step.get("feasible"), step.get("check_ms"), "", _csv_safe(step.get("detail", ""))])
    for day in (doc.get("day_plan") or {}).get("days") or []:
        writer.writerow(["day_plan", day.get("day"), day.get("load"), day.get("capacity"), day.get("slack"), day.get("utilization_pct"), day.get("parcel_count"), "", ""])

    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="thresholdfit_{run_id}.csv"'},
    )


@router.delete("/{run_id}")
def api_delete_run(run_id: str) -> dict:
    db = try_get_db()
    deleted = False
    if db is not None:
        try:
            deleted = delete_run(db, run_id)
        except PyMongoError:
            deleted = False
    if not deleted:
        deleted = memory_store.delete_run(run_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Run '{run_id}' not found.")
    return {"deleted": True, "run_id": run_id}
