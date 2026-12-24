# ThresholdFit — Architecture & Technical Notes

## Overview
ThresholdFit implements **Binary Search on Answer** over a **monotonic feasibility check** for **App #1: Multi-Stop Manifest Capacity** (cleanly extensible via `backend/algo/registry.py` to App #2 *Batch-Queue Concurrency Sizing* and App #3 *Corridor Infrastructure Spacing*).

## Module Separation
- `backend/algo/` — Pure Python (stdlib only; zero FastAPI or MongoDB imports):
  - `solver.py`: `binary_search_min`, `binary_search_max`, `linear_scan_min`, `linear_scan_max`, `verify_monotonicity`, nearest-rank `p95`, efficiency comparison.
  - `manifest.py`: input validation (rejects bool/float/negative), auto tight bounds `lo = max(max_w, ceil(sum/D))`, `hi = sum`, fast zero-allocation feasibility check, explainer feasibility check, post-solve day plan, boundary certificate, monotonicity visual inspector, sensitivity curve, deterministic IQR/MAD anomaly detection.
  - `generator.py`: seeded synthetic distributions + balanced `1% / 50% / 99%` target generators (no single-parcel shortcut!).
  - `edge_cases.py`: 16 live executable presets + randomized differential fuzz tester.
- `backend/db/` — PyMongo singleton client (warm-reuse safe for Vercel serverless), strict `$jsonSchema` validation, compound indexes (`{ batch_id: 1, seq: 1 }`), chunked `insert_many` (5,000 docs/chunk), MongoDB `$group` bound aggregation, minimal field projection, real aggregation analytics.
- `backend/api/` — FastAPI routes (`/api/health`, `/api/optimize`, `/api/what-if`, `/api/sensitivity`, `/api/scenarios/batch`, `/api/batches/*`, `/api/runs/*`, `/api/analytics`, `/api/benchmarks/*`, `/api/edge-cases/*`).
- `frontend/` — React + Vite + Tailwind v4 + Chart.js (`react-chartjs-2`) + Lucide icons, 9 focused tabs, Light Slate & Obsidian Dark modes, `@media print` PDF experiment report.
- `benchmarks/` — Offline reproducible CLI (`results.json` + 3 `matplotlib` PNGs). `matplotlib` and `numpy` are intentionally excluded from `backend/requirements.txt` so production API deployments stay lean.

## Key Interview Answers
1. **Verifying monotonicity:** Larger capacity can never increase required days in greedy ordered loading (`F*T*` invariant). Confirmed programmatically via `verify_monotonicity()` (plus an injected non-monotonic bug preset) and 1,000-case randomized differential fuzz tests (`binary == linear`).
2. **Min vs. max loop updates:**
   - *Min feasible (floor-mid):* `mid = lo + (hi - lo) // 2`; `if ok: hi = mid else: lo = mid + 1`.
   - *Max feasible (ceil-mid, built for App #3):* `mid = lo + (hi - lo + 1) // 2`; `if ok: lo = mid else: hi = mid - 1`.
   Mixing floor-mid with `lo = mid` infinite-loops when `hi == lo + 1`.
3. **Edge cases & `INFEASIBLE` traps:**
   - Single item larger than `cap` returns `False` immediately (handles the spec's `[90, 20, 20], T=60` trap too).
   - Empty or all-zero manifest returns `EMPTY_DEMAND` (`optimal = 0`).
   - Pre-checking `feasible(hi)` fast-fails `INFEASIBLE` in 1 call.
   - Sample 1 note: upward linear scan from `50` to `60` evaluates **11** probes (`50..60`), not `101` (which is the total span `150 - 50 + 1`).
   - Corridor Spacing exercise: `[0, 2, 5, 9, 14, 20], K = 3` → **`x* = 9`** (chargers at `0, 9, 20`).

## Future Roadmap
- App #2: `backend/algo/worker_pool.py` (`heapq` min-heap, `O(M log k)` check + Gantt chart UI).
- App #3: `backend/algo/corridor.py` (`binary_search_max`, greedy placement + 1D corridor map).
- Optional `ml/` bonus: Learning-Augmented Binary Search (warm-start hint → Exponential + Binary Search, still 100% exact).
- Optional local-only Qiskit appendix: educational comparison showing why monotonic Binary Search `O(log R)` beats unstructured Grover search `O(√R)`.
