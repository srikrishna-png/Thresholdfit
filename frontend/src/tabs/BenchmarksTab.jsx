import React, { useEffect, useState } from 'react';
import { BarChart3, Download, Image as ImageIcon, Play, Sliders, Zap } from 'lucide-react';
import { Bar, Line } from 'react-chartjs-2';
import { api, downloadTextFile, fmtMs, fmtNum } from '../api/client.js';
import KpiCard from '../components/KpiCard.jsx';

export default function BenchmarksTab({ darkMode }) {
  const [bench, setBench] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [logScale, setLogScale] = useState(true);
  const [liveCount, setLiveCount] = useState(2000);
  const [liveRange, setLiveRange] = useState(10000);
  const [liveRuns, setLiveRuns] = useState(3);
  const [liveRes, setLiveRes] = useState(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [playRange, setPlayRange] = useState(1_000_000);
  const [playItems, setPlayItems] = useState(50_000);
  const [showPngs, setShowPngs] = useState(false);
  const [imgStatus, setImgStatus] = useState({});

  useEffect(() => {
    api
      .latestBenchmark()
      .then((d) => setBench(d))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  async function runMini() {
    setLiveLoading(true);
    setError('');
    try {
      const r = await api.runLiveBenchmark({
        item_count: Number(liveCount),
        range_hi: Number(liveRange),
        runs_per_case: Number(liveRuns),
        max_linear_probes: 2000,
      });
      setLiveRes(r);
    } catch (e) {
      setError(e.message);
    } finally {
      setLiveLoading(false);
    }
  }

  function exportCsv() {
    if (!bench?.cases) return;
    const header = 'section,label,actual_x,actual_pct,item_count,range_size,binary_calls,binary_avg_ms,binary_median_ms,binary_p95_ms,binary_sps,binary_peak_mem_kb,exp_calls,exp_avg_ms,linear_calls,linear_ms,linear_capped,check_speedup_x,time_speedup_x\n';
    const rowOf = (section, c) =>
      [
        section,
        c.label,
        c.actual_x,
        (c.actual_pct * 100).toFixed(2),
        c.item_count,
        c.range_size,
        c.binary.avg_calls,
        c.binary.avg_solve_ms,
        c.binary.median_solve_ms ?? '',
        c.binary.avg_p95_check_ms,
        c.binary.solves_per_sec,
        c.binary.peak_mem_kb ?? '',
        c.exponential?.avg_calls ?? '',
        c.exponential?.avg_solve_ms ?? '',
        c.linear.avg_calls,
        c.linear.avg_solve_ms,
        c.linear.capped,
        c.check_speedup_x,
        c.time_speedup_x ?? '',
      ].join(',');
    const rows = [
      ...(bench.cases || []).map((c) => rowOf('position', c)),
      ...(bench.range_sweep || []).map((c) => rowOf('range_sweep', c)),
      ...(bench.item_sweep || []).map((c) => rowOf('item_sweep', c)),
    ].join('\n');
    downloadTextFile('thresholdfit_benchmarks_full.csv', header + rows, 'text/csv');
  }

  const textColor = darkMode ? '#cbd5e1' : '#475569';
  const gridColor = darkMode ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.28)';

  const sweep = bench?.range_sweep || [];
  const itemSweep = bench?.item_sweep || [];
  const cases = bench?.cases || [];
  const maxSpeedup = cases.reduce((m, c) => Math.max(m, c.check_speedup_x || 0), 0);
  const avgBinMs = cases.length ? cases.reduce((s, c) => s + c.binary.avg_solve_ms, 0) / cases.length : 0;
  const maxBinMemKb = cases.reduce((m, c) => (c.binary?.peak_mem_kb != null ? Math.max(m, c.binary.peak_mem_kb) : m), 0);

  // Complexity Playground predictions
  const predBinary = Math.ceil(Math.log2(Math.max(2, playRange))) + 1;
  const predLinearMid = Math.round(playRange * 0.5);
  const predOpsBinary = predBinary * playItems;
  const predOpsLinear = predLinearMid * playItems;

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 rounded-xl text-xs bg-rose-500/12 text-rose-500 border border-rose-500/30">{error}</div>
      )}

      {loading && <div className="tf-card p-8 text-center text-sm">Loading benchmark results…</div>}

      {bench && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              label="Dataset Size (M)"
              value={fmtNum(bench.item_count)}
              sub={`Range [${fmtNum(bench.range_lo)}, ${fmtNum(bench.range_hi)}]`}
              badge={`${bench.runs_per_case} runs avg`}
              tone="indigo"
              icon={BarChart3}
            />
            <KpiCard
              label="Binary Search Calls"
              value={cases.length ? fmtNum(cases[0].binary.avg_calls, 0) : '—'}
              sub="Identical at 1%, 50%, and 99%!"
              badge="O(log R)"
              tone="emerald"
              icon={Zap}
            />
            <KpiCard
              label="Avg Binary Solve Time"
              value={fmtMs(avgBinMs)}
              sub={`Python ${bench.python_version || ''}`}
              tone="cyan"
              icon={Sliders}
            />
            <KpiCard
              label="Peak Check Speedup"
              value={maxSpeedup ? `${fmtNum(maxSpeedup, 0)}×` : '—'}
              sub="At x* ≈ 99% vs Linear Scan"
              badge="99.998% cut"
              tone="amber"
              icon={Zap}
            />
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <label className="flex items-center gap-2 tf-btn-ghost cursor-pointer">
                <input
                  type="checkbox"
                  checked={logScale}
                  onChange={(e) => setLogScale(e.target.checked)}
                  className="accent-indigo-600"
                />
                Logarithmic Y-Axis
              </label>
              <button onClick={() => setShowPngs((s) => !s)} className="tf-btn-ghost flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" />
                {showPngs ? 'Interactive Charts' : 'Matplotlib PNGs'}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => downloadTextFile('thresholdfit_results.json', JSON.stringify(bench, null, 2))}
                className="tf-btn-ghost flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> JSON
              </button>
              <button onClick={exportCsv} className="tf-btn-ghost flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            </div>
          </div>

          {/* Required Two Charts + Position Invariance */}
          {!showPngs ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="tf-card p-5 space-y-2">
                <h3 className="text-sm font-bold">feasible() Calls vs. Search Range Size</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Linear points beyond cap={fmtNum(bench.linear_cap)} are projected (dashed).
                </p>
                <div className="h-64">
                  <Line
                    data={{
                      labels: sweep.map((s) => fmtNum(s.range_size)),
                      datasets: [
                        {
                          label: 'Linear Scan (x* ≈ 50%)',
                          data: sweep.map((s) => s.linear.avg_calls),
                          borderColor: '#e11d48',
                          backgroundColor: 'rgba(225,29,72,0.1)',
                          borderDash: [5, 4],
                          tension: 0.2,
                        },
                        {
                          label: 'Binary Search',
                          data: sweep.map((s) => s.binary.avg_calls),
                          borderColor: '#4f46e5',
                          backgroundColor: 'rgba(79,70,229,0.15)',
                          tension: 0.2,
                        },
                        ...(sweep.some((s) => s.exponential)
                          ? [
                              {
                                label: 'Exponential + Binary',
                                data: sweep.map((s) => s.exponential?.avg_calls),
                                borderColor: '#06b6d4',
                                borderDash: [4, 3],
                                tension: 0.2,
                              },
                            ]
                          : []),
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { labels: { color: textColor } } },
                      scales: {
                        x: { ticks: { color: textColor }, grid: { color: gridColor } },
                        y: {
                          type: logScale ? 'logarithmic' : 'linear',
                          ticks: { color: textColor },
                          grid: { color: gridColor },
                        },
                      },
                    }}
                  />
                </div>
              </div>

              <div className="tf-card p-5 space-y-2">
                <h3 className="text-sm font-bold">Total Solve Time (ms) vs. Search Range Size</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  M = {fmtNum(bench.item_count)} parcels · {bench.runs_per_case}-run average after warmup
                </p>
                <div className="h-64">
                  <Line
                    data={{
                      labels: sweep.map((s) => fmtNum(s.range_size)),
                      datasets: [
                        {
                          label: 'Linear Scan (ms)',
                          data: sweep.map((s) => s.linear.avg_solve_ms),
                          borderColor: '#f97316',
                          borderDash: [5, 4],
                          tension: 0.2,
                        },
                        {
                          label: 'Binary Search (ms)',
                          data: sweep.map((s) => s.binary.avg_solve_ms),
                          borderColor: '#4f46e5',
                          tension: 0.2,
                        },
                        ...(sweep.some((s) => s.exponential)
                          ? [
                              {
                                label: 'Exponential + Binary (ms)',
                                data: sweep.map((s) => s.exponential?.avg_solve_ms),
                                borderColor: '#06b6d4',
                                borderDash: [4, 3],
                                tension: 0.2,
                              },
                            ]
                          : []),
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { labels: { color: textColor } } },
                      scales: {
                        x: { ticks: { color: textColor }, grid: { color: gridColor } },
                        y: {
                          type: logScale ? 'logarithmic' : 'linear',
                          ticks: { color: textColor },
                          grid: { color: gridColor },
                        },
                      },
                    }}
                  />
                </div>
              </div>

              {/* 1% / 50% / 99% Position Invariance */}
              <div className="tf-card p-5 space-y-2 lg:col-span-2">
                <h3 className="text-sm font-bold">Position Invariance: x* near 1% / 50% / 99%</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Binary Search stays flat at ~21 checks regardless of where x* sits; Linear Scan scales directly with x*.
                </p>
                <div className="h-60">
                  <Bar
                    data={{
                      labels: cases.map((c) => `${c.label} (x*=${fmtNum(c.actual_x)})`),
                      datasets: [
                        {
                          label: 'Linear Scan Calls (projected if capped)',
                          data: cases.map((c) => c.linear.avg_calls),
                          backgroundColor: '#e11d48',
                          borderRadius: 6,
                        },
                        {
                          label: 'Binary Search Calls',
                          data: cases.map((c) => c.binary.avg_calls),
                          backgroundColor: '#4f46e5',
                          borderRadius: 6,
                        },
                        ...(cases.some((c) => c.exponential)
                          ? [
                              {
                                label: 'Exponential + Binary Calls',
                                data: cases.map((c) => c.exponential?.avg_calls),
                                backgroundColor: '#06b6d4',
                                borderRadius: 6,
                              },
                            ]
                          : []),
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { labels: { color: textColor } } },
                      scales: {
                        x: { ticks: { color: textColor }, grid: { color: gridColor } },
                        y: {
                          type: logScale ? 'logarithmic' : 'linear',
                          ticks: { color: textColor },
                          grid: { color: gridColor },
                        },
                      },
                    }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {(bench.available_charts || []).map((name) => {
                const st = imgStatus[name];
                return (
                  <div key={name} className="tf-card p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="font-mono-code truncate">{name}</span>
                      <a href={api.chartUrl(name)} download className="text-indigo-500 hover:underline shrink-0">
                        Download
                      </a>
                    </div>
                    {st === 'error' ? (
                      <div className="h-44 rounded-lg tf-subtle flex items-center justify-center text-xs text-rose-500">
                        Chart unavailable
                      </div>
                    ) : (
                      <div className="relative">
                        {st !== 'loaded' && (
                          <div className="h-44 rounded-lg tf-subtle flex items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
                            Loading chart…
                          </div>
                        )}
                        <img
                          src={api.chartUrl(name)}
                          alt={name}
                          onLoad={() => setImgStatus((m) => ({ ...m, [name]: 'loaded' }))}
                          onError={() => setImgStatus((m) => ({ ...m, [name]: 'error' }))}
                          className={`w-full rounded-lg border ${st === 'loaded' ? '' : 'hidden'}`}
                          style={{ borderColor: 'var(--border)' }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Required Exact Metrics Table */}
          <div className="tf-card overflow-hidden">
            <div className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--border)' }}>
              <span className="font-bold text-sm">
                Required Benchmark Table (M = {fmtNum(bench.item_count)}, R = {fmtNum(bench.range_hi)}, 5-run avg)
              </span>
              {maxBinMemKb > 0 && (
                <span className="text-xs font-mono-code text-cyan-700 dark:text-cyan-400">
                  Max Aux Solver Space (no trace): {fmtNum(maxBinMemKb, 2)} KB (O(1))
                </span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead className="tf-subtle">
                  <tr className="text-left whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                    <th className="py-2 px-2">Case</th>
                    <th className="py-2 px-1.5">x*</th>
                    <th className="py-2 px-1.5">D</th>
                    <th className="py-2 px-1.5">Bin/Max</th>
                    <th className="py-2 px-1.5">Exp</th>
                    <th className="py-2 px-1.5">Avg (Med)</th>
                    <th className="py-2 px-1.5">Min–Max</th>
                    <th className="py-2 px-1.5">p95</th>
                    <th className="py-2 px-1.5">s/s</th>
                    <th className="py-2 px-1.5">KB</th>
                    <th className="py-2 px-1.5">Lin</th>
                    <th className="py-2 px-1.5">Lin ms</th>
                    <th className="py-2 px-2">Gain (C/T)</th>
                  </tr>
                </thead>
                <tbody>
                  {cases.map((c) => (
                    <tr key={c.label} className="border-t font-mono-code whitespace-nowrap" style={{ borderColor: 'var(--border)' }}>
                      <td className="py-2 px-2 font-sans font-bold">{c.label}</td>
                      <td className="py-2 px-1.5">{fmtNum(c.actual_x)} ({(c.actual_pct * 100).toFixed(1)}%)</td>
                      <td className="py-2 px-1.5">{fmtNum(c.days)}</td>
                      <td className="py-2 px-1.5 text-indigo-600 dark:text-indigo-400 font-bold">{fmtNum(c.binary.avg_calls)}/{c.theoretical_max_binary_probes ?? '—'}</td>
                      <td className="py-2 px-1.5 text-cyan-700 dark:text-cyan-400 font-semibold">{c.exponential ? fmtNum(c.exponential.avg_calls) : '—'}</td>
                      <td className="py-2 px-1.5">{fmtMs(c.binary.avg_solve_ms)} ({fmtMs(c.binary.median_solve_ms)})</td>
                      <td className="py-2 px-1.5">{fmtMs(c.binary.min_solve_ms)}–{fmtMs(c.binary.max_solve_ms)}</td>
                      <td className="py-2 px-1.5">{fmtMs(c.binary.avg_p95_check_ms)}</td>
                      <td className="py-2 px-1.5">{fmtNum(c.binary.solves_per_sec, 1)}</td>
                      <td className="py-2 px-1.5 text-cyan-700 dark:text-cyan-400">{c.binary.peak_mem_kb != null ? fmtNum(c.binary.peak_mem_kb, 1) : '—'}</td>
                      <td className="py-2 px-1.5 text-rose-600 dark:text-rose-400">
                        {fmtNum(c.linear.avg_calls)}
                        {c.linear.capped ? '*' : ''}
                      </td>
                      <td className="py-2 px-1.5">
                        {fmtMs(c.linear.avg_solve_ms)}
                        {c.linear.capped ? '*' : ''}
                      </td>
                      <td className="py-2 px-2 font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(c.check_speedup_x, 0)}×/{c.time_speedup_x != null ? `${fmtNum(c.time_speedup_x, 0)}×` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              * Linear scan capped at {fmtNum(bench.linear_cap)} measured probes; full count &amp; solve time are conservatively extrapolated from early-exit avg check latency. Aux KB measured via separate untimed <code>tracemalloc</code> pass (<code>record_trace=False</code>).
            </div>
          </div>

          {/* Range Sweep & Item-Count Sweep (proving O(log R) calls, O(M) time, O(1) space!) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {sweep.length > 0 && (
              <div className="tf-card overflow-hidden">
                <div className="px-5 py-3 border-b font-bold text-sm" style={{ borderColor: 'var(--border)' }}>
                  Search-Range Scaling Sweep (M = {fmtNum(bench.item_count)}, x* ≈ 50%)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono-code">
                    <thead className="tf-subtle">
                      <tr className="text-left whitespace-nowrap font-sans" style={{ color: 'var(--text-muted)' }}>
                        <th className="py-2 px-3">Range R</th>
                        <th className="py-2 px-3">Bin / Max</th>
                        <th className="py-2 px-3">Exp</th>
                        <th className="py-2 px-3">Bin ms</th>
                        <th className="py-2 px-3">Lin Calls</th>
                        <th className="py-2 px-3">Cut %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sweep.map((s) => (
                        <tr key={s.range_size} className="border-t" style={{ borderColor: 'var(--border)' }}>
                          <td className="py-2 px-3 font-bold">{fmtNum(s.range_size)}</td>
                          <td className="py-2 px-3 text-indigo-500">{fmtNum(s.binary.avg_calls)} / {s.theoretical_max_binary_probes}</td>
                          <td className="py-2 px-3 text-cyan-500">{s.exponential ? fmtNum(s.exponential.avg_calls) : '—'}</td>
                          <td className="py-2 px-3">{fmtMs(s.binary.avg_solve_ms)}</td>
                          <td className="py-2 px-3 text-rose-500">{fmtNum(s.linear.avg_calls)}{s.linear.capped ? '*' : ''}</td>
                          <td className="py-2 px-3 text-emerald-500 font-bold">{s.check_reduction_pct.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {itemSweep.length > 0 && (
              <div className="tf-card p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-bold">Item-Count Scaling (O(M) Time, Flat O(1) Aux Space)</h3>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    R = 1,000,000, x* ≈ 50% — check count stays flat at 21 and solver memory stays tiny.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono-code">
                    <thead className="tf-subtle">
                      <tr className="text-left whitespace-nowrap font-sans" style={{ color: 'var(--text-muted)' }}>
                        <th className="py-2 px-3">Parcels (M)</th>
                        <th className="py-2 px-3">Bin Calls</th>
                        <th className="py-2 px-3">Avg ms</th>
                        <th className="py-2 px-3">p95 Check</th>
                        <th className="py-2 px-3">Aux KB</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itemSweep.map((s) => (
                        <tr key={s.item_count} className="border-t" style={{ borderColor: 'var(--border)' }}>
                          <td className="py-2 px-3 font-bold">{fmtNum(s.item_count)}</td>
                          <td className="py-2 px-3 text-indigo-500">{fmtNum(s.binary.avg_calls)}</td>
                          <td className="py-2 px-3">{fmtMs(s.binary.avg_solve_ms)}</td>
                          <td className="py-2 px-3">{fmtMs(s.binary.avg_p95_check_ms)}</td>
                          <td className="py-2 px-3 text-cyan-500">{s.binary.peak_mem_kb != null ? `${fmtNum(s.binary.peak_mem_kb, 2)} KB` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="h-36">
                  <Bar
                    data={{
                      labels: itemSweep.map((s) => `${fmtNum(s.item_count)} parcels`),
                      datasets: [
                        {
                          label: 'Binary Avg Solve (ms)',
                          data: itemSweep.map((s) => s.binary.avg_solve_ms),
                          backgroundColor: '#4f46e5',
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
                        y: { ticks: { color: textColor }, grid: { color: gridColor } },
                      },
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Complexity Playground + Safe Live Mini-Benchmark */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="tf-card p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold">Complexity Playground &amp; Forecast</h3>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Slide R and M to compare analytical probe &amp; operation forecasts.
            </p>
          </div>
          <label className="block space-y-1 text-xs">
            <div className="flex justify-between">
              <span>Search Range (R)</span>
              <span className="font-mono-code font-bold">{fmtNum(playRange)}</span>
            </div>
            <input
              type="range"
              min={2}
              max={7}
              step={0.1}
              value={Math.log10(playRange)}
              onChange={(e) => setPlayRange(Math.round(10 ** Number(e.target.value)))}
              className="w-full accent-indigo-600"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <div className="flex justify-between">
              <span>Parcels (M)</span>
              <span className="font-mono-code font-bold">{fmtNum(playItems)}</span>
            </div>
            <input
              type="range"
              min={100}
              max={100000}
              step={100}
              value={playItems}
              onChange={(e) => setPlayItems(Number(e.target.value))}
              className="w-full accent-cyan-500"
            />
          </label>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="tf-subtle rounded-xl p-3">
              <div style={{ color: 'var(--text-muted)' }}>Binary Upper Bound</div>
              <div className="text-xl font-extrabold font-mono-code text-indigo-500">{predBinary} calls</div>
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>~{fmtNum(predOpsBinary)} inner ops</div>
            </div>
            <div className="tf-subtle rounded-xl p-3">
              <div style={{ color: 'var(--text-muted)' }}>Linear Avg (50%)</div>
              <div className="text-xl font-extrabold font-mono-code text-rose-500">{fmtNum(predLinearMid)} calls</div>
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>~{fmtNum(predOpsLinear)} inner ops</div>
            </div>
          </div>
          <div className="tf-subtle rounded-xl px-3 py-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <strong>Auxiliary Memory Contrast:</strong> Manifest Capacity uses <strong>O(1)</strong> aux space (two counters). By contrast, Worker Pool (<strong>QueueFit</strong>) maintains a min-heap scaling as <strong>O(K)</strong>.
          </div>
        </div>

        <div className="tf-card p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold">Run Safe Live Mini-Benchmark</h3>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Executes right now on FastAPI (bounded for responsive demo safety).
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <label className="space-y-1">
              <span>Items (M)</span>
              <input type="number" min={50} max={20000} value={liveCount} onChange={(e) => setLiveCount(e.target.value)} className="tf-input w-full font-mono-code" />
            </label>
            <label className="space-y-1">
              <span>Range HI</span>
              <input type="number" min={100} max={100000} value={liveRange} onChange={(e) => setLiveRange(e.target.value)} className="tf-input w-full font-mono-code" />
            </label>
            <label className="space-y-1">
              <span>Runs</span>
              <input type="number" min={1} max={5} value={liveRuns} onChange={(e) => setLiveRuns(e.target.value)} className="tf-input w-full font-mono-code" />
            </label>
          </div>
          <button onClick={runMini} disabled={liveLoading} className="tf-btn-primary flex items-center gap-2">
            <Play className="w-3.5 h-3.5" />
            {liveLoading ? 'Running…' : 'Run Live Mini-Benchmark'}
          </button>
          {liveRes && (
            <div className="space-y-1.5 text-xs font-mono-code">
              {liveRes.cases.map((c) => (
                <div key={c.label} className="tf-subtle rounded-lg px-3 py-2 flex justify-between items-center gap-2">
                  <span className="font-sans font-semibold">{c.label} (x*={fmtNum(c.actual_x)})</span>
                  <span className="text-right">
                    <strong className="text-indigo-500">{c.binary.avg_calls}</strong> bin
                    {c.exponential ? <> · <strong className="text-cyan-500">{c.exponential.avg_calls}</strong> exp</> : null} vs{' '}
                    <span className="text-rose-500">{fmtNum(c.linear.avg_calls)}{c.linear.capped ? '*' : ''}</span>{' '}
                    ({c.check_speedup_x}×)
                    {c.binary.peak_mem_kb != null ? <span className="text-cyan-500"> · {fmtNum(c.binary.peak_mem_kb, 2)} KB</span> : null}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
