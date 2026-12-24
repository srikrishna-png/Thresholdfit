import React from 'react';

export default function DonutRing({ percent = 0, size = 112, stroke = 11, label = 'Utilization', sub = '', color }) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;
  const ringColor = color || (clamped >= 85 ? '#10b981' : clamped >= 65 ? '#6366f1' : '#f59e0b');

  return (
    <div className="flex items-center gap-4">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--border)"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={ringColor}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 450ms ease' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-lg font-extrabold font-mono-code leading-none">{clamped.toFixed(0)}%</span>
          <span className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            fill
          </span>
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-xs font-bold">{label}</div>
        {sub && (
          <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {sub}
          </div>
        )}
      </div>
    </div>
  );
}
