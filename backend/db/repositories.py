"""Repository functions for batches, parcels, optimization_runs, analytics, and benchmarks."""

from __future__ import annotations

import threading
import time
import uuid
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from typing import Any

from pymongo import DESCENDING
from pymongo.database import Database

from .schema import ensure_schema

INSERT_CHUNK_SIZE = 5000

# In-memory LRU batch cache keyed by (db_name, batch_id, version).
# Dramatically cuts repeat Atlas downloads across Optimize, Sensitivity, and What-If requests.
_cache_lock = threading.Lock()
_batch_cache: OrderedDict[tuple[str, str], tuple[int, dict[str, Any], list[int], list[dict[str, Any]] | None, dict[str, Any]]] = OrderedDict()
_BATCH_CACHE_MAX_ITEMS = 12
_BATCH_CACHE_MAX_PARCELS = 20_000


def _cache_get(db_name: str, batch_id: str):
    key = (db_name, batch_id)
    with _cache_lock:
        entry = _batch_cache.get(key)
        if entry is not None:
            _batch_cache.move_to_end(key)
            return entry
    return None


def _cache_put(db_name: str, batch_id: str, version: int, batch_doc: dict[str, Any], weights: list[int], meta: list[dict[str, Any]] | None, agg_stats: dict[str, Any]) -> None:
    if len(weights) > _BATCH_CACHE_MAX_PARCELS:
        return
    key = (db_name, batch_id)
    with _cache_lock:
        _batch_cache[key] = (version, batch_doc, weights, meta, agg_stats)
        _batch_cache.move_to_end(key)
        while len(_batch_cache) > _BATCH_CACHE_MAX_ITEMS:
            _batch_cache.popitem(last=False)


def _cache_invalidate(db_name: str, batch_id: str) -> None:
    with _cache_lock:
        _batch_cache.pop((db_name, batch_id), None)


def _now_iso() -> datetime:
    return datetime.now(timezone.utc)


def _serialize_doc(doc: dict[str, Any] | None) -> dict[str, Any] | None:
    if doc is None:
        return None
    out = dict(doc)
    out.pop("_id", None)
    for k, v in out.items():
        if isinstance(v, datetime):
            out[k] = v.isoformat()
    return out


def create_batch_with_parcels(
    db: Database,
    *,
    name: str,
    parcels: list[dict[str, Any]],
    source: str = "manual",
    distribution: str = "custom",
    default_days: int = 3,
    description: str = "",
    batch_id: str | None = None,
) -> dict[str, Any]:
    ensure_schema(db, force=False)
    bid = batch_id or f"batch-{uuid.uuid4().hex[:10]}"
    weights = [int(p["weight"]) for p in parcels]
    count = len(weights)
    min_w = min(weights) if count else 0
    max_w = max(weights) if count else 0
    total_w = sum(weights)

    batch_doc = {
        "batch_id": bid,
        "name": name,
        "source": source,
        "distribution": distribution,
        "description": description,
        "default_days": max(1, int(default_days)),
        "parcel_count": count,
        "min_weight": min_w,
        "max_weight": max_w,
        "total_weight": total_w,
        "version": 1,
        "created_at": _now_iso(),
    }
    db["batches"].insert_one(batch_doc)

    if count > 0:
        for start in range(0, count, INSERT_CHUNK_SIZE):
            chunk = [
                {
                    "batch_id": bid,
                    "seq": start + offset,
                    "parcel_id": str(p.get("parcel_id") or f"PRC-{start + offset + 1:05d}"),
                    "weight": int(p["weight"]),
                    "zone": str(p.get("zone") or "General"),
                    "priority": str(p.get("priority") or "Standard"),
                }
                for offset, p in enumerate(parcels[start : start + INSERT_CHUNK_SIZE])
            ]
            db["parcels"].insert_many(chunk, ordered=True)

    return _serialize_doc(batch_doc) or {}


def list_batches(db: Database) -> list[dict[str, Any]]:
    ensure_schema(db)
    cursor = db["batches"].find({}, {"_id": 0}).sort("created_at", DESCENDING)
    return [_serialize_doc(doc) for doc in cursor if doc is not None]  # type: ignore[misc]


def get_batch(db: Database, batch_id: str) -> dict[str, Any] | None:
    ensure_schema(db)
    return _serialize_doc(db["batches"].find_one({"batch_id": batch_id}, {"_id": 0}))


def get_batch_parcels_preview(db: Database, batch_id: str, offset: int = 0, limit: int = 50) -> list[dict[str, Any]]:
    ensure_schema(db)
    cursor = (
        db["parcels"]
        .find({"batch_id": batch_id}, {"_id": 0, "batch_id": 0})
        .sort("seq", 1)
        .skip(max(0, offset))
        .limit(max(1, min(limit, 500)))
    )
    return list(cursor)


def load_batch_weights_and_bounds(
    db: Database,
    batch_id: str,
    *,
    include_meta: bool = True,
) -> tuple[dict[str, Any] | None, list[int], list[dict[str, Any]] | None, dict[str, Any], float]:
    """Load ordered weights using MongoDB aggregation bounds + minimal projection."""
    ensure_schema(db)
    t0 = time.perf_counter_ns()
    batch = db["batches"].find_one({"batch_id": batch_id}, {"_id": 0})
    if batch is None:
        return None, [], None, {}, round((time.perf_counter_ns() - t0) / 1_000_000.0, 3)

    version = int(batch.get("version", 1))
    cached = _cache_get(db.name, batch_id)
    if cached is not None and cached[0] == version:
        _, c_batch, c_weights, c_meta, c_agg = cached
        if (not include_meta) or (c_meta is not None) or (len(c_weights) > 5000):
            return c_batch, c_weights, c_meta if include_meta else None, c_agg, round((time.perf_counter_ns() - t0) / 1_000_000.0, 3)

    agg = list(
        db["parcels"].aggregate(
            [
                {"$match": {"batch_id": batch_id}},
                {
                    "$group": {
                        "_id": None,
                        "count": {"$sum": 1},
                        "min_weight": {"$min": "$weight"},
                        "max_weight": {"$max": "$weight"},
                        "total_weight": {"$sum": "$weight"},
                    }
                },
            ]
        )
    )
    agg_stats = agg[0] if agg else {"count": 0, "min_weight": 0, "max_weight": 0, "total_weight": 0}
    agg_stats.pop("_id", None)

    want_meta = include_meta and agg_stats["count"] <= 5000
    projection = (
        {"_id": 0, "seq": 1, "parcel_id": 1, "weight": 1, "zone": 1, "priority": 1}
        if want_meta
        else {"_id": 0, "weight": 1}
    )
    cursor = db["parcels"].find({"batch_id": batch_id}, projection).sort("seq", 1).batch_size(5000)

    weights: list[int] = []
    meta_list: list[dict[str, Any]] | None = [] if want_meta else None
    for doc in cursor:
        weights.append(int(doc["weight"]))
        if meta_list is not None:
            meta_list.append(doc)

    ser_batch = _serialize_doc(batch) or {}
    _cache_put(db.name, batch_id, version, ser_batch, weights, meta_list, agg_stats)
    db_load_ms = round((time.perf_counter_ns() - t0) / 1_000_000.0, 3)
    return ser_batch, weights, meta_list, agg_stats, db_load_ms


def update_batch_with_parcels(
    db: Database,
    batch_id: str,
    *,
    name: str,
    parcels: list[dict[str, Any]],
    default_days: int = 3,
    description: str = "",
    distribution: str = "manual",
) -> dict[str, Any] | None:
    ensure_schema(db)
    existing = db["batches"].find_one({"batch_id": batch_id}, {"_id": 0})
    if existing is None:
        return None
    weights = [int(p["weight"]) for p in parcels]
    count = len(weights)
    new_version = int(existing.get("version", 1)) + 1
    updated = {
        **existing,
        "name": name,
        "distribution": distribution,
        "description": description,
        "default_days": max(1, int(default_days)),
        "parcel_count": count,
        "min_weight": min(weights) if count else 0,
        "max_weight": max(weights) if count else 0,
        "total_weight": sum(weights),
        "version": new_version,
    }
    db["batches"].replace_one({"batch_id": batch_id}, updated, upsert=False)
    db["parcels"].delete_many({"batch_id": batch_id})
    if count > 0:
        for start in range(0, count, INSERT_CHUNK_SIZE):
            chunk = [
                {
                    "batch_id": batch_id,
                    "seq": start + offset,
                    "parcel_id": str(p.get("parcel_id") or f"PRC-{start + offset + 1:05d}"),
                    "weight": int(p["weight"]),
                    "zone": str(p.get("zone") or "General"),
                    "priority": str(p.get("priority") or "Standard"),
                }
                for offset, p in enumerate(parcels[start : start + INSERT_CHUNK_SIZE])
            ]
            db["parcels"].insert_many(chunk, ordered=True)
    _cache_invalidate(db.name, batch_id)
    return _serialize_doc(updated) or {}


def delete_batch(db: Database, batch_id: str) -> bool:
    ensure_schema(db)
    res = db["batches"].delete_one({"batch_id": batch_id})
    db["parcels"].delete_many({"batch_id": batch_id})
    _cache_invalidate(db.name, batch_id)
    return res.deleted_count > 0


def save_run(db: Database, run_payload: dict[str, Any]) -> dict[str, Any]:
    ensure_schema(db)
    rid = run_payload.get("run_id") or f"run-{uuid.uuid4().hex[:10]}"
    doc = {
        **run_payload,
        "run_id": rid,
        "created_at": _now_iso(),
    }
    db["optimization_runs"].insert_one(doc)
    return _serialize_doc(doc) or {}


def list_runs(
    db: Database,
    *,
    limit: int = 50,
    offset: int = 0,
    status: str | None = None,
    algorithm: str | None = None,
    batch_id: str | None = None,
) -> tuple[list[dict[str, Any]], int]:
    ensure_schema(db)
    query: dict[str, Any] = {}
    if status:
        query["status"] = status
    if algorithm:
        query["algorithm"] = algorithm
    if batch_id:
        query["batch_id"] = batch_id

    total = db["optimization_runs"].count_documents(query)
    # Exclude heavy nested trace/days list from table listing for fast responses.
    cursor = (
        db["optimization_runs"]
        .find(query, {"_id": 0, "trace": 0, "linear_trace": 0, "day_plan.days": 0})
        .sort("created_at", DESCENDING)
        .skip(max(0, offset))
        .limit(max(1, min(limit, 200)))
    )
    items = [_serialize_doc(d) for d in cursor if d is not None]
    return items, total  # type: ignore[return-value]


def get_run(db: Database, run_id: str) -> dict[str, Any] | None:
    ensure_schema(db)
    return _serialize_doc(db["optimization_runs"].find_one({"run_id": run_id}, {"_id": 0}))


def get_runs_by_ids(db: Database, run_ids: list[str]) -> list[dict[str, Any]]:
    ensure_schema(db)
    cursor = db["optimization_runs"].find({"run_id": {"$in": run_ids}}, {"_id": 0, "trace": 0, "linear_trace": 0})
    by_id = {d["run_id"]: _serialize_doc(d) for d in cursor}
    return [by_id[rid] for rid in run_ids if rid in by_id and by_id[rid] is not None]  # type: ignore[misc]


def delete_run(db: Database, run_id: str) -> bool:
    ensure_schema(db)
    return db["optimization_runs"].delete_one({"run_id": run_id}).deleted_count > 0


def get_analytics(db: Database, range_key: str = "all") -> dict[str, Any]:
    ensure_schema(db)
    match: dict[str, Any] = {}
    now = _now_iso()
    if range_key == "today":
        match["created_at"] = {"$gte": now - timedelta(days=1)}
    elif range_key == "7d":
        match["created_at"] = {"$gte": now - timedelta(days=7)}
    elif range_key == "30d":
        match["created_at"] = {"$gte": now - timedelta(days=30)}

    # Single $facet pipeline cuts 5 sequential MongoDB round-trips down to 1.
    facet_res = list(
        db["optimization_runs"].aggregate(
            [
                {"$match": match},
                {
                    "$facet": {
                        "summary": [
                            {
                                "$group": {
                                    "_id": None,
                                    "total_runs": {"$sum": 1},
                                    "avg_checks": {"$avg": "$feasible_calls"},
                                    "avg_solve_ms": {"$avg": "$total_solve_ms"},
                                    "avg_p95_ms": {"$avg": "$p95_check_ms"},
                                    "avg_peak_mem_kb": {"$avg": "$peak_mem_kb"},
                                    "avg_utilization_pct": {"$avg": "$utilization_pct"},
                                    "avg_check_reduction_pct": {"$avg": "$check_reduction_pct"},
                                    "max_parcel_count": {"$max": "$parcel_count"},
                                }
                            }
                        ],
                        "by_status": [{"$group": {"_id": "$status", "count": {"$sum": 1}}}],
                        "by_algorithm": [
                            {
                                "$group": {
                                    "_id": "$algorithm",
                                    "count": {"$sum": 1},
                                    "avg_checks": {"$avg": "$feasible_calls"},
                                    "avg_solve_ms": {"$avg": "$total_solve_ms"},
                                }
                            }
                        ],
                        "size_buckets": [
                            {
                                "$bucket": {
                                    "groupBy": {"$ifNull": ["$parcel_count", 0]},
                                    "boundaries": [0, 10, 100, 1000, 10000, 1000000],
                                    "default": "1M+",
                                    "output": {"count": {"$sum": 1}},
                                }
                            }
                        ],
                        "daily_trend": [
                            {
                                "$group": {
                                    "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}},
                                    "runs": {"$sum": 1},
                                    "avg_solve_ms": {"$avg": "$total_solve_ms"},
                                    "avg_checks": {"$avg": "$feasible_calls"},
                                }
                            },
                            {"$sort": {"_id": 1}},
                            {"$limit": 30},
                        ],
                    }
                },
            ]
        )
    )
    facets = facet_res[0] if facet_res else {}
    summary = facets.get("summary", [{}])[0] if facets.get("summary") else {}
    summary.pop("_id", None)
    status_agg = facets.get("by_status", [])
    algo_agg = facets.get("by_algorithm", [])
    size_buckets_agg = facets.get("size_buckets", [])
    daily_trend_agg = facets.get("daily_trend", [])

    bucket_labels = {
        0: "0–9",
        10: "10–99",
        100: "100–999",
        1000: "1k–9.9k",
        10000: "10k+",
    }

    return {
        "range": range_key,
        "summary": {
            "total_runs": int(summary.get("total_runs", 0)),
            "avg_checks": round(float(summary.get("avg_checks") or 0.0), 2),
            "avg_solve_ms": round(float(summary.get("avg_solve_ms") or 0.0), 3),
            "avg_p95_ms": round(float(summary.get("avg_p95_ms") or 0.0), 4),
            "avg_peak_mem_kb": round(float(summary["avg_peak_mem_kb"]), 2) if summary.get("avg_peak_mem_kb") is not None else None,
            "avg_utilization_pct": round(float(summary.get("avg_utilization_pct") or 0.0), 2),
            "avg_check_reduction_pct": round(float(summary.get("avg_check_reduction_pct") or 0.0), 2),
            "max_parcel_count": int(summary.get("max_parcel_count") or 0),
        },
        "by_status": [{"status": d["_id"] or "UNKNOWN", "count": d["count"]} for d in status_agg],
        "by_algorithm": [
            {
                "algorithm": d["_id"] or "unknown",
                "count": d["count"],
                "avg_checks": round(float(d.get("avg_checks") or 0.0), 2),
                "avg_solve_ms": round(float(d.get("avg_solve_ms") or 0.0), 3),
            }
            for d in algo_agg
        ],
        "dataset_sizes": [
            {"bucket": bucket_labels.get(d["_id"], str(d["_id"])), "count": d["count"]}
            for d in size_buckets_agg
        ],
        "daily_trend": [
            {
                "date": d["_id"],
                "runs": d["runs"],
                "avg_solve_ms": round(float(d.get("avg_solve_ms") or 0.0), 3),
                "avg_checks": round(float(d.get("avg_checks") or 0.0), 2),
            }
            for d in daily_trend_agg
        ],
    }


def save_benchmark(db: Database, payload: dict[str, Any]) -> dict[str, Any]:
    ensure_schema(db)
    bid = payload.get("bench_id") or f"bench-{uuid.uuid4().hex[:10]}"
    doc = {**payload, "bench_id": bid, "created_at": _now_iso()}
    db["benchmark_runs"].insert_one(doc)
    return _serialize_doc(doc) or {}


def get_latest_benchmark(db: Database) -> dict[str, Any] | None:
    ensure_schema(db)
    return _serialize_doc(db["benchmark_runs"].find_one({}, {"_id": 0}, sort=[("created_at", DESCENDING)]))
