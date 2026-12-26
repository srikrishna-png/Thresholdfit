"""Reproducible ThresholdFit benchmark CLI (required spec workload).

Workload:
  - M = 50,000 parcels, search range [1, 1,000,000]
  - True answers x* constructed near 1%, 50%, and 99% (NO single-parcel shortcut!)
  - Linear scan capped safely with measured partial time + clearly labeled projected full time
  - Range sweep R in {100, 1_000, 10_000, 100_000, 1_000_000} + item sweep M in {1_000, 10_000, 50_000}
  - 1 warmup + 5 timed runs averaged (also reports median, min, max, p95 check ms, solves/sec)
  - Saves benchmarks/results.json + 3 matplotlib PNG charts (+ optional MongoDB upsert)
"""

from __future__ import annotations

import json
import math
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from backend.algo.generator import generate_target_percentile_dataset
from backend.algo.manifest import manifest_feasible_fast
from backend.algo.solver import binary_search_min, exponential_search_min, linear_scan_min

OUT_DIR = ROOT / "benchmarks"
CHARTS_DIR = OUT_DIR / "charts"
RESULTS_PATH = OUT_DIR / "results.json"

ITEM_COUNT = 50_000
RANGE_LO = 1
RANGE_HI = 1_000_000
RUNS_PER_CASE = 5
LINEAR_CAP = 5_000


def _stats_summary(times: list[float], p95s: list[float], calls: list[int]) -> dict:
    avg_ms = sum(times) / len(times)
    avg_p95 = sum(p95s) / len(p95s)
    avg_calls = sum(calls) / len(calls)
    return {
        "avg_calls": round(avg_calls, 2),
        "avg_solve_ms": round(avg_ms, 3),
        "median_solve_ms": round(statistics.median(times), 3),
        "min_solve_ms": round(min(times), 3),
        "max_solve_ms": round(max(times), 3),
        "avg_p95_check_ms": round(avg_p95, 4),
        "solves_per_sec": round(1000.0 / avg_ms, 3) if avg_ms > 0 else 0.0,
    }


def _bench_case(item_count: int, range_lo: int, range_hi: int, pct: float, *, runs: int = RUNS_PER_CASE, linear_cap: int = LINEAR_CAP, seed: int = 42) -> dict:
    ds = generate_target_percentile_dataset(
        item_count=item_count,
        range_lo=range_lo,
        range_hi=range_hi,
        pct=pct,
        seed=seed,
    )
    weights = ds["weights"]
    days = ds["days"]
    fn = lambda cap: manifest_feasible_fast(weights, days, cap)

    # 1 warmup run for Binary Search
    warm = binary_search_min(range_lo, range_hi, fn, record_trace=False)
    assert warm.optimal is not None
    # Verify exact boundary certificate
    assert fn(warm.optimal) is True
    if warm.optimal > range_lo:
        assert fn(warm.optimal - 1) is False

    # Separate single untimed tracemalloc pass so timing runs stay pure while recording empirical O(1) auxiliary space!
    b_mem = binary_search_min(range_lo, range_hi, fn, record_trace=False, measure_memory=True)
    e_mem = exponential_search_min(range_lo, range_hi, fn, record_trace=False, measure_memory=True)

    b_times, b_p95s, b_calls = [], [], []
    e_times, e_p95s, e_calls = [], [], []
    for _ in range(runs):
        b = binary_search_min(range_lo, range_hi, fn, record_trace=False)
        b_times.append(b.total_solve_ms)
        b_p95s.append(b.p95_check_ms)
        b_calls.append(b.feasible_calls)

        ex = exponential_search_min(range_lo, range_hi, fn, record_trace=False)
        assert ex.optimal == warm.optimal
        e_times.append(ex.total_solve_ms)
        e_p95s.append(ex.p95_check_ms)
        e_calls.append(ex.feasible_calls)

    # Linear scan (uncapped if expected probes <= linear_cap, else safely capped)
    expected_linear_probes = warm.optimal - range_lo + 1
    l_times, l_p95s, l_calls = [], [], []
    l_capped = expected_linear_probes > linear_cap
    if l_capped:
        # Measure accurate cap slice (2 runs for capped linear to keep runtime crisp)
        l_runs = 2
        l_est_ms_list = []
        for _ in range(l_runs):
            l = linear_scan_min(
                range_lo,
                range_hi,
                fn,
                max_probes=linear_cap,
                record_trace=False,
                known_optimal=warm.optimal,
            )
            l_times.append(l.total_solve_ms)
            l_p95s.append(l.p95_check_ms)
            l_calls.append(l.feasible_calls)
            if l.extrapolated_ms is not None:
                l_est_ms_list.append(l.extrapolated_ms)
        avg_measured_ms = sum(l_times) / len(l_times)
        avg_est_ms = sum(l_est_ms_list) / len(l_est_ms_list)
        avg_p95 = sum(l_p95s) / len(l_p95s)
        linear_summary = {
            "capped": True,
            "cap_limit": linear_cap,
            "measured_calls": linear_cap,
            "measured_ms": round(avg_measured_ms, 3),
            "avg_calls": expected_linear_probes,
            "avg_solve_ms": round(avg_est_ms, 3),
            "median_solve_ms": round(statistics.median(l_est_ms_list), 3),
            "avg_p95_check_ms": round(avg_p95, 4),
            "solves_per_sec": round(1000.0 / avg_est_ms, 6) if avg_est_ms > 0 else 0.0,
        }
    else:
        for _ in range(runs):
            l = linear_scan_min(range_lo, range_hi, fn, record_trace=False)
            l_times.append(l.total_solve_ms)
            l_p95s.append(l.p95_check_ms)
            l_calls.append(l.feasible_calls)
        linear_summary = {"capped": False, "cap_limit": None, **_stats_summary(l_times, l_p95s, l_calls)}

    binary_summary = {**_stats_summary(b_times, b_p95s, b_calls), "peak_mem_kb": b_mem.to_dict()["peak_mem_kb"]}
    exp_summary = {**_stats_summary(e_times, e_p95s, e_calls), "peak_mem_kb": e_mem.to_dict()["peak_mem_kb"]}
    speedup_calls = round(linear_summary["avg_calls"] / binary_summary["avg_calls"], 2) if binary_summary["avg_calls"] > 0 else 0.0
    speedup_time = round(linear_summary["avg_solve_ms"] / binary_summary["avg_solve_ms"], 2) if binary_summary["avg_solve_ms"] > 0 else 0.0
    reduction_pct = round((linear_summary["avg_calls"] - binary_summary["avg_calls"]) / linear_summary["avg_calls"] * 100.0, 4) if linear_summary["avg_calls"] > 0 else 0.0

    return {
        "label": f"{int(round(pct * 100))}%",
        "item_count": item_count,
        "range_lo": range_lo,
        "range_hi": range_hi,
        "range_size": range_hi - range_lo + 1,
        "target_pct": pct,
        "target_x": ds["target_x"],
        "actual_x": warm.optimal,
        "actual_pct": ds["actual_pct"],
        "days": days,
        "min_weight": ds["min_weight"],
        "max_weight": ds["max_weight"],
        "total_weight": ds["total_weight"],
        "runs": runs,
        "binary": binary_summary,
        "exponential": exp_summary,
        "linear": linear_summary,
        "check_speedup_x": speedup_calls,
        "time_speedup_x": speedup_time,
        "check_reduction_pct": reduction_pct,
        "theoretical_max_binary_probes": math.ceil(math.log2(range_hi - range_lo + 1)) + 1,
    }


def _generate_charts(results: dict) -> None:
    CHARTS_DIR.mkdir(parents=True, exist_ok=True)
    plt.rcParams.update(
        {
            "figure.facecolor": "#ffffff",
            "axes.facecolor": "#f8fafc",
            "axes.edgecolor": "#cbd5e1",
            "axes.grid": True,
            "grid.color": "#e2e8f0",
            "grid.linestyle": "--",
            "grid.linewidth": 0.7,
            "font.size": 10,
        }
    )

    sweep = results["range_sweep"]
    ranges = [s["range_size"] for s in sweep]
    b_calls = [s["binary"]["avg_calls"] for s in sweep]
    e_calls = [s["exponential"]["avg_calls"] for s in sweep]
    l_calls = [s["linear"]["avg_calls"] for s in sweep]
    b_ms = [s["binary"]["avg_solve_ms"] for s in sweep]
    e_ms = [s["exponential"]["avg_solve_ms"] for s in sweep]
    l_ms = [s["linear"]["avg_solve_ms"] for s in sweep]
    l_capped = [s["linear"]["capped"] for s in sweep]

    # 1. Calls vs Range Size (log-log)
    fig, ax = plt.subplots(figsize=(8.2, 4.8), dpi=150)
    ax.plot(ranges, l_calls, marker="o", linewidth=2.2, color="#e11d48", label="Linear Scan (x* near 50%, projected if capped)")
    ax.plot(ranges, e_calls, marker="^", linewidth=2.0, linestyle="--", color="#06b6d4", label="Exponential + Binary")
    ax.plot(ranges, b_calls, marker="s", linewidth=2.5, color="#4f46e5", label="Binary Search on Answer")
    for r, lc, cap in zip(ranges, l_calls, l_capped):
        tag = f"{int(lc):,}*" if cap else f"{int(lc):,}"
        ax.annotate(tag, (r, lc), textcoords="offset points", xytext=(0, 8), ha="center", fontsize=8, color="#9f1239")
    for r, bc in zip(ranges, b_calls):
        ax.annotate(f"{int(bc)}", (r, bc), textcoords="offset points", xytext=(0, -14), ha="center", fontsize=8, color="#3730a3")
    ax.set_xscale("log")
    ax.set_yscale("log")
    ax.set_xlabel("Search Range Size (HI - LO + 1)")
    ax.set_ylabel("feasible() Calls (log scale)")
    ax.set_title("Feasibility-Check Count vs. Search Range Size (M = 50,000)")
    ax.legend(frameon=True)
    fig.text(0.01, 0.01, "* Projected from capped 5,000-probe linear measurement.", fontsize=7.5, color="#64748b")
    fig.tight_layout(rect=(0, 0.03, 1, 1))
    fig.savefig(CHARTS_DIR / "calls_vs_range.png")
    plt.close(fig)

    # 2. Solve Time vs Range Size (log-log)
    fig, ax = plt.subplots(figsize=(8.2, 4.8), dpi=150)
    ax.plot(ranges, l_ms, marker="o", linewidth=2.2, color="#f97316", label="Linear Scan Solve Time (ms)")
    ax.plot(ranges, e_ms, marker="^", linewidth=2.0, linestyle="--", color="#06b6d4", label="Exponential + Binary (ms)")
    ax.plot(ranges, b_ms, marker="s", linewidth=2.5, color="#4f46e5", label="Binary Search Solve Time (ms)")
    ax.set_xscale("log")
    ax.set_yscale("log")
    ax.set_xlabel("Search Range Size (HI - LO + 1)")
    ax.set_ylabel("Total Solve Time (ms, log scale)")
    ax.set_title("Solve Time vs. Search Range Size (M = 50,000, 5-run avg)")
    ax.legend(frameon=True)
    fig.text(0.01, 0.01, "* Linear points beyond cap=5,000 are extrapolated from measured avg check time.", fontsize=7.5, color="#64748b")
    fig.tight_layout(rect=(0, 0.03, 1, 1))
    fig.savefig(CHARTS_DIR / "time_vs_range.png")
    plt.close(fig)

    # 3. Position Invariance (1% / 50% / 99%)
    cases = results["cases"]
    labels = [f"x* ≈ {c['label']}\n({c['actual_x']:,})" for c in cases]
    x = np.arange(len(labels))
    width = 0.26
    fig, ax = plt.subplots(figsize=(8.2, 4.8), dpi=150)
    bars_l = ax.bar(x - width, [c["linear"]["avg_calls"] for c in cases], width, label="Linear Scan (projected if capped)", color="#e11d48")
    bars_e = ax.bar(x, [c["exponential"]["avg_calls"] for c in cases], width, label="Exponential + Binary", color="#06b6d4")
    bars_b = ax.bar(x + width, [c["binary"]["avg_calls"] for c in cases], width, label="Binary Search on Answer", color="#4f46e5")
    ax.set_yscale("log")
    ax.set_xticks(x)
    ax.set_xticklabels(labels)
    ax.set_ylabel("feasible() Calls (log scale)")
    ax.set_title("Position Invariance: 1% vs. 50% vs. 99% (M = 50,000, R = 1,000,000)")
    for b in bars_l:
        h = b.get_height()
        ax.annotate(f"{int(h):,}", (b.get_x() + b.get_width() / 2, h), xytext=(0, 4), textcoords="offset points", ha="center", fontsize=8.5, color="#9f1239")
    for b in bars_e:
        h = b.get_height()
        ax.annotate(f"{int(h)}", (b.get_x() + b.get_width() / 2, h), xytext=(0, 4), textcoords="offset points", ha="center", fontsize=8.0, color="#0e7490")
    for b in bars_b:
        h = b.get_height()
        ax.annotate(f"{int(h)}", (b.get_x() + b.get_width() / 2, h), xytext=(0, 4), textcoords="offset points", ha="center", fontsize=8.5, color="#3730a3")
    ax.legend(frameon=True)
    fig.tight_layout()
    fig.savefig(CHARTS_DIR / "position_invariance.png")
    plt.close(fig)


def main() -> None:
    print(f"Running ThresholdFit required benchmarks (M={ITEM_COUNT:,}, [{RANGE_LO}, {RANGE_HI:,}], {RUNS_PER_CASE} runs avg)...")
    cases = []
    for pct in (0.01, 0.50, 0.99):
        print(f"  -> Position {int(pct * 100)}% ...", flush=True)
        c = _bench_case(ITEM_COUNT, RANGE_LO, RANGE_HI, pct, runs=RUNS_PER_CASE, linear_cap=LINEAR_CAP, seed=42)
        print(f"     x*={c['actual_x']:,} ({c['actual_pct']*100:.2f}%) | Binary: {c['binary']['avg_calls']} calls, {c['binary']['avg_solve_ms']:.2f} ms | Linear: {c['linear']['avg_calls']:,} calls (capped={c['linear']['capped']})")
        cases.append(c)

    print("Running search-range scaling sweep (M=50,000, x* near 50%)...", flush=True)
    range_sweep = []
    for hi in (100, 1_000, 10_000, 100_000, 1_000_000):
        print(f"  -> R={hi:,} ...", flush=True)
        s = _bench_case(ITEM_COUNT, 1, hi, 0.50, runs=RUNS_PER_CASE, linear_cap=LINEAR_CAP, seed=101)
        range_sweep.append(s)

    print("Running item-count scaling sweep (R=1,000,000, x* near 50%)...", flush=True)
    item_sweep = []
    for m in (1_000, 10_000, 50_000):
        print(f"  -> M={m:,} ...", flush=True)
        s = _bench_case(m, 1, 1_000_000, 0.50, runs=RUNS_PER_CASE, linear_cap=LINEAR_CAP, seed=202)
        item_sweep.append(s)

    payload = {
        "bench_id": "bench-required-50k-1m",
        "engine": "manifest",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "item_count": ITEM_COUNT,
        "range_lo": RANGE_LO,
        "range_hi": RANGE_HI,
        "runs_per_case": RUNS_PER_CASE,
        "linear_cap": LINEAR_CAP,
        "python_version": sys.version.split()[0],
        "cases": cases,
        "range_sweep": range_sweep,
        "item_sweep": item_sweep,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    RESULTS_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    _generate_charts(payload)
    print(f"Saved {RESULTS_PATH} and PNG charts in {CHARTS_DIR}")

    # Optional upsert into MongoDB if reachable.
    try:
        from backend.db.connection import check_health, get_db
        from backend.db.repositories import save_benchmark

        if check_health()["connected"]:
            save_benchmark(get_db(), payload)
            print("Saved benchmark summary to MongoDB benchmark_runs.")
    except Exception as exc:
        print(f"Skipped MongoDB upsert: {exc}")


if __name__ == "__main__":
    main()
