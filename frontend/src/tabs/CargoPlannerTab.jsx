import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Filter, Play, SlidersHorizontal, Truck, AlertTriangle } from 'lucide-react';
import { Line } from 'react-chartjs-2';
import { api, csvSafe, downloadTextFile, fmtNum } from '../api/client.js';
import DonutRing from '../components/DonutRing.jsx';
import TruckBaySvg from '../components/TruckBaySvg.jsx';

function computeLocalDayPlan(parcels, maxDays, capacity) {
  const cap = Math.max(1, Math.round(capacity));
  const days = [];
  let cur = [];
  let curLoad = 0;
  let oversized = null;
  let totalWeight = 0;

  const flush = () => {
    const slack = Math.max(0, cap - curLoad);
    days.push({
      day: days.length + 1,
      load: curLoad,
      capacity: cap,
      slack,
      utilization_pct: Number(((curLoad / cap) * 100).toFixed(2)),
      parcel_count: cur.length,
      parcels: cur,
      parcels_truncated: false,
      is_over_capacity: curLoad > cap,
      is_heaviest: false,
    });
    cur = [];
    curLoad = 0;
  };

  for (let i = 0; i < parcels.length; i += 1) {
    const p = parcels[i];
    const w = p.weight;
    totalWeight += w;
    if (w > cap) {
      oversized = p;
      if (cur.length) flush();
      cur.push(p);
      curLoad = w;
      flush();
      continue;
    }
    if (cur.length && curLoad + w > cap) flush();
    cur.push(p);
    curLoad += w;
  }
  if (cur.length) flush();

  let heaviest = null;
  if (days.length) {
    const mx = Math.max(...days.map((d) => d.load));
    for (const d of days) {
      if (d.load === mx && heaviest === null) {
        d.is_heaviest = true;
        heaviest = d.day;
      }
    }
  }
  const daysUsed = days.length;
  const feasible = oversized === null && daysUsed <= maxDays;
  const totalCap = daysUsed * cap;
  return {
    feasible,
    capacity: cap,
    days_used: daysUsed,
    max_days: maxDays,
    total_weight: totalWeight,
    total_slack: feasible ? Math.max(0, totalCap - totalWeight) : 0,
    utilization_pct: totalCap > 0 ? Number(((totalWeight / totalCap) * 100).toFixed(2)) : 0,
    heaviest_day: heaviest,
    days,
    reason: oversized
      ? `Parcel ${oversized.parcel_id} (${oversized.weight.toLocaleString()}) exceeds capacity ${cap.toLocaleString()}.`
      : daysUsed > maxDays
        ? `Requires ${daysUsed} days, exceeding limit D=${maxDays}.`
        : `All ${parcels.length.toLocaleString()} parcels fit in ${daysUsed}/${maxDays} day(s).`,
    parcels_truncated: false,
  };
}

export default function CargoPlannerTab({ lastResult, darkMode, onNavigate, onQuickLoadSample }) {
  const optimalCap = lastResult?.optimal ?? 60;
  const boundsLo = lastResult?.bounds?.used_lo ?? 1;
  const boundsHi = lastResult?.bounds?.used_hi ?? Math.max(150, optimalCap * 2);
  const daysLimit = lastResult?.bounds?.days_limit ?? 3;
  const batchId = lastResult?.batch?.batch_id || null;
  const inlineWeights = lastResult?.input_weights || null;

  const sliderMin = Math.max(1, Math.floor(Math.min(boundsLo, optimalCap) * 0.5));
  const sliderMax = Math.max(optimalCap + 20, Math.min(boundsHi, Math.ceil(optimalCap * 2.2)));

  const [capacity, setCapacity] = useState(optimalCap);
  const [plan, setPlan] = useState(lastResult?.day_plan || null);
  const [loading, setLoading] = useState(false);
  const [zoneFilter, setZoneFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selectedDay, setSelectedDay] = useState(null);
  const [sensPoints, setSensPoints] = useState([]);

  useEffect(() => {
    if (!lastResult) return;
    if (lastResult.optimal != null) {
      setCapacity(lastResult.optimal);
    } else if (lastResult.bounds?.used_hi != null) {
      setCapacity(lastResult.bounds.used_hi);
    }
    setPlan(lastResult.day_plan || null);
    setZoneFilter('ALL');
    setSelectedDay(null);
    setSearch('');
  }, [lastResult]);

  // Build flat ordered parcel list when small enough for instant 60 FPS client-side What-If drags!
  const localParcels = useMemo(() => {
    const days = lastResult?.day_plan?.days || [];
    const totalExpected = lastResult?.bounds?.parcel_count || lastResult?.input_weights?.length || 0;
    if (days.length && !lastResult?.day_plan?.parcels_truncated && totalExpected <= 1000) {
      const flat = [];
      for (const d of days) for (const p of d.parcels || []) flat.push(p);
      if (flat.length === totalExpected && flat.length > 0) return flat;
    }
    const rawW = lastResult?.slider_weights || lastResult?.input_weights;
    if (Array.isArray(rawW) && rawW.length > 0 && rawW.length <= 1000) {
      return rawW.map((w, i) => ({
        seq: i,
        parcel_id: `PRC-${String(i + 1).padStart(5, '0')}`,
        weight: w,
        zone: 'General',
        priority: 'Standard',
      }));
    }
    return null;
  }, [lastResult]);

  // Live What-If simulation: instant JS for <= 1,000 parcels, debounced AbortController API fallback for huge batches.
  useEffect(() => {
    if (!lastResult || (!batchId && !inlineWeights)) return;
    if (localParcels) {
      setPlan(computeLocalDayPlan(localParcels, daysLimit, capacity));
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.whatIf(
          {
            batch_id: batchId,
            weights: batchId ? null : inlineWeights,
            days: daysLimit,
            capacity: Math.max(1, Math.round(capacity)),
          },
          { signal: ctrl.signal },
        );
        if (!ctrl.signal.aborted) setPlan(res);
      } catch {
        /* ignore transient */
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 150);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [capacity, batchId, inlineWeights, daysLimit, lastResult, localParcels]);

  useEffect(() => {
    if (!lastResult) return;
    if (Array.isArray(lastResult.sensitivity_points)) {
      setSensPoints(lastResult.sensitivity_points);
      return;
    }
    if (!batchId && !inlineWeights) return;
    const cnt = lastResult.bounds?.parcel_count || inlineWeights?.length || 0;
    if (cnt === 0 || cnt > 5000) return;
    api
      .sensitivity({ batch_id: batchId, weights: batchId ? null : inlineWeights, max_d: 14 })
      .then((r) => setSensPoints(r.points || []))
      .catch(() => setSensPoints([]));
  }, [lastResult, batchId, inlineWeights]);

  const zones = useMemo(() => {
    const s = new Set(['ALL']);
    (plan?.days || []).forEach((d) => (d.parcels || []).forEach((p) => s.add(p.zone || 'General')));
    return Array.from(s);
  }, [plan]);

  const visibleDays = useMemo(() => {
    const days = plan?.days || [];
    return days.filter((d) => {
      if (selectedDay && d.day !== selectedDay) return false;
      if (zoneFilter === 'ALL' && !search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (d.parcels || []).some((p) => {
        const okZone = zoneFilter === 'ALL' || p.zone === zoneFilter;
        const okSearch = !q || p.parcel_id?.toLowerCase().includes(q) || String(p.weight).includes(q);
        return okZone && okSearch;
      });
    });
  }, [plan, selectedDay, zoneFilter, search]);

  function exportDayPlanCsv() {
    if (!plan?.days?.length) return;
    const header = 'day,load,capacity,slack,utilization_pct,parcel_count,parcel_ids,is_over_capacity,is_heaviest\n';
    const rows = plan.days
      .map((d) =>
        [
          d.day,
          d.load,
          plan.capacity,
          d.slack,
          d.utilization_pct,
          d.parcel_count,
          (d.parcels || []).map((p) => `${p.parcel_id}(${p.weight})`).join('; '),
          d.is_over_capacity,
          d.is_heaviest,
        ]
          .map(csvSafe)
          .join(','),
      )
      .join('\n');
    downloadTextFile('thresholdfit_day_plan.csv', header + rows, 'text/csv');
  }

  if (!lastResult || !plan) {
    return (
      <div className="tf-card p-10 text-center space-y-3">
        <Truck className="w-10 h-10 mx-auto text-indigo-500 opacity-80" />
        <div className="font-bold text-base">No Manifest Loaded Yet</div>
        <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
          Run an optimization in the Optimizer tab first — or load Spec Sample 1 in one click — to unlock interactive truck bays, the What-If slider, and sensitivity curve.
        </p>
        <div className="flex items-center justify-center gap-2 flex-wrap">
          {onQuickLoadSample && (
            <button onClick={onQuickLoadSample} className="tf-btn-primary inline-flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5" /> Load Spec Sample 1
            </button>
          )}
          <button onClick={() => onNavigate('optimizer')} className="tf-btn-ghost">
            Go to Optimizer
          </button>
        </div>
      </div>
    );
  }

  const textColor = darkMode ? '#cbd5e1' : '#475569';
  const gridColor = darkMode ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.28)';

  return (
    <div className="space-y-5">
      {/* Top Interactive What-If Bar */}
      <div className="tf-card p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-indigo-500" />
              <h2 className="text-sm font-bold">Live What-If Capacity Slider</h2>
              <span
                className="text-[11px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
                style={{
                  background: plan.feasible ? 'var(--ok-soft)' : 'var(--bad-soft)',
                  color: plan.feasible ? 'var(--ok)' : 'var(--bad)',
                }}
              >
                {plan.feasible ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                {plan.feasible ? 'FEASIBLE' : 'INFEASIBLE'}
              </span>
            </div>
            <button
              onClick={() => setCapacity(optimalCap)}
              className="tf-btn-ghost text-xs py-1 px-2.5"
            >
              Snap to x* = {fmtNum(optimalCap)}
            </button>
          </div>

          <input
            type="range"
            min={sliderMin}
            max={sliderMax}
            step={1}
            value={Math.max(sliderMin, Math.min(sliderMax, capacity))}
            onChange={(e) => setCapacity(Number(e.target.value))}
            className="w-full accent-indigo-600 cursor-pointer"
          />

          <div className="flex items-center justify-between text-xs font-mono-code" style={{ color: 'var(--text-muted)' }}>
            <span>{fmtNum(sliderMin)}</span>
            <span className="font-bold text-sm" style={{ color: 'var(--text-primary)' }}>
              Testing Cap: {fmtNum(capacity)}{loading ? ' …' : ''}
            </span>
            <span>{fmtNum(sliderMax)}</span>
          </div>

          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {plan.reason} Drag below <strong>x* = {fmtNum(optimalCap)}</strong> to see feasibility immediately flip to <strong>INFEASIBLE</strong>.
          </p>
        </div>

        <div className="lg:col-span-5 flex items-center justify-between gap-4 border-t lg:border-t-0 lg:border-l pt-4 lg:pt-0 lg:pl-5" style={{ borderColor: 'var(--border)' }}>
          <DonutRing
            percent={plan.utilization_pct}
            size={108}
            stroke={11}
            label="Total Fleet Fill"
            sub={`Weight ${fmtNum(plan.total_weight)} · Slack ${fmtNum(plan.total_slack)}`}
          />
          <div className="space-y-2 text-xs text-right">
            <div>
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Days Required</div>
              <div className="text-xl font-extrabold font-mono-code" style={{ color: plan.feasible ? 'var(--ok)' : 'var(--bad)' }}>
                {plan.days_used} / {daysLimit}
              </div>
            </div>
            <div>
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Heaviest Day</div>
              <div className="font-mono-code font-bold">{plan.heaviest_day ? `Day ${plan.heaviest_day}` : '—'}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <Filter className="w-3.5 h-3.5" /> Filter:
          </div>
          <input
            type="text"
            placeholder="Search ID or weight…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="tf-input text-xs py-1.5 w-48"
          />
          <select value={zoneFilter} onChange={(e) => setZoneFilter(e.target.value)} className="tf-input text-xs py-1.5">
            {zones.map((z) => (
              <option key={z} value={z}>
                Zone: {z}
              </option>
            ))}
          </select>
          <select
            value={selectedDay || ''}
            onChange={(e) => setSelectedDay(e.target.value ? Number(e.target.value) : null)}
            className="tf-input text-xs py-1.5"
          >
            <option value="">All Days ({plan.days?.length || 0})</option>
            {(plan.days || []).map((d) => (
              <option key={d.day} value={d.day}>
                Day {d.day} ({fmtNum(d.load)} / {fmtNum(plan.capacity)})
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={exportDayPlanCsv} className="tf-btn-ghost py-1.5 px-2.5 text-xs flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5" /> Download Day Plan CSV
          </button>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Showing {visibleDays.length} of {plan.days?.length || 0} truck bay(s)
          </span>
        </div>
      </div>

      {/* Truck Bay Loader Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {visibleDays.slice(0, 30).map((d) => (
          <div
            key={d.day}
            className={`tf-card p-4 ${d.is_heaviest ? 'ring-2 ring-indigo-500/40' : ''}`}
          >
            <TruckBaySvg day={d} capacity={plan.capacity} />
          </div>
        ))}
      </div>
      {visibleDays.length > 30 && (
        <div className="tf-subtle rounded-xl p-3 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
          Showing first 30 of {visibleDays.length} truck bays to keep rendering smooth. Use the Day dropdown to jump to any specific day.
        </div>
      )}

      {/* Sensitivity Curve */}
      {sensPoints.length > 1 && (
        <div className="tf-card p-5 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold">Capacity vs. Delivery Days Trade-Off (D = 1..{sensPoints.length})</h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Each extra day lets you shrink required truck capacity — compare utilization and slack.
              </p>
            </div>
            {sensPoints.length >= 2 && (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{ background: 'var(--ok-soft)', color: 'var(--ok)' }}>
                D={sensPoints[sensPoints.length - 1].days} saves {sensPoints[sensPoints.length - 1].saving_vs_d1_pct}% vs D=1
              </span>
            )}
          </div>
          <div className="h-60">
            <Line
              data={{
                labels: sensPoints.map((p) => `D=${p.days}`),
                datasets: [
                  {
                    label: 'Optimal Capacity x*',
                    data: sensPoints.map((p) => p.optimal_capacity),
                    borderColor: '#4f46e5',
                    backgroundColor: 'rgba(79,70,229,0.12)',
                    fill: true,
                    tension: 0.28,
                    yAxisID: 'y',
                  },
                  {
                    label: 'Utilization %',
                    data: sensPoints.map((p) => p.utilization_pct),
                    borderColor: '#10b981',
                    borderDash: [5, 4],
                    tension: 0.28,
                    yAxisID: 'y1',
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: { legend: { labels: { color: textColor } } },
                scales: {
                  x: { ticks: { color: textColor }, grid: { color: gridColor } },
                  y: {
                    position: 'left',
                    title: { display: true, text: 'Capacity (x*)', color: textColor },
                    ticks: { color: textColor },
                    grid: { color: gridColor },
                  },
                  y1: {
                    position: 'right',
                    min: 0,
                    max: 100,
                    title: { display: true, text: 'Fill %', color: textColor },
                    ticks: { color: textColor },
                    grid: { drawOnChartArea: false },
                  },
                },
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
