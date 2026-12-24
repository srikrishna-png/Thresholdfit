import React, { useState } from 'react';
import { fmtNum } from '../api/client.js';

const CRATE_COLORS = [
  '#4f46e5',
  '#0891b2',
  '#059669',
  '#7c3aed',
  '#0284c7',
  '#2563eb',
  '#0d9488',
  '#6366f1',
];

export default function TruckBaySvg({ day, capacity, compact = false }) {
  const [hovered, setHovered] = useState(null);
  if (!day) return null;

  const cap = Math.max(1, capacity || day.capacity || day.load || 1);
  const parcels = day.parcels || [];
  const over = day.load > cap;
  const scaleDenom = Math.max(cap, day.load);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs flex-wrap gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <span>Day {day.day}</span>
          {day.is_heaviest && (
            <span className="px-2 py-0.5 text-[10px] rounded-full bg-indigo-500/15 text-indigo-500 font-semibold">
              Bottleneck Day
            </span>
          )}
          {over && (
            <span className="px-2 py-0.5 text-[10px] rounded-full bg-rose-500/15 text-rose-500 font-semibold">
              Over Capacity!
            </span>
          )}
        </div>
        <div className="font-mono-code text-[11.5px]" style={{ color: over ? 'var(--bad)' : 'var(--text-secondary)' }}>
          {fmtNum(day.load)} / {fmtNum(cap)} ({day.utilization_pct}% · {day.parcel_count} parcel{day.parcel_count === 1 ? '' : 's'})
        </div>
      </div>

      {/* Vector truck cab + trailer bay */}
      <div className="flex items-stretch gap-1.5">
        {/* Truck trailer cargo bay */}
        <div
          className={`relative flex-1 rounded-xl border-2 overflow-hidden flex items-stretch ${compact ? 'h-12' : 'h-20'} hatched-slack`}
          style={{
            borderColor: over ? 'var(--bad)' : 'var(--border-strong)',
            backgroundColor: 'var(--bg-subtle)',
          }}
        >
          {parcels.map((p, idx) => {
            const widthPct = Math.max(0.8, (p.weight / scaleDenom) * 100);
            const color = over && p.weight > cap ? '#e11d48' : CRATE_COLORS[idx % CRATE_COLORS.length];
            return (
              <div
                key={`${p.parcel_id}-${idx}`}
                onMouseEnter={() => setHovered(p)}
                onMouseLeave={() => setHovered(null)}
                style={{
                  width: `${widthPct}%`,
                  background: `linear-gradient(180deg, ${color}, ${color}dd)`,
                  borderRight: '1.5px solid rgba(255,255,255,0.45)',
                  transition: 'width 280ms ease, filter 120ms ease',
                }}
                className="h-full flex items-center justify-center overflow-hidden cursor-pointer hover:brightness-110 shrink-0"
                title={`${p.parcel_id}: ${fmtNum(p.weight)} (${p.zone}, ${p.priority})`}
              >
                {!compact && widthPct > 7 && (
                  <span className="text-[10.5px] font-bold text-white font-mono-code truncate px-1">
                    {fmtNum(p.weight)}
                  </span>
                )}
              </div>
            );
          })}
          {day.parcels_truncated && (
            <div className="h-full px-2 flex items-center text-[10px] font-medium bg-slate-700/80 text-white shrink-0">
              +{day.parcel_count - parcels.length} more
            </div>
          )}

          {/* Capacity wall line */}
          {over && (
            <div
              className="absolute top-0 bottom-0 border-l-2 border-dashed border-rose-500 pointer-events-none"
              style={{ left: `${(cap / scaleDenom) * 100}%` }}
              title={`Capacity limit: ${fmtNum(cap)}`}
            />
          )}
        </div>

        {/* Stylized truck cab */}
        {!compact && (
          <svg viewBox="0 0 64 72" className="w-14 shrink-0" aria-hidden="true">
            <path
              d="M4 12 h32 l14 20 v24 a4 4 0 0 1 -4 4 H4 z"
              fill={over ? '#e11d48' : '#334155'}
              opacity="0.92"
            />
            <path d="M12 18 h21 l9 14 H12 z" fill="#93c5fd" opacity="0.88" />
            <rect x="46" y="42" width="6" height="5" rx="1" fill="#fde047" />
            <circle cx="24" cy="60" r="8" fill="#0f172a" />
            <circle cx="24" cy="60" r="3.5" fill="#94a3b8" />
          </svg>
        )}
      </div>

      {/* Hover readout */}
      {!compact && (
        <div className="flex items-center justify-between text-[11px] min-h-[16px]" style={{ color: 'var(--text-muted)' }}>
          {hovered ? (
            <span>
              <strong className="font-mono-code" style={{ color: 'var(--text-primary)' }}>
                {hovered.parcel_id}
              </strong>{' '}
              · weight <strong>{fmtNum(hovered.weight)}</strong> · {hovered.zone} · {hovered.priority}
            </span>
          ) : (
            <span>Hover a crate to inspect parcel details · hatched area = unused slack ({fmtNum(day.slack)})</span>
          )}
        </div>
      )}
    </div>
  );
}
