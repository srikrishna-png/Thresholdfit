import React, { useState } from 'react';
import { Download, GitCompareArrows, Layers, Play, Trophy } from 'lucide-react';
import { api, csvSafe, downloadTextFile, fmtMs, fmtNum } from '../api/client.js';

export default function RunComparisonTab({ runs, batches, selectedBatchId, onRefreshRuns }) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [compData, setCompData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Multi-Scenario Planner state
  const [scMode, setScMode] = useState(batches.length ? 'batch' : 'inline');
  const [scBatchId, setScBatchId] = useState(selectedBatchId || '');
  const [scInlineText, setScInlineText] = useState('10, 20, 30, 40, 50');
  const [scDaysInput, setScDaysInput] = useState('2, 3, 5, 7, 10');
  const [scResult, setScResult] = useState(null);
  const [scLoading, setScLoading] = useState(false);

  function toggleId(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 6 ? [...prev, id] : prev,
    );
  }

  async function handleCompare() {
    if (selectedIds.length < 2) {
      setError('Select at least 2 saved runs to compare.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const r = await api.compareRuns(selectedIds);
      setCompData(r);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleMultiScenario(e) {
    e.preventDefault();
    const bid = scBatchId || batches[0]?.batch_id || '';
    const daysList = scDaysInput
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    if (!daysList.length) {
      setError('Enter valid positive integer day counts (e.g. 2, 3, 5, 7).');
      return;
    }
    const payload = { days_list: daysList, persist: true };
    if (scMode === 'inline') {
      const tokens = scInlineText.split(/[\s,]+/).filter(Boolean);
      const ws = [];
      for (let i = 0; i < tokens.length; i += 1) {
        if (!/^\d+$/.test(tokens[i])) {
          setError(`Invalid inline weight "${tokens[i]}" at position ${i + 1}.`);
          return;
        }
        ws.push(Number(tokens[i]));
      }
      if (!ws.length) {
        setError('Enter at least one inline parcel weight.');
        return;
      }
      payload.weights = ws;
    } else {
      if (!bid) {
        setError('Select a saved batch or switch to Inline mode.');
        return;
      }
      payload.batch_id = bid;
    }
    setError('');
    setScLoading(true);
    try {
      const r = await api.runMultiScenario(payload);
      setScResult(r);
      await onRefreshRuns();
    } catch (e2) {
      setError(e2.message);
    } finally {
      setScLoading(false);
    }
  }

  function exportScenarioCsv() {
    if (!scResult?.scenarios?.length) return;
    const header = 'batch,days,status,optimal_capacity,days_used,utilization_pct,total_slack,feasible_calls,compute_ms,peak_mem_kb\n';
    const rows = scResult.scenarios
      .map((s) =>
        [
          scResult.batch_name,
          s.days,
          s.status,
          s.optimal_capacity,
          s.days_used,
          s.utilization_pct,
          s.total_slack,
          s.feasible_calls,
          s.compute_ms,
          s.peak_mem_kb ?? '',
        ]
          .map(csvSafe)
          .join(','),
      )
      .join('\n');
    downloadTextFile('thresholdfit_multi_scenario.csv', header + rows, 'text/csv');
  }

  function exportComparisonCsv() {
    if (!compData?.comparisons?.length) return;
    const header = 'run_id,batch_name,algorithm,days_limit,parcel_count,optimal_capacity,feasible_calls,check_delta_pct,total_solve_ms,time_delta_pct,p95_check_ms,solves_per_sec,peak_mem_kb,utilization_pct\n';
    const rows = compData.comparisons
      .map((c) =>
        [
          c.run_id,
          c.batch_name,
          c.algorithm,
          c.days_limit,
          c.parcel_count,
          c.optimal_capacity,
          c.feasible_calls,
          c.check_delta_pct,
          c.total_solve_ms,
          c.time_delta_pct,
          c.p95_check_ms,
          c.solves_per_sec ?? '',
          c.peak_mem_kb ?? '',
          c.utilization_pct ?? '',
        ]
          .map(csvSafe)
          .join(','),
      )
      .join('\n');
    downloadTextFile('thresholdfit_run_comparison.csv', header + rows, 'text/csv');
  }

  function renderDeltaBar(pct, lowerIsBetter = true) {
    const val = Number(pct) || 0;
    const mag = Math.min(100, Math.abs(val));
    const good = lowerIsBetter ? val <= 0 : val >= 0;
    return (
      <div className="flex items-center gap-2">
        <div className="w-28 h-2.5 rounded-full overflow-hidden flex tf-subtle">
          <div className="w-1/2 flex justify-end">
            {val < 0 && (
              <div
                className="h-full rounded-l-full"
                style={{ width: `${mag}%`, background: good ? '#10b981' : '#f43f5e' }}
              />
            )}
          </div>
          <div className="w-px bg-slate-400/70" />
          <div className="w-1/2 flex justify-start">
            {val > 0 && (
              <div
                className="h-full rounded-r-full"
                style={{ width: `${mag}%`, background: good ? '#10b981' : '#f43f5e' }}
              />
            )}
          </div>
        </div>
        <span className={`font-mono-code text-[11px] font-bold ${val === 0 ? '' : good ? 'text-emerald-500' : 'text-rose-500'}`}>
          {val > 0 ? `+${val}%` : `${val}%`}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 rounded-xl text-xs bg-rose-500/12 border border-rose-500/30 text-rose-500">{error}</div>
      )}

      {/* Multi-Scenario Planner */}
      <form onSubmit={handleMultiScenario} className="tf-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-500" />
              Multi-Scenario Planner (Run Multiple D Values Together)
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Test several delivery-day deadlines in one click and persist every run to MongoDB.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg p-0.5 tf-subtle text-xs">
              <button
                type="button"
                onClick={() => setScMode('batch')}
                className={`px-2.5 py-1 rounded-md font-medium transition whitespace-nowrap ${
                  scMode === 'batch' ? 'bg-indigo-600 text-white' : ''
                }`}
              >
                Saved Batch
              </button>
              <button
                type="button"
                onClick={() => setScMode('inline')}
                className={`px-2.5 py-1 rounded-md font-medium transition whitespace-nowrap ${
                  scMode === 'inline' ? 'bg-indigo-600 text-white' : ''
                }`}
              >
                Inline
              </button>
            </div>
            {scResult?.scenarios?.length > 0 && (
              <button type="button" onClick={exportScenarioCsv} className="tf-btn-ghost py-1.5 px-2.5 text-xs flex items-center gap-1 whitespace-nowrap">
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-xs">
          {scMode === 'batch' ? (
            <label className="space-y-1 flex-1 min-w-[200px]">
              <span>Batch</span>
              <select
                value={scBatchId || batches[0]?.batch_id || ''}
                onChange={(e) => setScBatchId(e.target.value)}
                className="tf-input w-full"
              >
                {batches.length === 0 && <option value="">No batches yet</option>}
                {batches.map((b) => (
                  <option key={b.batch_id} value={b.batch_id}>
                    {b.name} ({fmtNum(b.parcel_count)})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="space-y-1 flex-1 min-w-[200px]">
              <span>Ordered Inline Weights</span>
              <input
                value={scInlineText}
                onChange={(e) => setScInlineText(e.target.value)}
                className="tf-input w-full font-mono-code"
                placeholder="10, 20, 30, 40, 50"
              />
            </label>
          )}
          <label className="space-y-1 flex-1 min-w-[180px]">
            <span>Delivery Days List</span>
            <input value={scDaysInput} onChange={(e) => setScDaysInput(e.target.value)} className="tf-input w-full font-mono-code" placeholder="2, 3, 5, 7, 10" />
          </label>
          <button
            type="submit"
            disabled={scLoading || (scMode === 'batch' && batches.length === 0)}
            className="tf-btn-primary flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" /> {scLoading ? 'Running…' : 'Run Scenarios'}
          </button>
        </div>

        {scResult && (
          <div className="overflow-x-auto pt-1">
            <table className="w-full text-xs font-mono-code">
              <thead className="tf-subtle">
                <tr className="text-left font-sans" style={{ color: 'var(--text-muted)' }}>
                  <th className="py-2 px-3">Days (D)</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Optimal x*</th>
                  <th className="py-2 px-3">Days Used</th>
                  <th className="py-2 px-3">Fill %</th>
                  <th className="py-2 px-3">Slack</th>
                  <th className="py-2 px-3">Checks</th>
                  <th className="py-2 px-3">Compute ms</th>
                  <th className="py-2 px-3">Peak Space</th>
                </tr>
              </thead>
              <tbody>
                {scResult.scenarios.map((s) => (
                  <tr key={s.days} className="border-t" style={{ borderColor: 'var(--border)' }}>
                    <td className="py-2 px-3 font-bold">D = {s.days}</td>
                    <td className="py-2 px-3 text-emerald-500">{s.status}</td>
                    <td className="py-2 px-3 font-bold text-indigo-500">{fmtNum(s.optimal_capacity)}</td>
                    <td className="py-2 px-3">{s.days_used}</td>
                    <td className="py-2 px-3">{s.utilization_pct}%</td>
                    <td className="py-2 px-3">{fmtNum(s.total_slack)}</td>
                    <td className="py-2 px-3">{s.feasible_calls}</td>
                    <td className="py-2 px-3">{fmtMs(s.compute_ms)}</td>
                    <td className="py-2 px-3 text-cyan-500">{s.peak_mem_kb != null ? `${fmtNum(s.peak_mem_kb, 2)} KB` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </form>

      {/* GrowthBook-Style Side-by-Side Comparison */}
      <div className="tf-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold flex items-center gap-2">
              <GitCompareArrows className="w-4 h-4 text-indigo-500" />
              Side-by-Side Run Comparison (Select 2–6 Saved Runs)
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              First selected run acts as the Baseline (control); diverging bars highlight % change vs baseline.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {compData?.comparisons?.length > 0 && (
              <button onClick={exportComparisonCsv} className="tf-btn-ghost py-2 px-3 text-xs flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            )}
            <button onClick={handleCompare} disabled={loading || selectedIds.length < 2} className="tf-btn-primary">
              {loading ? 'Comparing…' : `Compare (${selectedIds.length})`}
            </button>
          </div>
        </div>

        {/* Picker chips */}
        <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-1">
          {runs.map((r) => {
            const active = selectedIds.includes(r.run_id);
            const idx = selectedIds.indexOf(r.run_id);
            return (
              <button
                key={r.run_id}
                onClick={() => toggleId(r.run_id)}
                className={`px-3 py-1.5 rounded-xl text-xs border transition flex items-center gap-2 ${
                  active
                    ? 'border-indigo-500 bg-indigo-500/15 font-semibold'
                    : 'tf-subtle hover:border-indigo-500/40'
                }`}
              >
                {active && (
                  <span className="w-4 h-4 rounded-full bg-indigo-600 text-white text-[10px] flex items-center justify-center">
                    {idx === 0 ? 'B' : idx + 1}
                  </span>
                )}
                <span>{r.batch_name}</span>
                <span className="font-mono-code text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  D={r.days_limit} · {r.algorithm === 'linear_scan' ? 'LIN' : r.algorithm === 'exponential_search' ? 'EXP' : 'BIN'} · {r.feasible_calls}c
                </span>
              </button>
            );
          })}
          {runs.length === 0 && (
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>No saved runs yet.</div>
          )}
        </div>

        {/* GrowthBook-style Result Table */}
        {compData && (
          <div className="space-y-3 pt-2">
            <div
              className="rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{ background: 'var(--ok-soft)', border: '1px solid rgba(16,185,129,0.3)' }}
            >
              <div className="flex items-center gap-2 font-bold text-emerald-600 dark:text-emerald-400">
                <Trophy className="w-4 h-4" />
                Most Efficient Run: <span className="font-mono-code">{compData.winner_run_id}</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white font-mono-code font-bold">
                {compData.check_speedup_x}× fewer checks vs slowest selected
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="tf-subtle">
                  <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                    <th className="py-3 px-4">Run</th>
                    <th className="py-3 px-3">Algo / D</th>
                    <th className="py-3 px-3">Optimal x*</th>
                    <th className="py-3 px-3">Checks</th>
                    <th className="py-3 px-3">Checks Δ vs Baseline</th>
                    <th className="py-3 px-3">Solve Time</th>
                    <th className="py-3 px-3">Time Δ vs Baseline</th>
                    <th className="py-3 px-3">p95 Check</th>
                    <th className="py-3 px-3">Solves/s</th>
                    <th className="py-3 px-3">Peak Space</th>
                    <th className="py-3 px-3">Fill %</th>
                  </tr>
                </thead>
                <tbody>
                  {compData.comparisons.map((c, idx) => {
                    const isWinner = c.run_id === compData.winner_run_id;
                    return (
                      <tr
                        key={c.run_id}
                        className={`border-t ${isWinner ? 'bg-emerald-500/6' : ''}`}
                        style={{ borderColor: 'var(--border)' }}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold flex items-center gap-1.5">
                            {idx === 0 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-500">
                                BASELINE
                              </span>
                            )}
                            {isWinner && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500">
                                WINNER
                              </span>
                            )}
                            {c.batch_name}
                          </div>
                          <div className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {c.run_id} · {fmtNum(c.parcel_count)} parcels
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono-code">
                          {c.algorithm === 'linear_scan' ? 'Linear' : c.algorithm === 'exponential_search' ? 'Exp+Bin' : 'Binary'} / D={c.days_limit}
                        </td>
                        <td className="py-3 px-3 font-mono-code font-bold">{fmtNum(c.optimal_capacity)}</td>
                        <td className="py-3 px-3 font-mono-code font-bold">{fmtNum(c.feasible_calls)}</td>
                        <td className="py-3 px-3">{idx === 0 ? <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>baseline</span> : renderDeltaBar(c.check_delta_pct, true)}</td>
                        <td className="py-3 px-3 font-mono-code">{fmtMs(c.total_solve_ms)}</td>
                        <td className="py-3 px-3">{idx === 0 ? <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>baseline</span> : renderDeltaBar(c.time_delta_pct, true)}</td>
                        <td className="py-3 px-3 font-mono-code">{fmtMs(c.p95_check_ms)}</td>
                        <td className="py-3 px-3 font-mono-code">{c.solves_per_sec != null ? fmtNum(c.solves_per_sec, 1) : '—'}</td>
                        <td className="py-3 px-3 font-mono-code text-cyan-500">{c.peak_mem_kb != null ? `${fmtNum(c.peak_mem_kb, 2)} KB` : '—'}</td>
                        <td className="py-3 px-3 font-mono-code">{c.utilization_pct ?? '—'}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
