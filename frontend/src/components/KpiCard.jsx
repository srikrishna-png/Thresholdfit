import React from 'react';

const TONE_MAP = {
  indigo: { bg: 'var(--accent-soft)', fg: 'var(--accent)' },
  emerald: { bg: 'var(--ok-soft)', fg: 'var(--ok)' },
  rose: { bg: 'var(--bad-soft)', fg: 'var(--bad)' },
  amber: { bg: 'var(--warn-soft)', fg: 'var(--warn)' },
  cyan: { bg: 'rgba(8,145,178,0.12)', fg: 'var(--accent-2)' },
};

export default function KpiCard({ label, value, sub, badge, tone = 'indigo', icon: Icon }) {
  const c = TONE_MAP[tone] || TONE_MAP.indigo;
  return (
    <div className="tf-card p-4 flex flex-col justify-between gap-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider truncate" style={{ color: 'var(--text-muted)' }}>
          {label}
        </span>
        {Icon && (
          <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: c.bg, color: c.fg }}>
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <span className="text-2xl font-extrabold tracking-tight font-mono-code">{value}</span>
        {badge && (
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ background: c.bg, color: c.fg }}>
            {badge}
          </span>
        )}
      </div>
      {sub && (
        <div className="text-[11.5px] truncate" style={{ color: 'var(--text-secondary)' }}>
          {sub}
        </div>
      )}
    </div>
  );
}
