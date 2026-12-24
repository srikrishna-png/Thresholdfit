"""Unit tests for the generic Binary Search on Answer & Linear Scan solver."""

from __future__ import annotations

import math

from backend.algo.solver import (
    binary_search_max,
    binary_search_min,
    build_efficiency_comparison,
    compute_p95_ms,
    exponential_search_min,
    linear_scan_max,
    linear_scan_min,
    theoretical_max_probes,
    verify_monotonicity,
)


def test_binary_search_min_boundaries():
    for target in (1, 2, 50, 99, 100):
        res = binary_search_min(1, 100, lambda x, t=target: x >= t)
        assert res.status == "OPTIMAL"
        assert res.optimal == target
        assert res.feasible_calls <= theoretical_max_probes(1, 100)


def test_binary_search_min_single_element_range():
    res_ok = binary_search_min(7, 7, lambda x: x >= 7)
    assert res_ok.status == "OPTIMAL"
    assert res_ok.optimal == 7
    assert res_ok.feasible_calls == 1

    res_bad = binary_search_min(7, 7, lambda x: x >= 8)
    assert res_bad.status == "INFEASIBLE"
    assert res_bad.optimal is None
    assert res_bad.feasible_calls == 1


def test_binary_search_min_infeasible_fast_fail():
    res = binary_search_min(1, 1_000_000, lambda x: False)
    assert res.status == "INFEASIBLE"
    assert res.optimal is None
    assert res.feasible_calls == 1


def test_binary_search_min_invalid_bounds():
    res = binary_search_min(10, 5, lambda x: True)
    assert res.status == "INVALID_INPUT"
    assert res.optimal is None
    assert res.feasible_calls == 0


def test_binary_search_max_corridor_and_edges():
    # Exact check of spec Exercise: positions [0, 2, 5, 9, 14, 20], K = 3 -> x* = 9
    positions = [0, 2, 5, 9, 14, 20]

    def can_place(dist: int) -> bool:
        placed = 1
        last = positions[0]
        for p in positions[1:]:
            if p - last >= dist:
                placed += 1
                last = p
                if placed == 3:
                    return True
        return False

    b = binary_search_max(1, 20, can_place)
    l = linear_scan_max(1, 20, can_place)
    assert b.status == "OPTIMAL" and b.optimal == 9
    assert l.status == "OPTIMAL" and l.optimal == 9

    # Adjacent hi == lo + 1 loop termination safety
    for target in (1, 2, 19, 20):
        res = binary_search_max(1, 20, lambda x, t=target: x <= t)
        assert res.status == "OPTIMAL" and res.optimal == target

    inf = binary_search_max(5, 20, lambda x: x <= 4)
    assert inf.status == "INFEASIBLE" and inf.feasible_calls == 1


def test_linear_scan_cap_and_extrapolation():
    res = linear_scan_min(1, 1_000_000, lambda x: x >= 500_000, max_probes=50, known_optimal=500_000)
    assert res.status == "CAPPED"
    assert res.optimal is None
    assert res.feasible_calls == 50
    assert res.capped_at == 50
    assert res.extrapolated_probes == 500_000
    assert res.extrapolated_ms is not None and res.extrapolated_ms >= 0


def test_compute_p95_nearest_rank():
    times = [float(i) for i in range(1, 21)]
    # ceil(0.95 * 20) - 1 = 19 - 1 = 18 -> value 19.0
    assert compute_p95_ms(times) == 19.0
    assert compute_p95_ms(list(reversed(times))) == 19.0
    assert compute_p95_ms([]) == 0.0


def test_verify_monotonicity_passes_and_catches_bug():
    good = verify_monotonicity(1, 20, lambda x: x >= 11, mode="min")
    assert good["monotonic"] is True
    assert good["exhaustive"] is True
    assert good["violations"] == []

    bad_table = {1: False, 2: False, 3: True, 4: False, 5: True, 6: True}
    bad = verify_monotonicity(1, 6, lambda x: bad_table[x], mode="min")
    assert bad["monotonic"] is False
    assert bad["violations"] == [{"from_x": 3, "to_x": 4, "transition": "True -> False"}]

    bad_max = verify_monotonicity(1, 6, lambda x: bad_table[x], mode="max")
    assert bad_max["monotonic"] is False
    assert len(bad_max["violations"]) >= 1


def test_large_range_no_overflow():
    target = 7_381_920_451_234
    hi = 10_000_000_000_000
    res = binary_search_min(1, hi, lambda x: x >= target)
    assert res.status == "OPTIMAL"
    assert res.optimal == target
    assert res.feasible_calls <= math.ceil(math.log2(hi)) + 1


def test_efficiency_comparison():
    b = binary_search_min(50, 150, lambda x: x >= 60)
    l = linear_scan_min(50, 150, lambda x: x >= 60)
    comp = build_efficiency_comparison(b, l)
    assert comp["exact_match"] is True
    assert comp["linear_calls"] == 11  # 50..60 inclusive!
    assert comp["binary_calls"] == b.feasible_calls


def test_exponential_search_min_and_tight_lo_win():
    # Exact 1-call win when x* == LO
    at_lo = exponential_search_min(100, 1_000_000, lambda x: x >= 100)
    assert at_lo.status == "OPTIMAL" and at_lo.optimal == 100 and at_lo.feasible_calls == 1

    # Beats plain binary search when tight lower bound puts x* close to LO
    tight = exponential_search_min(100, 1_000_000, lambda x: x >= 106)
    bin_r = binary_search_min(100, 1_000_000, lambda x: x >= 106)
    assert tight.status == "OPTIMAL" and tight.optimal == 106
    assert tight.feasible_calls < bin_r.feasible_calls

    for target in (1, 2, 50, 99, 100):
        res = exponential_search_min(1, 100, lambda x, t=target: x >= t)
        assert res.status == "OPTIMAL" and res.optimal == target

    assert exponential_search_min(1, 100, lambda x: False).status == "INFEASIBLE"
    assert exponential_search_min(10, 5, lambda x: True).status == "INVALID_INPUT"
    assert exponential_search_min(7, 7, lambda x: x >= 7).optimal == 7
    assert exponential_search_min(7, 7, lambda x: x >= 8).status == "INFEASIBLE"
