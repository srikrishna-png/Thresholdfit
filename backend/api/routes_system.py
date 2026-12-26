"""System health & engine registry endpoints."""

from __future__ import annotations

from fastapi import APIRouter

from backend.algo.registry import ENGINES
from backend.db.config import settings
from backend.db.connection import check_health

router = APIRouter(prefix="/api", tags=["System"])


@router.get("/health")
def health() -> dict:
    db_health = check_health()
    return {
        "status": "ok",
        "storage_mode": "mongo" if db_health["connected"] else "memory",
        "api": "online",
        "mongodb": db_health,
        "engines": ENGINES,
        "limits": {
            "max_linear_probes": settings.max_linear_probes,
            "max_live_batch_size": settings.max_live_batch_size,
            "max_fuzz_cases": settings.max_fuzz_cases,
        },
    }
