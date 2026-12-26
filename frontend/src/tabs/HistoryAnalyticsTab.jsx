import React, { useState } from 'react';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import { Download, History, Play, Printer, Trash2 } from 'lucide-react';
import { api, fmtMs, fmtNum } from '../api/client.js';
import KpiCard from '../components/KpiCard.jsx';

export default function HistoryAnalyticsTab({
  runs,
  analytics,
  storageMode,
  rangeFilter,
  onChangeRange,
  onReplayRun,
  onRefreshRuns,
  darkMode,
}) {
  const [statusFilter, setStatusFilter] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');

  const textColor = darkMode ? '#cbd5e1' : '#475569';
  const gridColor = darkMode ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.28)';

  const filteredRuns = statusFilter ? runs.filter((r) => r.status === statusFilter) : runs;

  async function handleDelete(id) {
    setBusyId(id);
    setError('');
    try {
      await api.deleteRun(id);
      await onRefreshRuns();
    } catch (e) {
      setError(`Could not delete run ${id}: ${e.message}`);
    } finally {
      setBusyId(null);
    }
  }

  const byStatus = analytics?.by_status || [];
  const sizes = analytics?.dataset_sizes || [];
  const trend = analytics?.daily_trend || [];

  return (
    <div className="space-y-5">
      {/* Print-only clean report header */}
      <div className="hidden print:block border-b pb-3 mb-4" style={{ borderColor: '#cbd5e1' }}>
        <div className="text-xl font-extrabold">ThresholdFit — Experiment &amp; Audit Report</div>
        <div className="text-xs text-slate-600 mt-1">
          Range: {rangeFilter.toUpperCase()} · Store: {storageMode === 'memory' ? 'In-Memory Fallback' : 'MongoDB'} · Runs: {filteredRuns.length} · Generated: {new Date().toLocaleString()}
        </div>
      </div>

      {error && (
        <div className="no-print p-3 rounded-xl text-xs bg-rose-500/12 border border-rose-500/30 text-rose-500">
          {error}
        </div>
      )}
      {/* Controls & Report Print */}
      <div className="no-print tf-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-xl p-1 tf-subtle gap-1 text-xs">
          {[
            ['today', 'Today'],
            ['7d', 'Last 7d'],
            ['30d', 'Last 30d'],
            ['all', 'All Time'],
          ].map(([k, label]) => (
            <button
              key={k}
              onClick={() => onChangeRange(k)}
              className={`px-3 py-1.5 rounded-lg font-medium transition ${
                rangeFilter === k ? 'bg-indigo-600 text-white shadow' : ''
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="tf-input text-xs py-1.5">
            <option value="">All Statuses</option>
            <option value="OPTIMAL">OPTIMAL</option>
            <option value="INFEASIBLE">INFEASIBLE</option>
            <option value="EMPTY_DEMAND">EMPTY_DEMAND</option>
            <option value="CAPPED">CAPPED</option>
          </select>
          <button onClick={() => window.print()} className="tf-btn-primary flex items-center gap-1.5 text-xs">
            <Printer className="w-3.5 h-3.5" /> Print / Save PDF Report
          </button>
        </div>
      </div>

      {/* Aggregation KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <KpiCard label="Total Runs" value={fmtNum(analytics?.summary?.total_runs ?? 0)} tone="indigo" />
        <KpiCard label="Avg Checks" value={fmtNum(analytics?.summary?.avg_checks ?? 0, 1)} sub={analytics?.summary?.avg_check_reduction_pct != null ? `Cut: ${analytics.summary.avg_check_reduction_pct.toFixed(1)}%` : undefined} tone="cyan" />
        <KpiCard label="Avg Utilization" value={`${(analytics?.summary?.avg_utilization_pct ?? 0).toFixed(1)}%`} tone="emerald" />
        <KpiCard label="Avg Solve Time" value={fmtMs(analytics?.summary?.avg_solve_ms ?? 0)} sub={`p95: ${fmtMs(analytics?.summary?.avg_p95_ms ?? 0)}`} tone="amber" />
        <KpiCard
          label="Avg Peak Space"
          value={analytics?.summary?.avg_peak_mem_kb != null ? `${fmtNum(analytics.summary.avg_peak_mem_kb, 1)} KB` : '—'}
          sub="tracemalloc avg"
          tone="cyan"
        />
        <KpiCard
          label="By Algorithm"
          value={(analytics?.by_algorithm || []).length || '—'}
          sub={(analytics?.by_algorithm || []).map((a) => `${a.algorithm === 'linear_scan' ? 'LIN' : a.algorithm === 'exponential_search' ? 'EXP' : 'BIN'}:${a.count}`).join(' · ') || 'No runs yet'}
          tone="indigo"
        />
      </div>

      {/* Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="tf-card p-5 space-y-2">
          <h3 className="text-sm font-bold">Outcome Distribution</h3>
          <div className="h-52 flex items-center justify-center">
            {byStatus.length ? (
              <Doughnut
                data={{
                  labels: byStatus.map((d) => d.status),
                  datasets: [
                    {
                      data: byStatus.map((d) => d.count),
                      backgroundColor: ['#10b981', '#e11d48', '#f59e0b', '#6366f1', '#0ea5e9'],
                      borderWidth: 0,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { position: 'bottom', labels: { color: textColor } } },
                }}
              />
            ) : (
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>No data yet.</div>
            )}
          </div>
        </div>

        <div className="tf-card p-5 space-y-2">
          <h3 className="text-sm font-bold">Dataset Size Buckets</h3>
          <div className="h-52 flex items-center justify-center">
            {sizes.length ? (
              <Bar
                data={{
                  labels: sizes.map((d) => d.bucket),
                  datasets: [
                    {
                      label: 'Runs',
                      data: sizes.map((d) => d.count),
                      backgroundColor: '#6366f1',
                      borderRadius: 6,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { ticks: { color: textColor }, grid: { color: gridColor } },
                    y: { ticks: { color: textColor, precision: 0 }, grid: { color: gridColor } },
                  },
                }}
              />
            ) : (
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>No data yet.</div>
            )}
          </div>
        </div>

        <div className="tf-card p-5 space-y-2">
          <h3 className="text-sm font-bold">Daily Runs &amp; Solve Time</h3>
          <div className="h-52 flex items-center justify-center">
            {trend.length ? (
              <Line
                data={{
                  labels: trend.map((t) => t.date),
                  datasets: [
                    {
                      label: 'Runs',
                      data: trend.map((t) => t.runs),
                      borderColor: '#0ea5e9',
                      backgroundColor: 'rgba(14,165,233,0.12)',
                      fill: true,
                      tension: 0.3,
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { ticks: { color: textColor }, grid: { color: gridColor } },
                    y: { ticks: { color: textColor, precision: 0 }, grid: { color: gridColor } },
                  },
                }}
              />
            ) : (
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>No data yet.</div>
            )}
          </div>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="tf-card overflow-hidden">
        <div className="px-5 py-3 border-b flex items-center justify-between font-bold text-sm" style={{ borderColor: 'var(--border)' }}>
          <span className="flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-500" /> Optimization Audit Log ({filteredRuns.length})
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="tf-subtle">
              <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                <th className="py-2.5 px-2.5">Batch / Run ID</th>
                <th className="py-2.5 px-2">Algo</th>
                <th className="py-2.5 px-2">Status</th>
                <th className="py-2.5 px-2">D / Parcels</th>
                <th className="py-2.5 px-2">Optimal x*</th>
                <th className="py-2.5 px-2">Checks</th>
                <th className="py-2.5 px-2">DB + Compute</th>
                <th className="py-2.5 px-2">p95</th>
                <th className="py-2.5 px-2">Solves/s</th>
                <th className="py-2.5 px-2">Peak Space</th>
                <th className="py-2.5 px-2">Fill %</th>
                <th className="no-print py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRuns.map((r) => (
                <tr key={r.run_id} className="border-t whitespace-nowrap" style={{ borderColor: 'var(--border)' }}>
                  <td className="py-2 px-2.5">
                    <div className="font-semibold">{r.batch_name}</div>
                    <div className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>{r.run_id}</div>
                  </td>
                  <td className="py-2 px-2 font-mono-code">
                    {r.algorithm === 'linear_scan' ? 'Linear' : r.algorithm === 'exponential_search' ? 'Exp+Bin' : 'Binary'}
                  </td>
                  <td className="py-2 px-2">
                    <span
                      className="px-2 py-0.5 rounded-full text-[10.5px] font-bold"
                      style={{
                        background: r.status === 'OPTIMAL' ? 'var(--ok-soft)' : 'var(--bad-soft)',
                        color: r.status === 'OPTIMAL' ? 'var(--ok)' : 'var(--bad)',
                      }}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="py-2 px-2 font-mono-code">
                    D={r.days_limit} · {fmtNum(r.parcel_count)}
                  </td>
                  <td className="py-2 px-2 font-mono-code font-bold text-indigo-600 dark:text-indigo-400">
                    {r.optimal_capacity != null ? fmtNum(r.optimal_capacity) : '—'}
                  </td>
                  <td className="py-2 px-2 font-mono-code">
                    {r.feasible_calls}
                    {r.linear_calls ? `/${fmtNum(r.linear_calls)}` : ''}
                  </td>
                  <td className="py-2 px-2 font-mono-code">
                    {fmtMs(r.db_load_ms)}+{fmtMs(r.compute_ms)}
                  </td>
                  <td className="py-2 px-2 font-mono-code">
                    {fmtMs(r.p95_check_ms)}
                  </td>
                  <td className="py-2 px-2 font-mono-code">
                    {r.solves_per_sec != null ? fmtNum(r.solves_per_sec, 1) : '—'}
                  </td>
                  <td className="py-2 px-2 font-mono-code text-cyan-700 dark:text-cyan-400">
                    {r.peak_mem_kb != null ? `${fmtNum(r.peak_mem_kb, 1)} KB` : '—'}
                  </td>
                  <td className="py-2 px-2 font-mono-code">{r.utilization_pct ?? 0}%</td>
                  <td className="no-print py-2 px-3 text-right whitespace-nowrap space-x-1">
                    <button
                      onClick={() => onReplayRun(r.run_id)}
                      className="tf-btn-ghost py-1 px-2 text-[11px]"
                      title="Replay in Trace"
                      aria-label={`Replay run ${r.run_id}`}
                    >
                      <Play className="w-3 h-3" />
                    </button>
                    <a href={api.exportRunUrl(r.run_id, 'json')} className="tf-btn-ghost py-1 px-2 text-[11px] inline-flex items-center" title="Export JSON">
                      JSON
                    </a>
                    <a href={api.exportRunUrl(r.run_id, 'csv')} className="tf-btn-ghost py-1 px-2 text-[11px] inline-flex items-center gap-0.5" title="Export CSV">
                      <Download className="w-3 h-3" /> CSV
                    </a>
                    <button
                      onClick={() => handleDelete(r.run_id)}
                      disabled={busyId === r.run_id}
                      className="tf-btn-ghost py-1 px-2 text-[11px] text-rose-500"
                      title="Delete"
                      aria-label={`Delete run ${r.run_id}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
              {filteredRuns.length === 0 && (
                <tr>
                  <td colSpan={12} className="py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                    No runs match this filter yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
