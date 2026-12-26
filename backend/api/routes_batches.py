"""Batch CRUD, CSV/JSON upload, synthetic dataset generator, anomaly detection & seeding."""

from __future__ import annotations

import csv
import io
import json
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from pymongo.errors import PyMongoError

from backend.algo.generator import generate_parcels, generate_target_percentile_dataset
from backend.algo.manifest import detect_anomalies
from backend.db import memory_store
from backend.db.config import settings
from backend.db.connection import try_get_db
from backend.db.repositories import (
    create_batch_with_parcels,
    delete_batch,
    get_batch,
    get_batch_parcels_preview,
    list_batches,
    update_batch_with_parcels,
)
from backend.db.seed import seed_50k_benchmark_batch, seed_demo_data

from .schemas import CreateBatchRequest, GenerateBatchRequest, SeedRequest

router = APIRouter(prefix="/api/batches", tags=["Batches"])


@router.get("")
def api_list_batches() -> dict:
    db = try_get_db()
    if db is not None:
        try:
            return {"batches": list_batches(db), "storage_mode": "mongo"}
        except PyMongoError:
            pass
    return {"batches": memory_store.list_batches(), "storage_mode": "memory"}


@router.post("")
def api_create_batch(req: CreateBatchRequest) -> dict:
    if len(req.weights) > settings.max_live_batch_size:
        raise HTTPException(status_code=413, detail=f"Batch exceeds max live size ({settings.max_live_batch_size:,}).")
    for idx, w in enumerate(req.weights):
        if w < 0:
            raise HTTPException(status_code=400, detail=f"Negative weight {w} at index {idx}.")

    parcels = [
        {"seq": i, "parcel_id": f"PRC-{i + 1:05d}", "weight": int(w), "zone": "General", "priority": "Standard"}
        for i, w in enumerate(req.weights)
    ]
    anomalies = detect_anomalies(parcels)
    db = try_get_db()
    if db is not None:
        try:
            batch = create_batch_with_parcels(
                db,
                name=req.name.strip(),
                parcels=parcels,
                source="manual",
                distribution=req.distribution,
                default_days=req.default_days,
                description=req.description,
            )
            return {"batch": batch, "anomalies": anomalies, "storage_mode": "mongo"}
        except PyMongoError:
            pass
    batch = memory_store.create_batch_with_parcels(
        name=req.name.strip(),
        parcels=parcels,
        source="manual",
        distribution=req.distribution,
        default_days=req.default_days,
        description=req.description,
    )
    return {"batch": batch, "anomalies": anomalies, "storage_mode": "memory"}


@router.put("/{batch_id}")
def api_update_batch(batch_id: str, req: CreateBatchRequest) -> dict:
    if len(req.weights) > settings.max_live_batch_size:
        raise HTTPException(status_code=413, detail=f"Batch exceeds max live size ({settings.max_live_batch_size:,}).")
    for idx, w in enumerate(req.weights):
        if w < 0:
            raise HTTPException(status_code=400, detail=f"Negative weight {w} at index {idx}.")
    parcels = [
        {"seq": i, "parcel_id": f"PRC-{i + 1:05d}", "weight": int(w), "zone": "General", "priority": "Standard"}
        for i, w in enumerate(req.weights)
    ]
    anomalies = detect_anomalies(parcels)
    db = try_get_db()
    updated = None
    mode = "memory"
    if db is not None:
        try:
            updated = update_batch_with_parcels(
                db,
                batch_id,
                name=req.name.strip(),
                parcels=parcels,
                default_days=req.default_days,
                description=req.description,
                distribution=req.distribution,
            )
            mode = "mongo"
        except PyMongoError:
            updated = None
    if updated is None:
        updated = memory_store.update_batch_with_parcels(
            batch_id,
            name=req.name.strip(),
            parcels=parcels,
            default_days=req.default_days,
            description=req.description,
            distribution=req.distribution,
        )
        mode = "memory"
    if updated is None:
        raise HTTPException(status_code=404, detail=f"Batch '{batch_id}' not found.")
    return {"batch": updated, "anomalies": anomalies, "storage_mode": mode}


@router.post("/upload")
async def api_upload_batch(
    file: UploadFile = File(...),
    name: str | None = Form(default=None),
    default_days: int = Form(default=5),
    allow_anomalies: bool = Form(default=False),
) -> dict:
    filename = (file.filename or "manifest").lower()
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Uploaded file exceeds 10 MB limit.")

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="File must be UTF-8 encoded CSV or JSON.") from exc

    parsed: list[dict[str, Any]] = []
    if filename.endswith(".csv"):
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            raise HTTPException(status_code=400, detail="CSV file is missing a header row.")
        fields_lower = {f.strip().lower(): f for f in reader.fieldnames if f}
        weight_col = fields_lower.get("weight") or fields_lower.get("weight_kg") or fields_lower.get("value")
        if not weight_col:
            raise HTTPException(status_code=400, detail="CSV must include a 'weight' or 'weight_kg' column.")
        id_col = fields_lower.get("parcel_id") or fields_lower.get("id")
        zone_col = fields_lower.get("zone")
        prio_col = fields_lower.get("priority")

        for idx, row in enumerate(reader):
            raw_w = (row.get(weight_col) or "").strip()
            try:
                w_val: Any = int(raw_w)
            except ValueError:
                w_val = raw_w
            parsed.append(
                {
                    "seq": idx,
                    "parcel_id": (row.get(id_col) or "").strip() if id_col else f"CSV-{idx + 1:05d}",
                    "weight": w_val,
                    "zone": (row.get(zone_col) or "General").strip() if zone_col else "General",
                    "priority": (row.get(prio_col) or "Standard").strip() if prio_col else "Standard",
                }
            )
    elif filename.endswith(".json"):
        try:
            obj = json.loads(text)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid JSON: {exc}") from exc
        if isinstance(obj, list):
            for idx, item in enumerate(obj):
                if isinstance(item, dict):
                    parsed.append(
                        {
                            "seq": idx,
                            "parcel_id": str(item.get("parcel_id") or f"JSN-{idx + 1:05d}"),
                            "weight": item.get("weight"),
                            "zone": str(item.get("zone") or "General"),
                            "priority": str(item.get("priority") or "Standard"),
                        }
                    )
                else:
                    parsed.append({"seq": idx, "parcel_id": f"JSN-{idx + 1:05d}", "weight": item, "zone": "General", "priority": "Standard"})
        else:
            raise HTTPException(status_code=400, detail="JSON must be an array of numbers or parcel objects.")
    else:
        raise HTTPException(status_code=400, detail="Only .csv and .json files are supported.")

    if len(parsed) > settings.max_live_batch_size:
        raise HTTPException(status_code=413, detail=f"Dataset exceeds max live size ({settings.max_live_batch_size:,}).")

    anomalies = detect_anomalies(parsed)
    if anomalies["invalid_count"] > 0:
        raise HTTPException(
            status_code=400,
            detail={"message": f"Upload rejected: {anomalies['invalid_count']} invalid weight(s) found.", "anomalies": anomalies},
        )
    if anomalies["duplicate_id_count"] > 0 and not allow_anomalies:
        raise HTTPException(
            status_code=400,
            detail={"message": f"Upload has {anomalies['duplicate_id_count']} duplicate parcel_id(s).", "anomalies": anomalies},
        )

    batch_name = (name or file.filename or "Uploaded Manifest").strip()
    db = try_get_db()
    if db is not None:
        try:
            batch = create_batch_with_parcels(
                db,
                name=batch_name,
                parcels=parsed,
                source="csv_upload" if filename.endswith(".csv") else "json_upload",
                distribution="uploaded",
                default_days=default_days,
                description=f"Uploaded from {file.filename} ({len(parsed):,} parcels).",
            )
            return {"batch": batch, "anomalies": anomalies, "preview": parsed[:50], "storage_mode": "mongo"}
        except PyMongoError:
            pass
    batch = memory_store.create_batch_with_parcels(
        name=batch_name,
        parcels=parsed,
        source="csv_upload" if filename.endswith(".csv") else "json_upload",
        distribution="uploaded",
        default_days=default_days,
        description=f"Uploaded from {file.filename} ({len(parsed):,} parcels).",
    )
    return {"batch": batch, "anomalies": anomalies, "preview": parsed[:50], "storage_mode": "memory"}


@router.post("/generate")
def api_generate_batch(req: GenerateBatchRequest) -> dict:
    if req.min_w > req.max_w:
        raise HTTPException(status_code=400, detail="min_w must be <= max_w.")

    meta_extra: dict[str, Any] = {}
    if req.distribution == "target_percentile":
        ds = generate_target_percentile_dataset(
            item_count=req.count,
            range_lo=1,
            range_hi=req.range_hi,
            pct=req.target_pct,
            seed=req.seed,
        )
        parcels = [
            {
                "seq": i,
                "parcel_id": f"TGT-{i + 1:05d}",
                "weight": w,
                "zone": ("North", "East", "South", "West")[i % 4],
                "priority": "Standard",
            }
            for i, w in enumerate(ds["weights"])
        ]
        default_days = ds["days"]
        pct_lbl = int(round(req.target_pct * 100))
        x_lbl = f"x*={ds['actual_x']:,}" if ds["actual_x"] is not None else "x*>HI"
        batch_name = req.name or f"Target {pct_lbl}% ({req.count:,}, {x_lbl})"
        meta_extra = {
            "target_pct": req.target_pct,
            "target_x": ds["target_x"],
            "actual_x": ds["actual_x"],
            "actual_pct": ds["actual_pct"],
            "days": ds["days"],
            "range_hi": req.range_hi,
        }
    else:
        parcels = generate_parcels(
            req.count,
            distribution=req.distribution,
            min_w=req.min_w,
            max_w=req.max_w,
            seed=req.seed,
            sorted_mode=req.sorted_mode,
        )
        default_days = req.default_days
        batch_name = req.name or f"{req.distribution.replace('_', ' ').title()} ({req.count:,})"

    anomalies = detect_anomalies(parcels)
    saved_batch = None
    mode = "memory"
    if req.save:
        db = try_get_db()
        if db is not None:
            try:
                saved_batch = create_batch_with_parcels(
                    db,
                    name=batch_name,
                    parcels=parcels,
                    source="generator",
                    distribution=req.distribution,
                    default_days=default_days,
                    description=f"Generated seed={req.seed}, {req.distribution}, {len(parcels):,} parcels.",
                )
                mode = "mongo"
            except PyMongoError:
                saved_batch = None
        if saved_batch is None:
            saved_batch = memory_store.create_batch_with_parcels(
                name=batch_name,
                parcels=parcels,
                source="generator",
                distribution=req.distribution,
                default_days=default_days,
                description=f"Generated seed={req.seed}, {req.distribution}, {len(parcels):,} parcels.",
            )

    return {
        "batch": saved_batch,
        "anomalies": anomalies,
        "preview": parcels[:50],
        "target_info": meta_extra or None,
        "storage_mode": mode,
    }


@router.post("/seed")
def api_seed_batches(req: SeedRequest | None = None) -> dict:
    db = try_get_db()
    if db is not None:
        try:
            summary = seed_demo_data(db, seed_initial_runs=True)
            if req and req.include_50k_pct is not None:
                summary["benchmark_50k"] = seed_50k_benchmark_batch(db, pct=req.include_50k_pct)
            summary["storage_mode"] = "mongo"
            return summary
        except PyMongoError:
            pass
    return memory_store.ensure_seeded()


@router.get("/{batch_id}")
def api_get_batch(
    batch_id: str,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=500),
) -> dict:
    db = try_get_db()
    if db is not None:
        try:
            batch = get_batch(db, batch_id)
            if batch is not None:
                preview = get_batch_parcels_preview(db, batch_id, offset=offset, limit=limit)
                return {"batch": batch, "parcels": preview, "offset": offset, "limit": limit, "storage_mode": "mongo"}
        except PyMongoError:
            pass
    batch = memory_store.get_batch(batch_id)
    if batch is None:
        raise HTTPException(status_code=404, detail=f"Batch '{batch_id}' not found.")
    preview = memory_store.get_batch_parcels_preview(batch_id, offset=offset, limit=limit)
    return {"batch": batch, "parcels": preview, "offset": offset, "limit": limit, "storage_mode": "memory"}


@router.get("/{batch_id}/anomalies")
def api_batch_anomalies(batch_id: str) -> dict:
    db = try_get_db()
    if db is not None:
        try:
            batch = get_batch(db, batch_id)
            if batch is not None:
                sample = list(
                    db["parcels"]
                    .find({"batch_id": batch_id}, {"_id": 0, "seq": 1, "parcel_id": 1, "weight": 1})
                    .sort("seq", 1)
                    .limit(50_000)
                )
                return {"batch_id": batch_id, "anomalies": detect_anomalies(sample)}
        except PyMongoError:
            pass
    batch = memory_store.get_batch(batch_id)
    if batch is None:
        raise HTTPException(status_code=404, detail=f"Batch '{batch_id}' not found.")
    sample = memory_store.get_batch_parcels_preview(batch_id, offset=0, limit=500)
    return {"batch_id": batch_id, "anomalies": detect_anomalies(sample)}


@router.delete("/{batch_id}")
def api_delete_batch(batch_id: str) -> dict:
    db = try_get_db()
    deleted = False
    if db is not None:
        try:
            deleted = delete_batch(db, batch_id)
        except PyMongoError:
            deleted = False
    if not deleted:
        deleted = memory_store.delete_batch(batch_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Batch '{batch_id}' not found.")
    return {"deleted": True, "batch_id": batch_id}
