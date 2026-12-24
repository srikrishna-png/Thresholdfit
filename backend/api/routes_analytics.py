"""MongoDB aggregation analytics endpoint."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pymongo.errors import PyMongoError

from backend.db.connection import get_db
from backend.db.repositories import get_analytics

router = APIRouter(prefix="/api", tags=["Analytics"])


@router.get("/analytics")
def api_analytics(range: Literal["all", "today", "7d", "30d"] = Query(default="all")) -> dict:
    try:
        return get_analytics(get_db(), range_key=range)
    except PyMongoError as exc:
        raise HTTPException(status_code=503, detail=f"MongoDB unavailable: {exc}") from exc
