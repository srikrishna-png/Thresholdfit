"""Unit tests for App #1 Multi-Stop Manifest Capacity & all edge-case presets."""

from __future__ import annotations

from backend.algo.edge_cases import run_all_presets
from backend.algo.manifest import (
    build_day_plan,
    build_optimality_proof,
    compute_sensitivity,
    manifest_feasible_fast,
    solve_manifest,
)


def test_all_edge_case_presets_pass():
    report = run_all_presets()
    failed = [r for r in report["results"] if not r["passed"]]
    assert report["all_passed"] is True, f"Failed presets: {[f['preset']['id'] for f in failed]}"


def test_spec_sample_1_exact_values():
    res = solve_manifest([10, 20, 30, 40, 50], 3, lo_override=50, hi_override=150, compare_linear=True)
    assert res["status"] == "OPTIMAL"
    assert res["optimal"] == 60
    assert res["linear_result"]["feasible_calls"] == 11  # upward 50..60
    assert res["proof"]["proven"] is True
    assert res["proof"]["at_optimal"]["feasible"] is True
    assert res["proof"]["below_optimal"]["feasible"] is False
    plan = res["day_plan"]
    assert plan["days_used"] == 3
    assert [d["load"] for d in plan["days"]] == [60, 40, 50]
    assert plan["heaviest_day"] == 1


def test_order_is_never_sorted():
    # [30, 10, 30, 10, 30] with D=3: ordered -> [30,10]=40, [30,10]=40, [30]=30 (x*=40).
    # Unordered bin packing could do [30,10],[30,10],[30] = 40 too; pick stricter case:
    # [20, 50, 20] with D=2: ordered -> [20,50]=70, [20]=20 -> x*=70 (NOT 50!).
    res = solve_manifest([20, 50, 20], 2)
    assert res["status"] == "OPTIMAL"
    assert res["optimal"] == 70
    assert [d["load"] for d in res["day_plan"]["days"]] == [70, 20]


def test_bool_and_float_weights_rejected():
    res_bool = solve_manifest([10, True, 20], 2)  # type: ignore[list-item]
    assert res_bool["status"] == "INVALID_INPUT"
    res_float = solve_manifest([10, 20.5], 2)  # type: ignore[list-item]
    assert res_float["status"] == "INVALID_INPUT"
    res_bool_days = solve_manifest([10, 20], True)  # type: ignore[arg-type]
    assert res_bool_days["status"] == "INVALID_INPUT"


def test_sensitivity_curve_monotonic_non_increasing():
    weights = [10, 20, 30, 40, 50, 25, 15, 35]
    pts = compute_sensitivity(weights, max_d=10)
    assert len(pts) == len(weights)
    assert pts[0]["optimal_capacity"] == sum(weights)
    assert pts[-1]["optimal_capacity"] == max(weights)
    for prev, curr in zip(pts, pts[1:]):
        assert curr["optimal_capacity"] <= prev["optimal_capacity"]


def test_day_plan_and_proof_integrity():
    weights = [12, 7, 19, 3, 25, 14]
    d = 3
    res = solve_manifest(weights, d)
    assert res["status"] == "OPTIMAL"
    x = res["optimal"]
    assert manifest_feasible_fast(weights, d, x) is True
    assert manifest_feasible_fast(weights, d, x - 1) is False
    proof = build_optimality_proof(weights, d, res["bounds"]["used_lo"], res["bounds"]["used_hi"], x)
    assert proof["proven"] is True
    plan = build_day_plan(weights, d, x)
    assert plan["feasible"] is True
    assert sum(day["load"] for day in plan["days"]) == sum(weights)
    assert max(day["load"] for day in plan["days"]) <= x
