# ThresholdFit

[![Live Demo](https://img.shields.io/badge/Live_Demo-thresholdfit.vercel.app-4f46e5?style=flat-square&logo=vercel)](https://thresholdfit.vercel.app)
[![Python](https://img.shields.io/badge/Backend-FastAPI_%2B_PyMongo-0891b2?style=flat-square)](https://fastapi.tiangolo.com)
[![React](https://img.shields.io/badge/Frontend-React_18_%2B_Vite_6-10b981?style=flat-square)](https://react.dev)

**Exact Boundary Optimization with Binary Search on Answer, Exponential (Galloping) Search & Monotonic Feasibility Checking**  
*App #1: Multi-Stop Manifest Capacity (Logistics)* — Live at **[thresholdfit.vercel.app](https://thresholdfit.vercel.app)** · Swagger API at **[thresholdfit.vercel.app/docs](https://thresholdfit.vercel.app/docs)**. **Zero Docker required.**

![ThresholdFit Optimizer UI](docs/screenshots/optimizer_ui.png)

![ThresholdFit Position Invariance](benchmarks/charts/position_invariance.png)

---

## Table of Contents
- [Problem Statement](#problem-statement)
- [Core Algorithm & Complexity](#core-algorithm--complexity)
- [System Architecture](#system-architecture)
- [Optimize Request Flow](#optimize-request-flow)
- [MongoDB Data Model](#mongodb-data-model)
- [Verified Benchmarks (`M = 50,000`, `R = [1, 1,000,000]`)](#verified-benchmarks-m--50000-r--1-1000000)
- [Application Design (9 Focused Tabs)](#application-design-9-focused-tabs)
- [REST API Reference](#rest-api-reference)
- [Testing & Robustness Verification](#testing--robustness-verification)
- [Repository Layout](#repository-layout)
- [Local Quickstart (No Docker)](#local-quickstart-no-docker)
- [Zero-Docker Deployment (Vercel + MongoDB Atlas M0)](#zero-docker-deployment-vercel--mongodb-atlas-m0)
- [Roadmap](#roadmap)

---

## Problem Statement

Given an **ordered** parcel manifest (parcels must be loaded in sequence — never sorted) and a maximum number of delivery days `D`, find the **exact minimum truck capacity `x*`** such that all parcels fit within `D` days, using the minimum number of evaluations of the monotonic feasibility predicate `feasible(x)`.

| Example | Input | Exact Output | Notes |
|---|---|---|---|
| **Spec Sample 1** | Weights `[10, 20, 30, 40, 50]`, `D = 3`, range `[50, 150]` | `x* = 60` (`[10+20+30]`, `[40]`, `[50]`) | Binary Search takes **8 probes** (incl. `hi` pre-check); upward Linear Scan from `50` to `60` takes **11 probes** (`50..60`, not `101` — `101` is the full span `150 - 50 + 1`). |
| **Order Preservation** | `[20, 50, 20]`, `D = 2` | `x* = 70` (`[20+50]`, `[20]`) | Sorting would wrongly return `50`. |
| **Oversized / Tight Cap** | `[10, 20, 30]`, `D = 3`, `HI = 25` | `INFEASIBLE` | Fast-fails in **1 check** (`feasible(HI) == False`). |
| **Corridor Exercise** *(App #3 ready)* | `[0, 2, 5, 9, 14, 20]`, `K = 3` | `x* = 9` (`0, 9, 20`) | Solved by `binary_search_max` (`ceil-mid` loop) in `backend/algo/solver.py`. |

---

## Core Algorithm & Complexity

The solver engine (`backend/algo/`) is **100% pure Python stdlib** — zero FastAPI or MongoDB imports.

- **Minimum Feasible (`F* T*` — App #1 & future App #2):**
  ```python
  # Pre-check feasible(hi) to establish invariant and fast-fail INFEASIBLE in 1 call.
  while lo < hi:
      mid = lo + (hi - lo) // 2   # floor-mid
      if feasible(mid):
          hi = mid                # keep candidate
      else:
          lo = mid + 1            # discard impossible lower half
  ```
- **Maximum Feasible (`T* F*` — built into `solver.py` for App #3):**
  ```python
  while lo < hi:
      mid = lo + (hi - lo + 1) // 2  # ceil-mid prevents infinite loop when hi == lo + 1
      if feasible(mid):
          lo = mid
      else:
          hi = mid - 1
  ```
- **Auto Tight Bounds:** `lo = max(max(weights), ceil(sum(weights) / D))`, `hi = sum(weights)` — computed server-side via MongoDB `$group`.
- **Optimality Proof Engine (Boundary Certificate):** After convergence, verifies both `feasible(x*) == True` and `feasible(x* - 1) == False`.

| Operation | Naive Linear Scan | Binary Search on Answer |
|---|---|---|
| **Find boundary `x*`** | `O((x* - LO) × M)` | `O(M log(HI - LO))` |
| **Feasibility check (`manifest_feasible`)** | `O(M)` time, `O(1)` space | `O(M)` time, `O(1)` space (early exit on `w > cap` or `days > D`) |
| **Auxiliary space** | `O(1)` | `O(1)` |
| **Worst-case probes on `[1, 1,000,000]`** | `1,000,000` | `21` (`⌈log₂(10⁶)⌉ + 1`) |

---

## System Architecture

```mermaid
flowchart LR
    User["User / Reviewer Browser"] --> UI["React 18 + Vite + Tailwind v4 + Chart.js (9 Tabs)"]
    UI -->|"/api/* (Vite proxy dev / Vercel rewrite prod)"| API["FastAPI Backend (backend/main.py)"]
    API -->|"Validates payloads"| Schemas["Pydantic v2 Schemas"]
    API -->|"Calls pure solver"| Algo["Pure Python Engine (backend/algo/)"]
    API -->|"Reads / Writes"| Repo["PyMongo Repository (backend/db/)"]
    Repo --> Mongo[("MongoDB Local Dev / Atlas M0 Prod")]

    subgraph CoreEngine ["backend/algo (Stdlib Only)"]
        Solver["solver.py: binary_min / binary_max / linear / p95 / monotonicity"]
        Manifest["manifest.py: Predicate, Bounds, Proof, Day Plan, IQR/MAD"]
        Gen["generator.py: Distributions & 1%/50%/99% Targets"]
        Edges["edge_cases.py: 16 Presets & Fuzz Tester"]
        Reg["registry.py: App #1 Active, #2 & #3 Ready"]
    end
    Algo --- CoreEngine

    Bench["Offline CLI: benchmarks/run_benchmarks.py"] -->|"Imports directly"| CoreEngine
    Bench -->|"Writes artifacts"| Artifacts["benchmarks/results.json + matplotlib PNGs"]
    Bench -->|"Optional summary upsert"| Mongo
    API -->|"Serves pre-computed files"| Artifacts
    API -.->|"Built-in OpenAPI"| Docs["/docs Swagger UI"]
```

### Engineering Highlights
- **No hardcoded numbers:** Every KPI card, chart, trace, boundary proof, and analytics aggregate comes directly from FastAPI, MongoDB, or `benchmarks/results.json`.
- **Lean production API bundle:** `matplotlib` and `numpy` live exclusively in `benchmarks/requirements-bench.txt`, keeping Vercel serverless deployments small and fast.
- **Warm-safe DB client:** Singleton `PyMongo` client (`maxPoolSize=10`) with strict `$jsonSchema` validation and minimal field projection `{ _id: 0, weight: 1 }`.
- **Dual theme & print reports:** Light Slate (projector-friendly) and Obsidian Dark modes via CSS variables, plus `@media print` styling for clean PDF experiment reports.

---

## Optimize Request Flow

```mermaid
sequenceDiagram
    participant U as React UI (Optimizer / Cargo / Trace)
    participant A as FastAPI (/api/optimize)
    participant D as MongoDB (PyMongo)
    participant S as Pure Algo (solver + manifest)

    U->>A: batch_id OR weights[], days D, optional [LO, HI], compare_linear
    A->>A: Pydantic validation (D > 0, non-neg ints, LO <= HI)
    opt Using saved batch_id
        A->>D: $match + $group (count, min, max, sum)
        A->>D: find({batch_id}, {_id: 0, weight: 1}).sort(seq)
    end
    A->>S: binary_search_min(lo, hi, manifest_feasible)
    S-->>A: SolveResult (optimal, trace, p95_check_ms, total_solve_ms, calls)
    opt compare_linear == true (safety-capped)
        A->>S: linear_scan_min(lo, hi, manifest_feasible, max_probes)
        S-->>A: Linear baseline (OPTIMAL or CAPPED + extrapolated ms)
    end
    A->>S: Build Day Plan + Boundary Proof (feasible(x*) & feasible(x*-1))
    opt persist == true and DB connected
        A->>D: insert optimization_runs document
    end
    A-->>U: JSON result (DB ms vs compute ms, proof, day plan, trace, run_id)
```

---

## MongoDB Data Model

```mermaid
erDiagram
    BATCHES ||--o{ PARCELS : contains
    BATCHES ||--o{ OPTIMIZATION_RUNS : solved_by

    BATCHES {
        string batch_id PK
        string name
        string source
        string distribution
        int parcel_count
        int min_weight
        int max_weight
        long total_weight
        int version
        datetime created_at
    }
    PARCELS {
        string batch_id FK
        int seq
        string parcel_id
        long weight
        string zone
        string priority
    }
    OPTIMIZATION_RUNS {
        string run_id PK
        string batch_id FK
        int batch_version
        string engine
        string algorithm
        string status
        int days_limit
        long lo
        long hi
        long optimal_capacity
        int feasible_calls
        float db_load_ms
        float compute_ms
        float total_solve_ms
        float p95_check_ms
        float solves_per_sec
        float utilization_pct
        object proof
        array trace
        datetime created_at
    }
    BENCHMARK_RUNS {
        string bench_id PK
        string engine
        int item_count
        long range_lo
        long range_hi
        int runs_per_case
        array cases
        array range_sweep
        datetime created_at
    }
```

- **Strict `$jsonSchema` validation** enforces required fields and `weight >= 0` directly in MongoDB (`batches` and `parcels`).
- **Compound unique index** `{ batch_id: 1, seq: 1 }` preserves parcel order and accelerates ordered batch scans.
- **Chunked inserts:** `insert_many(..., ordered=True)` in `5,000`-doc chunks keeps `50,000`-parcel writes smooth (`~4–6 MB` lean footprint — safe for Atlas M0's `512 MB` cap).

---

## Verified Benchmarks (`M = 50,000`, `R = [1, 1,000,000]`)

Measured on Python `3.14.0` via `benchmarks/run_benchmarks.py` (1 warmup + **5 timed runs averaged**, nearest-rank `p95`, separate untimed `tracemalloc` pass with `record_trace=False` for `O(1)` auxiliary space):

| Case | Verified `x*` (`%` of range) | Days (`D`) | Binary Calls | Binary Avg (`ms`) | Binary `p95` (`ms`) | Solves/s | Aux Space (`KB`) | Exp Calls (`ms`) | Linear Calls* | Linear Projected (`ms`)* | Check / Time Speedup* |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **1%** | `10,114` (`1.01%`) | `1,001` | **21** | `56.50` | `3.0847` | `17.70` | `0.36` | `29` (`40.86`) | `10,114`* | `6,856.63`* | **482× / 121×** |
| **50%** | `500,730` (`50.07%`) | `10` | **21** | `51.25` | `2.7230` | `19.51` | `0.28` | `39` (`48.67`) | `500,730`* | `6,315.63`* | **23,844× / 123×** |
| **99%** | `991,396` (`99.14%`) | `10` | **21** | `55.01` | `3.0436` | `18.18` | `0.31` | `41` (`56.36`) | `991,396`* | `6,905.97`* | **47,209× / 126×** |

### Empirical `O(M)` Time & `O(1)` Auxiliary Space (`R = 1,000,000`, `x* ≈ 50%`)
| Parcels (`M`) | Binary Calls | Avg Solve (`ms`) | `p95` Check (`ms`) | Aux Space (`KB`) |
|---:|---:|---:|---:|---:|
| `1,000` | `21` | `1.086` | `0.0657` | **`0.28`** |
| `10,000` | `21` | `10.608` | `0.5933` | **`0.31`** |
| `50,000` | `21` | `48.910` | `2.5688` | **`0.28`** |

> **Resume Bullet:** Built **ThresholdFit**, a full-stack capacity-planning web app (React, FastAPI, MongoDB) using **binary search on answer** and **exponential search** over a monotonic ordered-manifest simulator, cutting feasibility evaluations from **991,396 to 21** (**99.998% reduction**, **47,209×**) and solve time from **6,906 ms (lower bound) to 55.01 ms** with **0.28–0.36 KB** `O(1)` auxiliary space on a **50,000-parcel, `[1, 1,000,000]`** workload.

> \* Linear scan was capped at `5,000` measured probes. Early small-capacity checks fail immediately (`days > D` exits after few parcels), so extrapolated linear time is a **conservative lower bound**.

## Design Trade-Offs
- **Binary Search vs. Exponential Search:** Binary Search guarantees a flat `⌈log₂(R)⌉ + 1` ceiling (`21` probes at `1%/50%/99%`). Exponential Search pays `~2 log₂(x* - LO)` when `x*` sits far from `LO = 1` (`29/39/41` probes), **but wins** when tight bounds (`ceil(sum / D)`) place `x*` right near `LO`.
- **Auxiliary Space (`0.28 KB`) vs. Traced Execution (`~6 KB`):** The feasibility check itself uses `O(1)` extra space; storing the step-by-step UI trace adds `O(log R)` entries (~`6.13 KB` on Sample 1).
- **MongoDB Atlas M0 vs. Local JSON:** MongoDB adds `$jsonSchema` validation, compound `{ batch_id, seq }` indexing, `$facet` analytics, and live `dbStats` quota tracking at the cost of requiring a DB connection for saved history/batches (`Inline` solving, `Benchmarks`, and `Edge Case Lab` work even offline).
- **Vercel Serverless `4.5 MB` Limit:** Keeps hosting free and zero-Docker, while very large CSV imports (> `4.5 MB`) belong on local dev.

## Corridor Spacing Exercise Trace (`[0, 2, 5, 9, 14, 20]`, `K = 3`)
- **Bounds:** `lo = 1`, `hi = pos[-1] - pos[0] = 20` (upper-mid `ceil-mid` loop for maximum feasible spacing).
- `mid = 10` (`[1, 20]`): place at `0`, next `>= 10` is `14`, no `>= 24` → **FALSE** (`hi = 9`)
- `mid = 5` (`[1, 9]`): `0, 5, 14` → **TRUE** (`lo = 5`)
- `mid = 7` (`[5, 9]`): `0, 9, 20` → **TRUE** (`lo = 7`)
- `mid = 8` (`[7, 9]`): `0, 9, 20` → **TRUE** (`lo = 8`)
- `mid = 9` (`[8, 9]`): `0, 9, 20` → **TRUE** (`lo = 9`, loop ends!) → **Final `x* = 9`**.

| Scaling Charts | |
|---|---|
| ![Calls vs Range](benchmarks/charts/calls_vs_range.png) | ![Time vs Range](benchmarks/charts/time_vs_range.png) |

Full sweep tables (`R ∈ {100 … 1,000,000}` and `M ∈ {1k, 10k, 50k}`) are in [docs/BENCHMARK_REPORT.md](docs/BENCHMARK_REPORT.md) and [benchmarks/results.json](benchmarks/results.json).

---

## Application Design (9 Focused Tabs)

| Group | Tab | Highlights |
|---|---|---|
| **MAIN** | **1. Optimizer** | Real MongoDB KPIs, `Mongo Batch` / `Inline` inputs, Auto Bound Finder, Hero `x*`, Fleet Fill donut ring, Boundary Certificate, `x* vs. D` mini-chart, Recent Activity |
| **MAIN** | **2. Cargo Planner** | Vector truck-bay SVG diagrams with hover tooltips & hatched slack, bottleneck highlight, zone/ID filters, **Live What-If Capacity Slider**, dual-axis trade-off curve |
| **MAIN** | **3. Algorithm Trace** | Animated `[LO, MID, HI]` range bar, Time-Travel Debugger (`0.5× / 1× / 2× / 5×`), Optimization Explainer, **Algorithm Race Arena**, **Monotonicity Visual Inspector** |
| **MAIN** | **4. Benchmarks** | Interactive Chart.js + `matplotlib` PNG toggle, log-scale toggle, exact 10-column table, JSON/CSV exports, Complexity Playground, safe live mini-benchmark |
| **MAIN** | **5. Edge Case Lab** | 16 live API presets (empty, zero demand, giant outlier, order check, `INFEASIBLE`, 64-bit sums, non-monotonic bug catcher) + **Differential Fuzz Tester** |
| **DATA & ANALYSIS** | **6. Dataset Studio** | Batch CRUD, idempotent `Seed Demo Batches` + optional `Seed 50k`, CSV/JSON upload, synthetic generator (`1% / 50% / 99%` targets), preview table, **IQR/MAD Anomaly Detector** |
| **DATA & ANALYSIS** | **7. Run Comparison** | **Multi-Scenario Runner** (`D = 2, 3, 5, 7, 10`) + GrowthBook-style side-by-side table with diverging delta bars and speedup banner |
| **DATA & ANALYSIS** | **8. History & Analytics** | MongoDB aggregations (`today / 7d / 30d / all`), outcome doughnut, size buckets, trend chart, audit log with **Replay in Trace**, JSON/CSV downloads, **Print-to-PDF report** |
| **LEARN** | **9. Docs & API** | Min vs. max loop cards, complexity table, interview Q&As, verified Sample 1 & Corridor answers, copyable JSON payloads, live link to FastAPI `/docs` |

Top bar adds a **Live Engine Pill**, **MongoDB Health Popover** (`ping ms` + doc counts), **Light/Dark Theme Toggle**, and **Workspace Settings Popover**.

---

## REST API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | API status, MongoDB ping `ms`, collection counts, engine registry |
| `POST` | `/api/optimize` | Binary Search / Linear Scan optimization, proof, trace, optional DB save |
| `POST` | `/api/what-if` | Single-capacity day-plan simulation for the live Cargo Planner slider |
| `POST` | `/api/sensitivity` | Computes `x*` across `D = 1..max_d` for the trade-off curve |
| `POST` | `/api/scenarios/batch` | Runs multiple `D` values in one request and persists each run |
| `GET / POST` | `/api/batches` | List or create parcel batches |
| `POST` | `/api/batches/upload` | Validate & import `.csv` / `.json` manifests (with IQR/MAD anomaly check) |
| `POST` | `/api/batches/generate` | Generate synthetic manifests (incl. `target_percentile` `1%/50%/99%`) |
| `POST` | `/api/batches/seed` | Idempotently seed 5 demo batches (+ optional `50k` local batch) |
| `GET / DELETE` | `/api/batches/{id}` | Paginated preview or delete batch + parcels (`/anomalies` sub-route) |
| `GET / DELETE` | `/api/runs`, `/api/runs/{id}` | Audit log listing, full trace fetch, delete |
| `POST` | `/api/runs/compare` | Side-by-side deltas, winner, and speedup across 2–8 saved runs |
| `GET` | `/api/runs/{id}/export` | Download JSON or CSV report (`?format=json\|csv`) |
| `GET` | `/api/analytics` | MongoDB aggregation metrics (`?range=all\|today\|7d\|30d`) |
| `GET / POST` | `/api/benchmarks/latest`, `/run` | Pre-computed results JSON, PNG charts (`/charts/{name}`), safe mini-bench |
| `GET / POST` | `/api/edge-cases`, `/run`, `/fuzz` | Preset metadata, live preset runner, differential fuzz tester |

Interactive OpenAPI tester is served natively at **`/docs`**.

---

## Testing & Robustness Verification

Run all **29 automated tests** (`24` unit/fuzz/API-guard pass standalone; `5` MongoDB integration tests run when `mongod`/Atlas is connected):
```powershell
.\backend\.venv\Scripts\python.exe -m pytest -v
```

- `tests/test_solver.py` — `binary_search_min`, `binary_search_max` (incl. Corridor `x* = 9`), `INFEASIBLE` fast-fail, `INVALID_INPUT`, linear cap/extrapolation, nearest-rank `p95`, monotonicity bug catch, `10¹³` overflow safety.
- `tests/test_manifest.py` — All 16 edge-case presets, Spec Sample 1 (`11` linear upward checks), strict order preservation, bool/float rejection, sensitivity monotonicity, proof & day-plan integrity.
- `tests/test_fuzz.py` — **1,000 randomized differential manifests** asserting `binary == linear`, boundary proof, day-plan sum integrity, and zero monotonicity violations.
- `tests/test_data.py` — All 6 distributions, `1% / 50% / 99%` target accuracy, IQR/MAD outlier/duplicate/invalid detection.
- `tests/test_api_integration.py` — Full FastAPI + MongoDB lifecycle on isolated `thresholdfit_test_suite` DB (dropped cleanly after tests), including direct `$jsonSchema` negative-weight rejection.

---

## Repository Layout

```text
thresholdfit/
├── api/index.py             # Vercel serverless wrapper importing backend.main:app
├── backend/
│   ├── algo/                # Pure Python solver, manifest, generator, edge cases, registry
│   ├── db/                  # Singleton PyMongo client, $jsonSchema, indexes, repos, seeder
│   ├── api/                 # FastAPI routers & Pydantic v2 schemas
│   └── main.py              # App entrypoint, lifespan seeding, SPA static serving
├── frontend/                # React 18 + Vite 6 + Tailwind v4 + Chart.js (9 tabs)
├── benchmarks/              # Reproducible 50k x 1M CLI, results.json, 3 matplotlib PNGs
├── tests/                   # Unit, fuzz (1,000 cases), CSV fixtures, API/DB integration tests
├── docs/                    # ARCHITECTURE.md & BENCHMARK_REPORT.md
├── requirements.txt         # Lean runtime deps for Vercel serverless API
├── vercel.json              # Zero-Docker Vite + FastAPI routing config
└── pytest.ini               # Pytest configuration
```

---

## Local Quickstart (No Docker)

### 1. Start MongoDB on `127.0.0.1:27017`
Start the Windows `MongoDB` service (as Administrator), **or** run a user-space instance:
```powershell
mongod --dbpath ".\.mongodb-data" --bind_ip 127.0.0.1 --port 27017
```

### 2. Backend (`FastAPI`)
```powershell
py -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt -r benchmarks\requirements-bench.txt -r tests\requirements-test.txt
Copy-Item backend\.env.example backend\.env   # if missing
.\backend\.venv\Scripts\python.exe -m backend.db.seed
.\backend\.venv\Scripts\uvicorn.exe backend.main:app --reload --port 8000
```
API docs: http://127.0.0.1:8000/docs

### 3. Frontend (`React + Vite`)
```powershell
cd frontend
npm install
npm run dev
```
UI: http://localhost:5173 (proxies `/api` and `/docs` to `:8000`).

### 4. Tests & Benchmarks
```powershell
.\backend\.venv\Scripts\python.exe -m pytest -v
.\backend\.venv\Scripts\python.exe benchmarks\run_benchmarks.py
```

---

## Zero-Docker Deployment (Vercel + MongoDB Atlas M0)

1. Push this repository to GitHub (`.env`, `.venv`, `node_modules`, and `.mongodb-data` are gitignored).
2. In **Vercel → Add New → Project**, import the repo — **leave Root Directory blank (`./`)** so `vercel.json` builds `frontend/dist` and routes `/api/*`, `/docs`, `/redoc`, and `/openapi.json` to `api/index.py`.
3. Under **Vercel → Storage → Marketplace**, add **MongoDB Atlas** and **explicitly select the Free (M0 Sandbox)** tier (`512 MB`, no credit card). Verify `MONGODB_URI` is injected (optionally set `MONGODB_DB=thresholdfit`) and redeploy once.
4. Open the live `*.vercel.app` URL → **Dataset Studio** → click **`Seed Demo Batches`**.

*(Notes: Vercel serverless request bodies cap at `4.5 MB`, so large CSV uploads belong on local dev. Atlas M0 pauses after `30` days of zero connections and can be resumed in one click. Render Static Site + Native Python Web Service works with zero code changes as an alternative.)*

---

## Roadmap
- **App #2 — Batch-Queue Concurrency Sizing** (`heapq` min-heap, `O(M log k)` check, worker Gantt timeline, `INFEASIBLE` SLA trap).
- **App #3 — Corridor Infrastructure Spacing** (`binary_search_max` already implemented in `solver.py`, greedy placement, 1D corridor map).
- **Optional `ml/` bonus** — Learning-Augmented Binary Search (warm-start hint → Exponential + Binary Search, still 100% exact).
- **Optional local Qiskit appendix** — Educational comparison showing why monotonic Binary Search `O(log R)` outperforms unstructured Grover search `O(√R)`.

---

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/BENCHMARK_REPORT.md](docs/BENCHMARK_REPORT.md) for deeper technical notes and interview Q&A answers.
