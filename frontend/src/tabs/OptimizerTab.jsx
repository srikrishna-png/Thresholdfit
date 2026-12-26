import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  Play,
  ShieldCheck,
  Sparkles,
  Zap,
  AlertTriangle,
} from 'lucide-react';
import { Line } from 'react-chartjs-2';
import { api, fmtMs, fmtNum } from '../api/client.js';
import KpiCard from '../components/KpiCard.jsx';
import DonutRing from '../components/DonutRing.jsx';
import TruckBaySvg from '../components/TruckBaySvg.jsx';

export default function OptimizerTab({
  batches,
  selectedBatchId,
  onSelectBatch,
  lastResult,
  onOptimizeComplete,
  recentRuns,
  analytics,
  settings,
  onNavigate,
  onReplayRun,
  darkMode,
}) {
  const [inputMode, setInputMode] = useState(selectedBatchId ? 'batch' : 'inline');
  const [inlineText, setInlineText] = useState('10, 20, 30, 40, 50');
  const [days, setDays] = useState(3);
  const [loText, setLoText] = useState('');
  const [hiText, setHiText] = useState('');
  const [algorithm, setAlgorithm] = useState('binary');
  const [compareLinear, setCompareLinear] = useState(settings.compareLinearDefault);
  const [measureMem, setMeasureMem] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sensPoints, setSensPoints] = useState([]);

  useEffect(() => {
    setCompareLinear(settings.compareLinearDefault);
  }, [settings.compareLinearDefault]);

  useEffect(() => {
    if (inputMode === 'batch' && selectedBatchId) {
      const b = batches.find((x) => x.batch_id === selectedBatchId);
      if (b?.default_days) setDays(b.default_days);
    }
  }, [selectedBatchId, batches, inputMode]);

  useEffect(() => {
    if (!lastResult || lastResult.status !== 'OPTIMAL') {
      setSensPoints([]);
      return;
    }
    // Reuse sensitivity computed inline by /api/optimize — eliminates duplicate Atlas download!
    if (Array.isArray(lastResult.sensitivity_points)) {
      setSensPoints(lastResult.sensitivity_points);
      return;
    }
    const payload = lastResult.batch?.batch_id
      ? { batch_id: lastResult.batch.batch_id, max_d: 10 }
      : { weights: lastResult.input_weights || [], max_d: 10 };
    if (!payload.batch_id && (!payload.weights || payload.weights.length === 0)) return;
    if ((lastResult.batch?.parcel_count || payload.weights?.length || 0) > 5000) {
      setSensPoints([]);
      return;
    }
    api
      .sensitivity(payload)
      .then((res) => setSensPoints(res.points || []))
      .catch(() => setSensPoints([]));
  }, [lastResult]);

  async function handleRun(e) {
    e?.preventDefault();
    setError('');
    setLoading(true);
    try {
      const body = {
        days: Number(days),
        algorithm,
        compare_linear: algorithm !== 'linear' ? compareLinear : false,
        max_linear_probes: settings.maxLinearProbes,
        persist: settings.persistRuns,
        measure_memory: measureMem,
        include_sensitivity: true,
      };
      if (loText.trim() !== '') body.lo = Number(loText);
      if (hiText.trim() !== '') body.hi = Number(hiText);

      let inlineWeights = null;
      if (inputMode === 'batch' && selectedBatchId) {
        body.batch_id = selectedBatchId;
      } else {
        inlineWeights = inlineText
          .split(/[\s,]+/)
          .filter(Boolean)
          .map((t) => Number(t));
        body.weights = inlineWeights;
      }

      const data = await api.optimize(body);
      onOptimizeComplete({ ...data, input_weights: inlineWeights });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const res = lastResult?.result;
  const comp = lastResult?.comparison;
  const proof = lastResult?.proof;
  const plan = lastResult?.day_plan;
  const bounds = lastResult?.bounds;
  const statusOk = lastResult?.status === 'OPTIMAL';
  const statusInf = lastResult?.status === 'INFEASIBLE';
  const textColor = darkMode ? '#cbd5e1' : '#475569';
  const gridColor = darkMode ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.28)';

  const sensChartData = {
    labels: sensPoints.map((p) => `D=${p.days}`),
    datasets: [
      {
        label: 'Optimal Capacity (x*)',
        data: sensPoints.map((p) => p.optimal_capacity),
        borderColor: '#4f46e5',
        backgroundColor: 'rgba(79,70,229,0.14)',
        fill: true,
        tension: 0.3,
        pointRadius: 3.5,
      },
    ],
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Row from real MongoDB analytics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Saved Runs (MongoDB)"
          value={fmtNum(analytics?.summary?.total_runs ?? 0)}
          sub="Persisted optimization_runs"
          badge="Live DB"
          tone="indigo"
          icon={Database}
        />
        <KpiCard
          label="Avg Check Reduction"
          value={
            analytics?.summary?.total_runs && analytics?.summary?.avg_check_reduction_pct != null
              ? `${analytics.summary.avg_check_reduction_pct > 0 ? '+' : ''}${analytics.summary.avg_check_reduction_pct.toFixed(1)}%`
              : '—'
          }
          sub={
            !analytics?.summary?.total_runs
              ? 'Run an optimization to measure'
              : (analytics?.summary?.avg_check_reduction_pct ?? 0) < 0
                ? 'Tight LO — try Exponential search'
                : 'Binary/Exp vs. Linear scan'
          }
          badge={
            !analytics?.summary?.total_runs
              ? 'Live DB'
              : (analytics?.summary?.avg_check_reduction_pct ?? 0) < 0
                ? 'Tight LO'
                : 'O(log R)'
          }
          tone={(analytics?.summary?.avg_check_reduction_pct ?? 0) < 0 ? 'amber' : 'emerald'}
          icon={Zap}
        />
        <KpiCard
          label="Largest Batch Solved"
          value={fmtNum(analytics?.summary?.max_parcel_count ?? 0)}
          sub="Parcels in a saved run"
          tone="cyan"
          icon={Activity}
        />
        <KpiCard
          label="Avg Solve Time"
          value={analytics?.summary?.total_runs ? fmtMs(analytics.summary.avg_solve_ms) : '—'}
          sub={`Avg p95 check: ${analytics?.summary?.total_runs ? fmtMs(analytics.summary.avg_p95_ms) : '—'}`}
          tone="amber"
          icon={Clock}
        />
      </div>

      {/* Main Split: Input Panel + Hero Result */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Input Form */}
        <form onSubmit={handleRun} className="tf-card p-5 lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-bold">Manifest Optimization Input</h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Order strictly preserved · auto-bounded via MongoDB <code className="font-mono-code">$group</code>
              </p>
            </div>
            <div className="flex rounded-lg p-0.5 tf-subtle text-xs">
              <button
                type="button"
                onClick={() => setInputMode('batch')}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  inputMode === 'batch' ? 'bg-indigo-600 text-white' : ''
                }`}
              >
                Mongo Batch
              </button>
              <button
                type="button"
                onClick={() => setInputMode('inline')}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  inputMode === 'inline' ? 'bg-indigo-600 text-white' : ''
                }`}
              >
                Inline
              </button>
            </div>
          </div>

          {inputMode === 'batch' ? (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold">Saved Parcel Batch</span>
              <select
                className="tf-input w-full"
                value={selectedBatchId || ''}
                onChange={(e) => onSelectBatch(e.target.value)}
              >
                {batches.length === 0 && <option value="">No batches yet — open Dataset Studio</option>}
                {batches.map((b) => (
                  <option key={b.batch_id} value={b.batch_id}>
                    {b.name} — {fmtNum(b.parcel_count)} parcels (sum {fmtNum(b.total_weight)})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold">Ordered Parcel Weights (comma or space separated)</span>
              <textarea
                rows={3}
                value={inlineText}
                onChange={(e) => setInlineText(e.target.value)}
                className="tf-input w-full font-mono-code text-xs"
                placeholder="10, 20, 30, 40, 50"
              />
            </label>
          )}

          <div className="grid grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Delivery Days (D)</span>
              <input
                type="number"
                min={1}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="tf-input w-full font-mono-code"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">LO override</span>
              <input
                type="number"
                placeholder="Auto"
                value={loText}
                onChange={(e) => setLoText(e.target.value)}
                className="tf-input w-full font-mono-code"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">HI override</span>
              <input
                type="number"
                placeholder="Auto"
                value={hiText}
                onChange={(e) => setHiText(e.target.value)}
                className="tf-input w-full font-mono-code"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Algorithm</span>
              <select
                value={algorithm}
                onChange={(e) => setAlgorithm(e.target.value)}
                className="tf-input w-full"
              >
                <option value="binary">Binary Search (Optimized)</option>
                <option value="exponential">Exponential + Binary (Tight LO)</option>
                <option value="linear">Linear Scan (Naive)</option>
              </select>
            </label>
            <div className="flex flex-col justify-end gap-1.5 text-xs pb-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compareLinear}
                  disabled={algorithm === 'linear'}
                  onChange={(e) => setCompareLinear(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>Compare Linear Scan</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={measureMem}
                  onChange={(e) => setMeasureMem(e.target.checked)}
                  className="accent-indigo-600"
                />
                <span>Measure peak RAM (tracemalloc)</span>
              </label>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl text-xs bg-rose-500/12 border border-rose-500/30 text-rose-500 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" disabled={loading} className="tf-btn-primary w-full flex items-center justify-center gap-2 py-2.5">
            <Play className="w-4 h-4" />
            {loading ? 'Optimizing…' : 'Run ThresholdFit Optimization'}
          </button>

          {/* Auto-bound helper note */}
          {bounds && (
            <div className="tf-subtle rounded-xl p-3 text-[11px] space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                Auto Bound Finder · Strategy:{' '}
                <span className="font-mono-code">{lastResult?.result?.strategy || 'min_feasible_floor_mid'}</span>
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                LO: <span className="font-mono-code">{bounds.lo_reason}</span>
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                HI: <span className="font-mono-code">{bounds.hi_reason}</span>
              </div>
            </div>
          )}
        </form>

        {/* Right: Hero Optimal Result + Proof + Utilization Donut */}
        <div className="tf-card p-5 lg:col-span-7 flex flex-col justify-between gap-4">
          {!lastResult ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 gap-3">
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                <Play className="w-6 h-6" />
              </div>
              <div className="font-bold text-base">Ready to Find the Exact Boundary</div>
              <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
                Pick a saved MongoDB batch (like Spec Sample 1) and click <strong>Run ThresholdFit Optimization</strong> to generate the optimal truck capacity, boundary certificate, and live step-by-step trace.
              </p>
            </div>
          ) : (
            <>
              <div
                className="rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                style={{
                  background: statusOk
                    ? 'var(--ok-soft)'
                    : statusInf
                      ? 'var(--bad-soft)'
                      : 'var(--warn-soft)',
                  border: `1px solid ${statusOk ? 'rgba(16,185,129,0.28)' : statusInf ? 'rgba(244,63,94,0.28)' : 'rgba(245,158,11,0.3)'}`,
                }}
              >
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: statusOk ? 'var(--ok)' : statusInf ? 'var(--bad)' : 'var(--warn)' }}>
                    {statusOk ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                    {lastResult.status}
                  </div>
                  <div className="mt-1 flex items-baseline gap-2.5 flex-wrap">
                    <span className="text-4xl font-extrabold font-mono-code">
                      {lastResult.optimal !== null ? fmtNum(lastResult.optimal) : 'INFEASIBLE'}
                    </span>
                    {lastResult.optimal !== null && (
                      <span className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                        min capacity (x*) / truck
                      </span>
                    )}
                  </div>
                  <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                    {lastResult.reason}
                  </p>
                </div>

                {plan && statusOk && (
                  <DonutRing
                    percent={plan.utilization_pct}
                    size={98}
                    stroke={10}
                    label="Fleet Fill"
                    sub={`${plan.days_used}/${plan.max_days} days · slack ${fmtNum(plan.total_slack)}`}
                  />
                )}
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="tf-subtle rounded-xl p-3">
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>feasible() Calls</div>
                  <div className="text-lg font-extrabold font-mono-code mt-0.5">{res?.feasible_calls ?? 0}</div>
                  {comp ? (
                    <div className="text-[10.5px] font-semibold text-emerald-500">
                      vs {fmtNum(comp.linear_calls)}{comp.linear_is_projected ? '*' : ''} ({comp.check_speedup_x}×)
                    </div>
                  ) : (
                    <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      Bound ≤ {lastResult.theoretical_max_probes} probes
                    </div>
                  )}
                </div>
                <div className="tf-subtle rounded-xl p-3">
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Compute Time</div>
                  <div className="text-lg font-extrabold font-mono-code mt-0.5">{fmtMs(lastResult.compute_ms)}</div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    DB load: {fmtMs(lastResult.db_load_ms)}
                  </div>
                </div>
                <div className="tf-subtle rounded-xl p-3">
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>p95 Check Time</div>
                  <div className="text-lg font-extrabold font-mono-code mt-0.5">{fmtMs(res?.p95_check_ms)}</div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    avg {fmtMs(res?.avg_check_ms)} · {fmtNum(res?.solves_per_sec, 1)} s/s
                  </div>
                </div>
                <div className="tf-subtle rounded-xl p-3">
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Peak Space (Run)</div>
                  <div className="text-lg font-extrabold font-mono-code mt-0.5 text-cyan-500">
                    {res?.peak_mem_kb != null ? `${fmtNum(res.peak_mem_kb, 2)} KB` : '—'}
                  </div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    tracemalloc (incl. trace) · O(1) algo
                  </div>
                </div>
                <div className="tf-subtle rounded-xl p-3">
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Naive ceil(sum / D)</div>
                  <div className="text-lg font-extrabold font-mono-code mt-0.5">
                    {bounds?.ceil_avg_per_day != null ? fmtNum(bounds.ceil_avg_per_day) : '—'}
                  </div>
                  <div className="text-[10.5px]" style={{ color: bounds && lastResult.optimal != null && lastResult.optimal > bounds.ceil_avg_per_day ? 'var(--warn)' : 'var(--ok)' }}>
                    {bounds && lastResult.optimal != null
                      ? lastResult.optimal > bounds.ceil_avg_per_day
                        ? `Underestimates by ${fmtNum(lastResult.optimal - bounds.ceil_avg_per_day)}`
                        : 'Matches exact x*'
                      : 'No-split lower bound'}
                  </div>
                </div>
                <div className="tf-subtle rounded-xl p-3">
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Search Range</div>
                  <div className="text-sm font-bold font-mono-code mt-1 truncate">
                    [{fmtNum(bounds?.used_lo)}, {fmtNum(bounds?.used_hi)}]
                  </div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    min {fmtMs(res?.min_check_ms)} · max {fmtMs(res?.max_check_ms)}
                  </div>
                </div>
              </div>

              {/* Optimality Proof Strip */}
              {proof && statusOk && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl border border-rose-500/25 bg-rose-500/8">
                    <div className="font-bold text-rose-500 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      feasible({fmtNum(proof.below_optimal?.x)}) = FALSE
                    </div>
                    <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                      {proof.below_optimal?.detail}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-emerald-500/25 bg-emerald-500/8">
                    <div className="font-bold text-emerald-500 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      feasible({fmtNum(proof.at_optimal?.x)}) = TRUE
                    </div>
                    <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                      {proof.at_optimal?.detail}
                    </div>
                  </div>
                </div>
              )}

              {/* Quick actions */}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => onNavigate('cargo')} className="tf-btn-ghost flex items-center gap-1.5">
                  Open Cargo Bays <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => onNavigate('trace')} className="tf-btn-ghost flex items-center gap-1.5">
                  Replay in Trace <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => onNavigate('benchmarks')} className="tf-btn-ghost flex items-center gap-1.5">
                  View 50k Benchmarks <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Row: Compact Day Preview + Sensitivity Chart + Recent Runs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="tf-card p-5 lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold">Schedule Preview</h3>
            <button onClick={() => onNavigate('cargo')} className="text-xs text-indigo-500 font-medium hover:underline">
              Full bays →
            </button>
          </div>
          {plan?.days?.length ? (
            <div className="space-y-3">
              {plan.days.slice(0, 4).map((d) => (
                <TruckBaySvg key={d.day} day={d} capacity={plan.capacity} compact />
              ))}
              {plan.days.length > 4 && (
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Showing 4 of {plan.days.length} days. Open Cargo Planner for all bays.
                </div>
              )}
            </div>
          ) : (
            <div className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>
              Run an optimization to preview daily truck loads.
            </div>
          )}
        </div>

        <div className="tf-card p-5 lg:col-span-4 space-y-3">
          <div>
            <h3 className="text-sm font-bold">x* vs. Delivery Days (D)</h3>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Fleet capacity trade-off across D = 1..10
            </p>
          </div>
          {sensPoints.length > 1 ? (
            <div className="h-48">
              <Line
                data={sensChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { ticks: { color: textColor, font: { size: 10 } }, grid: { color: gridColor } },
                    y: { ticks: { color: textColor, font: { size: 10 } }, grid: { color: gridColor } },
                  },
                }}
              />
            </div>
          ) : (
            <div className="text-xs py-12 text-center" style={{ color: 'var(--text-muted)' }}>
              Solve a batch (≤ 5,000 parcels) to plot the sensitivity curve.
            </div>
          )}
        </div>

        <div className="tf-card p-5 lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold">Recent Activity</h3>
            <button onClick={() => onNavigate('history')} className="text-xs text-indigo-500 font-medium hover:underline">
              View all →
            </button>
          </div>
          <div className="space-y-2">
            {(recentRuns || []).slice(0, 5).map((r) => (
              <div
                key={r.run_id}
                className="tf-subtle rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs hover:border-indigo-500/50 transition cursor-pointer"
                onClick={() => onReplayRun(r.run_id)}
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{r.batch_name}</div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    D={r.days_limit} · {r.feasible_calls} checks · {fmtMs(r.compute_ms)}
                  </div>
                </div>
                <span
                  className="font-mono-code font-bold text-[11px] px-2 py-0.5 rounded-full shrink-0"
                  style={{
                    background: r.status === 'OPTIMAL' ? 'var(--ok-soft)' : 'var(--bad-soft)',
                    color: r.status === 'OPTIMAL' ? 'var(--ok)' : 'var(--bad)',
                  }}
                >
                  {r.optimal_capacity != null ? fmtNum(r.optimal_capacity) : r.status}
                </span>
              </div>
            ))}
            {(!recentRuns || recentRuns.length === 0) && (
              <div className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>
                No saved runs yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
