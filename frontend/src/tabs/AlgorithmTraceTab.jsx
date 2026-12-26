import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Trophy,
  XCircle,
} from 'lucide-react';
import { csvSafe, downloadTextFile, fmtMs, fmtNum } from '../api/client.js';
import RangeBar from '../components/RangeBar.jsx';

const SPEEDS = [0.5, 1, 2, 5];

export default function AlgorithmTraceTab({ lastResult, onNavigate, onQuickLoadSample }) {
  const trace = lastResult?.result?.trace || [];
  const linearTrace = lastResult?.linear_result?.trace || [];
  const comp = lastResult?.comparison;
  const mono = lastResult?.monotonicity;
  const proof = lastResult?.proof;
  const globalLo = lastResult?.bounds?.used_lo ?? lastResult?.result?.lo ?? 0;
  const globalHi = lastResult?.bounds?.used_hi ?? lastResult?.result?.hi ?? 100;

  const [subTab, setSubTab] = useState('range'); // 'range' | 'table' | 'race' | 'mono'
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    setStepIdx(0);
    setPlaying(false);
  }, [lastResult?.run_id, lastResult?.optimal, trace.length]);

  useEffect(() => {
    if (!playing || trace.length === 0) return;
    const intervalMs = Math.max(180, 950 / speed);
    const id = setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= trace.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => clearInterval(id);
  }, [playing, speed, trace.length]);

  // Keyboard shortcuts: Space (Play/Pause), Left/Right arrows (Prev/Next), R (Restart)
  useEffect(() => {
    if (trace.length === 0) return;
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => {
          if (!p && stepIdx >= trace.length - 1) setStepIdx(0);
          return !p;
        });
      } else if (e.key === 'ArrowRight') {
        setPlaying(false);
        setStepIdx((p) => Math.min(trace.length - 1, p + 1));
      } else if (e.key === 'ArrowLeft') {
        setPlaying(false);
        setStepIdx((p) => Math.max(0, p - 1));
      } else if (e.key === 'r' || e.key === 'R') {
        setPlaying(false);
        setStepIdx(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [trace.length, stepIdx]);

  function exportTraceCsv() {
    if (!trace.length) return;
    const header = 'step,lo,hi,mid,feasible,action,remaining_range,check_ms,detail\n';
    const rows = trace
      .map((r) =>
        [r.step, r.lo, r.hi, r.mid, r.feasible, r.action, r.remaining_range, r.check_ms, r.detail]
          .map(csvSafe)
          .join(','),
      )
      .join('\n');
    downloadTextFile('thresholdfit_trace.csv', header + rows, 'text/csv');
  }

  if (!lastResult || trace.length === 0) {
    return (
      <div className="tf-card p-10 text-center space-y-3">
        <Activity className="w-10 h-10 mx-auto text-indigo-500 opacity-80" />
        <div className="font-bold text-base">No Trace Loaded</div>
        <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
          Run an optimization in the Optimizer tab — or load Spec Sample 1 in one click — to launch the Time-Travel Debugger, Race Arena, and Monotonicity Visual Inspector.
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

  const cur = trace[Math.min(stepIdx, trace.length - 1)];
  const done = stepIdx >= trace.length - 1;
  // Race progress scales linear probes alongside binary steps for clear drama.
  const linearTotal = comp?.linear_calls || linearTrace.length || lastResult.result.feasible_calls;
  const raceLinearCount = done
    ? linearTotal
    : Math.min(linearTotal, Math.round(((stepIdx + 1) / trace.length) * linearTotal));

  return (
    <div className="space-y-5">
      {/* Sub-tab switcher + Time-Travel Controls */}
      <div className="tf-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-xl p-1 tf-subtle gap-1 text-xs">
          {[
            ['range', 'Range Bar & Explainer'],
            ['table', 'Step-by-Step Table'],
            ['race', 'Race Arena'],
            ['mono', 'Monotonicity Inspector'],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 rounded-lg font-medium transition ${
                subTab === id ? 'bg-indigo-600 text-white shadow' : ''
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Speed Controller & Time-Travel */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            className="tf-btn-ghost p-2"
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
            title="Restart"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            className="tf-btn-ghost p-2"
            onClick={() => {
              setPlaying(false);
              setStepIdx((p) => Math.max(0, p - 1));
            }}
            disabled={stepIdx === 0}
            title="Previous iteration"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            className="tf-btn-primary px-3 py-2 flex items-center gap-1.5 text-xs"
            onClick={() => {
              if (done) setStepIdx(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? 'Pause' : done ? 'Replay' : 'Play'}
          </button>
          <button
            className="tf-btn-ghost p-2"
            onClick={() => {
              setPlaying(false);
              setStepIdx((p) => Math.min(trace.length - 1, p + 1));
            }}
            disabled={done}
            title="Next iteration"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <div className="flex rounded-lg p-0.5 tf-subtle text-[11px] font-mono-code">
            {SPEEDS.map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                className={`px-2 py-1 rounded-md font-semibold transition ${
                  speed === s ? 'bg-indigo-600 text-white' : ''
                }`}
              >
                {s}×
              </button>
            ))}
          </div>
          <span className="text-xs font-mono-code px-2" style={{ color: 'var(--text-muted)' }}>
            Step {stepIdx + 1} / {trace.length}
          </span>
          <button
            type="button"
            onClick={exportTraceCsv}
            className="tf-btn-ghost py-1.5 px-2.5 text-xs flex items-center gap-1"
            title="Export Trace CSV"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
        <div className="w-full flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-[11px]" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
          <span>
            Shortcuts: <kbd className="px-1.5 py-0.5 rounded tf-subtle font-mono-code">Space</kbd> Play/Pause ·{' '}
            <kbd className="px-1.5 py-0.5 rounded tf-subtle font-mono-code">←</kbd>/<kbd className="px-1.5 py-0.5 rounded tf-subtle font-mono-code">→</kbd> Step ·{' '}
            <kbd className="px-1.5 py-0.5 rounded tf-subtle font-mono-code">R</kbd> Reset
          </span>
          <span className="flex items-center gap-3 font-mono-code">
            <span>
              Check ms: min {fmtMs(lastResult?.result?.min_check_ms)} · avg {fmtMs(lastResult?.result?.avg_check_ms)} · max {fmtMs(lastResult?.result?.max_check_ms)}
            </span>
            {lastResult?.result?.peak_mem_kb != null && (
              <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 font-semibold">
                Peak Space: {fmtNum(lastResult.result.peak_mem_kb, 2)} KB
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Range Bar & Optimization Explainer */}
      {subTab === 'range' && (
        <div className="space-y-5">
          <div className="tf-card p-6 space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-base font-bold">Live Search-Range Animation</h2>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Strategy: <span className="font-mono-code">{lastResult.result.strategy}</span> · Red = discarded infeasible half · Green = kept feasible candidate
                </p>
              </div>
              <span
                className="text-xs font-bold font-mono-code px-2.5 py-1 rounded-full"
                style={{
                  background: cur.feasible ? 'var(--ok-soft)' : 'var(--bad-soft)',
                  color: cur.feasible ? 'var(--ok)' : 'var(--bad)',
                }}
              >
                action: {cur.action}
              </span>
            </div>

            <RangeBar
              globalLo={globalLo}
              globalHi={globalHi}
              activeLo={cur.lo}
              activeHi={cur.hi}
              mid={cur.mid}
              feasible={cur.feasible}
              optimal={done ? lastResult.optimal : null}
            />

            <input
              type="range"
              min={0}
              max={trace.length - 1}
              value={stepIdx}
              onChange={(e) => {
                setPlaying(false);
                setStepIdx(Number(e.target.value));
              }}
              className="w-full accent-indigo-600 cursor-pointer"
            />

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="tf-subtle rounded-xl p-3">
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Step</div>
                <div className="font-mono-code font-bold text-base">#{cur.step}</div>
              </div>
              <div className="tf-subtle rounded-xl p-3">
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>lo</div>
                <div className="font-mono-code font-bold text-base">{fmtNum(cur.lo)}</div>
              </div>
              <div className="tf-subtle rounded-xl p-3">
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>mid (tested)</div>
                <div className="font-mono-code font-bold text-base text-indigo-500">{fmtNum(cur.mid)}</div>
              </div>
              <div className="tf-subtle rounded-xl p-3">
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>hi</div>
                <div className="font-mono-code font-bold text-base">{fmtNum(cur.hi)}</div>
              </div>
              <div className="tf-subtle rounded-xl p-3">
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Check Time</div>
                <div className="font-mono-code font-bold text-base">{fmtMs(cur.check_ms)}</div>
              </div>
            </div>

            {/* Optimization Explainer */}
            <div
              className="rounded-xl p-4 flex items-start gap-3 text-xs"
              style={{
                background: cur.feasible ? 'var(--ok-soft)' : 'var(--bad-soft)',
                border: `1px solid ${cur.feasible ? 'rgba(16,185,129,0.28)' : 'rgba(244,63,94,0.28)'}`,
              }}
            >
              {cur.feasible ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-bold">Optimization Explainer — Step {cur.step}</div>
                <div className="mt-0.5" style={{ color: 'var(--text-primary)' }}>
                  {cur.detail || `Tested capacity ${fmtNum(cur.mid)}: ${cur.feasible ? 'FEASIBLE' : 'INFEASIBLE'}.`}
                </div>
                <div className="mt-1 font-mono-code text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Remaining search span: {fmtNum(cur.remaining_range)} candidate(s)
                </div>
              </div>
            </div>
          </div>

          {proof && (
            <div className="tf-card p-5 flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2.5 text-sm font-bold">
                <ShieldCheck className="w-5 h-5 text-emerald-500" />
                Optimality Proof Engine
              </div>
              <div className="text-xs font-mono-code" style={{ color: 'var(--text-secondary)' }}>
                {proof.summary}
              </div>
              <div className="flex items-center gap-2">
                {lastResult?.result?.peak_mem_kb != null && (
                  <span className="px-2.5 py-1 rounded-full text-xs font-mono-code font-semibold bg-cyan-500/15 text-cyan-500">
                    Peak Space: {fmtNum(lastResult.result.peak_mem_kb, 2)} KB
                  </span>
                )}
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-500">
                  {proof.proven ? 'PROVEN EXACT' : 'CHECK'}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Full Step Table */}
      {subTab === 'table' && (
        <div className="tf-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="tf-subtle">
                <tr className="text-left" style={{ color: 'var(--text-muted)' }}>
                  <th className="py-3 px-4">Step</th>
                  <th className="py-3 px-3">LO</th>
                  <th className="py-3 px-3">HI</th>
                  <th className="py-3 px-3">MID Tested</th>
                  <th className="py-3 px-3">Feasible?</th>
                  <th className="py-3 px-3">Action</th>
                  <th className="py-3 px-3">Remaining</th>
                  <th className="py-3 px-3">Time</th>
                  <th className="py-3 px-4">Explainer</th>
                </tr>
              </thead>
              <tbody>
                {trace.map((row, idx) => (
                  <tr
                    key={row.step}
                    onClick={() => {
                      setPlaying(false);
                      setStepIdx(idx);
                    }}
                    className={`border-t cursor-pointer transition ${idx === stepIdx ? 'bg-indigo-500/10' : 'hover:bg-slate-500/5'}`}
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <td className="py-2.5 px-4 font-mono-code font-semibold">#{row.step}</td>
                    <td className="py-2.5 px-3 font-mono-code">{fmtNum(row.lo)}</td>
                    <td className="py-2.5 px-3 font-mono-code">{fmtNum(row.hi)}</td>
                    <td className="py-2.5 px-3 font-mono-code font-bold text-indigo-500">{fmtNum(row.mid)}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className="px-2 py-0.5 rounded-full font-bold text-[10.5px]"
                        style={{
                          background: row.feasible ? 'var(--ok-soft)' : 'var(--bad-soft)',
                          color: row.feasible ? 'var(--ok)' : 'var(--bad)',
                        }}
                      >
                        {row.feasible ? 'TRUE' : 'FALSE'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono-code">{row.action}</td>
                    <td className="py-2.5 px-3 font-mono-code">{fmtNum(row.remaining_range)}</td>
                    <td className="py-2.5 px-3 font-mono-code">{fmtMs(row.check_ms)}</td>
                    <td className="py-2.5 px-4" style={{ color: 'var(--text-secondary)' }}>
                      {row.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Algorithm Race Arena */}
      {subTab === 'race' && (
        <div className="tf-card p-6 space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-500" />
                Algorithm Race Arena:{' '}
                {lastResult.result.algo === 'exponential_search'
                  ? 'Exponential + Binary'
                  : lastResult.result.algo === 'linear_scan'
                    ? 'Linear Scan'
                    : 'Binary Search'}{' '}
                vs. Linear Scan
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Hit <strong>Play</strong> above to watch <strong>normalized progress</strong> on range [{fmtNum(globalLo)}, {fmtNum(globalHi)}] while probe counts reflect real totals.
              </p>
            </div>
            {comp && (
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-500">
                Winner:{' '}
                {lastResult.result.algo === 'exponential_search' ? 'Exponential + Binary' : 'Binary Search'}{' '}
                ({comp.check_speedup_x}× fewer checks)
              </span>
            )}
          </div>

          <div className="space-y-4">
            {/* Binary Search lane */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-indigo-500">
                  {lastResult.result.algo === 'exponential_search'
                    ? 'Exponential + Binary — O(log(x* - LO))'
                    : lastResult.result.algo === 'linear_scan'
                      ? 'Linear Scan — O(x* - LO)'
                      : 'Binary Search on Answer — O(log R)'}
                </span>
                <span className="font-mono-code">
                  {stepIdx + 1} / {trace.length} checks · {fmtMs(lastResult.compute_ms)}
                </span>
              </div>
              <div className="h-9 rounded-xl overflow-hidden tf-subtle relative">
                <div
                  className="h-full bg-gradient-to-r from-indigo-600 to-cyan-500 transition-all duration-300"
                  style={{ width: `${Math.max(4, ((stepIdx + 1) / trace.length) * 100)}%` }}
                />
                <span className="absolute inset-0 flex items-center justify-between px-3 text-[11px] font-bold pointer-events-none" style={{ textShadow: '0 1px 2px rgba(0,0,0,0.28)' }}>
                  <span className="font-mono-code">{done ? `DONE · x*=${fmtNum(lastResult.optimal)}` : `mid=${fmtNum(cur.mid)}`}</span>
                  <span className="font-mono-code">{stepIdx + 1} / {trace.length}</span>
                </span>
              </div>
            </div>

            {/* Linear Scan lane */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-rose-500">
                  Naive Linear Scan — O(x* - LO) {comp?.linear_is_projected ? '(capped / projected)' : ''}
                </span>
                <span className="font-mono-code">
                  {fmtNum(raceLinearCount)} / {fmtNum(linearTotal)} {linearTotal === 1 ? 'check' : 'checks'} · {comp ? fmtMs(comp.linear_ms) : 'Enable Linear compare'}
                </span>
              </div>
              <div className="h-9 rounded-xl overflow-hidden tf-subtle relative">
                <div
                  className="h-full bg-gradient-to-r from-rose-500 to-orange-400 transition-all duration-300"
                  style={{
                    width: `${Math.max(
                      3,
                      Math.min(
                        100,
                        done ? 100 : (raceLinearCount / Math.max(1, linearTotal)) * 100,
                      ),
                    )}%`,
                  }}
                />
                <span className="absolute inset-0 flex items-center justify-between px-3 text-[11px] font-bold pointer-events-none font-mono-code" style={{ textShadow: '0 1px 2px rgba(0,0,0,0.22)' }}>
                  <span>{fmtNum(raceLinearCount)} {raceLinearCount === 1 ? 'probe' : 'probes'}</span>
                  <span>{Math.min(100, Math.round((raceLinearCount / Math.max(1, linearTotal)) * 100))}%</span>
                </span>
              </div>
            </div>
          </div>

          {comp && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2">
              <div className="tf-subtle rounded-xl p-3">
                <div style={{ color: 'var(--text-muted)' }}>Check Reduction</div>
                <div className="text-2xl font-extrabold font-mono-code text-emerald-500 mt-0.5">
                  {comp.check_reduction_pct}%
                </div>
              </div>
              <div className="tf-subtle rounded-xl p-3">
                <div style={{ color: 'var(--text-muted)' }}>Time Speedup</div>
                <div className="text-2xl font-extrabold font-mono-code text-indigo-500 mt-0.5">
                  {comp.time_speedup_x}×
                </div>
              </div>
              <div className="tf-subtle rounded-xl p-3">
                <div style={{ color: 'var(--text-muted)' }}>Answer Verification</div>
                <div className="text-lg font-extrabold text-emerald-500 mt-1">
                  {comp.exact_match ? 'EXACT MATCH ✓' : 'MISMATCH'}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Monotonicity Visual Inspector */}
      {subTab === 'mono' && (
        <div className="tf-card p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-base font-bold">Monotonicity Visual Inspector</h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Real feasibility checks across candidate capacities — confirming a single <span className="font-mono-code">F → T</span> transition (zero regressions).
              </p>
            </div>
            <span
              className="px-3 py-1 rounded-full text-xs font-bold"
              style={{
                background: mono?.monotonic ? 'var(--ok-soft)' : 'var(--bad-soft)',
                color: mono?.monotonic ? 'var(--ok)' : 'var(--bad)',
              }}
            >
              {mono?.monotonic ? 'MONOTONICITY PASS ✓' : 'VIOLATION DETECTED'}
            </span>
          </div>

          <div className="space-y-1.5">
            {(mono?.rows || []).map((row) => (
              <div
                key={row.capacity}
                className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl text-xs border ${
                  row.is_optimal ? 'border-emerald-500/60 bg-emerald-500/10' : ''
                }`}
                style={row.is_optimal ? undefined : { borderColor: 'var(--border)', background: 'var(--bg-subtle)' }}
              >
                <div className="flex items-center gap-2.5 font-mono-code shrink-0 flex-wrap sm:flex-nowrap">
                  <span className="font-bold whitespace-nowrap">Cap {fmtNum(row.capacity)}</span>
                  <span
                    className="px-2 py-0.5 rounded-full text-[10.5px] font-bold whitespace-nowrap"
                    style={{
                      background: row.feasible ? 'var(--ok-soft)' : 'var(--bad-soft)',
                      color: row.feasible ? 'var(--ok)' : 'var(--bad)',
                    }}
                  >
                    {row.feasible ? 'FEASIBLE' : 'INFEASIBLE'}
                  </span>
                  {row.is_optimal && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                      x* OPTIMAL
                    </span>
                  )}
                </div>
                <div className="text-[11px] truncate text-right" style={{ color: 'var(--text-secondary)' }}>
                  {row.detail}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
