"""Synthetic parcel dataset generators (deterministic seeded RNG)."""

from __future__ import annotations

import math
import random
from typing import Any

from .manifest import manifest_feasible_fast
from .solver import binary_search_min

ZONES = ("North", "East", "South", "West")
PRIORITIES = ("Standard", "Standard", "Standard", "Express", "Same Day")


def generate_parcels(
    count: int,
    *,
    distribution: str = "uniform",
    min_w: int = 5,
    max_w: int = 50,
    seed: int = 42,
    sorted_mode: str = "unsorted",
) -> list[dict[str, Any]]:
    """Generate realistic parcel manifests with configurable distributions."""
    if count <= 0:
        return []
    min_w = max(1, int(min_w))
    max_w = max(min_w, int(max_w))
    rng = random.Random(seed)
    weights: list[int] = []

    if distribution == "identical":
        val = (min_w + max_w) // 2
        weights = [val] * count
    elif distribution == "skewed_outliers":
        heavy_count = max(1, count // 20)
        normal_max = max(min_w, min_w + (max_w - min_w) // 3)
        weights = [rng.randint(min_w, normal_max) for _ in range(count)]
        for idx in rng.sample(range(count), k=min(heavy_count, count)):
            weights[idx] = rng.randint(max_w * 3, max_w * 6)
    elif distribution == "bimodal":
        low_hi = max(min_w, min_w + (max_w - min_w) // 4)
        high_lo = max(low_hi, max_w - (max_w - min_w) // 4)
        for _ in range(count):
            if rng.random() < 0.65:
                weights.append(rng.randint(min_w, low_hi))
            else:
                weights.append(rng.randint(high_lo, max_w))
    elif distribution == "normal_like":
        mu = (min_w + max_w) / 2.0
        sigma = max(1.0, (max_w - min_w) / 6.0)
        for _ in range(count):
            v = round(rng.gauss(mu, sigma))
            weights.append(max(min_w, min(max_w, v)))
    elif distribution == "duplicates":
        pool_size = max(2, min(5, max_w - min_w + 1))
        pool = [rng.randint(min_w, max_w) for _ in range(pool_size)]
        weights = [rng.choice(pool) for _ in range(count)]
    else:  # uniform
        weights = [rng.randint(min_w, max_w) for _ in range(count)]

    if sorted_mode == "asc":
        weights.sort()
    elif sorted_mode == "desc":
        weights.sort(reverse=True)

    return [
        {
            "seq": i,
            "parcel_id": f"PRC-{i + 1:05d}",
            "weight": w,
            "zone": ZONES[i % len(ZONES)],
            "priority": rng.choice(PRIORITIES),
        }
        for i, w in enumerate(weights)
    ]


def generate_target_percentile_dataset(
    *,
    item_count: int = 50_000,
    range_lo: int = 1,
    range_hi: int = 1_000_000,
    pct: float = 0.50,
    seed: int = 42,
) -> dict[str, Any]:
    """Build a realistic manifest where true x* lands right near `pct` of [range_lo, range_hi].

    Uses balanced small parcels (NO single giant parcel shortcut!) so every feasibility
    check honestly scans the manifest.
    """
    rng = random.Random(seed)
    target = max(range_lo, min(range_hi, round(range_lo + (range_hi - range_lo) * pct)))

    # Pick D and mean parcel weight so ceil(total / D) ≈ target with zero giant outliers.
    if target >= 500_000:
        days = 10
    elif target >= 100_000:
        days = 50
    elif target >= 10_000:
        days = 1_000
    elif target >= 1_000:
        days = min(item_count, 500)
    else:
        days = min(item_count, max(1, math.ceil(item_count / 2)))

    total_goal = target * days
    avg_w = total_goal / item_count

    if avg_w >= 2.0:
        low_w = max(1, int(avg_w * 0.5))
        high_w = max(low_w + 1, int(avg_w * 1.5))
        weights = [rng.randint(low_w, high_w) for _ in range(item_count)]
        # Adjust D once to nail target as closely as possible without artificial outliers.
        total_w = sum(weights)
        days = max(1, min(item_count, round(total_w / target)))
        # Ensure sum / D slightly below target so greedy packing overhead hits near target.
        scale = (target * days) / max(1, total_w)
        if abs(scale - 1.0) > 0.01:
            weights = [max(1, min(target, round(w * scale))) for w in weights]
    else:
        # Very small range_hi relative to M (e.g. R=100, M=50,000): use tiny weights + bottleneck at end.
        # Keep weights small so the bottleneck at the tail still forces scanning all M items!
        days = item_count
        weights = [max(1, min(target, rng.randint(1, max(1, target - 1)))) for _ in range(item_count)]
        if target >= 1 and item_count > 0:
            weights[-1] = target

    # Compute exact ground-truth x* using binary search (no guessing!).
    res = binary_search_min(
        range_lo,
        range_hi,
        lambda cap: manifest_feasible_fast(weights, days, cap),
        record_trace=False,
    )
    actual_x = res.optimal
    actual_pct = ((actual_x - range_lo) / max(1, range_hi - range_lo)) if actual_x is not None else None

    return {
        "weights": weights,
        "days": days,
        "range_lo": range_lo,
        "range_hi": range_hi,
        "target_pct": pct,
        "target_x": target,
        "actual_x": actual_x,
        "actual_pct": round(actual_pct, 5) if actual_pct is not None else None,
        "parcel_count": len(weights),
        "min_weight": min(weights),
        "max_weight": max(weights),
        "total_weight": sum(weights),
        "seed": seed,
    }
