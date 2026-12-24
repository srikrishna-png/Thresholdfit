"""Environment configuration loader (zero hardcoded secrets/hosts)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
load_dotenv(BACKEND_DIR / ".env")
load_dotenv(PROJECT_ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    mongodb_uri: str = os.getenv("MONGODB_URI") or os.getenv("MONGO_URI") or "mongodb://127.0.0.1:27017"
    mongodb_db: str = os.getenv("MONGODB_DB", "thresholdfit")
    port: int = int(os.getenv("PORT", "8000"))
    cors_origins: tuple[str, ...] = tuple(
        o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()
    )
    max_linear_probes: int = int(os.getenv("MAX_LINEAR_PROBES", "10000"))
    max_live_batch_size: int = int(os.getenv("MAX_LIVE_BATCH_SIZE", "50000"))
    max_fuzz_cases: int = int(os.getenv("MAX_FUZZ_CASES", "500"))


settings = Settings()
