# ThresholdFit — Benchmark Report (`M = 50,000`, `R = [1, 1,000,000]`)

Generated directly from `benchmarks/run_benchmarks.py` → `benchmarks/results.json` on Python **3.14.0** (1 warmup + **5 timed runs averaged**, `linear_cap = 5,000`, separate untimed `tracemalloc` pass with `record_trace=False` to measure true `O(1)` auxiliary solver space).

---

## 1. Required Position Benchmark (`1% / 50% / 99%`)

| Case | Verified `x*` (`%` of range) | Days (`D`) | Binary Calls | Binary Avg (`ms`) | Binary `p95` (`ms`) | Solves/s | Aux Space (`KB`) | Exp Calls (`ms` / `KB`) | Linear Calls* | Linear Projected (`ms`)* | Check / Time Speedup* |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **1%** | `10,114` (`1.01%`) | `1,001` | **21** | `56.50` | `3.0847` | `17.70` | `0.36` | `29` (`40.86` / `1.36`) | `10,114`* | `6,856.63`* | **482× / 121×** |
| **50%** | `500,730` (`50.07%`) | `10` | **21** | `51.25` | `2.7230` | `19.51` | `0.28` | `39` (`48.67` / `1.06`) | `500,730`* | `6,315.63`* | **23,844× / 123×** |
| **99%** | `991,396` (`99.14%`) | `10` | **21** | `55.01` | `3.0436` | `18.18` | `0.31` | `41` (`56.36` / `1.22`) | `991,396`* | `6,905.97`* | **47,209× / 126×** |

*(Exact `median_solve_ms`, `min_solve_ms`, and `max_solve_ms` for every case are stored in `benchmarks/results.json` and displayed live in the **Benchmarks** tab.)*

> **Trade-off note (Binary vs. Exponential Search):** Starting from an untightened `LO = 1` with `x* >= 10,114`, Exponential Search pays `O(2 log(x* - LO))` probes (`29 / 39 / 41` vs Binary's flat `21`). Exponential Search shines when tight lower bounds (`ceil(sum / D)`) place `x*` very close to `LO` (e.g., skewed outlier manifests).
>
> \* **Linear projection caveat:** Linear scan was capped at `5,000` measured probes. Early probes fail quickly (`days > D` exits after few parcels), so extrapolated linear time is a **conservative lower bound**.

---

## 2. Search-Range Scaling Sweep (`M = 50,000`, `x* ≈ 50%`)

| Range Size (`R`) | Binary Calls | Exp Calls | Linear Calls | Aux Space (`KB`) |
|---:|---:|---:|---:|---:|
| `100` | **8** | `13` | `64` *(measured)* | `0.16` |
| `1,000` | **11** | `21` | `637` *(measured)* | `0.25` |
| `10,000` | **15** | `27` | `5,031`* | `0.28` |
| `100,000` | **18** | `33` | `50,530`* | `0.34` |
| `1,000,000` | **21** | `39` | `501,356`* | `0.28` |

---

## 3. Item-Count Scaling Sweep (`R = 1,000,000`, `x* ≈ 50%`) — Empirical `O(M)` Time & `O(1)` Space

| Parcels (`M`) | Binary Calls | Binary Avg (`ms`) | Binary `p95` Check (`ms`) | Aux Space (`KB`) |
|---:|---:|---:|---:|---:|
| `1,000` | **21** | `1.086` | `0.0657` | **`0.28`** |
| `10,000` | **21** | `10.608` | `0.5933` | **`0.31`** |
| `50,000` | **21** | `48.910` | `2.5688` | **`0.28`** |

Scaling `M` by **50×** scales solve time linearly (`1.09 → 48.91 ms`), keeps probe count flat at **21** (`O(log R)`), and keeps auxiliary solver memory flat at **`0.28 KB` (`O(1)`)**.

---

## 4. Charts

Generated in `benchmarks/charts/`:
- `calls_vs_range.png` — Feasibility-check count vs. search range size (Binary vs. Exponential vs. Linear, log-log)
- `time_vs_range.png` — Total solve time vs. search range size (log-log)
- `position_invariance.png` — `1%` vs. `50%` vs. `99%` probe counts (log scale)

---

## 5. Resume Bullet (Filled with Verified Numbers)

> Built **ThresholdFit**, a full-stack capacity-planning web app (React, FastAPI, MongoDB) using **binary search on answer** and **exponential search** over a monotonic ordered-manifest simulator, cutting feasibility evaluations from **991,396 to 21** (**99.998% reduction**, **47,209×** fewer checks) and solve time from **6,906 ms (lower bound) to 55.01 ms** with **0.28–0.36 KB** `O(1)` auxiliary space on a **50,000-parcel, `[1, 1,000,000]`** workload, verified across **1,000** randomized differential fuzz tests.
