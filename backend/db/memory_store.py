"""Thread-safe in-memory fallback store used automatically when MongoDB is offline."""

from __future__ import annotations

import threading
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from backend.algo.generator import generate_parcels

_lock = threading.Lock()
_batches: dict[str, dict[str, Any]] = {}
_parcels: dict[str, list[dict[str, Any]]] = {}
_runs: list[dict[str, Any]] = []
_seeded = False


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _now_iso() -> str:
    return _now().isoformat()


def _demo_specs() -> list[dict[str, Any]]:
    return [
        {
            "batch_id": "batch-spec-sample-1",
            "name": "Spec Sample 1 (Classic)",
            "source": "seed",
            "distribution": "manual",
            "default_days": 3,
            "description": "Exact assignment sample: [10, 20, 30, 40, 50], D=3 → x*=60.",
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
    ]


def ensure_seeded() -> dict[str, Any]:
    global _seeded
    created: list[str] = []
    skipped: list[str] = []
    with _lock:
        for spec in _demo_specs():
            bid = spec["batch_id"]
            if bid in _batches:
                skipped.append(bid)
                continue
            plist = [
                {
                    "seq": i,
                    "parcel_id": str(p.get("parcel_id") or f"PRC-{i + 1:05d}"),
                    "weight": int(p["weight"]),
                    "zone": str(p.get("zone") or "General"),
                    "priority": str(p.get("priority") or "Standard"),
                }
                for i, p in enumerate(spec["parcels"])
            ]
            ws = [p["weight"] for p in plist]
            _batches[bid] = {
                "batch_id": bid,
                "name": spec["name"],
                "source": spec["source"],
                "distribution": spec["distribution"],
                "description": spec["description"],
                "default_days": spec["default_days"],
                "parcel_count": len(ws),
                "min_weight": min(ws) if ws else 0,
                "max_weight": max(ws) if ws else 0,
                "total_weight": sum(ws),
                "version": 1,
                "created_at": _now_iso(),
            }
            _parcels[bid] = plist
            created.append(bid)
        _seeded = True
    return {"created_batches": created, "skipped_batches": skipped, "runs_created": 0, "storage_mode": "memory"}


def _lazy_seed() -> None:
    if not _seeded:
        ensure_seeded()


def list_batches() -> list[dict[str, Any]]:
    _lazy_seed()
    with _lock:
        return sorted(_batches.values(), key=lambda b: b.get("created_at", ""), reverse=True)


def get_batch(batch_id: str) -> dict[str, Any] | None:
    _lazy_seed()
    with _lock:
        b = _batches.get(batch_id)
        return dict(b) if b else None


def get_batch_parcels_preview(batch_id: str, offset: int = 0, limit: int = 50) -> list[dict[str, Any]]:
    _lazy_seed()
    with _lock:
        rows = _parcels.get(batch_id, [])
        return [dict(r) for r in rows[max(0, offset) : max(0, offset) + max(1, min(limit, 500))]]


def create_batch_with_parcels(
    *,
    name: str,
    parcels: list[dict[str, Any]],
    source: str = "manual",
    distribution: str = "custom",
    default_days: int = 3,
    description: str = "",
    batch_id: str | None = None,
) -> dict[str, Any]:
    _lazy_seed()
    bid = batch_id or f"batch-{uuid.uuid4().hex[:10]}"
    plist = [
        {
            "seq": i,
            "parcel_id": str(p.get("parcel_id") or f"PRC-{i + 1:05d}"),
            "weight": int(p["weight"]),
            "zone": str(p.get("zone") or "General"),
            "priority": str(p.get("priority") or "Standard"),
        }
        for i, p in enumerate(parcels)
    ]
    ws = [p["weight"] for p in plist]
    doc = {
        "batch_id": bid,
        "name": name,
        "source": source,
        "distribution": distribution,
        "description": description,
        "default_days": max(1, int(default_days)),
        "parcel_count": len(ws),
        "min_weight": min(ws) if ws else 0,
        "max_weight": max(ws) if ws else 0,
        "total_weight": sum(ws),
        "version": 1,
        "created_at": _now_iso(),
    }
    with _lock:
        _batches[bid] = doc
        _parcels[bid] = plist
    return dict(doc)


def update_batch_with_parcels(
    batch_id: str,
    *,
    name: str,
    parcels: list[dict[str, Any]],
    default_days: int = 3,
    description: str = "",
    distribution: str = "manual",
) -> dict[str, Any] | None:
    _lazy_seed()
    with _lock:
        existing = _batches.get(batch_id)
        if existing is None:
            return None
        plist = [
            {
                "seq": i,
                "parcel_id": str(p.get("parcel_id") or f"PRC-{i + 1:05d}"),
                "weight": int(p["weight"]),
                "zone": str(p.get("zone") or "General"),
                "priority": str(p.get("priority") or "Standard"),
            }
            for i, p in enumerate(parcels)
        ]
        ws = [p["weight"] for p in plist]
        doc = {
            **existing,
            "name": name,
            "distribution": distribution,
            "description": description,
            "default_days": max(1, int(default_days)),
            "parcel_count": len(ws),
            "min_weight": min(ws) if ws else 0,
            "max_weight": max(ws) if ws else 0,
            "total_weight": sum(ws),
            "version": int(existing.get("version", 1)) + 1,
        }
        _batches[batch_id] = doc
        _parcels[batch_id] = plist
        return dict(doc)


def load_batch_weights_and_bounds(
    batch_id: str,
    *,
    include_meta: bool = True,
) -> tuple[dict[str, Any] | None, list[int], list[dict[str, Any]] | None, dict[str, Any], float]:
    _lazy_seed()
    with _lock:
        b = _batches.get(batch_id)
        if b is None:
            return None, [], None, {}, 0.0
        rows = _parcels.get(batch_id, [])
        weights = [int(r["weight"]) for r in rows]
        meta = [dict(r) for r in rows] if (include_meta and len(rows) <= 5000) else None
        agg = {
            "count": len(weights),
            "min_weight": min(weights) if weights else 0,
            "max_weight": max(weights) if weights else 0,
            "total_weight": sum(weights),
        }
        return dict(b), weights, meta, agg, 0.05


def delete_batch(batch_id: str) -> bool:
    _lazy_seed()
    with _lock:
        existed = batch_id in _batches
        _batches.pop(batch_id, None)
        _parcels.pop(batch_id, None)
        return existed


def save_run(run_payload: dict[str, Any]) -> dict[str, Any]:
    rid = run_payload.get("run_id") or f"run-{uuid.uuid4().hex[:10]}"
    doc = {**run_payload, "run_id": rid, "created_at": _now_iso()}
    with _lock:
        _runs.insert(0, doc)
        if len(_runs) > 150:
            _runs.pop()
    return dict(doc)


def list_runs(
    *,
    limit: int = 50,
    offset: int = 0,
    status: str | None = None,
    algorithm: str | None = None,
    batch_id: str | None = None,
) -> tuple[list[dict[str, Any]], int]:
    with _lock:
        filtered = [
            r
            for r in _runs
            if (not status or r.get("status") == status)
            and (not algorithm or r.get("algorithm") == algorithm)
            and (not batch_id or r.get("batch_id") == batch_id)
        ]
        total = len(filtered)
        sliced = filtered[max(0, offset) : max(0, offset) + max(1, min(limit, 200))]
        lean = [
            {k: v for k, v in r.items() if k not in ("trace", "linear_trace")}
            for r in sliced
        ]
        for item in lean:
            if isinstance(item.get("day_plan"), dict):
                item["day_plan"] = {k: v for k, v in item["day_plan"].items() if k != "days"}
        return lean, total


def get_run(run_id: str) -> dict[str, Any] | None:
    with _lock:
        for r in _runs:
            if r.get("run_id") == run_id:
                return dict(r)
    return None


def get_runs_by_ids(run_ids: list[str]) -> list[dict[str, Any]]:
    with _lock:
        by_id = {
            r["run_id"]: {k: v for k, v in r.items() if k not in ("trace", "linear_trace")}
            for r in _runs
            if r.get("run_id") in run_ids
        }
    return [by_id[rid] for rid in run_ids if rid in by_id]


def delete_run(run_id: str) -> bool:
    with _lock:
        before = len(_runs)
        _runs[:] = [r for r in _runs if r.get("run_id") != run_id]
        return len(_runs) < before


def get_analytics(range_key: str = "all") -> dict[str, Any]:
    now = _now()
    with _lock:
        filtered = []
        for r in _runs:
            if range_key in ("today", "7d", "30d") and r.get("created_at"):
                try:
                    dt = datetime.fromisoformat(str(r["created_at"]).replace("Z", "+00:00"))
                    days = 1 if range_key == "today" else 7 if range_key == "7d" else 30
                    if (now - dt) > timedelta(days=days):
                        continue
                except ValueError:
                    pass
            filtered.append(r)

    total = len(filtered)
    by_status: dict[str, int] = {}
    by_algo: dict[str, list[dict[str, Any]]] = {}
    buckets = {"0–9": 0, "10–99": 0, "100–999": 0, "1k–9.9k": 0, "10k+": 0}
    daily: dict[str, list[dict[str, Any]]] = {}
    for r in filtered:
        st = r.get("status") or "UNKNOWN"
        by_status[st] = by_status.get(st, 0) + 1
        by_algo.setdefault(r.get("algorithm") or "unknown", []).append(r)
        pc = int(r.get("parcel_count") or 0)
        b_key = "0–9" if pc < 10 else "10–99" if pc < 100 else "100–999" if pc < 1000 else "1k–9.9k" if pc < 10000 else "10k+"
        buckets[b_key] += 1
        date_key = str(r.get("created_at") or "")[:10] or now.strftime("%Y-%m-%d")
        daily.setdefault(date_key, []).append(r)

    cuts = [r["check_reduction_pct"] for r in filtered if r.get("check_reduction_pct") is not None]
    mems = [r["peak_mem_kb"] for r in filtered if r.get("peak_mem_kb") is not None]
    utils = [r["utilization_pct"] for r in filtered if r.get("utilization_pct") is not None]

    return {
        "range": range_key,
        "storage_mode": "memory",
        "summary": {
            "total_runs": total,
            "avg_checks": round(sum(r.get("feasible_calls", 0) for r in filtered) / total, 2) if total else 0.0,
            "avg_solve_ms": round(sum(r.get("total_solve_ms", 0.0) for r in filtered) / total, 3) if total else 0.0,
            "avg_p95_ms": round(sum(r.get("p95_check_ms", 0.0) for r in filtered) / total, 4) if total else 0.0,
            "avg_peak_mem_kb": round(sum(mems) / len(mems), 2) if mems else None,
            "avg_utilization_pct": round(sum(utils) / len(utils), 2) if utils else 0.0,
            "avg_check_reduction_pct": round(sum(cuts) / len(cuts), 2) if cuts else None,
            "max_parcel_count": max((int(r.get("parcel_count") or 0) for r in filtered), default=0),
        },
        "by_status": [{"status": k, "count": v} for k, v in by_status.items()],
        "by_algorithm": [
            {
                "algorithm": a,
                "count": len(grp),
                "avg_checks": round(sum(x.get("feasible_calls", 0) for x in grp) / len(grp), 2),
                "avg_solve_ms": round(sum(x.get("total_solve_ms", 0.0) for x in grp) / len(grp), 3),
            }
            for a, grp in by_algo.items()
        ],
        "dataset_sizes": [{"bucket": k, "count": v} for k, v in buckets.items() if v > 0],
        "daily_trend": [
            {
                "date": d,
                "runs": len(grp),
                "avg_solve_ms": round(sum(x.get("total_solve_ms", 0.0) for x in grp) / len(grp), 3),
                "avg_checks": round(sum(x.get("feasible_calls", 0) for x in grp) / len(grp), 2),
            }
            for d, grp in sorted(daily.items())
        ],
    }
