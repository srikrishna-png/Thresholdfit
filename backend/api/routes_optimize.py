"""Optimization, live what-if simulation, sensitivity curve, and multi-scenario endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Response
from pymongo.errors import PyMongoError

from backend.algo.manifest import build_day_plan, compute_sensitivity, solve_manifest
from backend.db.config import settings
from backend.db.connection import get_db
from backend.db.repositories import load_batch_weights_and_bounds, save_run

from .schemas import MultiScenarioRequest, OptimizeRequest, SensitivityRequest, WhatIfRequest

router = APIRouter(prefix="/api", tags=["Optimize"])


def _resolve_weights(
    batch_id: str | None,
    inline_weights: list[int] | None,
    *,
    include_meta: bool = True,
) -> tuple[dict | None, list[int], list[dict] | None, dict, float]:
    if batch_id:
        try:
            db = get_db()
            batch, weights, meta, agg_stats, db_ms = load_batch_weights_and_bounds(
                db, batch_id, include_meta=include_meta
            )
        except PyMongoError as exc:
            raise HTTPException(status_code=503, detail=f"MongoDB unavailable: {exc}") from exc
        if batch is None:
            raise HTTPException(status_code=404, detail=f"Batch '{batch_id}' not found.")
        return batch, weights, meta, agg_stats, db_ms

    if inline_weights is None:
        raise HTTPException(status_code=400, detail="Provide either 'batch_id' or 'weights'.")
    if len(inline_weights) > settings.max_live_batch_size:
        raise HTTPException(
            status_code=413,
            detail=f"Inline weights exceed MAX_LIVE_BATCH_SIZE ({settings.max_live_batch_size:,}).",
        )
    return None, inline_weights, None, {}, 0.0


@router.post("/optimize")
def optimize(req: OptimizeRequest, response: Response) -> dict:
    batch, weights, meta, agg_stats, db_ms = _resolve_weights(req.batch_id, req.weights, include_meta=True)
    linear_cap = min(req.max_linear_probes or settings.max_linear_probes, 50_000)

    out = solve_manifest(
        weights,
        req.days,
        lo_override=req.lo,
        hi_override=req.hi,
        algorithm=req.algorithm,
        compare_linear=req.compare_linear,
        max_linear_probes=linear_cap,
        measure_memory=req.measure_memory,
        parcels_meta=meta,
    )
    if out["status"] == "INVALID_INPUT":
        raise HTTPException(status_code=400, detail=out["reason"])

    res = out["result"]
    comp = out.get("comparison")
    total_ms = round(db_ms + res["total_solve_ms"], 4)

    # Inline sensitivity eliminates the redundant second Atlas download from OptimizerTab!
    sens_points = None
    if req.include_sensitivity and out["status"] == "OPTIMAL" and 0 < len(weights) <= 5000:
        sens_points = compute_sensitivity(weights, max_d=14)

    # Include compact parcel weights for small batches so Cargo Planner What-If slider runs locally at 60 FPS!
    if len(weights) <= 1000:
        out["slider_weights"] = weights

    out["sensitivity_points"] = sens_points
    out["db_load_ms"] = db_ms
    out["compute_ms"] = res["total_solve_ms"]
    out["total_end_to_end_ms"] = total_ms
    out["batch"] = batch
    out["db_agg_bounds"] = agg_stats
    out["run_id"] = None
    out["persisted"] = False

    # Lean day_plan in MongoDB when batch is large (> 500 parcels) to keep Atlas docs small & fast.
    persisted_day_plan = out.get("day_plan")
    if persisted_day_plan and len(weights) > 500:
        persisted_day_plan = {k: v for k, v in persisted_day_plan.items() if k != "days"}

    if req.persist:
        try:
            db = get_db()
            saved = save_run(
                db,
                {
                    "engine": "manifest",
                    "batch_id": batch["batch_id"] if batch else None,
                    "batch_name": req.label or (batch["name"] if batch else f"Inline ({len(weights)} parcels)"),
                    "batch_version": batch["version"] if batch else 1,
                    "parcel_count": len(weights),
                    "days_limit": req.days,
                    "algorithm": res["algo"],
                    "status": out["status"],
                    "lo": out["bounds"]["used_lo"],
                    "hi": out["bounds"]["used_hi"],
                    "optimal_capacity": out["optimal"],
                    "feasible_calls": res["feasible_calls"],
                    "linear_calls": comp["linear_calls"] if comp else None,
                    "check_reduction_pct": comp["check_reduction_pct"] if comp else None,
                    "check_speedup_x": comp["check_speedup_x"] if comp else None,
                    "db_load_ms": db_ms,
                    "compute_ms": res["total_solve_ms"],
                    "total_solve_ms": total_ms,
                    "p95_check_ms": res["p95_check_ms"],
                    "solves_per_sec": res["solves_per_sec"],
                    "peak_mem_kb": res.get("peak_mem_kb"),
                    "utilization_pct": out["day_plan"]["utilization_pct"] if out.get("day_plan") else 0.0,
                    "total_slack": out["day_plan"]["total_slack"] if out.get("day_plan") else 0,
                    "proof": out.get("proof"),
                    "comparison": comp,
                    "trace": res["trace"],
                    "linear_trace": out["linear_result"]["trace"][:200] if out.get("linear_result") else None,
                    "monotonicity": out.get("monotonicity"),
                    "day_plan": persisted_day_plan,
                    "bounds": out.get("bounds"),
                    "theoretical_max_probes": out.get("theoretical_max_probes"),
                    "reason": out.get("reason", ""),
                },
            )
            out["run_id"] = saved["run_id"]
            out["persisted"] = True
        except PyMongoError as exc:
            out["persist_warning"] = f"Solved successfully, but could not save to MongoDB: {exc}"

    response.headers["Server-Timing"] = f"db;dur={db_ms:.2f}, algo;dur={res['total_solve_ms']:.3f}"
    return out


@router.post("/what-if")
def what_if(req: WhatIfRequest) -> dict:
    _, weights, meta, _, _ = _resolve_weights(req.batch_id, req.weights, include_meta=True)
    if any((not isinstance(w, int) or isinstance(w, bool) or w < 0) for w in weights):
        raise HTTPException(status_code=400, detail="Weights must be non-negative integers.")
    return build_day_plan(weights, req.days, req.capacity, meta)


@router.post("/sensitivity")
def sensitivity(req: SensitivityRequest) -> dict:
    batch, weights, _, _, db_ms = _resolve_weights(req.batch_id, req.weights, include_meta=False)
    if len(weights) > 20_000:
        raise HTTPException(status_code=400, detail="Sensitivity curve limited to batches <= 20,000 parcels for snappy response.")
    points = compute_sensitivity(weights, max_d=req.max_d)
    return {
        "batch_id": batch["batch_id"] if batch else None,
        "parcel_count": len(weights),
        "db_load_ms": db_ms,
        "points": points,
    }


@router.post("/scenarios/batch")
def run_multi_scenario(req: MultiScenarioRequest) -> dict:
    batch, weights, meta, _, db_ms = _resolve_weights(req.batch_id, req.weights, include_meta=True)
    scenarios: list[dict] = []
    for d in req.days_list:
        if d <= 0:
            raise HTTPException(status_code=400, detail=f"Invalid days value: {d}. Must be >= 1.")
        out = solve_manifest(
            weights,
            d,
            compare_linear=req.compare_linear,
            max_linear_probes=settings.max_linear_probes,
            measure_memory=req.measure_memory,
            parcels_meta=meta,
            record_trace=False,
        )
        res = out["result"]
        comp = out.get("comparison")
        run_id = None
        if req.persist and res:
            try:
                saved = save_run(
                    get_db(),
                    {
                        "engine": "manifest",
                        "batch_id": batch["batch_id"] if batch else None,
                        "batch_name": f"{batch['name'] if batch else 'Inline'} (D={d})",
                        "batch_version": batch["version"] if batch else 1,
                        "parcel_count": len(weights),
                        "days_limit": d,
                        "algorithm": res["algo"],
                        "status": out["status"],
                        "lo": out["bounds"]["used_lo"],
                        "hi": out["bounds"]["used_hi"],
                        "optimal_capacity": out["optimal"],
                        "feasible_calls": res["feasible_calls"],
                        "linear_calls": comp["linear_calls"] if comp else None,
                        "check_reduction_pct": comp["check_reduction_pct"] if comp else None,
                        "check_speedup_x": comp["check_speedup_x"] if comp else None,
                        "db_load_ms": db_ms,
                        "compute_ms": res["total_solve_ms"],
                        "total_solve_ms": round(db_ms + res["total_solve_ms"], 4),
                        "p95_check_ms": res["p95_check_ms"],
                        "solves_per_sec": res["solves_per_sec"],
                        "peak_mem_kb": res.get("peak_mem_kb"),
                        "utilization_pct": out["day_plan"]["utilization_pct"] if out.get("day_plan") else 0.0,
                        "total_slack": out["day_plan"]["total_slack"] if out.get("day_plan") else 0,
                        "proof": out.get("proof"),
                        "comparison": comp,
                        "trace": [],
                        "bounds": out.get("bounds"),
                        "theoretical_max_probes": out.get("theoretical_max_probes"),
                        "reason": out.get("reason", ""),
                    },
                )
                run_id = saved["run_id"]
            except PyMongoError:
                pass
        scenarios.append(
            {
                "run_id": run_id,
                "days": d,
                "status": out["status"],
                "optimal_capacity": out["optimal"],
                "feasible_calls": res["feasible_calls"] if res else 0,
                "compute_ms": res["total_solve_ms"] if res else 0.0,
                "p95_check_ms": res["p95_check_ms"] if res else 0.0,
                "solves_per_sec": res["solves_per_sec"] if res else 0.0,
                "peak_mem_kb": res.get("peak_mem_kb") if res else None,
                "utilization_pct": out["day_plan"]["utilization_pct"] if out.get("day_plan") else 0.0,
                "total_slack": out["day_plan"]["total_slack"] if out.get("day_plan") else 0,
                "days_used": out["day_plan"]["days_used"] if out.get("day_plan") else 0,
            }
        )
    return {
        "batch_id": batch["batch_id"] if batch else None,
        "batch_name": batch["name"] if batch else f"Inline ({len(weights)} parcels)",
        "parcel_count": len(weights),
        "db_load_ms": db_ms,
        "scenarios": scenarios,
    }
