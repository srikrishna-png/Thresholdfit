"""App #1: Multi-Stop Manifest Capacity — monotonic feasibility check, day plan, proof, anomalies."""

from __future__ import annotations

import math
import statistics
from typing import Any

from .solver import (
    SolveResult,
    binary_search_min,
    build_efficiency_comparison,
    exponential_search_min,
    linear_scan_min,
    theoretical_max_probes,
)


def _is_strict_int(val: Any) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def validate_manifest_inputs(
    weights: list[int],
    max_days: int,
    lo_override: int | None = None,
    hi_override: int | None = None,
) -> tuple[bool, str | None, str | None]:
    """Return (is_valid, status_override, error_message)."""
    if not _is_strict_int(max_days) or max_days <= 0:
        return False, "INVALID_INPUT", f"Delivery days D must be a positive integer (got {max_days!r})."

    if not isinstance(weights, list):
        return False, "INVALID_INPUT", "Parcel weights must be a list of non-negative integers."

    if len(weights) == 0:
        return True, "EMPTY_DEMAND", "Empty manifest (0 parcels) — no truck capacity required."

    for idx, w in enumerate(weights):
        if not _is_strict_int(w) or w < 0:
            return False, "INVALID_INPUT", f"Invalid weight at parcel index {idx}: {w!r}. Must be a non-negative integer."

    if lo_override is not None and (not _is_strict_int(lo_override) or lo_override < 0):
        return False, "INVALID_INPUT", f"Custom LO must be a non-negative integer (got {lo_override!r})."

    if hi_override is not None and (not _is_strict_int(hi_override) or hi_override < 0):
        return False, "INVALID_INPUT", f"Custom HI must be a non-negative integer (got {hi_override!r})."

    if lo_override is not None and hi_override is not None and lo_override > hi_override:
        return False, "INVALID_INPUT", f"Invalid search range: LO ({lo_override}) > HI ({hi_override})."

    if sum(weights) == 0:
        return True, "EMPTY_DEMAND", "Zero total demand (all parcels weigh 0) — no truck capacity required."

    return True, None, None


def compute_auto_bounds(weights: list[int], max_days: int) -> tuple[int, int, dict[str, Any]]:
    """Tight natural search bounds for ordered manifest capacity."""
    max_w = max(weights)
    total_w = sum(weights)
    ceil_avg = math.ceil(total_w / max_days)
    # Theoretical minimum must be >= heaviest single parcel AND >= ceil(sum / D).
    tight_lo = max(max_w, ceil_avg)
    return tight_lo, total_w, {
        "max_parcel_weight": max_w,
        "total_weight": total_w,
        "ceil_avg_per_day": ceil_avg,
        "auto_lo": tight_lo,
        "auto_hi": total_w,
        "naive_max_lo": max_w,
        "lo_reason": f"max(heaviest parcel={max_w:,}, ceil(total/D)={ceil_avg:,}) = {tight_lo:,}",
        "hi_reason": f"sum(all parcels) = {total_w:,} (carry entire manifest in 1 day)",
    }


def manifest_feasible_fast(weights: list[int], max_days: int, capacity: int) -> bool:
    """Zero-allocation O(M) greedy ordered load-and-split check for hot benchmark loops."""
    days = 1
    load = 0
    for w in weights:
        if w > capacity:
            return False
        if load + w > capacity:
            days += 1
            if days > max_days:
                return False
            load = w
        else:
            load += w
    return True


def manifest_feasible_explain(
    weights: list[int],
    max_days: int,
    capacity: int,
) -> tuple[bool, str, dict[str, Any]]:
    """O(M) feasibility check returning human-readable explainer + simulation stats."""
    days = 1
    load = 0
    max_load = 0
    for idx, w in enumerate(weights):
        if w > capacity:
            return (
                False,
                f"Cap {capacity:,}: parcel #{idx + 1} (weight {w:,}) alone exceeds truck capacity — search higher.",
                {"days_used": days, "max_days": max_days, "fail_index": idx, "fail_weight": w, "reason_code": "OVERSIZED_PARCEL"},
            )
        if load + w > capacity:
            if load > max_load:
                max_load = load
            days += 1
            if days > max_days:
                return (
                    False,
                    f"Cap {capacity:,}: exceeded D={max_days} days at parcel #{idx + 1} (weight {w:,}) — search higher.",
                    {"days_used": days, "max_days": max_days, "fail_index": idx, "fail_weight": w, "reason_code": "EXCEEDED_DAYS"},
                )
            load = w
        else:
            load += w
    if load > max_load:
        max_load = load
    total_cap_used = days * capacity
    slack = total_cap_used - sum(weights)
    return (
        True,
        f"Cap {capacity:,}: fits in {days}/{max_days} day(s) (peak day {max_load:,}, slack {slack:,}) — search lower.",
        {"days_used": days, "max_days": max_days, "peak_day_load": max_load, "slack": slack, "reason_code": "FIT"},
    )


def build_day_plan(
    weights: list[int],
    max_days: int,
    capacity: int,
    parcels_meta: list[dict[str, Any]] | None = None,
    *,
    max_parcels_per_day_detail: int = 200,
) -> dict[str, Any]:
    """Construct exact day-by-day cargo breakdown after optimal capacity is known (or for what-if slider)."""
    if not weights:
        return {
            "feasible": True,
            "capacity": capacity,
            "days_used": 0,
            "max_days": max_days,
            "total_weight": 0,
            "total_slack": 0,
            "utilization_pct": 0.0,
            "heaviest_day": None,
            "days": [],
            "reason": "Empty manifest.",
            "parcels_truncated": False,
        }

    if capacity <= 0 and sum(weights) > 0:
        return {
            "feasible": False,
            "capacity": capacity,
            "days_used": 0,
            "max_days": max_days,
            "total_weight": sum(weights),
            "total_slack": 0,
            "utilization_pct": 0.0,
            "heaviest_day": None,
            "days": [],
            "reason": f"Capacity {capacity} cannot carry positive-weight parcels.",
            "parcels_truncated": False,
        }

    days: list[dict[str, Any]] = []
    cur_parcels: list[dict[str, Any]] = []
    cur_load = 0
    cur_count = 0
    oversized: dict[str, Any] | None = None
    parcels_truncated = False

    def flush_day(day_num: int) -> None:
        slack = max(0, capacity - cur_load)
        util = round((cur_load / capacity) * 100.0, 2) if capacity > 0 else 0.0
        days.append(
            {
                "day": day_num,
                "load": cur_load,
                "capacity": capacity,
                "slack": slack,
                "utilization_pct": util,
                "parcel_count": cur_count,
                "parcels": cur_parcels.copy(),
                "parcels_truncated": cur_count > len(cur_parcels),
                "is_over_capacity": cur_load > capacity,
                "is_heaviest": False,
            }
        )

    for idx, w in enumerate(weights):
        meta = parcels_meta[idx] if (parcels_meta and idx < len(parcels_meta)) else {}
        item = {
            "seq": idx,
            "parcel_id": meta.get("parcel_id", f"PRC-{idx + 1:05d}"),
            "weight": w,
            "zone": meta.get("zone", "General"),
            "priority": meta.get("priority", "Standard"),
        }
        if w > capacity:
            oversized = item
            if cur_count > 0:
                flush_day(len(days) + 1)
                cur_parcels.clear()
                cur_load = 0
                cur_count = 0
            cur_parcels.append(item)
            cur_load = w
            cur_count = 1
            flush_day(len(days) + 1)
            cur_parcels.clear()
            cur_load = 0
            cur_count = 0
            continue

        if cur_count > 0 and cur_load + w > capacity:
            flush_day(len(days) + 1)
            cur_parcels.clear()
            cur_load = 0
            cur_count = 0

        if len(cur_parcels) < max_parcels_per_day_detail:
            cur_parcels.append(item)
        else:
            parcels_truncated = True
        cur_load += w
        cur_count += 1

    if cur_count > 0:
        flush_day(len(days) + 1)

    total_weight = sum(weights)
    days_used = len(days)
    feasible = (oversized is None) and (days_used <= max_days)
    heaviest_day = None
    if days:
        max_load = max(d["load"] for d in days)
        for d in days:
            if d["load"] == max_load and heaviest_day is None:
                d["is_heaviest"] = True
                heaviest_day = d["day"]

    total_cap = days_used * capacity
    total_slack = max(0, total_cap - total_weight) if feasible else 0
    util_pct = round((total_weight / total_cap) * 100.0, 2) if total_cap > 0 else 0.0

    if oversized is not None:
        reason = f"Parcel {oversized['parcel_id']} ({oversized['weight']:,}) exceeds capacity {capacity:,}."
    elif days_used > max_days:
        reason = f"Requires {days_used} days, exceeding limit D={max_days}."
    else:
        reason = f"All {len(weights):,} parcels fit in {days_used}/{max_days} day(s)."

    return {
        "feasible": feasible,
        "capacity": capacity,
        "days_used": days_used,
        "max_days": max_days,
        "total_weight": total_weight,
        "total_slack": total_slack,
        "utilization_pct": util_pct,
        "heaviest_day": heaviest_day,
        "days": days,
        "reason": reason,
        "parcels_truncated": parcels_truncated,
    }


def build_optimality_proof(weights: list[int], max_days: int, lo: int, hi: int, optimal: int) -> dict[str, Any]:
    """Boundary Certificate proving exact optimality: feasible(x*) == True and feasible(x*-1) == False."""
    at_ok, at_detail, at_meta = manifest_feasible_explain(weights, max_days, optimal)
    if optimal > 0:
        below_x = optimal - 1
        below_ok, below_detail, below_meta = manifest_feasible_explain(weights, max_days, below_x)
        below_within_range = below_x >= lo
        proven = at_ok and (not below_ok)
    else:
        below_x = None
        below_ok = False
        below_detail = "No positive capacity below 0 exists."
        below_meta = {}
        below_within_range = False
        proven = at_ok

    return {
        "proven": proven,
        "optimal": optimal,
        "at_optimal": {"x": optimal, "feasible": at_ok, "detail": at_detail, "meta": at_meta},
        "below_optimal": {
            "x": below_x,
            "feasible": below_ok,
            "within_search_range": below_within_range,
            "detail": below_detail,
            "meta": below_meta,
        },
        "summary": (
            f"Exact minimum proven: feasible({optimal:,}) = TRUE and feasible({below_x:,}) = FALSE."
            if (proven and below_x is not None)
            else f"Boundary note at x* = {optimal:,}."
        ),
    }


def build_monotonicity_inspector(
    weights: list[int],
    max_days: int,
    lo: int,
    hi: int,
    optimal: int | None,
) -> dict[str, Any]:
    """Compute real F...F -> T(x*)...T rows around the boundary for visual inspection."""
    candidates: set[int] = {lo, hi}
    if optimal is not None:
        offsets = [-20, -10, -5, -2, -1, 0, 1, 2, 5, 10, 20]
        span = max(1, hi - lo)
        scaled = [round(span * frac) for frac in (-0.25, -0.1, 0.1, 0.25)]
        for off in offsets + scaled:
            val = optimal + off
            if max(1, lo - 10) <= val <= hi + 10:
                candidates.add(val)
    else:
        step = max(1, (hi - lo) // 8)
        for v in range(lo, hi + 1, step):
            candidates.add(v)

    # Keep sorted and clean (max ~15 crisp rows).
    ordered = sorted(v for v in candidates if v >= 0)
    if len(ordered) > 15:
        keep: set[int] = {ordered[0], ordered[-1]}
        if optimal is not None:
            for v in (optimal - 1, optimal, optimal + 1):
                if v in ordered:
                    keep.add(v)
        step = max(1, len(ordered) // 10)
        for i in range(0, len(ordered), step):
            keep.add(ordered[i])
        ordered = sorted(keep)

    rows: list[dict[str, Any]] = []
    prev_ok: bool | None = None
    monotonic = True
    for x in ordered:
        ok, detail, meta = manifest_feasible_explain(weights, max_days, x)
        if prev_ok is True and ok is False:
            monotonic = False
        prev_ok = ok
        rows.append(
            {
                "capacity": x,
                "feasible": ok,
                "is_optimal": optimal is not None and x == optimal,
                "days_used": meta.get("days_used"),
                "reason_code": meta.get("reason_code"),
                "detail": detail,
            }
        )

    return {"monotonic": monotonic, "rows": rows}


def solve_manifest(
    weights: list[int],
    max_days: int,
    *,
    lo_override: int | None = None,
    hi_override: int | None = None,
    algorithm: str = "binary",
    compare_linear: bool = False,
    max_linear_probes: int = 10_000,
    record_trace: bool = True,
    measure_memory: bool = False,
    parcels_meta: list[dict[str, Any]] | None = None,
    fast_benchmark: bool = False,
) -> dict[str, Any]:
    """Orchestrate validation, auto bounds, solver, proof, day plan, and comparison."""
    valid, status_override, msg = validate_manifest_inputs(weights, max_days, lo_override, hi_override)
    if not valid:
        return {
            "engine": "manifest",
            "status": "INVALID_INPUT",
            "optimal": None,
            "reason": msg,
            "result": None,
        }

    if status_override == "EMPTY_DEMAND":
        return {
            "engine": "manifest",
            "status": "EMPTY_DEMAND",
            "optimal": 0,
            "reason": msg,
            "bounds": {"auto_lo": 0, "auto_hi": 0, "used_lo": 0, "used_hi": 0, "lo_reason": "Zero total demand", "hi_reason": "Zero total demand"},
            "result": {
                "status": "EMPTY_DEMAND",
                "optimal": 0,
                "lo": 0,
                "hi": 0,
                "algo": algorithm,
                "strategy": "min_feasible_floor_mid",
                "feasible_calls": 0,
                "total_solve_ms": 0.0,
                "p95_check_ms": 0.0,
                "min_check_ms": 0.0,
                "max_check_ms": 0.0,
                "avg_check_ms": 0.0,
                "solves_per_sec": 0.0,
                "peak_mem_kb": None,
                "trace": [],
                "trace_truncated": False,
                "reason": msg,
            },
            "proof": {"proven": True, "optimal": 0, "summary": msg, "at_optimal": {"x": 0, "feasible": True, "detail": msg}, "below_optimal": {"x": None, "feasible": False, "detail": "N/A"}},
            "day_plan": build_day_plan(weights, max_days, 0, parcels_meta),
            "monotonicity": {"monotonic": True, "rows": []},
            "comparison": None,
            "linear_result": None,
            "theoretical_max_probes": 0,
        }

    auto_lo, auto_hi, bounds_meta = compute_auto_bounds(weights, max_days)
    used_lo = lo_override if lo_override is not None else auto_lo
    used_hi = hi_override if hi_override is not None else auto_hi
    if used_lo > used_hi:
        return {
            "engine": "manifest",
            "status": "INVALID_INPUT",
            "optimal": None,
            "reason": f"Search bounds invalid: LO ({used_lo:,}) > HI ({used_hi:,}).",
            "result": None,
        }

    bounds_info = {
        **bounds_meta,
        "used_lo": used_lo,
        "used_hi": used_hi,
        "custom_bounds": (lo_override is not None or hi_override is not None),
        "days_limit": max_days,
        "parcel_count": len(weights),
    }

    fn = (
        (lambda cap: manifest_feasible_fast(weights, max_days, cap))
        if (fast_benchmark or not record_trace)
        else (lambda cap: manifest_feasible_explain(weights, max_days, cap))
    )

    if algorithm == "linear":
        primary = linear_scan_min(
            used_lo,
            used_hi,
            fn,
            max_probes=max_linear_probes,
            record_trace=record_trace,
            measure_memory=measure_memory,
        )
        linear_res: SolveResult | None = primary
        binary_res: SolveResult | None = None
    elif algorithm == "exponential":
        primary = exponential_search_min(
            used_lo,
            used_hi,
            fn,
            record_trace=record_trace,
            measure_memory=measure_memory,
        )
        binary_res = primary
        linear_res = None
        if compare_linear:
            linear_res = linear_scan_min(
                used_lo,
                used_hi,
                fn,
                max_probes=max_linear_probes,
                record_trace=record_trace,
                known_optimal=primary.optimal,
            )
    else:
        primary = binary_search_min(
            used_lo,
            used_hi,
            fn,
            record_trace=record_trace,
            measure_memory=measure_memory,
        )
        binary_res = primary
        linear_res = None
        if compare_linear:
            linear_res = linear_scan_min(
                used_lo,
                used_hi,
                fn,
                max_probes=max_linear_probes,
                record_trace=record_trace,
                known_optimal=primary.optimal,
            )

    comparison = None
    if binary_res is not None and linear_res is not None:
        comparison = build_efficiency_comparison(binary_res, linear_res)

    proof = None
    day_plan = None
    if primary.status == "OPTIMAL" and primary.optimal is not None:
        proof = build_optimality_proof(weights, max_days, used_lo, used_hi, primary.optimal)
        day_plan = build_day_plan(weights, max_days, primary.optimal, parcels_meta)
    elif primary.status == "INFEASIBLE":
        day_plan = build_day_plan(weights, max_days, used_hi, parcels_meta)

    monotonicity = None
    if not fast_benchmark:
        monotonicity = build_monotonicity_inspector(weights, max_days, used_lo, used_hi, primary.optimal)

    return {
        "engine": "manifest",
        "status": primary.status,
        "optimal": primary.optimal,
        "reason": primary.reason,
        "bounds": bounds_info,
        "result": primary.to_dict(),
        "linear_result": linear_res.to_dict() if (linear_res is not None and algorithm != "linear") else None,
        "comparison": comparison,
        "proof": proof,
        "day_plan": day_plan,
        "monotonicity": monotonicity,
        "theoretical_max_probes": theoretical_max_probes(used_lo, used_hi),
    }


def compute_sensitivity(weights: list[int], max_d: int = 15) -> list[dict[str, Any]]:
    """Compute optimal capacity x* across D = 1..max_d for the trade-off curve."""
    if not weights:
        return []
    for idx, w in enumerate(weights):
        if not _is_strict_int(w) or w < 0:
            raise ValueError(f"Invalid weight at index {idx}: {w!r}. Must be a non-negative integer.")
    if sum(weights) == 0:
        return []
    upper_d = max(1, min(max_d, len(weights)))
    points: list[dict[str, Any]] = []
    baseline_x = None
    for d in range(1, upper_d + 1):
        lo, hi, _ = compute_auto_bounds(weights, d)
        res = binary_search_min(lo, hi, lambda cap, _d=d: manifest_feasible_fast(weights, _d, cap), record_trace=False)
        if res.optimal is None:
            continue
        if baseline_x is None:
            baseline_x = res.optimal
        saving_pct = round((baseline_x - res.optimal) / baseline_x * 100.0, 2) if baseline_x > 0 else 0.0
        plan = build_day_plan(weights, d, res.optimal, max_parcels_per_day_detail=0)
        points.append(
            {
                "days": d,
                "optimal_capacity": res.optimal,
                "days_used": plan["days_used"],
                "utilization_pct": plan["utilization_pct"],
                "total_slack": plan["total_slack"],
                "feasible_calls": res.feasible_calls,
                "saving_vs_d1_pct": saving_pct,
            }
        )
    return points


def detect_anomalies(parcels: list[dict[str, Any]]) -> dict[str, Any]:
    """Deterministic IQR + Modified Z-score (MAD) anomaly detector for uploaded/generated datasets."""
    flags: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    dup_ids: list[str] = []
    valid_weights: list[int] = []
    zero_count = 0
    invalid_count = 0

    for idx, p in enumerate(parcels):
        pid = str(p.get("parcel_id", f"row-{idx + 1}"))
        if pid in seen_ids:
            dup_ids.append(pid)
        else:
            seen_ids.add(pid)
        w = p.get("weight")
        if not _is_strict_int(w) or w < 0:
            invalid_count += 1
            if len(flags) < 25:
                flags.append({"type": "INVALID_WEIGHT", "seq": idx, "parcel_id": pid, "value": w, "message": "Weight must be a non-negative integer."})
        else:
            if w == 0:
                zero_count += 1
            valid_weights.append(w)

    if dup_ids:
        flags.append({"type": "DUPLICATE_IDS", "count": len(dup_ids), "examples": dup_ids[:5], "message": f"{len(dup_ids)} duplicate parcel_id(s) detected."})
    if zero_count:
        flags.append({"type": "ZERO_WEIGHT", "count": zero_count, "message": f"{zero_count} parcel(s) have weight = 0."})

    outlier_count = 0
    stats_out: dict[str, Any] = {}
    if len(valid_weights) >= 4:
        ordered = sorted(valid_weights)
        n = len(ordered)
        median = statistics.median(ordered)
        q1 = ordered[n // 4]
        q3 = ordered[(3 * n) // 4]
        iqr = q3 - q1
        upper_fence = q3 + 1.5 * iqr
        # Fallback extreme ratio rule when dataset is tightly clustered (iqr == 0).
        threshold = upper_fence if iqr > 0 else (median * 5 if median > 0 else float("inf"))
        abs_devs = [abs(w - median) for w in ordered]
        mad = statistics.median(abs_devs)

        outlier_examples: list[dict[str, Any]] = []
        for idx, p in enumerate(parcels):
            w = p.get("weight")
            if _is_strict_int(w) and w > 0:
                mod_z = (0.6745 * (w - median) / mad) if mad > 0 else 0.0
                if w > threshold or (median > 0 and w > 5 * median) or mod_z > 5.0:
                    outlier_count += 1
                    if len(outlier_examples) < 8:
                        outlier_examples.append({"seq": idx, "parcel_id": p.get("parcel_id"), "weight": w, "ratio_to_median": round(w / median, 2) if median > 0 else None})

        if outlier_count:
            flags.append(
                {
                    "type": "EXTREME_OUTLIERS",
                    "count": outlier_count,
                    "examples": outlier_examples,
                    "message": f"{outlier_count} extreme heavy parcel(s) detected (IQR / 5× median / MAD rule).",
                }
            )
        stats_out = {
            "count": n,
            "min": ordered[0],
            "q1": q1,
            "median": median,
            "q3": q3,
            "max": ordered[-1],
            "iqr": iqr,
            "mean": round(sum(ordered) / n, 2),
            "std": round(statistics.pstdev(ordered), 2),
            "skew_ratio": round(ordered[-1] / median, 2) if median > 0 else None,
        }
    elif valid_weights:
        stats_out = {
            "count": len(valid_weights),
            "min": min(valid_weights),
            "max": max(valid_weights),
            "mean": round(sum(valid_weights) / len(valid_weights), 2),
            "median": statistics.median(valid_weights),
        }

    return {
        "healthy": invalid_count == 0 and len(dup_ids) == 0,
        "anomaly_count": invalid_count + len(dup_ids) + zero_count + outlier_count,
        "invalid_count": invalid_count,
        "duplicate_id_count": len(dup_ids),
        "zero_weight_count": zero_count,
        "outlier_count": outlier_count,
        "flags": flags,
        "stats": stats_out,
    }
