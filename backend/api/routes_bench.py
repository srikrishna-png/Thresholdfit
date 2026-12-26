"""Benchmark results serving, chart PNG serving, and safe capped live mini-benchmark."""

from __future__ import annotations

import json
import statistics
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pymongo.errors import PyMongoError

from backend.algo.generator import generate_target_percentile_dataset
from backend.algo.manifest import manifest_feasible_fast
from backend.algo.solver import binary_search_min, exponential_search_min, linear_scan_min
from backend.db.config import PROJECT_ROOT
from backend.db.connection import get_db
from backend.db.repositories import get_latest_benchmark

from .schemas import LiveBenchmarkRequest

router = APIRouter(prefix="/api/benchmarks", tags=["Benchmarks"])

BENCH_DIR = PROJECT_ROOT / "benchmarks"
RESULTS_PATH = BENCH_DIR / "results.json"
CHARTS_DIR = BENCH_DIR / "charts"
ALLOWED_CHARTS = {
    "calls_vs_range.png",
    "time_vs_range.png",
    "position_invariance.png",
}


@router.get("/latest")
def api_latest_benchmark() -> dict:
    available_charts = [name for name in sorted(ALLOWED_CHARTS) if (CHARTS_DIR / name).is_file()]
    if RESULTS_PATH.is_file():
        data = json.loads(RESULTS_PATH.read_text(encoding="utf-8"))
        data["source"] = "results.json"
        data["available_charts"] = available_charts
        return data
    try:
        doc = get_latest_benchmark(get_db())
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail=f"No benchmark JSON found and MongoDB unavailable: {exc}") from exc
    if doc is None:
        raise HTTPException(status_code=404, detail="No benchmark results found yet. Run benchmarks/run_benchmarks.py.")
    doc["source"] = "mongodb"
    doc["available_charts"] = available_charts
    return doc


@router.get("/charts/{chart_name}")
def api_get_chart(chart_name: str) -> FileResponse:
    if chart_name not in ALLOWED_CHARTS:
        raise HTTPException(status_code=404, detail="Chart not found.")
    path = CHARTS_DIR / chart_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail=f"Chart '{chart_name}' has not been generated yet.")
    return FileResponse(path, media_type="image/png")


@router.post("/run")
def api_run_live_benchmark(req: LiveBenchmarkRequest) -> dict:
    """Safe, bounded live benchmark comparing Binary Search vs Linear Scan at 1% / 50% / 99%."""
    cases = []
    for pct in (0.01, 0.50, 0.99):
        ds = generate_target_percentile_dataset(
            item_count=req.item_count,
            range_lo=1,
            range_hi=req.range_hi,
            pct=pct,
            seed=42,
        )
        w = ds["weights"]
        d = ds["days"]
        fn = lambda cap, _w=w, _d=d: manifest_feasible_fast(_w, _d, cap)
        search_hi = req.range_hi if fn(req.range_hi) else sum(w)

        # Warmup
        warm = binary_search_min(1, search_hi, fn, record_trace=False)

        b_times, b_p95s, b_calls_list, b_mems = [], [], [], []
        e_times, e_p95s, e_calls_list, e_mems = [], [], [], []
        l_times, l_p95s, l_calls_list = [], [], []
        l_capped = False
        l_est_probes = None
        l_est_ms = None

        for i_run in range(req.runs_per_case):
            b = binary_search_min(1, search_hi, fn, record_trace=False, measure_memory=(i_run == 0))
            b_times.append(b.total_solve_ms)
            b_p95s.append(b.p95_check_ms)
            b_calls_list.append(b.feasible_calls)
            if b.peak_mem_kb is not None:
                b_mems.append(b.peak_mem_kb)

            ex = exponential_search_min(1, search_hi, fn, record_trace=False, measure_memory=(i_run == 0))
            e_times.append(ex.total_solve_ms)
            e_p95s.append(ex.p95_check_ms)
            e_calls_list.append(ex.feasible_calls)
            if ex.peak_mem_kb is not None:
                e_mems.append(ex.peak_mem_kb)

            l = linear_scan_min(
                1,
                search_hi,
                fn,
                max_probes=req.max_linear_probes,
                record_trace=False,
                known_optimal=b.optimal,
            )
            l_times.append(l.total_solve_ms)
            l_p95s.append(l.p95_check_ms)
            l_calls_list.append(l.feasible_calls)
            if l.status == "CAPPED":
                l_capped = True
                l_est_probes = l.extrapolated_probes
                l_est_ms = l.extrapolated_ms

        b_avg_ms = sum(b_times) / len(b_times)
        e_avg_ms = sum(e_times) / len(e_times)
        l_avg_ms = sum(l_times) / len(l_times)
        eff_l_calls = l_est_probes if (l_capped and l_est_probes) else (sum(l_calls_list) / len(l_calls_list))
        eff_b_calls = sum(b_calls_list) / len(b_calls_list)
        cases.append(
            {
                "label": f"{int(round(pct * 100))}%",
                "target_pct": pct,
                "actual_x": warm.optimal,
                "actual_pct": round((warm.optimal - 1) / max(1, search_hi - 1), 5) if warm.optimal is not None else None,
                "search_hi_used": search_hi,
                "days": d,
                "binary": {
                    "avg_calls": round(eff_b_calls, 2),
                    "avg_solve_ms": round(b_avg_ms, 3),
                    "median_solve_ms": round(statistics.median(b_times), 3),
                    "avg_p95_ms": round(sum(b_p95s) / len(b_p95s), 4),
                    "solves_per_sec": round(1000.0 / b_avg_ms, 2) if b_avg_ms > 0 else 0.0,
                    "peak_mem_kb": round(max(b_mems), 2) if b_mems else None,
                },
                "exponential": {
                    "avg_calls": round(sum(e_calls_list) / len(e_calls_list), 2),
                    "avg_solve_ms": round(e_avg_ms, 3),
                    "median_solve_ms": round(statistics.median(e_times), 3),
                    "avg_p95_ms": round(sum(e_p95s) / len(e_p95s), 4),
                    "solves_per_sec": round(1000.0 / e_avg_ms, 2) if e_avg_ms > 0 else 0.0,
                    "peak_mem_kb": round(max(e_mems), 2) if e_mems else None,
                },
                "linear": {
                    "capped": l_capped,
                    "measured_calls": round(sum(l_calls_list) / len(l_calls_list), 2),
                    "avg_calls": round(eff_l_calls, 2),
                    "measured_ms": round(l_avg_ms, 3),
                    "avg_solve_ms": round(l_est_ms, 3) if (l_capped and l_est_ms is not None) else round(l_avg_ms, 3),
                    "avg_p95_ms": round(sum(l_p95s) / len(l_p95s), 4),
                    "solves_per_sec": round(1000.0 / (l_est_ms if (l_capped and l_est_ms) else l_avg_ms), 4) if (l_est_ms or l_avg_ms) > 0 else 0.0,
                },
                "check_speedup_x": round(eff_l_calls / eff_b_calls, 2) if eff_b_calls > 0 else 0.0,
            }
        )

    return {
        "mode": "live_mini_benchmark",
        "item_count": req.item_count,
        "range_lo": 1,
        "range_hi": req.range_hi,
        "runs_per_case": req.runs_per_case,
        "max_linear_probes": req.max_linear_probes,
        "cases": cases,
    }
