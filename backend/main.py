"""FastAPI application entrypoint for ThresholdFit."""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.api import (
    routes_analytics,
    routes_batches,
    routes_bench,
    routes_edges,
    routes_optimize,
    routes_runs,
    routes_system,
)
from backend.db.config import PROJECT_ROOT, settings
from backend.db.connection import check_health, get_db
from backend.db.seed import seed_demo_data


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Skip blocking localhost ping on Vercel cold starts when Atlas URI isn't configured yet.
    on_vercel = bool(os.getenv("VERCEL"))
    is_local_uri = "127.0.0.1" in settings.mongodb_uri or "localhost" in settings.mongodb_uri
    if not (on_vercel and is_local_uri):
        health = check_health()
        if health["connected"]:
            try:
                seed_demo_data(get_db(), seed_initial_runs=True)
            except Exception:
                pass
    yield


app = FastAPI(
    title="ThresholdFit API",
    description="Binary Search on Answer + Monotonic Feasibility Optimizer (App #1: Multi-Stop Manifest Capacity).",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=500)


def _scrub_nonfinite(obj):
    if isinstance(obj, float) and (obj != obj or obj in (float("inf"), float("-inf"))):
        return str(obj)
    if isinstance(obj, list):
        return [_scrub_nonfinite(x) for x in obj]
    if isinstance(obj, dict):
        return {k: _scrub_nonfinite(v) for k, v in obj.items()}
    return obj


@app.exception_handler(RequestValidationError)
async def safe_validation_handler(_request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": _scrub_nonfinite(jsonable_encoder(exc.errors()))})
_cors_origins = list(settings.cors_origins) or ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=("*" not in _cors_origins),
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(routes_system.router)
app.include_router(routes_optimize.router)
app.include_router(routes_batches.router)
app.include_router(routes_runs.router)
app.include_router(routes_analytics.router)
app.include_router(routes_bench.router)
app.include_router(routes_edges.router)

DIST_DIR: Path = PROJECT_ROOT / "frontend" / "dist"
if (DIST_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST_DIR / "assets"), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa(full_path: str):
    if full_path.startswith("api/") or full_path == "api" or full_path in ("docs", "redoc", "openapi.json"):
        raise HTTPException(status_code=404, detail="Not found")
    dist_root = DIST_DIR.resolve()
    target = (DIST_DIR / full_path).resolve()
    if full_path and target.is_relative_to(dist_root) and target.is_file():
        return FileResponse(target)
    index_file = DIST_DIR / "index.html"
    if index_file.is_file():
        return FileResponse(index_file)
    return {
        "name": "ThresholdFit API",
        "status": "online",
        "docs": "/docs",
        "hint": "Run 'npm run dev' in frontend/ for dev UI, or 'npm run build' to serve SPA from FastAPI.",
    }
