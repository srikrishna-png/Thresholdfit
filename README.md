# ThresholdFit

**Binary Search on Answer + Monotonic Feasibility Optimizer** (App #1: *Multi-Stop Manifest Capacity*) built with **React + Vite + Tailwind + Chart.js**, **FastAPI**, and **MongoDB** — **zero Docker required**.

## Features (9 Focused Tabs)
1. **Optimizer** — Live planner, auto tight bounds (`MongoDB $group`), Hero `x*`, Utilization Donut, Boundary Certificate (`feasible(x*-1)=F`, `feasible(x*)=T`), `x* vs D` sensitivity mini-chart, real MongoDB KPIs & Recent Activity.
2. **Cargo Planner** — Vector truck-bay loader per day, parcel hover tooltips, zone/ID filters, **Live What-If Capacity Slider**, and full `D = 1..14` trade-off chart.
3. **Algorithm Trace** — Animated `[lo, mid, hi]` range bar, Time-Travel Debugger (`0.5× / 1× / 2× / 5×`), Optimization Explainer, **Algorithm Race Arena** (Binary vs. Linear), and **Monotonicity Visual Inspector**.
4. **Benchmarks** — Reproducible `M = 50,000`, `[1, 1,000,000]`, `1% / 50% / 99%` (5-run avg) charts, `matplotlib` PNG viewer, Complexity Playground, safe live mini-benchmark, JSON/CSV exports.
5. **Edge Case Lab** — 16 live API presets (including Sample 1 `11` vs `101` note, `EMPTY_DEMAND`, `INFEASIBLE`, 64-bit sums, non-monotonic bug catcher) + randomized differential Fuzz Tester.
6. **Dataset Studio** — MongoDB batch CRUD, CSV/JSON upload, synthetic generator (`uniform`, `skewed_outliers`, `bimodal`, `normal_like`, `duplicates`, `identical`, and exact `1%/50%/99%` targets), preview, and deterministic IQR/MAD Anomaly Detector.
7. **Run Comparison** — GrowthBook-style side-by-side comparison table with diverging delta bars, speedup badge, and **Multi-Scenario Runner** (`D = 2, 3, 5, 7, 10`).
8. **History & Analytics** — Real MongoDB aggregation dashboards (`today / 7d / 30d / all`), run audit log, **Replay in Trace**, JSON/CSV downloads, and **Print-to-PDF** experiment report.
9. **Docs & API** — Learning Center cards, min vs. max loop code, interview Q&As, sample payloads, and live link to FastAPI Swagger UI (`/docs`).

---

## Local Quickstart (Windows PowerShell, No Docker)

### 1. Ensure MongoDB is running on `127.0.0.1:27017`
Start the Windows `MongoDB` service (as Administrator), **or** run a user-space instance:
```powershell
mongod --dbpath ".\.mongodb-data" --bind_ip 127.0.0.1 --port 27017
```

### 2. Backend (`FastAPI`)
```powershell
py -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt -r benchmarks\requirements-bench.txt -r tests\requirements-test.txt
Copy-Item backend\.env.example backend\.env   # if not already present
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

## Zero-Docker Deployment (Vercel + Atlas M0 Free)
This repo is pre-configured with `vercel.json`, `api/index.py`, and a lean root `requirements.txt` (`matplotlib`/`numpy` stay isolated in `benchmarks/requirements-bench.txt`):

1. Push `c:\Projects\Wt projects\thresholdfit` to a GitHub repository (`.env`, `.venv`, `node_modules`, and `.mongodb-data` are gitignored).
2. In **Vercel → Add New → Project**, import that GitHub repo — leave **Root Directory** blank (`./`). Vercel reads `vercel.json` automatically, builds `frontend/dist` with Vite, and wraps `api/index.py` (`backend.main:app`) with `/api/*`, `/docs`, `/redoc`, and `/openapi.json` rewrites.
3. Under **Vercel → Storage → Marketplace**, add **MongoDB Atlas** and **explicitly select the Free (M0 Sandbox)** tier (512 MB, no credit card). Verify `MONGODB_URI` is injected (set `MONGODB_DB=thresholdfit` optionally).
4. Once deployed, open the live site → **Dataset Studio** → click **Seed Demo Batches** (one click populates all 5 starter batches + 4 starter runs on Atlas M0 if cold start hasn't already).
5. *(Note: Vercel serverless request bodies cap at 4.5 MB, so large CSV uploads belong on local dev; Atlas M0 pauses after 30 days of zero connections.)*
6. **Render alternative (no Docker):** Deploy `backend/` as a Native Python Web Service (`uvicorn backend.main:app --host 0.0.0.0 --port $PORT`) + `frontend/` as a Static Site pointing at the same Atlas M0 URI.

See [docs/BENCHMARK_REPORT.md](docs/BENCHMARK_REPORT.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for measured results and technical details.
