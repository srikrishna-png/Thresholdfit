"""MongoDB aggregation analytics endpoint with seamless in-memory fallback."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Query
from pymongo.errors import PyMongoError

from backend.db import memory_store
from backend.db.connection import try_get_db
from backend.db.repositories import get_analytics

router = APIRouter(prefix="/api", tags=["Analytics"])


@router.get("/analytics")
def api_analytics(range: Literal["all", "today", "7d", "30d"] = Query(default="all")) -> dict:
    db = try_get_db()
    if db is not None:
        try:
            out = get_analytics(db, range_key=range)
            out["storage_mode"] = "mongo"
            return out
        except PyMongoError:
            pass
    return memory_store.get_analytics(range_key=range)
