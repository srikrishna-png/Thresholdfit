"""MongoDB $jsonSchema validation & compound indexes setup."""

from __future__ import annotations

import os

from pymongo import ASCENDING, DESCENDING
from pymongo.database import Database
from pymongo.errors import CollectionInvalid, OperationFailure

from .connection import is_schema_ready, mark_schema_ready

PARCELS_VALIDATOR = {
    "$jsonSchema": {
        "bsonType": "object",
        "required": ["batch_id", "seq", "parcel_id", "weight"],
        "properties": {
            "batch_id": {"bsonType": "string", "minLength": 1},
            "seq": {"bsonType": ["int", "long"], "minimum": 0},
            "parcel_id": {"bsonType": "string", "minLength": 1},
            "weight": {"bsonType": ["int", "long"], "minimum": 0},
            "zone": {"bsonType": "string"},
            "priority": {"bsonType": "string"},
        },
    }
}

BATCHES_VALIDATOR = {
    "$jsonSchema": {
        "bsonType": "object",
        "required": ["batch_id", "name", "parcel_count", "total_weight"],
        "properties": {
            "batch_id": {"bsonType": "string", "minLength": 1},
            "name": {"bsonType": "string", "minLength": 1},
            "parcel_count": {"bsonType": ["int", "long"], "minimum": 0},
            "total_weight": {"bsonType": ["int", "long"], "minimum": 0},
            "version": {"bsonType": ["int", "long"], "minimum": 1},
        },
    }
}


def ensure_schema(db: Database, *, force: bool = False) -> None:
    if not force:
        if is_schema_ready(db.name):
            return
        # On Vercel serverless, skip 8 sequential cold-start DDL/index round-trips on normal reads.
        # Schema & indexes are created during seeding / batch creation (force=True).
        if os.getenv("VERCEL"):
            mark_schema_ready(db.name)
            return

    existing = set(db.list_collection_names())
    validators = {
        "batches": BATCHES_VALIDATOR,
        "parcels": PARCELS_VALIDATOR,
    }
    for col_name, validator in validators.items():
        if col_name not in existing:
            try:
                db.create_collection(col_name, validator=validator, validationLevel="strict")
            except CollectionInvalid:
                pass
        else:
            try:
                db.command("collMod", col_name, validator=validator, validationLevel="strict")
            except OperationFailure:
                pass

    db["batches"].create_index([("batch_id", ASCENDING)], unique=True, name="uniq_batch_id")
    db["batches"].create_index([("created_at", DESCENDING)], name="idx_batches_created")

    db["parcels"].create_index([("batch_id", ASCENDING), ("seq", ASCENDING)], unique=True, name="uniq_batch_seq")

    db["optimization_runs"].create_index([("run_id", ASCENDING)], unique=True, name="uniq_run_id")
    db["optimization_runs"].create_index([("created_at", DESCENDING)], name="idx_runs_created")
    db["optimization_runs"].create_index(
        [("batch_id", ASCENDING), ("created_at", DESCENDING)],
        name="idx_runs_batch_created",
    )

    db["benchmark_runs"].create_index([("bench_id", ASCENDING)], unique=True, name="uniq_bench_id")
    db["benchmark_runs"].create_index([("created_at", DESCENDING)], name="idx_bench_created")

    mark_schema_ready(db.name)
