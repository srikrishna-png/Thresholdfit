"""Edge Case Lab presets & live randomized differential fuzz testing endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from backend.algo.edge_cases import EDGE_CASE_PRESETS, run_all_presets, run_fuzz_test, run_preset
from backend.db.config import settings

from .schemas import EdgeCaseRunRequest, FuzzRequest

router = APIRouter(prefix="/api/edge-cases", tags=["Edge Cases"])


@router.get("")
def api_list_edge_cases() -> dict:
    return {"presets": EDGE_CASE_PRESETS}


@router.post("/run")
def api_run_edge_cases(req: EdgeCaseRunRequest) -> dict:
    if req.preset_id:
        try:
            res = run_preset(req.preset_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return {"total": 1, "passed": 1 if res["passed"] else 0, "failed": 0 if res["passed"] else 1, "all_passed": res["passed"], "results": [res]}
    return run_all_presets()


@router.post("/fuzz")
def api_run_fuzz(req: FuzzRequest) -> dict:
    count = min(req.num_cases, settings.max_fuzz_cases)
    return run_fuzz_test(num_cases=count, seed=req.seed, max_len=req.max_len, max_weight=req.max_weight)
