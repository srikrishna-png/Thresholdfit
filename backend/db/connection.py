"""Singleton PyMongo client (safe for warm serverless reuse on Vercel and local dev)."""

from __future__ import annotations

import threading
import time
from typing import Any
from urllib.parse import urlparse

from pymongo import MongoClient
from pymongo.database import Database
from pymongo.errors import PyMongoError

from .config import settings

_lock = threading.Lock()
_client: MongoClient | None = None
_schema_initialized_dbs: set[str] = set()
_offline_until: float = 0.0
_OFFLINE_COOLDOWN_SEC = 15.0


def get_client() -> MongoClient:
    global _client
    if _client is None:
        with _lock:
            if _client is None:
                _client = MongoClient(
                    settings.mongodb_uri,
                    maxPoolSize=10,
                    serverSelectionTimeoutMS=1500,
                    connectTimeoutMS=1500,
                    socketTimeoutMS=15000,
                )
    return _client


def try_get_db(db_name: str | None = None) -> Database | None:
    """Fast non-blocking MongoDB accessor with 15s offline cooldown for zero-hang fallback."""
    global _offline_until
    if time.monotonic() < _offline_until:
        return None
    try:
        client = get_client()
        client.admin.command("ping")
        _offline_until = 0.0
        return client[db_name or settings.mongodb_db]
    except PyMongoError:
        _offline_until = time.monotonic() + _OFFLINE_COOLDOWN_SEC
        return None


def reset_client_for_tests() -> None:
    global _client, _offline_until
    with _lock:
        if _client is not None:
            _client.close()
            _client = None
        _schema_initialized_dbs.clear()
        _offline_until = 0.0


def get_db(db_name: str | None = None) -> Database:
    name = db_name or settings.mongodb_db
    return get_client()[name]


def _safe_host_label(uri: str) -> str:
    try:
        parsed = urlparse(uri)
        if parsed.scheme == "mongodb+srv":
            return f"Atlas ({parsed.hostname or 'cloud'})"
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 27017
        return "Local" if host in ("127.0.0.1", "localhost") else f"{host}:{port}"
    except Exception:
        return "MongoDB"


def mark_schema_ready(db_name: str) -> None:
    _schema_initialized_dbs.add(db_name)


def is_schema_ready(db_name: str) -> bool:
    return db_name in _schema_initialized_dbs


def check_health(db_name: str | None = None) -> dict[str, Any]:
    global _offline_until
    name = db_name or settings.mongodb_db
    t0 = time.perf_counter_ns()
    try:
        client = get_client()
        client.admin.command("ping")
        _offline_until = 0.0
        ping_ms = round((time.perf_counter_ns() - t0) / 1_000_000.0, 2)
        db = client[name]
        counts = {
            "batches": db["batches"].estimated_document_count(),
            "parcels": db["parcels"].estimated_document_count(),
            "optimization_runs": db["optimization_runs"].estimated_document_count(),
            "benchmark_runs": db["benchmark_runs"].estimated_document_count(),
        }
        storage = None
        try:
            st = db.command("dbStats", scale=1024)
            data_kb = float(st.get("dataSize", 0.0))
            storage_kb = float(st.get("storageSize", 0.0))
            index_kb = float(st.get("indexSize", 0.0))
            storage = {
                "data_kb": round(data_kb, 1),
                "storage_kb": round(storage_kb, 1),
                "index_kb": round(index_kb, 1),
                "total_kb": round(storage_kb + index_kb, 1),
                "quota_mb": 512,
                "quota_pct": round(((storage_kb + index_kb) / (512 * 1024)) * 100.0, 3),
            }
        except PyMongoError:
            storage = None
        return {
            "connected": True,
            "ping_ms": ping_ms,
            "db_name": name,
            "target": _safe_host_label(settings.mongodb_uri),
            "collections": counts,
            "storage": storage,
            "error": None,
        }
    except PyMongoError as exc:
        _offline_until = time.monotonic() + _OFFLINE_COOLDOWN_SEC
        ping_ms = round((time.perf_counter_ns() - t0) / 1_000_000.0, 2)
        return {
            "connected": False,
            "ping_ms": ping_ms,
            "db_name": name,
            "target": _safe_host_label(settings.mongodb_uri),
            "collections": {},
            "error": str(exc),
        }
