"""Generic Binary Search on Answer & Linear Scan solver with tracing and metrics."""

from __future__ import annotations

import math
import time
import tracemalloc
from dataclasses import asdict, dataclass, field
from typing import Any, Callable, Literal, Union

Status = Literal["OPTIMAL", "INFEASIBLE", "EMPTY_DEMAND", "INVALID_INPUT", "CAPPED"]
CheckOutput = Union[bool, tuple[bool, str, dict[str, Any]]]
FeasibleFn = Callable[[int], CheckOutput]


@dataclass
class ProbeRecord:
    step: int
    lo: int
    hi: int
    mid: int
    feasible: bool
    check_ms: float
    remaining_range: int
    action: str
    detail: str = ""
    meta: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class SolveResult:
    status: Status
    optimal: int | None
    lo: int
    hi: int
    algo: str
    strategy: str
    feasible_calls: int
    total_solve_ms: float
    p95_check_ms: float
    min_check_ms: float
    max_check_ms: float
    avg_check_ms: float
    solves_per_sec: float
    peak_mem_kb: float | None = None
    trace: list[ProbeRecord] = field(default_factory=list)
    trace_truncated: bool = False
    reason: str = ""
    capped_at: int | None = None
    extrapolated_probes: int | None = None
    extrapolated_ms: float | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "optimal": self.optimal,
            "lo": self.lo,
            "hi": self.hi,
            "algo": self.algo,
            "strategy": self.strategy,
            "feasible_calls": self.feasible_calls,
            "total_solve_ms": round(self.total_solve_ms, 6),
            "p95_check_ms": round(self.p95_check_ms, 6),
            "min_check_ms": round(self.min_check_ms, 6),
            "max_check_ms": round(self.max_check_ms, 6),
            "avg_check_ms": round(self.avg_check_ms, 6),
            "solves_per_sec": round(self.solves_per_sec, 4),
            "peak_mem_kb": round(self.peak_mem_kb, 2) if self.peak_mem_kb is not None else None,
            "trace": [t.to_dict() for t in self.trace],
            "trace_truncated": self.trace_truncated,
            "reason": self.reason,
            "capped_at": self.capped_at,
            "extrapolated_probes": self.extrapolated_probes,
            "extrapolated_ms": round(self.extrapolated_ms, 4) if self.extrapolated_ms is not None else None,
        }


def compute_p95_ms(times_ms: list[float]) -> float:
    """Nearest-rank 95th percentile: sorted[ceil(0.95 * n) - 1]."""
    if not times_ms:
        return 0.0
    ordered = sorted(times_ms)
    idx = max(0, min(len(ordered) - 1, math.ceil(0.95 * len(ordered)) - 1))
    return ordered[idx]


def theoretical_max_probes(lo: int, hi: int, *, include_precheck: bool = True) -> int:
    if hi < lo:
        return 0
    span = hi - lo + 1
    loop_steps = 0 if span <= 1 else math.ceil(math.log2(span))
    return loop_steps + (1 if include_precheck else 0)


def _unpack_check(out: CheckOutput) -> tuple[bool, str, dict[str, Any]]:
    if isinstance(out, tuple):
        ok, detail, meta = out
        return bool(ok), str(detail), dict(meta)
    return bool(out), "", {}


def _finalize(
    *,
    status: Status,
    optimal: int | None,
    lo: int,
    hi: int,
    algo: str,
    strategy: str,
    check_times_ms: list[float],
    total_solve_ms: float,
    peak_mem_kb: float | None,
    trace: list[ProbeRecord],
    trace_truncated: bool = False,
    reason: str = "",
    capped_at: int | None = None,
    extrapolated_probes: int | None = None,
    extrapolated_ms: float | None = None,
) -> SolveResult:
    n = len(check_times_ms)
    p95 = compute_p95_ms(check_times_ms)
    min_t = min(check_times_ms) if n else 0.0
    max_t = max(check_times_ms) if n else 0.0
    avg_t = (sum(check_times_ms) / n) if n else 0.0
    sps = (1000.0 / total_solve_ms) if total_solve_ms > 0 else 0.0
    return SolveResult(
        status=status,
        optimal=optimal,
        lo=lo,
        hi=hi,
        algo=algo,
        strategy=strategy,
        feasible_calls=n,
        total_solve_ms=total_solve_ms,
        p95_check_ms=p95,
        min_check_ms=min_t,
        max_check_ms=max_t,
        avg_check_ms=avg_t,
        solves_per_sec=sps,
        peak_mem_kb=peak_mem_kb,
        trace=trace,
        trace_truncated=trace_truncated,
        reason=reason,
        capped_at=capped_at,
        extrapolated_probes=extrapolated_probes,
        extrapolated_ms=extrapolated_ms,
    )


def binary_search_min(
    lo: int,
    hi: int,
    feasible_fn: FeasibleFn,
    *,
    record_trace: bool = True,
    measure_memory: bool = False,
) -> SolveResult:
    """Find smallest x in [lo, hi] where feasible_fn(x) is True (F*T* predicate)."""
    if lo > hi:
        return _finalize(
            status="INVALID_INPUT",
            optimal=None,
            lo=lo,
            hi=hi,
            algo="binary_search",
            strategy="min_feasible_floor_mid",
            check_times_ms=[],
            total_solve_ms=0.0,
            peak_mem_kb=None,
            trace=[],
            reason=f"Invalid search bounds: LO ({lo}) > HI ({hi}).",
        )

    started_trace_mem = False
    if measure_memory and not tracemalloc.is_tracing():
        tracemalloc.start()
        started_trace_mem = True
    elif measure_memory:
        tracemalloc.reset_peak()

    check_times: list[float] = []
    trace: list[ProbeRecord] = []
    t_total_start = time.perf_counter_ns()

    # Pre-check upper bound to guarantee loop invariant: feasible(hi) == True.
    t0 = time.perf_counter_ns()
    hi_ok, hi_detail, hi_meta = _unpack_check(feasible_fn(hi))
    hi_ms = (time.perf_counter_ns() - t0) / 1_000_000.0
    check_times.append(hi_ms)

    if record_trace:
        trace.append(
            ProbeRecord(
                step=1,
                lo=lo,
                hi=hi,
                mid=hi,
                feasible=hi_ok,
                check_ms=round(hi_ms, 6),
                remaining_range=hi - lo + 1,
                action="precheck_hi_ok" if hi_ok else "precheck_hi_infeasible",
                detail=hi_detail or ("Upper bound is feasible; invariant established." if hi_ok else "Upper bound itself is infeasible."),
                meta=hi_meta,
            )
        )

    if not hi_ok:
        total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
        peak_kb = None
        if measure_memory:
            _, peak = tracemalloc.get_traced_memory()
            peak_kb = peak / 1024.0
            if started_trace_mem:
                tracemalloc.stop()
        return _finalize(
            status="INFEASIBLE",
            optimal=None,
            lo=lo,
            hi=hi,
            algo="binary_search",
            strategy="min_feasible_floor_mid",
            check_times_ms=check_times,
            total_solve_ms=total_ms,
            peak_mem_kb=peak_kb,
            trace=trace,
            reason=hi_detail or f"Even upper bound HI={hi} is infeasible.",
        )

    cur_lo, cur_hi = lo, hi
    step = 1
    while cur_lo < cur_hi:
        step += 1
        mid = cur_lo + (cur_hi - cur_lo) // 2
        t0 = time.perf_counter_ns()
        ok, detail, meta = _unpack_check(feasible_fn(mid))
        dt_ms = (time.perf_counter_ns() - t0) / 1_000_000.0
        check_times.append(dt_ms)

        prev_lo, prev_hi = cur_lo, cur_hi
        if ok:
            cur_hi = mid
            action = "hi = mid"
        else:
            cur_lo = mid + 1
            action = "lo = mid + 1"

        if record_trace:
            trace.append(
                ProbeRecord(
                    step=step,
                    lo=prev_lo,
                    hi=prev_hi,
                    mid=mid,
                    feasible=ok,
                    check_ms=round(dt_ms, 6),
                    remaining_range=cur_hi - cur_lo + 1,
                    action=action,
                    detail=detail,
                    meta=meta,
                )
            )

    total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
    peak_kb = None
    if measure_memory:
        _, peak = tracemalloc.get_traced_memory()
        peak_kb = peak / 1024.0
        if started_trace_mem:
            tracemalloc.stop()

    return _finalize(
        status="OPTIMAL",
        optimal=cur_lo,
        lo=lo,
        hi=hi,
        algo="binary_search",
        strategy="min_feasible_floor_mid",
        check_times_ms=check_times,
        total_solve_ms=total_ms,
        peak_mem_kb=peak_kb,
        trace=trace,
        reason=f"Converged on exact minimum feasible value x* = {cur_lo}.",
    )


def binary_search_max(
    lo: int,
    hi: int,
    feasible_fn: FeasibleFn,
    *,
    record_trace: bool = True,
    measure_memory: bool = False,
) -> SolveResult:
    """Find largest x in [lo, hi] where feasible_fn(x) is True (T*F* predicate).

    Built into the generic core for future App #3 (Corridor Infrastructure Spacing).
    """
    if lo > hi:
        return _finalize(
            status="INVALID_INPUT",
            optimal=None,
            lo=lo,
            hi=hi,
            algo="binary_search",
            strategy="max_feasible_ceil_mid",
            check_times_ms=[],
            total_solve_ms=0.0,
            peak_mem_kb=None,
            trace=[],
            reason=f"Invalid search bounds: LO ({lo}) > HI ({hi}).",
        )

    started_trace_mem = False
    if measure_memory and not tracemalloc.is_tracing():
        tracemalloc.start()
        started_trace_mem = True
    elif measure_memory:
        tracemalloc.reset_peak()

    check_times: list[float] = []
    trace: list[ProbeRecord] = []
    t_total_start = time.perf_counter_ns()

    t0 = time.perf_counter_ns()
    lo_ok, lo_detail, lo_meta = _unpack_check(feasible_fn(lo))
    lo_ms = (time.perf_counter_ns() - t0) / 1_000_000.0
    check_times.append(lo_ms)

    if record_trace:
        trace.append(
            ProbeRecord(
                step=1,
                lo=lo,
                hi=hi,
                mid=lo,
                feasible=lo_ok,
                check_ms=round(lo_ms, 6),
                remaining_range=hi - lo + 1,
                action="precheck_lo_ok" if lo_ok else "precheck_lo_infeasible",
                detail=lo_detail or ("Lower bound is feasible; invariant established." if lo_ok else "Lower bound itself is infeasible."),
                meta=lo_meta,
            )
        )

    if not lo_ok:
        total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
        peak_kb = None
        if measure_memory:
            _, peak = tracemalloc.get_traced_memory()
            peak_kb = peak / 1024.0
            if started_trace_mem:
                tracemalloc.stop()
        return _finalize(
            status="INFEASIBLE",
            optimal=None,
            lo=lo,
            hi=hi,
            algo="binary_search",
            strategy="max_feasible_ceil_mid",
            check_times_ms=check_times,
            total_solve_ms=total_ms,
            peak_mem_kb=peak_kb,
            trace=trace,
            reason=lo_detail or f"Even lower bound LO={lo} is infeasible.",
        )

    cur_lo, cur_hi = lo, hi
    step = 1
    while cur_lo < cur_hi:
        step += 1
        # Upper-mid avoids infinite loop when cur_hi == cur_lo + 1 and cur_lo = mid.
        mid = cur_lo + (cur_hi - cur_lo + 1) // 2
        t0 = time.perf_counter_ns()
        ok, detail, meta = _unpack_check(feasible_fn(mid))
        dt_ms = (time.perf_counter_ns() - t0) / 1_000_000.0
        check_times.append(dt_ms)

        prev_lo, prev_hi = cur_lo, cur_hi
        if ok:
            cur_lo = mid
            action = "lo = mid"
        else:
            cur_hi = mid - 1
            action = "hi = mid - 1"

        if record_trace:
            trace.append(
                ProbeRecord(
                    step=step,
                    lo=prev_lo,
                    hi=prev_hi,
                    mid=mid,
                    feasible=ok,
                    check_ms=round(dt_ms, 6),
                    remaining_range=cur_hi - cur_lo + 1,
                    action=action,
                    detail=detail,
                    meta=meta,
                )
            )

    total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
    peak_kb = None
    if measure_memory:
        _, peak = tracemalloc.get_traced_memory()
        peak_kb = peak / 1024.0
        if started_trace_mem:
            tracemalloc.stop()

    return _finalize(
        status="OPTIMAL",
        optimal=cur_lo,
        lo=lo,
        hi=hi,
        algo="binary_search",
        strategy="max_feasible_ceil_mid",
        check_times_ms=check_times,
        total_solve_ms=total_ms,
        peak_mem_kb=peak_kb,
        trace=trace,
        reason=f"Converged on exact maximum feasible value x* = {cur_lo}.",
    )


def exponential_search_min(
    lo: int,
    hi: int,
    feasible_fn: FeasibleFn,
    *,
    record_trace: bool = True,
    measure_memory: bool = False,
) -> SolveResult:
    """Galloping (Exponential) Search + Binary Search for smallest feasible x in [lo, hi].

    Runs in O(log(x* - lo + 1)) probes: beats plain binary search when tight lower bounds
    (like ceil(sum/D)) place x* close to LO, while staying strictly exact across wide ranges.
    """
    if lo > hi:
        return _finalize(
            status="INVALID_INPUT",
            optimal=None,
            lo=lo,
            hi=hi,
            algo="exponential_search",
            strategy="min_feasible_gallop_then_floor_mid",
            check_times_ms=[],
            total_solve_ms=0.0,
            peak_mem_kb=None,
            trace=[],
            reason=f"Invalid search bounds: LO ({lo}) > HI ({hi}).",
        )

    started_trace_mem = False
    if measure_memory and not tracemalloc.is_tracing():
        tracemalloc.start()
        started_trace_mem = True
    elif measure_memory:
        tracemalloc.reset_peak()

    check_times: list[float] = []
    trace: list[ProbeRecord] = []
    t_total_start = time.perf_counter_ns()

    def _probe(x: int) -> tuple[bool, str, dict[str, Any], float]:
        t0 = time.perf_counter_ns()
        ok, detail, meta = _unpack_check(feasible_fn(x))
        dt_ms = (time.perf_counter_ns() - t0) / 1_000_000.0
        check_times.append(dt_ms)
        return ok, detail, meta, dt_ms

    def _finish_mem() -> float | None:
        if not measure_memory:
            return None
        _, peak = tracemalloc.get_traced_memory()
        if started_trace_mem:
            tracemalloc.stop()
        return peak / 1024.0

    # Step 1: check LO first (wins in 1 call when tight auto-LO is already optimal!)
    step = 1
    ok, detail, meta, dt_ms = _probe(lo)
    if record_trace:
        trace.append(
            ProbeRecord(
                step=step,
                lo=lo,
                hi=hi,
                mid=lo,
                feasible=ok,
                check_ms=round(dt_ms, 6),
                remaining_range=1 if ok else (hi - lo),
                action="found_at_lo" if ok else "gallop_start",
                detail=detail or ("Lower bound itself is feasible!" if ok else "Starting exponential gallop from LO."),
                meta=meta,
            )
        )
    if ok:
        total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
        return _finalize(
            status="OPTIMAL",
            optimal=lo,
            lo=lo,
            hi=hi,
            algo="exponential_search",
            strategy="min_feasible_gallop_then_floor_mid",
            check_times_ms=check_times,
            total_solve_ms=total_ms,
            peak_mem_kb=_finish_mem(),
            trace=trace,
            reason=f"Exact minimum found immediately at lower bound LO = {lo}.",
        )

    if lo == hi:
        total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
        return _finalize(
            status="INFEASIBLE",
            optimal=None,
            lo=lo,
            hi=hi,
            algo="exponential_search",
            strategy="min_feasible_gallop_then_floor_mid",
            check_times_ms=check_times,
            total_solve_ms=total_ms,
            peak_mem_kb=_finish_mem(),
            trace=trace,
            reason=detail or f"Single-element range [{lo}, {hi}] is infeasible.",
        )

    # Phase 1: exponential gallop to bracket x* in (prev_fail, cand]
    prev_fail = lo
    offset = 1
    bracket_hi: int | None = None
    while prev_fail < hi:
        cand = min(hi, lo + offset)
        step += 1
        ok, detail, meta, dt_ms = _probe(cand)
        if record_trace:
            trace.append(
                ProbeRecord(
                    step=step,
                    lo=prev_fail + 1,
                    hi=cand if ok else hi,
                    mid=cand,
                    feasible=ok,
                    check_ms=round(dt_ms, 6),
                    remaining_range=(cand - prev_fail) if ok else (hi - cand),
                    action="bracket_found" if ok else f"gallop +{offset * 2}",
                    detail=detail,
                    meta=meta,
                )
            )
        if ok:
            bracket_hi = cand
            break
        prev_fail = cand
        offset *= 2

    if bracket_hi is None:
        total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
        return _finalize(
            status="INFEASIBLE",
            optimal=None,
            lo=lo,
            hi=hi,
            algo="exponential_search",
            strategy="min_feasible_gallop_then_floor_mid",
            check_times_ms=check_times,
            total_solve_ms=total_ms,
            peak_mem_kb=_finish_mem(),
            trace=trace,
            reason=detail or f"Even upper bound HI={hi} is infeasible.",
        )

    # Phase 2: floor-mid binary search inside [prev_fail + 1, bracket_hi]
    cur_lo = prev_fail + 1
    cur_hi = bracket_hi
    while cur_lo < cur_hi:
        step += 1
        mid = cur_lo + (cur_hi - cur_lo) // 2
        ok, detail, meta, dt_ms = _probe(mid)
        prev_lo, prev_hi = cur_lo, cur_hi
        if ok:
            cur_hi = mid
            action = "hi = mid"
        else:
            cur_lo = mid + 1
            action = "lo = mid + 1"
        if record_trace:
            trace.append(
                ProbeRecord(
                    step=step,
                    lo=prev_lo,
                    hi=prev_hi,
                    mid=mid,
                    feasible=ok,
                    check_ms=round(dt_ms, 6),
                    remaining_range=cur_hi - cur_lo + 1,
                    action=action,
                    detail=detail,
                    meta=meta,
                )
            )

    total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
    return _finalize(
        status="OPTIMAL",
        optimal=cur_lo,
        lo=lo,
        hi=hi,
        algo="exponential_search",
        strategy="min_feasible_gallop_then_floor_mid",
        check_times_ms=check_times,
        total_solve_ms=total_ms,
        peak_mem_kb=_finish_mem(),
        trace=trace,
        reason=f"Gallop + binary search converged on exact minimum x* = {cur_lo}.",
    )


def linear_scan_min(
    lo: int,
    hi: int,
    feasible_fn: FeasibleFn,
    *,
    max_probes: int | None = None,
    record_trace: bool = True,
    trace_limit: int = 200,
    known_optimal: int | None = None,
    measure_memory: bool = False,
) -> SolveResult:
    """Naive linear scan probing LO, LO+1, ... until feasible_fn(x) is True."""
    if lo > hi:
        return _finalize(
            status="INVALID_INPUT",
            optimal=None,
            lo=lo,
            hi=hi,
            algo="linear_scan",
            strategy="min_feasible_linear_up",
            check_times_ms=[],
            total_solve_ms=0.0,
            peak_mem_kb=None,
            trace=[],
            reason=f"Invalid search bounds: LO ({lo}) > HI ({hi}).",
        )

    started_trace_mem = False
    if measure_memory and not tracemalloc.is_tracing():
        tracemalloc.start()
        started_trace_mem = True
    elif measure_memory:
        tracemalloc.reset_peak()

    check_times: list[float] = []
    trace: list[ProbeRecord] = []
    truncated = False
    t_total_start = time.perf_counter_ns()

    limit = max_probes if max_probes is not None else (hi - lo + 1)
    for step_idx, x in enumerate(range(lo, hi + 1), start=1):
        if step_idx > limit:
            total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
            avg_ms = (sum(check_times) / len(check_times)) if check_times else 0.0
            est_probes = (known_optimal - lo + 1) if (known_optimal is not None and known_optimal >= lo) else (hi - lo + 1)
            est_ms = est_probes * avg_ms
            peak_kb = None
            if measure_memory:
                _, peak = tracemalloc.get_traced_memory()
                peak_kb = peak / 1024.0
                if started_trace_mem:
                    tracemalloc.stop()
            return _finalize(
                status="CAPPED",
                optimal=None,
                lo=lo,
                hi=hi,
                algo="linear_scan",
                strategy="min_feasible_linear_up",
                check_times_ms=check_times,
                total_solve_ms=total_ms,
                peak_mem_kb=peak_kb,
                trace=trace,
                trace_truncated=truncated,
                reason=f"Linear scan stopped at safety cap ({limit:,} probes) without reaching a feasible value.",
                capped_at=limit,
                extrapolated_probes=est_probes,
                extrapolated_ms=est_ms,
            )

        t0 = time.perf_counter_ns()
        ok, detail, meta = _unpack_check(feasible_fn(x))
        dt_ms = (time.perf_counter_ns() - t0) / 1_000_000.0
        check_times.append(dt_ms)

        if record_trace:
            if len(trace) < trace_limit:
                trace.append(
                    ProbeRecord(
                        step=step_idx,
                        lo=x,
                        hi=hi,
                        mid=x,
                        feasible=ok,
                        check_ms=round(dt_ms, 6),
                        remaining_range=hi - x + 1,
                        action="found_optimal" if ok else "x = x + 1",
                        detail=detail,
                        meta=meta,
                    )
                )
            else:
                truncated = True

        if ok:
            total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
            peak_kb = None
            if measure_memory:
                _, peak = tracemalloc.get_traced_memory()
                peak_kb = peak / 1024.0
                if started_trace_mem:
                    tracemalloc.stop()
            return _finalize(
                status="OPTIMAL",
                optimal=x,
                lo=lo,
                hi=hi,
                algo="linear_scan",
                strategy="min_feasible_linear_up",
                check_times_ms=check_times,
                total_solve_ms=total_ms,
                peak_mem_kb=peak_kb,
                trace=trace,
                trace_truncated=truncated,
                reason=f"Linear scan reached first feasible value x* = {x} after {step_idx:,} checks.",
            )

    total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
    peak_kb = None
    if measure_memory:
        _, peak = tracemalloc.get_traced_memory()
        peak_kb = peak / 1024.0
        if started_trace_mem:
            tracemalloc.stop()
    return _finalize(
        status="INFEASIBLE",
        optimal=None,
        lo=lo,
        hi=hi,
        algo="linear_scan",
        strategy="min_feasible_linear_up",
        check_times_ms=check_times,
        total_solve_ms=total_ms,
        peak_mem_kb=peak_kb,
        trace=trace,
        trace_truncated=truncated,
        reason=f"Exhausted [{lo}, {hi}] with no feasible value.",
    )


def linear_scan_max(
    lo: int,
    hi: int,
    feasible_fn: FeasibleFn,
    *,
    max_probes: int | None = None,
    record_trace: bool = True,
    trace_limit: int = 200,
) -> SolveResult:
    """Naive linear scan probing HI, HI-1, ... until feasible_fn(x) is True."""
    if lo > hi:
        return _finalize(
            status="INVALID_INPUT",
            optimal=None,
            lo=lo,
            hi=hi,
            algo="linear_scan",
            strategy="max_feasible_linear_down",
            check_times_ms=[],
            total_solve_ms=0.0,
            peak_mem_kb=None,
            trace=[],
            reason=f"Invalid search bounds: LO ({lo}) > HI ({hi}).",
        )

    check_times: list[float] = []
    trace: list[ProbeRecord] = []
    truncated = False
    t_total_start = time.perf_counter_ns()
    limit = max_probes if max_probes is not None else (hi - lo + 1)

    for step_idx, x in enumerate(range(hi, lo - 1, -1), start=1):
        if step_idx > limit:
            total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
            avg_ms = (sum(check_times) / len(check_times)) if check_times else 0.0
            return _finalize(
                status="CAPPED",
                optimal=None,
                lo=lo,
                hi=hi,
                algo="linear_scan",
                strategy="max_feasible_linear_down",
                check_times_ms=check_times,
                total_solve_ms=total_ms,
                peak_mem_kb=None,
                trace=trace,
                trace_truncated=truncated,
                reason=f"Linear scan stopped at safety cap ({limit:,} probes).",
                capped_at=limit,
                extrapolated_probes=hi - lo + 1,
                extrapolated_ms=(hi - lo + 1) * avg_ms,
            )

        t0 = time.perf_counter_ns()
        ok, detail, meta = _unpack_check(feasible_fn(x))
        dt_ms = (time.perf_counter_ns() - t0) / 1_000_000.0
        check_times.append(dt_ms)
        if record_trace:
            if len(trace) < trace_limit:
                trace.append(
                    ProbeRecord(
                        step=step_idx,
                        lo=lo,
                        hi=x,
                        mid=x,
                        feasible=ok,
                        check_ms=round(dt_ms, 6),
                        remaining_range=x - lo + 1,
                        action="found_optimal" if ok else "x = x - 1",
                        detail=detail,
                        meta=meta,
                    )
                )
            else:
                truncated = True
        if ok:
            total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
            return _finalize(
                status="OPTIMAL",
                optimal=x,
                lo=lo,
                hi=hi,
                algo="linear_scan",
                strategy="max_feasible_linear_down",
                check_times_ms=check_times,
                total_solve_ms=total_ms,
                peak_mem_kb=None,
                trace=trace,
                trace_truncated=truncated,
                reason=f"Linear scan reached largest feasible value x* = {x} after {step_idx:,} checks.",
            )

    total_ms = (time.perf_counter_ns() - t_total_start) / 1_000_000.0
    return _finalize(
        status="INFEASIBLE",
        optimal=None,
        lo=lo,
        hi=hi,
        algo="linear_scan",
        strategy="max_feasible_linear_down",
        check_times_ms=check_times,
        total_solve_ms=total_ms,
        peak_mem_kb=None,
        trace=trace,
        trace_truncated=truncated,
        reason=f"Exhausted [{lo}, {hi}] with no feasible value.",
    )


def verify_monotonicity(
    lo: int,
    hi: int,
    feasible_fn: FeasibleFn,
    *,
    mode: Literal["min", "max"] = "min",
    max_samples: int = 500,
) -> dict[str, Any]:
    """Verify predicate transitions at most once (F*T* for min, T*F* for max)."""
    if lo > hi:
        return {"monotonic": False, "error": "lo > hi", "violations": [], "checked_count": 0, "exhaustive": False, "mode": mode}

    span = hi - lo + 1
    if span <= max_samples:
        xs = list(range(lo, hi + 1))
        exhaustive = True
    else:
        step = (span - 1) / (max_samples - 1)
        xs = sorted({lo + round(i * step) for i in range(max_samples)} | {lo, hi})
        exhaustive = False

    samples: list[dict[str, Any]] = []
    violations: list[dict[str, Any]] = []
    prev_ok: bool | None = None
    prev_x: int | None = None

    for x in xs:
        ok, detail, meta = _unpack_check(feasible_fn(x))
        samples.append({"x": x, "feasible": ok, "detail": detail, "meta": meta})
        if prev_ok is not None:
            if mode == "min" and prev_ok and not ok:
                violations.append({"from_x": prev_x, "to_x": x, "transition": "True -> False"})
            elif mode == "max" and not prev_ok and ok:
                violations.append({"from_x": prev_x, "to_x": x, "transition": "False -> True"})
        prev_ok = ok
        prev_x = x

    return {
        "monotonic": len(violations) == 0,
        "mode": mode,
        "checked_count": len(xs),
        "exhaustive": exhaustive,
        "violations": violations,
        "samples": samples,
    }


def build_efficiency_comparison(binary_res: SolveResult, linear_res: SolveResult) -> dict[str, Any]:
    """Compute exact speedup and check-reduction metrics comparing Binary vs Linear."""
    b_calls = binary_res.feasible_calls
    l_calls = linear_res.extrapolated_probes if (linear_res.status == "CAPPED" and linear_res.extrapolated_probes) else linear_res.feasible_calls
    l_ms = linear_res.extrapolated_ms if (linear_res.status == "CAPPED" and linear_res.extrapolated_ms is not None) else linear_res.total_solve_ms
    b_ms = binary_res.total_solve_ms

    check_reduction_pct = ((l_calls - b_calls) / l_calls * 100.0) if l_calls > 0 else 0.0
    check_speedup = (l_calls / b_calls) if b_calls > 0 else 0.0
    time_speedup = (l_ms / b_ms) if b_ms > 0 else 0.0
    exact_match = (
        binary_res.status == linear_res.status == "OPTIMAL"
        and binary_res.optimal == linear_res.optimal
    ) or (linear_res.status == "CAPPED")

    return {
        "binary_calls": b_calls,
        "linear_calls": l_calls,
        "linear_is_projected": linear_res.status == "CAPPED",
        "check_reduction_pct": round(check_reduction_pct, 2),
        "check_speedup_x": round(check_speedup, 2),
        "binary_ms": round(b_ms, 4),
        "linear_ms": round(l_ms, 4),
        "time_speedup_x": round(time_speedup, 2),
        "exact_match": exact_match,
    }
