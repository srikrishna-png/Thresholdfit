"""Pure-Python optimization engine for ThresholdFit (zero DB/web dependencies)."""

from .solver import (
    ProbeRecord,
    SolveResult,
    binary_search_max,
    binary_search_min,
    build_efficiency_comparison,
    compute_p95_ms,
    exponential_search_min,
    linear_scan_max,
    linear_scan_min,
    theoretical_max_probes,
    verify_monotonicity,
)
from .manifest import (
    build_day_plan,
    build_monotonicity_inspector,
    build_optimality_proof,
    compute_auto_bounds,
    compute_sensitivity,
    detect_anomalies,
    manifest_feasible_explain,
    manifest_feasible_fast,
    solve_manifest,
    validate_manifest_inputs,
)
from .generator import (
    generate_parcels,
    generate_target_percentile_dataset,
)
from .registry import ENGINES, get_engine

__all__ = [
    "ProbeRecord",
    "SolveResult",
    "binary_search_max",
    "binary_search_min",
    "build_day_plan",
    "build_efficiency_comparison",
    "build_monotonicity_inspector",
    "build_optimality_proof",
    "compute_auto_bounds",
    "compute_p95_ms",
    "compute_sensitivity",
    "detect_anomalies",
    "ENGINES",
    "exponential_search_min",
    "generate_parcels",
    "generate_target_percentile_dataset",
    "get_engine",
    "linear_scan_max",
    "linear_scan_min",
    "manifest_feasible_explain",
    "manifest_feasible_fast",
    "solve_manifest",
    "theoretical_max_probes",
    "validate_manifest_inputs",
    "verify_monotonicity",
]
