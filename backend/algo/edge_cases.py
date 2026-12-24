"""Executable Edge-Case Lab presets & live randomized differential fuzz tester."""

from __future__ import annotations

import random
from typing import Any

from .manifest import build_day_plan, build_optimality_proof, compute_auto_bounds, manifest_feasible_fast, solve_manifest
from .solver import binary_search_min, exponential_search_min, linear_scan_min, verify_monotonicity

EDGE_CASE_PRESETS: list[dict[str, Any]] = [
    {
        "id": "spec_sample_1",
        "title": "Spec Sample 1 (Classic)",
        "category": "spec",
        "description": "[10, 20, 30, 40, 50], D=3, [50, 150] -> x*=60. Note: upward linear scan takes 11 checks (50..60), not 101 (range size).",
        "weights": [10, 20, 30, 40, 50],
        "days": 3,
        "lo": 50,
        "hi": 150,
        "expected_status": "OPTIMAL",
        "expected_optimal": 60,
        "expected_note": "Exact minimum 60. Linear upward scan checks 50..60 = 11 probes.",
    },
    {
        "id": "empty_manifest",
        "title": "Empty Manifest",
        "category": "degenerate",
        "description": "Zero parcels in batch — must return EMPTY_DEMAND cleanly without division-by-zero or crash.",
        "weights": [],
        "days": 3,
        "lo": None,
        "hi": None,
        "expected_status": "EMPTY_DEMAND",
        "expected_optimal": 0,
        "expected_note": "Zero parcels require 0 capacity.",
    },
    {
        "id": "zero_demand",
        "title": "Zero Total Demand",
        "category": "degenerate",
        "description": "All parcels weigh 0 — must detect zero demand instead of looping on [0, 0].",
        "weights": [0, 0, 0, 0],
        "days": 2,
        "lo": None,
        "hi": None,
        "expected_status": "EMPTY_DEMAND",
        "expected_optimal": 0,
        "expected_note": "All-zero weights handled explicitly.",
    },
    {
        "id": "single_parcel",
        "title": "Single Parcel",
        "category": "degenerate",
        "description": "One parcel [42] with D=5 — capacity must equal 42 regardless of extra days.",
        "weights": [42],
        "days": 5,
        "lo": None,
        "hi": None,
        "expected_status": "OPTIMAL",
        "expected_optimal": 42,
        "expected_note": "Single parcel sets both LO and HI to 42.",
    },
    {
        "id": "single_giant_outlier",
        "title": "Single Giant Outlier",
        "category": "extreme",
        "description": "One 500 kg freight item dominates three 5 kg boxes — naive average (258) underestimates!",
        "weights": [5, 5, 5, 500],
        "days": 2,
        "lo": 1,
        "hi": 600,
        "expected_status": "OPTIMAL",
        "expected_optimal": 500,
        "expected_note": "Single parcel of 500 forces x* = 500.",
    },
    {
        "id": "all_identical",
        "title": "All Identical Parcels",
        "category": "degenerate",
        "description": "Ten 25 kg parcels across D=3 days — optimal split is 4 + 4 + 2 = 100 kg peak.",
        "weights": [25] * 10,
        "days": 3,
        "lo": None,
        "hi": None,
        "expected_status": "OPTIMAL",
        "expected_optimal": 100,
        "expected_note": "Cannot split parcels evenly (10 mod 3 = 1), so max day holds 4 × 25 = 100.",
    },
    {
        "id": "order_preserved",
        "title": "Order-Preserving Check",
        "category": "correctness",
        "description": "[20, 50, 20], D=2 — confirms solver never sorts weights (sorting would wrongly return 50 instead of 70!).",
        "weights": [20, 50, 20],
        "days": 2,
        "lo": None,
        "hi": None,
        "expected_status": "OPTIMAL",
        "expected_optimal": 70,
        "expected_note": "Ordered split [20,50]=70, [20]=20 gives x*=70 (unsorted order strictly preserved).",
    },
    {
        "id": "d_equals_one",
        "title": "D = 1 (Single Day)",
        "category": "boundary",
        "description": "All parcels must ride on one truck — answer equals exact sum.",
        "weights": [15, 25, 35, 25],
        "days": 1,
        "lo": 1,
        "hi": 100,
        "expected_status": "OPTIMAL",
        "expected_optimal": 100,
        "expected_note": "x* = sum(weights) = 100.",
    },
    {
        "id": "d_gte_m",
        "title": "D >= M (1 Parcel/Day)",
        "category": "boundary",
        "description": "More days than parcels — answer equals exact heaviest parcel.",
        "weights": [12, 88, 34, 41],
        "days": 10,
        "lo": 1,
        "hi": 175,
        "expected_status": "OPTIMAL",
        "expected_optimal": 88,
        "expected_note": "x* = max(weights) = 88.",
    },
    {
        "id": "infeasible_oversized",
        "title": "INFEASIBLE (Parcel > HI)",
        "category": "infeasible",
        "description": "Custom max truck capacity HI=25 cannot carry a 30 kg parcel — fast-fails in 1 call!",
        "weights": [10, 20, 30],
        "days": 3,
        "lo": 1,
        "hi": 25,
        "expected_status": "INFEASIBLE",
        "expected_optimal": None,
        "expected_note": "Must report INFEASIBLE instead of clamping or returning HI.",
    },
    {
        "id": "infeasible_tight_hi",
        "title": "INFEASIBLE (HI = x* - 1)",
        "category": "infeasible",
        "description": "Spec Sample 1 capped at HI=59 — needs 4 days, impossible in D=3.",
        "weights": [10, 20, 30, 40, 50],
        "days": 3,
        "lo": 50,
        "hi": 59,
        "expected_status": "INFEASIBLE",
        "expected_optimal": None,
        "expected_note": "HI=59 is strictly below x*=60, fast-fails in 1 check.",
    },
    {
        "id": "large_64bit_weights",
        "title": "Large 64-bit Sums",
        "category": "extreme",
        "description": "[10^9, 10^9, 10^9], D=2 — overflows signed 32-bit ints in naive implementations.",
        "weights": [1_000_000_000, 1_000_000_000, 1_000_000_000],
        "days": 2,
        "lo": 1,
        "hi": 3_000_000_000,
        "expected_status": "OPTIMAL",
        "expected_optimal": 2_000_000_000,
        "expected_note": "Exact 2,000,000,000 with zero overflow.",
    },
    {
        "id": "invalid_negative",
        "title": "Invalid: Negative Weight",
        "category": "validation",
        "description": "Contains -5 — rejected cleanly before search begins.",
        "weights": [10, -5, 20],
        "days": 2,
        "lo": None,
        "hi": None,
        "expected_status": "INVALID_INPUT",
        "expected_optimal": None,
        "expected_note": "Input validator catches negative weights.",
    },
    {
        "id": "invalid_zero_days",
        "title": "Invalid: D = 0",
        "category": "validation",
        "description": "Zero delivery days cannot schedule parcels.",
        "weights": [10, 20],
        "days": 0,
        "lo": None,
        "hi": None,
        "expected_status": "INVALID_INPUT",
        "expected_optimal": None,
        "expected_note": "Input validator requires D >= 1.",
    },
    {
        "id": "invalid_bounds",
        "title": "Invalid: LO > HI",
        "category": "validation",
        "description": "Inverted search bounds [150, 50] must fail gracefully.",
        "weights": [10, 20, 30],
        "days": 2,
        "lo": 150,
        "hi": 50,
        "expected_status": "INVALID_INPUT",
        "expected_optimal": None,
        "expected_note": "Rejected before entering loop.",
    },
    {
        "id": "non_monotonic_detector",
        "title": "Non-Monotonic Bug Catch",
        "category": "monotonicity",
        "description": "Injected buggy predicate [F, F, T, F, T, T] — verify_monotonicity MUST catch the T->F regression!",
        "special": "non_monotonic",
        "expected_status": "CAUGHT",
        "expected_optimal": None,
        "expected_note": "Answers Interview Q1: detects True->False regression at x=3->4.",
    },
]


def run_preset(preset_id: str) -> dict[str, Any]:
    preset = next((p for p in EDGE_CASE_PRESETS if p["id"] == preset_id), None)
    if preset is None:
        raise KeyError(f"Unknown preset: {preset_id}")

    if preset.get("special") == "non_monotonic":
        bad_table = {1: False, 2: False, 3: True, 4: False, 5: True, 6: True}
        check = verify_monotonicity(1, 6, lambda x: bad_table[x], mode="min")
        passed = (not check["monotonic"]) and len(check["violations"]) == 1
        return {
            "preset": preset,
            "actual_status": "CAUGHT" if passed else "MISSED",
            "actual_optimal": None,
            "passed": passed,
            "feasible_calls": check["checked_count"],
            "reason": f"Detected regression: {check['violations'][0]}" if check["violations"] else "No violation detected.",
            "proof": None,
            "monotonicity_check": check,
            "solve_payload": None,
        }

    compare = preset["expected_status"] == "OPTIMAL" and (preset["hi"] or 1000) - (preset["lo"] or 0) <= 500
    res = solve_manifest(
        preset["weights"],
        preset["days"],
        lo_override=preset["lo"],
        hi_override=preset["hi"],
        compare_linear=compare,
        max_linear_probes=500,
    )
    actual_status = res["status"]
    actual_opt = res["optimal"]
    passed = (actual_status == preset["expected_status"]) and (actual_opt == preset["expected_optimal"])

    # Verify monotonicity exhaustively on small valid ranges.
    mono_check = None
    if preset["weights"] and actual_status in ("OPTIMAL", "INFEASIBLE") and res.get("bounds"):
        lo_v = res["bounds"]["used_lo"]
        hi_v = res["bounds"]["used_hi"]
        if hi_v - lo_v <= 200:
            mono_check = verify_monotonicity(
                lo_v,
                hi_v,
                lambda cap, _w=preset["weights"], _d=preset["days"]: manifest_feasible_fast(_w, _d, cap),
                mode="min",
            )
            passed = passed and mono_check["monotonic"]

    return {
        "preset": preset,
        "actual_status": actual_status,
        "actual_optimal": actual_opt,
        "passed": passed,
        "feasible_calls": res["result"]["feasible_calls"] if res.get("result") else 0,
        "linear_calls": res["linear_result"]["feasible_calls"] if res.get("linear_result") else None,
        "reason": res.get("reason", ""),
        "proof": res.get("proof"),
        "monotonicity_check": mono_check,
        "solve_payload": res,
    }


def run_all_presets() -> dict[str, Any]:
    results = [run_preset(p["id"]) for p in EDGE_CASE_PRESETS]
    passed_count = sum(1 for r in results if r["passed"])
    return {
        "total": len(results),
        "passed": passed_count,
        "failed": len(results) - passed_count,
        "all_passed": passed_count == len(results),
        "results": results,
    }


def run_fuzz_test(num_cases: int = 200, seed: int = 42, max_len: int = 35, max_weight: int = 120) -> dict[str, Any]:
    """Randomized differential test comparing Binary Search vs Linear Scan + Proof + Monotonicity."""
    rng = random.Random(seed)
    failures: list[dict[str, Any]] = []
    total_binary_calls = 0
    total_linear_calls = 0
    non_monotonic_count = 0

    for case_idx in range(num_cases):
        kind = rng.choice(["uniform", "skewed", "identical", "tiny"])
        if kind == "tiny":
            length = rng.randint(1, 5)
            weights = [rng.randint(1, 20) for _ in range(length)]
        elif kind == "identical":
            length = rng.randint(2, max_len)
            val = rng.randint(1, max_weight)
            weights = [val] * length
        elif kind == "skewed":
            length = rng.randint(3, max_len)
            weights = [rng.randint(1, 15) for _ in range(length)]
            weights[rng.randrange(length)] = rng.randint(max_weight, max_weight * 3)
        else:
            length = rng.randint(1, max_len)
            weights = [rng.randint(1, max_weight) for _ in range(length)]

        days = rng.randint(1, length + 3)
        lo, hi, _ = compute_auto_bounds(weights, days)
        # Widen LO half the time to stress-test infeasible sub-range below max(weights).
        if rng.random() < 0.5:
            lo = max(1, min(weights))

        fn = lambda cap, _w=weights, _d=days: manifest_feasible_fast(_w, _d, cap)
        b_res = binary_search_min(lo, hi, fn, record_trace=False)
        e_res = exponential_search_min(lo, hi, fn, record_trace=False)
        l_res = linear_scan_min(lo, hi, fn, record_trace=False)

        total_binary_calls += b_res.feasible_calls
        total_linear_calls += l_res.feasible_calls

        error_msg = None
        if b_res.status != l_res.status or b_res.optimal != l_res.optimal:
            error_msg = f"Mismatch: binary=({b_res.status}, {b_res.optimal}) vs linear=({l_res.status}, {l_res.optimal})"
        elif e_res.status != l_res.status or e_res.optimal != l_res.optimal:
            error_msg = f"Mismatch: exponential=({e_res.status}, {e_res.optimal}) vs linear=({l_res.status}, {l_res.optimal})"
        elif b_res.optimal is not None:
            proof = build_optimality_proof(weights, days, lo, hi, b_res.optimal)
            if not proof["proven"]:
                error_msg = f"Boundary proof failed for x*={b_res.optimal}."
            else:
                plan = build_day_plan(weights, days, b_res.optimal, max_parcels_per_day_detail=0)
                if not plan["feasible"] or plan["total_weight"] != sum(weights):
                    error_msg = f"Day plan invalid for x*={b_res.optimal}."
            if hi - lo <= 300:
                mono = verify_monotonicity(lo, hi, fn, mode="min", max_samples=301)
                if not mono["monotonic"]:
                    non_monotonic_count += 1
                    error_msg = f"Non-monotonic predicate detected: {mono['violations'][:2]}"

        if error_msg and len(failures) < 10:
            failures.append(
                {
                    "case_index": case_idx,
                    "kind": kind,
                    "weights": weights,
                    "days": days,
                    "lo": lo,
                    "hi": hi,
                    "error": error_msg,
                }
            )

    reduction = ((total_linear_calls - total_binary_calls) / total_linear_calls * 100.0) if total_linear_calls else 0.0
    return {
        "num_cases": num_cases,
        "seed": seed,
        "passed": num_cases - len(failures),
        "failed": len(failures),
        "all_passed": len(failures) == 0,
        "non_monotonic_count": non_monotonic_count,
        "total_binary_calls": total_binary_calls,
        "total_linear_calls": total_linear_calls,
        "avg_binary_calls": round(total_binary_calls / num_cases, 2) if num_cases else 0.0,
        "avg_linear_calls": round(total_linear_calls / num_cases, 2) if num_cases else 0.0,
        "check_reduction_pct": round(reduction, 2),
        "failures": failures,
    }
