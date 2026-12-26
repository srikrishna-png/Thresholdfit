"""Pydantic v2 schemas for ThresholdFit API requests."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, StrictInt


class OptimizeRequest(BaseModel):
    batch_id: str | None = None
    weights: list[StrictInt] | None = None
    days: int = Field(default=3, ge=1)
    lo: int | None = Field(default=None, ge=0)
    hi: int | None = Field(default=None, ge=0)
    algorithm: Literal["binary", "exponential", "linear"] = "binary"
    compare_linear: bool = True
    max_linear_probes: int | None = Field(default=None, ge=1, le=50_000)
    persist: bool = True
    measure_memory: bool = True
    include_sensitivity: bool = True
    label: str | None = None


class WhatIfRequest(BaseModel):
    batch_id: str | None = None
    weights: list[StrictInt] | None = None
    days: int = Field(default=3, ge=1)
    capacity: int = Field(..., ge=0)


class SensitivityRequest(BaseModel):
    batch_id: str | None = None
    weights: list[StrictInt] | None = None
    max_d: int = Field(default=12, ge=1, le=30)


class MultiScenarioRequest(BaseModel):
    batch_id: str | None = None
    weights: list[StrictInt] | None = None
    days_list: list[int] = Field(..., min_length=1, max_length=10)
    compare_linear: bool = False
    measure_memory: bool = True
    persist: bool = True


class CreateBatchRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    weights: list[StrictInt] = Field(..., min_length=0)
    default_days: int = Field(default=3, ge=1)
    description: str = ""
    distribution: str = "manual"


class GenerateBatchRequest(BaseModel):
    name: str | None = None
    count: int = Field(default=100, ge=1, le=50_000)
    distribution: Literal[
        "uniform",
        "skewed_outliers",
        "bimodal",
        "normal_like",
        "duplicates",
        "identical",
        "target_percentile",
    ] = "uniform"
    min_w: int = Field(default=5, ge=1)
    max_w: int = Field(default=50, ge=1)
    sorted_mode: Literal["unsorted", "asc", "desc"] = "unsorted"
    target_pct: float = Field(default=0.50, ge=0.01, le=0.99)
    range_hi: int = Field(default=1_000_000, ge=10, le=10_000_000)
    default_days: int = Field(default=5, ge=1)
    seed: int = 42
    save: bool = True


class SeedRequest(BaseModel):
    include_50k_pct: float | None = Field(default=None, ge=0.01, le=0.99)


class CompareRunsRequest(BaseModel):
    run_ids: list[str] = Field(..., min_length=2, max_length=8)


class LiveBenchmarkRequest(BaseModel):
    item_count: int = Field(default=2_000, ge=50, le=20_000)
    range_hi: int = Field(default=10_000, ge=100, le=100_000)
    runs_per_case: int = Field(default=3, ge=1, le=5)
    max_linear_probes: int = Field(default=2_000, ge=100, le=10_000)


class EdgeCaseRunRequest(BaseModel):
    preset_id: str | None = None


class FuzzRequest(BaseModel):
    num_cases: int = Field(default=200, ge=10, le=500)
    seed: int = 42
    max_len: int = Field(default=35, ge=5, le=60)
    max_weight: int = Field(default=120, ge=10, le=500)
