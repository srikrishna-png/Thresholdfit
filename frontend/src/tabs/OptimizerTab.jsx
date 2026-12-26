import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  CopyPlus,
  Database,
  Play,
  Plus,
  Scale,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  Zap,
  AlertTriangle,
  X,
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
  onRefreshBatches,
  onBackupCustomBatch,
  lastResult,
  onOptimizeComplete,
  recentRuns,
  analytics,
  storageMode,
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
  const [showAddPreset, setShowAddPreset] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetWeightsText, setPresetWeightsText] = useState('15, 35, 20, 60, 25');
  const [presetDays, setPresetDays] = useState(3);
  const [presetSaving, setPresetSaving] = useState(false);
  const [cloneBusy, setCloneBusy] = useState(false);

  function parseWeightsStrict(text) {
    const tokens = text.split(/[\s,]+/).filter(Boolean);
    if (tokens.length === 0) {
      return { error: 'Enter at least one non-negative integer parcel weight.' };
    }
    const nums = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i];
      if (!/^-?\d+(\.\d+)?$/.test(tok)) {
        return { error: `Invalid weight token "${tok}" at position ${i + 1}. Use whole numbers like 10, 20, 30.` };
      }
      const n = Number(tok);
      if (!Number.isFinite(n)) {
        return { error: `Non-finite weight "${tok}" at position ${i + 1}.` };
      }
      if (!Number.isInteger(n)) {
        return { error: `Weight "${tok}" must be a whole integer (position ${i + 1}).` };
      }
      if (n < 0) {
        return { error: `Negative weight ${n} at position ${i + 1} is not allowed.` };
      }
      nums.push(n);
    }
    return { weights: nums };
  }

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
      ? { batch_id: lastResult.batch.batch_id, max_d: 14 }
      : { weights: lastResult.input_weights || [], max_d: 14 };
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

  async function handleAddPreset(e) {
    e.preventDefault();
    setError('');
    const name = presetName.trim();
    if (!name) {
      setError('Give your new preset a short name.');
      return;
    }
    const parsed = parseWeightsStrict(presetWeightsText);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    const dNum = Math.max(1, Math.floor(Number(presetDays) || 1));
    setPresetSaving(true);
    try {
      const r = await api.createBatch({
        name,
        weights: parsed.weights,
        default_days: dNum,
        distribution: 'custom',
        description: 'Added via Optimizer quick preset strip',
      });
      onBackupCustomBatch?.({
        name,
        weights: parsed.weights,
        default_days: dNum,
        distribution: 'custom',
        description: 'Added via Optimizer quick preset strip',
      });
      await onRefreshBatches?.();
      if (r.batch?.batch_id) {
        onSelectBatch(r.batch.batch_id);
        setInputMode('batch');
        setDays(dNum);
      }
      setPresetName('');
      setShowAddPreset(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setPresetSaving(false);
    }
  }

  async function handleCloneAndTweak() {
    setError('');
    if (inputMode === 'inline') return;
    if (!selectedBatchId) {
      setInputMode('inline');
      return;
    }
    if (lastResult?.batch?.batch_id === selectedBatchId && Array.isArray(lastResult?.slider_weights) && lastResult.slider_weights.length) {
      setInlineText(lastResult.slider_weights.join(', '));
      setInputMode('inline');
      return;
    }
    setCloneBusy(true);
    try {
      const detail = await api.getBatch(selectedBatchId, 0, 500);
      const ws = (detail.parcels || []).map((p) => p.weight);
      if (!ws.length) {
        setError('Selected batch has no parcels to clone.');
        return;
      }
      setInlineText(ws.join(', '));
      if (detail.batch?.default_days) setDays(detail.batch.default_days);
      setInputMode('inline');
    } catch (err) {
      setError(`Could not clone batch: ${err.message}`);
    } finally {
      setCloneBusy(false);
    }
  }

  async function handleRun(e) {
    e?.preventDefault();
    setError('');
    const dNum = Number(days);
    if (!Number.isInteger(dNum) || dNum < 1) {
      setError('Delivery Days (D) must be a positive whole integer (≥ 1).');
      return;
    }
    let loOverride = null;
    let hiOverride = null;
    if (loText.trim() !== '') {
      loOverride = Number(loText);
      if (!Number.isInteger(loOverride) || loOverride < 0) {
        setError('LO override must be a non-negative integer.');
        return;
      }
    }
    if (hiText.trim() !== '') {
      hiOverride = Number(hiText);
      if (!Number.isInteger(hiOverride) || hiOverride < 0) {
        setError('HI override must be a non-negative integer.');
        return;
      }
    }
    if (loOverride !== null && hiOverride !== null && loOverride > hiOverride) {
      setError(`LO override (${loOverride}) cannot exceed HI override (${hiOverride}).`);
      return;
    }
    let inlineWeights = null;
    if (inputMode !== 'batch' || !selectedBatchId) {
      const parsed = parseWeightsStrict(inlineText);
      if (parsed.error) {
        setError(parsed.error);
        return;
      }
      inlineWeights = parsed.weights;
    }

    setLoading(true);
    try {
      const body = {
        days: dNum,
        algorithm,
        compare_linear: algorithm !== 'linear' ? compareLinear : false,
        max_linear_probes: settings.maxLinearProbes,
        persist: settings.persistRuns,
        measure_memory: measureMem,
        include_sensitivity: true,
      };
      if (loOverride !== null) body.lo = loOverride;
      if (hiOverride !== null) body.hi = hiOverride;

      if (inputMode === 'batch' && selectedBatchId) {
        body.batch_id = selectedBatchId;
      } else {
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
  const sortedCmp = lastResult?.sorted_compare;
  const statusOk = lastResult?.status === 'OPTIMAL';
  const statusInf = lastResult?.status === 'INFEASIBLE';
  const textColor = darkMode ? '#cbd5e1' : '#475569';
  const gridColor = darkMode ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.28)';
  const d1Cap = plan?.total_weight ?? 0;
  const savedVsD1 = statusOk && d1Cap > 0 && lastResult.optimal != null ? Math.max(0, d1Cap - lastResult.optimal) : 0;
  const savedVsD1Pct = d1Cap > 0 ? (savedVsD1 / d1Cap) * 100 : 0;
  const isMemoryStore = storageMode === 'memory';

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
          label={isMemoryStore ? 'Saved Runs (In-Memory)' : 'Saved Runs (MongoDB)'}
          value={fmtNum(analytics?.summary?.total_runs ?? 0)}
          sub={isMemoryStore ? 'Built-in store (Mongo offline)' : 'Persisted optimization_runs'}
          badge={isMemoryStore ? 'Built-in' : 'Live DB'}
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
          sub={`p95: ${analytics?.summary?.total_runs ? fmtMs(analytics.summary.avg_p95_ms) : '—'}${analytics?.summary?.avg_peak_mem_kb != null ? ` · ${fmtNum(analytics.summary.avg_peak_mem_kb, 1)} KB` : ''}`}
          tone="amber"
          icon={Clock}
        />
      </div>

      {/* 1-Click Preset Chips Strip */}
      <div className="tf-card p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider mr-1" style={{ color: 'var(--text-muted)' }}>
              Presets:
            </span>
            {batches.slice(0, 8).map((b) => {
              const active = inputMode === 'batch' && selectedBatchId === b.batch_id;
              return (
                <button
                  key={b.batch_id}
                  type="button"
                  onClick={() => {
                    onSelectBatch(b.batch_id);
                    setInputMode('batch');
                    if (b.default_days) setDays(b.default_days);
                    setError('');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition whitespace-nowrap ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'tf-subtle hover:border-indigo-500/60'
                  }`}
                >
                  {b.name}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {inputMode === 'batch' && selectedBatchId && (
              <button
                type="button"
                onClick={handleCloneAndTweak}
                disabled={cloneBusy}
                className="tf-btn-ghost py-1 px-2.5 text-[11px] flex items-center gap-1 whitespace-nowrap"
              >
                <CopyPlus className="w-3 h-3" /> {cloneBusy ? 'Loading…' : 'Clone & Tweak'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddPreset((s) => !s)}
              className="tf-btn-ghost py-1 px-2.5 text-[11px] flex items-center gap-1 whitespace-nowrap text-indigo-600 dark:text-indigo-400"
            >
              {showAddPreset ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
              {showAddPreset ? 'Close' : 'Add Preset'}
            </button>
          </div>
        </div>
        {showAddPreset && (
          <form onSubmit={handleAddPreset} className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t text-xs" style={{ borderColor: 'var(--border)' }}>
            <input
              type="text"
              placeholder="Preset name (e.g. Peak Rush)"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              className="tf-input sm:col-span-3 py-1.5 text-xs"
            />
            <input
              type="text"
              placeholder="Weights: 15, 35, 20, 60"
              value={presetWeightsText}
              onChange={(e) => setPresetWeightsText(e.target.value)}
              className="tf-input sm:col-span-5 py-1.5 text-xs font-mono-code"
            />
            <input
              type="number"
              min={1}
              placeholder="D"
              aria-label="Preset default days"
              value={presetDays}
              onChange={(e) => setPresetDays(e.target.value)}
              className="tf-input sm:col-span-2 py-1.5 text-xs font-mono-code"
            />
            <button type="submit" disabled={presetSaving} className="tf-btn-primary sm:col-span-2 py-1.5 text-xs">
              {presetSaving ? 'Saving…' : 'Save Preset'}
            </button>
          </form>
        )}
      </div>

      {/* Main Split: Input Panel + Hero Result */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Input Form */}
        <form onSubmit={handleRun} className="tf-card p-5 lg:col-span-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold">Manifest Optimization Input</h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Order strictly preserved · auto-bounded via <code className="font-mono-code">{isMemoryStore ? 'in-memory scan' : '$group'}</code>
              </p>
            </div>
            <div className="flex rounded-lg p-0.5 tf-subtle text-xs shrink-0">
              <button
                type="button"
                onClick={() => setInputMode('batch')}
                className={`px-2.5 py-1 rounded-md font-medium transition whitespace-nowrap ${
                  inputMode === 'batch' ? 'bg-indigo-600 text-white' : ''
                }`}
              >
                {isMemoryStore ? 'Saved Batch' : 'Mongo Batch'}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('inline')}
                className={`px-2.5 py-1 rounded-md font-medium transition whitespace-nowrap ${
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
                    <div className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400">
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
                  <div className="text-lg font-extrabold font-mono-code mt-0.5 text-cyan-700 dark:text-cyan-400">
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
                  <div
                    className={`text-[10.5px] font-medium ${
                      bounds && lastResult.optimal != null && lastResult.optimal > bounds.ceil_avg_per_day
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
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
                  <div className="text-[10.5px] whitespace-nowrap truncate" style={{ color: 'var(--text-muted)' }}>
                    {fmtMs(res?.min_check_ms)}–{fmtMs(res?.max_check_ms)}
                  </div>
                </div>
              </div>

              {/* Educational Trap + Fleet Savings Cards */}
              {(sortedCmp || (statusOk && d1Cap > 0)) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {sortedCmp && (
                    <div
                      className={`p-3 rounded-xl border ${
                        sortedCmp.order_matters
                          ? 'border-amber-500/35 bg-amber-500/10'
                          : 'border-cyan-500/30 bg-cyan-500/8'
                      }`}
                    >
                      <div
                        className={`font-bold flex items-center gap-1.5 ${
                          sortedCmp.order_matters
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-cyan-700 dark:text-cyan-400'
                        }`}
                      >
                        <Scale className="w-3.5 h-3.5 shrink-0" />
                        Ordered vs. Sorted (Wrong!)
                      </div>
                      <div className="mt-1 font-mono-code text-[11px] flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>Ordered: <strong>{fmtNum(sortedCmp.ordered_capacity)}</strong></span>
                        <span>Sorted↑: <strong>{fmtNum(sortedCmp.sorted_asc_capacity)}</strong></span>
                        <span>Sorted↓: <strong>{fmtNum(sortedCmp.sorted_desc_capacity)}</strong></span>
                      </div>
                      <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {sortedCmp.note}
                      </div>
                    </div>
                  )}
                  {statusOk && d1Cap > 0 && (
                    <div className="p-3 rounded-xl border border-indigo-500/30 bg-indigo-500/8">
                      <div className="font-bold text-indigo-700 dark:text-indigo-400 flex items-center gap-1.5">
                        <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                        Fleet Capacity Savings (vs. D=1)
                      </div>
                      <div className="mt-1 font-mono-code text-[11px] flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>Single truck: <strong>{fmtNum(d1Cap)}</strong></span>
                        <span>x* (D={plan.max_days}): <strong>{fmtNum(lastResult.optimal)}</strong></span>
                      </div>
                      <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                        <strong>{fmtNum(savedVsD1)}</strong> smaller peak truck ({savedVsD1Pct.toFixed(1)}% down) · total slack {fmtNum(plan.total_slack)} ({plan.utilization_pct}% fill).
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Optimality Proof Strip */}
              {proof && statusOk && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl border border-rose-500/25 bg-rose-500/8">
                    <div className="font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      feasible({fmtNum(proof.below_optimal?.x)}) = FALSE
                    </div>
                    <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                      {proof.below_optimal?.detail}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-emerald-500/25 bg-emerald-500/8">
                    <div className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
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
              Fleet capacity trade-off across D = 1..{sensPoints.length || 14}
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
