"""Tests for synthetic generators, target percentile accuracy, and anomaly detection."""

from __future__ import annotations

from backend.algo.generator import generate_parcels, generate_target_percentile_dataset
from backend.algo.manifest import detect_anomalies


def test_generate_parcels_distributions():
    for dist in ("uniform", "skewed_outliers", "bimodal", "normal_like", "duplicates", "identical"):
        items = generate_parcels(40, distribution=dist, min_w=5, max_w=45, seed=7)
        assert len(items) == 40
        assert all(isinstance(p["weight"], int) and p["weight"] > 0 for p in items)

    asc = generate_parcels(25, distribution="uniform", sorted_mode="asc", seed=9)
    assert [p["weight"] for p in asc] == sorted(p["weight"] for p in asc)


def test_target_percentile_accuracy_1_50_99():
    for pct in (0.01, 0.50, 0.99):
        ds = generate_target_percentile_dataset(item_count=5000, range_lo=1, range_hi=1_000_000, pct=pct, seed=42)
        assert ds["actual_x"] is not None
        assert abs(ds["actual_pct"] - pct) <= 0.02, f"Expected ~{pct}, got {ds['actual_pct']}"


def test_anomaly_detector_flags_outliers_duplicates_and_invalid():
    parcels = [
        {"parcel_id": "P1", "weight": 10},
        {"parcel_id": "P2", "weight": 12},
        {"parcel_id": "P3", "weight": 11},
        {"parcel_id": "P4", "weight": 10},
        {"parcel_id": "P5", "weight": 13},
        {"parcel_id": "P6", "weight": 11},
        {"parcel_id": "P7", "weight": 500},  # extreme outlier
        {"parcel_id": "P1", "weight": 0},    # duplicate + zero
        {"parcel_id": "P9", "weight": -4},   # invalid negative
    ]
    report = detect_anomalies(parcels)
    assert report["healthy"] is False
    assert report["outlier_count"] >= 1
    assert report["duplicate_id_count"] == 1
    assert report["zero_weight_count"] == 1
    assert report["invalid_count"] == 1
