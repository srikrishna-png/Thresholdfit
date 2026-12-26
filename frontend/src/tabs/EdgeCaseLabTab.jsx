import React, { useEffect, useState } from 'react';
import { CheckCircle2, Play, ShieldAlert, ShieldCheck, Shuffle, XCircle } from 'lucide-react';
import { api, fmtMs, fmtNum } from '../api/client.js';

export default function EdgeCaseLabTab({ onLoadTrace }) {
  const [presets, setPresets] = useState([]);
  const [resultsMap, setResultsMap] = useState({});
  const [runningAll, setRunningAll] = useState(false);
  const [runningOne, setRunningOne] = useState(null);
  const [suiteElapsedMs, setSuiteElapsedMs] = useState(null);
  const [fuzzCount, setFuzzCount] = useState(200);
  const [fuzzSeed, setFuzzSeed] = useState(42);
  const [fuzzResult, setFuzzResult] = useState(null);
  const [fuzzElapsedMs, setFuzzElapsedMs] = useState(null);
  const [fuzzLoading, setFuzzLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api
      .listEdgeCases()
      .then((d) => {
        if (!active) return;
        setPresets(d.presets || []);
        // Auto-run all presets on mount so live PASS evidence shows immediately
        const t0 = performance.now();
        setRunningAll(true);
        return api.runEdgeCases(null).then((r) => {
          if (!active) return;
          const next = {};
          (r.results || []).forEach((item) => {
            next[item.preset.id] = item;
          });
          setResultsMap(next);
          setSuiteElapsedMs(performance.now() - t0);
        });
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setRunningAll(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function runAll() {
    setRunningAll(true);
    setError('');
    const t0 = performance.now();
    try {
      const r = await api.runEdgeCases(null);
      const next = {};
      (r.results || []).forEach((item) => {
        next[item.preset.id] = item;
      });
      setResultsMap(next);
      setSuiteElapsedMs(performance.now() - t0);
    } catch (e) {
      setError(`Failed to run edge cases: ${e.message}`);
    } finally {
      setRunningAll(false);
    }
  }

  async function runSingle(id) {
    setRunningOne(id);
    setError('');
    try {
      const r = await api.runEdgeCases(id);
      if (r.results?.[0]) {
        setResultsMap((prev) => ({ ...prev, [id]: r.results[0] }));
      }
    } catch (e) {
      setError(`Preset '${id}' failed: ${e.message}`);
    } finally {
      setRunningOne(null);
    }
  }

  async function runFuzz() {
    setFuzzLoading(true);
    setError('');
    const t0 = performance.now();
    try {
      const r = await api.runFuzz({ num_cases: Number(fuzzCount), seed: Number(fuzzSeed) });
      setFuzzResult(r);
      setFuzzElapsedMs(performance.now() - t0);
    } catch (e) {
      setError(`Fuzz test failed: ${e.message}`);
    } finally {
      setFuzzLoading(false);
    }
  }

  const doneCount = Object.keys(resultsMap).length;
  const passedCount = Object.values(resultsMap).filter((x) => x.passed).length;

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 rounded-xl text-xs bg-rose-500/12 border border-rose-500/30 text-rose-500">
          {error}
        </div>
      )}
      {/* Header action bar */}
      <div className="tf-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-500" />
            Live Edge-Case Verification Suite ({presets.length} Presets)
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Every preset executes live through FastAPI validation, solver, optimality proof, and exhaustive monotonicity check (zero mocked checks).
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {doneCount > 0 && (
            <span
              className="px-3 py-1 rounded-full text-xs font-bold"
              style={{
                background: passedCount === doneCount ? 'var(--ok-soft)' : 'var(--bad-soft)',
                color: passedCount === doneCount ? 'var(--ok)' : 'var(--bad)',
              }}
            >
              {passedCount} / {doneCount} PASSED{suiteElapsedMs != null ? ` · ${fmtMs(suiteElapsedMs)}` : ''}
            </span>
          )}
          <button onClick={runAll} disabled={runningAll} className="tf-btn-primary flex items-center gap-2">
            <Play className="w-4 h-4" />
            {runningAll ? 'Running All…' : 'Run All Presets'}
          </button>
        </div>
      </div>

      {/* Preset cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {presets.map((p) => {
          const res = resultsMap[p.id];
          return (
            <div key={p.id} className="tf-card p-4 flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full tf-subtle">
                    {p.category}
                  </span>
                  {res && (
                    <span
                      className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full"
                      style={{
                        background: res.passed ? 'var(--ok-soft)' : 'var(--bad-soft)',
                        color: res.passed ? 'var(--ok)' : 'var(--bad)',
                      }}
                    >
                      {res.passed ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                      {res.passed ? 'PASS' : 'FAIL'}
                    </span>
                  )}
                </div>
                <div className="font-bold text-sm">{p.title}</div>
                <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {p.description}
                </p>
              </div>

              {res && (
                <div className="tf-subtle rounded-xl p-2.5 text-[11px] space-y-1 font-mono-code">
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>Expected</span>
                    <span>
                      {p.expected_status}
                      {p.expected_optimal !== null ? ` (${fmtNum(p.expected_optimal)})` : ''}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>Actual</span>
                    <span className={res.passed ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                      {res.actual_status}
                      {res.actual_optimal !== null ? ` (${fmtNum(res.actual_optimal)})` : ''}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>Checks</span>
                    <span>
                      {res.feasible_calls} binary
                      {res.linear_calls != null ? ` vs ${res.linear_calls} linear` : ''}
                    </span>
                  </div>
                  {res.reason && (
                    <div className="font-sans pt-1 border-t" style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
                      {res.reason}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  onClick={() => runSingle(p.id)}
                  disabled={runningOne === p.id}
                  className="tf-btn-ghost flex-1 text-xs"
                >
                  {runningOne === p.id ? 'Testing…' : 'Run Test'}
                </button>
                {res?.solve_payload?.result?.trace?.length > 0 && (
                  <button
                    onClick={() => onLoadTrace({ ...res.solve_payload, input_weights: p.weights })}
                    className="tf-btn-ghost text-xs text-indigo-500"
                  >
                    Open Trace
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Automatic Differential Fuzz Tester */}
      <div className="tf-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Shuffle className="w-4 h-4 text-cyan-500" />
              Automatic Randomized Differential Fuzz Tester
            </h3>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Generates random manifests (uniform, skewed, identical, tiny), asserts <strong>Binary == Linear</strong>, checks boundary proofs, and tests full monotonicity.
            </p>
          </div>
          <div className="flex items-end gap-2 flex-wrap">
            <label className="space-y-1 text-[11px]">
              <span style={{ color: 'var(--text-muted)' }}>Count</span>
              <input
                type="number"
                min={10}
                max={500}
                value={fuzzCount}
                onChange={(e) => setFuzzCount(e.target.value)}
                className="tf-input w-24 text-xs font-mono-code block"
              />
            </label>
            <label className="space-y-1 text-[11px]">
              <span style={{ color: 'var(--text-muted)' }}>Seed</span>
              <input
                type="number"
                value={fuzzSeed}
                onChange={(e) => setFuzzSeed(e.target.value)}
                className="tf-input w-24 text-xs font-mono-code block"
              />
            </label>
            <button onClick={runFuzz} disabled={fuzzLoading} className="tf-btn-primary text-xs py-2">
              {fuzzLoading ? 'Fuzzing…' : 'Run Fuzz Test'}
            </button>
          </div>
        </div>

        {fuzzResult && (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
            <div className="tf-subtle rounded-xl p-3">
              <div style={{ color: 'var(--text-muted)' }}>Passed / Total</div>
              <div className={`text-lg font-extrabold font-mono-code ${fuzzResult.all_passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                {fuzzResult.passed} / {fuzzResult.num_cases}
              </div>
            </div>
            <div className="tf-subtle rounded-xl p-3">
              <div style={{ color: 'var(--text-muted)' }}>Non-Monotonic</div>
              <div className="text-lg font-extrabold font-mono-code">{fuzzResult.non_monotonic_count}</div>
            </div>
            <div className="tf-subtle rounded-xl p-3">
              <div style={{ color: 'var(--text-muted)' }}>Avg Binary Calls</div>
              <div className="text-lg font-extrabold font-mono-code text-indigo-600 dark:text-indigo-400">{fuzzResult.avg_binary_calls}</div>
            </div>
            <div className="tf-subtle rounded-xl p-3">
              <div style={{ color: 'var(--text-muted)' }}>Avg Linear Calls</div>
              <div className="text-lg font-extrabold font-mono-code text-rose-600 dark:text-rose-400">{fuzzResult.avg_linear_calls}</div>
            </div>
            <div className="tf-subtle rounded-xl p-3">
              <div style={{ color: 'var(--text-muted)' }}>Check Reduction</div>
              <div className="text-lg font-extrabold font-mono-code text-emerald-600 dark:text-emerald-400">{fuzzResult.check_reduction_pct}%</div>
            </div>
            <div className="tf-subtle rounded-xl p-3">
              <div style={{ color: 'var(--text-muted)' }}>Elapsed</div>
              <div className="text-lg font-extrabold font-mono-code text-cyan-700 dark:text-cyan-400">
                {fuzzElapsedMs != null ? fmtMs(fuzzElapsedMs) : '—'}
              </div>
            </div>
          </div>
        )}

        {fuzzResult?.failures?.length > 0 && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2 text-xs">
            <div className="font-bold text-rose-500 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4" /> Failing Reproducers Saved
            </div>
            {fuzzResult.failures.map((f) => (
              <div key={f.case_index} className="font-mono-code text-[11px]">
                Case #{f.case_index}: {f.error} — weights={JSON.stringify(f.weights)}, D={f.days}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
