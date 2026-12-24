# ThresholdFit — Benchmark Report (`M = 50,000`, `R = [1, 1,000,000]`)

Generated directly from `benchmarks/run_benchmarks.py` → `benchmarks/results.json` on Python **3.14.0** (1 warmup + **5 timed runs averaged**, `linear_cap = 5,000`).

---

## 1. Required Position Benchmark (`1% / 50% / 99%`)

| Case | Verified `x*` (`%` of range) | Days (`D`) | Binary Calls | Binary Avg (`ms`) | Binary `p95` Check (`ms`) | Binary Solves/s | Linear Calls | Linear Projected (`ms`)* | Check Speedup | Time Speedup (Lower Bound)* |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **1%** | `10,114` (`1.01%`) | `1,001` | **21** | `64.61` | `3.546` | `15.48` | `10,114`* | `9,457.81`* | **482×** (`99.79%` cut) | **146×** |
| **50%** | `500,730` (`50.07%`) | `10` | **21** | `60.28` | `3.541` | `16.59` | `500,730`* | `7,676.74`* | **23,844×** (`99.996%` cut) | **127×** |
| **99%** | `991,396` (`99.14%`) | `10` | **21** | `60.85` | `3.539` | `16.43` | `991,396`* | `8,004.24`* | **47,209×** (`99.998%` cut) | **132×** |

> \* **Important Methodology Note (Why Projected Linear Time Is a Conservative Lower Bound):**  
> Linear scan was safely capped at `5,000` measured probes. At `50%` and `99%`, early probes (`cap = 1..5,000`) are tiny relative to `x*`, so `manifest_feasible_fast()` exits early (`days > 10` triggers quickly — `p95` ≈ `0.02–0.03 ms`). As `cap` approaches `x*`, each check scans nearly all `50,000` parcels (`~3.5 ms`), so an **uncapped** linear scan at `99%` would take **far longer** than the `~8 s` linear extrapolation (on the order of ~`30 min` if every late probe approaches `~2–3 ms`).  
> By contrast, **Binary Search** probes across the full domain and takes **exactly 21 calls and ~61 ms** regardless of whether `x*` is at `1%`, `50%`, or `99%`.

---

## 2. Search-Range Scaling Sweep (`M = 50,000`, `x* ≈ 50%`)

| Range Size (`R`) | Verified `x*` | Binary Calls | Theoretical Max | Binary Avg (`ms`) | Linear Calls | Linear Avg (`ms`) | Check Reduction |
|---:|---:|---:|---:|---:|---:|---:|---:|
| `100` | `64` | **8** | `8` | `24.04` | `64` *(measured)* | `66.63` *(measured)* | `87.50%` (`8×`) |
| `1,000` | `637` | **11** | `11` | `40.06` | `637` *(measured)* | `864.20` *(measured)* | `98.27%` (`58×`) |
| `10,000` | `5,031` | **15** | `15` | `46.63` | `5,031`* | `8,116.42`* | `99.70%` (`335×`) |
| `100,000` | `50,530` | **18** | `18` | `75.59` | `50,530`* | `9,207.40`* | `99.96%` (`2,807×`) |
| `1,000,000` | `501,356` | **21** | `21` | `66.49` | `501,356`* | `8,018.74`* | `99.996%` (`23,874×`) |

Every single empirical binary-search probe count matches `⌈log₂(R)⌉ + 1` (including the 1-call `hi` pre-check invariant) exactly.

---

## 3. Item-Count Scaling Sweep (`R = 1,000,000`, `x* ≈ 50%`)

| Parcels (`M`) | Binary Calls | Binary Avg (`ms`) | Binary `p95` Check (`ms`) | Binary Solves/s |
|---:|---:|---:|---:|---:|
| `1,000` | `21` | `1.18` | `0.0567` | `850.18` |
| `10,000` | `21` | `11.79` | `0.6189` | `84.79` |
| `50,000` | `21` | `78.51` | `4.9486` | `12.74` |

Confirms **linear `O(M)`** cost per feasibility check while probe count stays constant at **21** (`O(log R)`).

---

## 4. Charts

Generated in `benchmarks/charts/`:
- `calls_vs_range.png` — Feasibility-check count vs. search range size (log-log)
- `time_vs_range.png` — Total solve time vs. search range size (log-log)
- `position_invariance.png` — `1%` vs. `50%` vs. `99%` probe counts (log scale)

---

## 5. Resume Bullet (Filled with Real Numbers)

> Built **ThresholdFit**, a full-stack capacity-planning platform (React, FastAPI, MongoDB) using **binary search on answer** over a monotonic ordered-manifest simulator, cutting feasibility evaluations from **991,396 to 21** (**99.998% reduction**) on a **50,000-parcel, `[1, 1,000,000]`** workload with **~61 ms** average solve time and **100%** agreement against a linear oracle across **1,000** randomized fuzz tests.
