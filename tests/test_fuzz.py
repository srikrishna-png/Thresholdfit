"""Randomized differential fuzz testing: 1,000 manifests verified against linear scan + proof."""

from __future__ import annotations

from backend.algo.edge_cases import run_fuzz_test


def test_fuzz_1000_random_manifests():
    report = run_fuzz_test(num_cases=1000, seed=20261224, max_len=35, max_weight=120)
    assert report["all_passed"] is True, f"Fuzz failures: {report['failures']}"
    assert report["non_monotonic_count"] == 0
    assert report["passed"] == 1000
    assert report["total_binary_calls"] < report["total_linear_calls"]
