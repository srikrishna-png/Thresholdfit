"""Engine registry — App #1 active now; Apps #2 and #3 plug in cleanly later."""

from __future__ import annotations

from typing import Any

ENGINES: list[dict[str, Any]] = [
    {
        "id": "manifest",
        "name": "Manifest Capacity",
        "story": "Multi-Stop Delivery (Logistics)",
        "direction": "min",
        "strategy": "min_feasible_floor_mid",
        "check_complexity": "O(M)",
        "total_complexity": "O(M log(HI - LO))",
        "status": "active",
        "description": "Minimum truck capacity to carry an ordered parcel manifest within D delivery days.",
    },
    {
        "id": "worker_pool",
        "name": "Worker Pool Sizing",
        "story": "Batch-Queue Concurrency (Infra/Ops)",
        "direction": "min",
        "strategy": "min_feasible_floor_mid",
        "check_complexity": "O(M log k)",
        "total_complexity": "O(M log K log(HI - LO))",
        "status": "coming_soon",
        "description": "Minimum FIFO worker pool size to drain jobs before SLA deadline T using a min-heap.",
    },
    {
        "id": "corridor",
        "name": "Corridor Spacing",
        "story": "Infrastructure Placement (Planning)",
        "direction": "max",
        "strategy": "max_feasible_ceil_mid",
        "check_complexity": "O(M)",
        "total_complexity": "O(M log(HI - LO))",
        "status": "coming_soon",
        "description": "Maximum minimum distance between K chargers/sensors along candidate positions.",
    },
]


def get_engine(engine_id: str) -> dict[str, Any] | None:
    return next((e for e in ENGINES if e["id"] == engine_id), None)
