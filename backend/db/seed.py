"""Idempotent database seeder — realistic demo batches + optional 50k local benchmark batch."""

from __future__ import annotations

from typing import Any

from pymongo.database import Database

from backend.algo.generator import generate_parcels, generate_target_percentile_dataset
from backend.algo.manifest import solve_manifest

from .repositories import create_batch_with_parcels, get_batch, load_batch_weights_and_bounds, save_run
from .schema import ensure_schema


def _spec_batches() -> list[dict[str, Any]]:
    return [
        {
            "batch_id": "batch-spec-sample-1",
            "name": "Spec Sample 1 (Classic)",
            "source": "seed",
            "distribution": "manual",
            "default_days": 3,
            "description": "Exact assignment sample: [10, 20, 30, 40, 50], D=3 -> x*=60.",
            "parcels": [
                {"seq": 0, "parcel_id": "PRC-00001", "weight": 10, "zone": "North", "priority": "Standard"},
                {"seq": 1, "parcel_id": "PRC-00002", "weight": 20, "zone": "East", "priority": "Express"},
                {"seq": 2, "parcel_id": "PRC-00003", "weight": 30, "zone": "South", "priority": "Standard"},
                {"seq": 3, "parcel_id": "PRC-00004", "weight": 40, "zone": "West", "priority": "Same Day"},
                {"seq": 4, "parcel_id": "PRC-00005", "weight": 50, "zone": "North", "priority": "Standard"},
            ],
        },
        {
            "batch_id": "batch-order-trap",
            "name": "Order Trap [20, 50, 20]",
            "source": "seed",
            "distribution": "manual",
            "default_days": 2,
            "description": "Order preservation proof: D=2 needs x*=70 ([20+50], [20]); wrongly sorting gives 50!",
            "parcels": [
                {"seq": 0, "parcel_id": "TRP-00001", "weight": 20, "zone": "North", "priority": "Express"},
                {"seq": 1, "parcel_id": "TRP-00002", "weight": 50, "zone": "East", "priority": "Standard"},
                {"seq": 2, "parcel_id": "TRP-00003", "weight": 20, "zone": "South", "priority": "Standard"},
            ],
        },
        {
            "batch_id": "batch-morning-express",
            "name": "Morning Express Hub (60)",
            "source": "seed",
            "distribution": "uniform",
            "default_days": 5,
            "description": "Balanced morning dispatch manifest — great for Truck Cargo Planner.",
            "parcels": generate_parcels(60, distribution="uniform", min_w=5, max_w=45, seed=101),
        },
        {
            "batch_id": "batch-heavy-outliers",
            "name": "Heavy Freight Outliers (120)",
            "source": "seed",
            "distribution": "skewed_outliers",
            "default_days": 6,
            "description": "95% small boxes + 5% oversized freight — demonstrates bottleneck & anomaly checks.",
            "parcels": generate_parcels(120, distribution="skewed_outliers", min_w=10, max_w=40, seed=202),
        },
        {
            "batch_id": "batch-balanced-retail",
            "name": "Balanced Retail Batch (500)",
            "source": "seed",
            "distribution": "normal_like",
            "default_days": 10,
            "description": "500 regional e-commerce parcels for smooth x* vs. D sensitivity curves.",
            "parcels": generate_parcels(500, distribution="normal_like", min_w=5, max_w=60, seed=303),
        },
        {
            "batch_id": "batch-warehouse-surge",
            "name": "Warehouse Surge Stress (5,000)",
            "source": "seed",
            "distribution": "bimodal",
            "default_days": 25,
            "description": "Large 5,000-parcel bimodal surge showing real MongoDB load vs. compute time split.",
            "parcels": generate_parcels(5000, distribution="bimodal", min_w=5, max_w=100, seed=404),
        },
    ]


def seed_demo_data(db: Database, *, seed_initial_runs: bool = True) -> dict[str, Any]:
    ensure_schema(db, force=True)
    created: list[str] = []
    skipped: list[str] = []

    for spec in _spec_batches():
        if get_batch(db, spec["batch_id"]) is None:
            create_batch_with_parcels(
                db,
                batch_id=spec["batch_id"],
                name=spec["name"],
                parcels=spec["parcels"],
                source=spec["source"],
                distribution=spec["distribution"],
                default_days=spec["default_days"],
                description=spec["description"],
            )
            created.append(spec["batch_id"])
        else:
            skipped.append(spec["batch_id"])

    runs_created = 0
    if seed_initial_runs and db["optimization_runs"].count_documents({}) == 0:
        starter_specs = [
            ("batch-spec-sample-1", 3, 50, 150, True),
            ("batch-morning-express", 5, None, None, True),
            ("batch-heavy-outliers", 6, None, None, True),
            ("batch-balanced-retail", 10, None, None, False),
        ]
        for bid, days, lo_ov, hi_ov, cmp_lin in starter_specs:
            batch, weights, meta, _, db_ms = load_batch_weights_and_bounds(db, bid, include_meta=True)
            if not batch:
                continue
            out = solve_manifest(
                weights,
                days,
                lo_override=lo_ov,
                hi_override=hi_ov,
                compare_linear=cmp_lin,
                max_linear_probes=10_000,
                parcels_meta=meta,
            )
            res = out["result"]
            comp = out.get("comparison")
            save_run(
                db,
                {
                    "engine": "manifest",
                    "batch_id": bid,
                    "batch_name": batch["name"],
                    "batch_version": batch["version"],
                    "parcel_count": len(weights),
                    "days_limit": days,
                    "algorithm": "binary_search",
                    "status": out["status"],
                    "lo": out["bounds"]["used_lo"],
                    "hi": out["bounds"]["used_hi"],
                    "optimal_capacity": out["optimal"],
                    "feasible_calls": res["feasible_calls"],
                    "linear_calls": comp["linear_calls"] if comp else None,
                    "check_reduction_pct": comp["check_reduction_pct"] if comp else None,
                    "check_speedup_x": comp["check_speedup_x"] if comp else None,
                    "db_load_ms": db_ms,
                    "compute_ms": res["total_solve_ms"],
                    "total_solve_ms": round(db_ms + res["total_solve_ms"], 4),
                    "p95_check_ms": res["p95_check_ms"],
                    "solves_per_sec": res["solves_per_sec"],
                    "utilization_pct": out["day_plan"]["utilization_pct"] if out.get("day_plan") else 0.0,
                    "total_slack": out["day_plan"]["total_slack"] if out.get("day_plan") else 0,
                    "proof": out.get("proof"),
                    "comparison": comp,
                    "trace": res["trace"],
                    "linear_trace": out["linear_result"]["trace"][:200] if out.get("linear_result") else None,
                    "monotonicity": out.get("monotonicity"),
                    "day_plan": out.get("day_plan"),
                    "bounds": out.get("bounds"),
                    "theoretical_max_probes": out.get("theoretical_max_probes"),
                    "reason": out.get("reason", ""),
                },
            )
            runs_created += 1

    return {"created_batches": created, "skipped_batches": skipped, "runs_created": runs_created}


def seed_50k_benchmark_batch(db: Database, *, pct: float = 0.50) -> dict[str, Any]:
    """On-demand local 50k benchmark batch generator (NOT called on startup)."""
    ensure_schema(db)
    pct_label = int(round(pct * 100))
    bid = f"batch-bench-50k-{pct_label}pct"
    existing = get_batch(db, bid)
    if existing:
        return {"created": False, "batch": existing}

    ds = generate_target_percentile_dataset(item_count=50_000, range_lo=1, range_hi=1_000_000, pct=pct, seed=42)
    parcels = [
        {"seq": i, "parcel_id": f"BM-{i + 1:05d}", "weight": w, "zone": ("North", "East", "South", "West")[i % 4], "priority": "Standard"}
        for i, w in enumerate(ds["weights"])
    ]
    batch = create_batch_with_parcels(
        db,
        batch_id=bid,
        name=f"Benchmark 50k ({pct_label}% -> x*={ds['actual_x']:,})",
        parcels=parcels,
        source="benchmark_seed",
        distribution=f"target_{pct_label}pct",
        default_days=ds["days"],
        description=f"50,000 balanced parcels; verified x*={ds['actual_x']:,} (~{pct_label}% of [1, 1,000,000]).",
    )
    return {"created": True, "batch": batch, "actual_x": ds["actual_x"]}


if __name__ == "__main__":
    from .connection import get_db

    summary = seed_demo_data(get_db())
    print("Seed summary:", summary)
