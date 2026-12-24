import React from 'react';
import { fmtNum } from '../api/client.js';

export default function RangeBar({ globalLo, globalHi, activeLo, activeHi, mid, feasible, optimal }) {
  const span = Math.max(1, globalHi - globalLo);
  const toPct = (v) => Math.max(0, Math.min(100, ((v - globalLo) / span) * 100));

  const leftPct = toPct(activeLo);
  const rightPct = toPct(activeHi);
  const widthPct = Math.max(0.8, rightPct - leftPct);
  const midPct = mid !== null && mid !== undefined ? toPct(mid) : null;
  const optPct = optimal !== null && optimal !== undefined ? toPct(optimal) : null;

  return (
    <div className="space-y-2">
      <div className="flex justify-between text-[11px] font-mono-code" style={{ color: 'var(--text-muted)' }}>
        <span>Global LO: {fmtNum(globalLo)}</span>
        <span>
          Active window: [{fmtNum(activeLo)}, {fmtNum(activeHi)}]
        </span>
        <span>Global HI: {fmtNum(globalHi)}</span>
      </div>

      <div className="relative h-9 rounded-xl overflow-visible" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
        {/* Discarded left & right */}
        <div
          className="absolute inset-y-0 left-0 rounded-l-xl bg-rose-500/12 transition-all duration-300"
          style={{ width: `${leftPct}%` }}
        />
        <div
          className="absolute inset-y-0 right-0 rounded-r-xl bg-slate-500/12 transition-all duration-300"
          style={{ width: `${Math.max(0, 100 - rightPct)}%` }}
        />

        {/* Active window */}
        <div
          className="absolute inset-y-1 rounded-lg bg-gradient-to-r from-indigo-500/35 to-cyan-500/35 border border-indigo-500/70 transition-all duration-300"
          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
        />

        {/* Optimal star marker */}
        {optPct !== null && (
          <div
            className="absolute -top-2.5 flex flex-col items-center pointer-events-none transition-all duration-300"
            style={{ left: `${optPct}%`, transform: 'translateX(-50%)' }}
          >
            <span className="text-[10px] font-bold px-1.5 rounded bg-emerald-600 text-white shadow">
              x*={fmtNum(optimal)}
            </span>
          </div>
        )}

        {/* Current mid marker */}
        {midPct !== null && (
          <div
            className="absolute inset-y-0 flex flex-col items-center justify-center transition-all duration-300"
            style={{ left: `${midPct}%`, transform: 'translateX(-50%)' }}
          >
            <div
              className={`w-3.5 h-3.5 rounded-full border-2 border-white shadow-md ${
                feasible ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            />
            <span
              className={`absolute -bottom-5 text-[10px] font-bold font-mono-code whitespace-nowrap px-1.5 rounded ${
                feasible ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              mid={fmtNum(mid)} ({feasible ? 'T' : 'F'})
            </span>
          </div>
        )}
      </div>
      <div className="h-3" />
    </div>
  );
}
