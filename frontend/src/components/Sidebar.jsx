import React from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Database,
  Gauge,
  GitCompareArrows,
  History,
  ShieldCheck,
  TrendingUp,
  Truck,
} from 'lucide-react';

export const NAV_GROUPS = [
  {
    label: 'MAIN',
    items: [
      { id: 'optimizer', label: 'Optimizer', hint: 'Live Planner', icon: Gauge },
      { id: 'cargo', label: 'Cargo Planner', hint: 'Truck Bays & What-If', icon: Truck },
      { id: 'trace', label: 'Algorithm Trace', hint: 'Time-Travel & Race', icon: Activity },
      { id: 'benchmarks', label: 'Benchmarks', hint: '50k × 1M Proof', icon: BarChart3 },
      { id: 'edges', label: 'Edge Case Lab', hint: 'Presets & Fuzz', icon: ShieldCheck },
    ],
  },
  {
    label: 'DATA & ANALYSIS',
    items: [
      { id: 'datasets', label: 'Dataset Studio', hint: 'Batches & CSV', icon: Database },
      { id: 'compare', label: 'Run Comparison', hint: 'Deltas & Scenarios', icon: GitCompareArrows },
      { id: 'history', label: 'History & Analytics', hint: 'MongoDB & Exports', icon: History },
    ],
  },
  {
    label: 'LEARN',
    items: [{ id: 'docs', label: 'Docs & API', hint: 'Concepts & /docs', icon: BookOpen }],
  },
];

export default function Sidebar({ activeTab, onSelect, collapsed, onToggle }) {
  return (
    <aside
      className={`no-print flex flex-col shrink-0 transition-all duration-200 select-none ${
        collapsed ? 'w-[72px]' : 'w-[244px]'
      }`}
      style={{
        background: 'var(--bg-sidebar)',
        borderRight: '1px solid rgba(148,163,184,0.12)',
        color: '#e2e8f0',
      }}
    >
      {/* Brand */}
      <div
        className={`border-b border-white/10 ${
          collapsed
            ? 'flex flex-col items-center justify-center gap-1.5 py-2.5 px-2'
            : 'flex items-center justify-between px-4 h-16'
        }`}
      >
        <div className={`flex items-center gap-2.5 overflow-hidden ${collapsed ? 'justify-center' : ''}`}>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center shrink-0 shadow-lg shadow-indigo-900/40">
            <TrendingUp className="w-5 h-5 text-white" />
          </div>
          {!collapsed && (
            <div className="leading-tight truncate">
              <div className="font-bold text-[15px] tracking-tight text-white">ThresholdFit</div>
              <div className="text-[11px] text-slate-400 truncate">Binary Search on Answer</div>
            </div>
          )}
        </div>
        <button
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Nav Groups */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <div className="px-2.5 mb-2 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                {group.label}
              </div>
            )}
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => onSelect(item.id)}
                    title={collapsed ? `${item.label} — ${item.hint}` : undefined}
                    className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl text-left transition ${
                      active
                        ? 'bg-gradient-to-r from-indigo-600 to-indigo-500 text-white shadow-md shadow-indigo-950/50'
                        : 'text-slate-300 hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                    {!collapsed && (
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium truncate">{item.label}</div>
                        <div className={`text-[10.5px] truncate ${active ? 'text-indigo-100' : 'text-slate-500'}`}>
                          {item.hint}
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer note */}
      {!collapsed && (
        <div className="p-3 m-3 rounded-xl bg-white/5 border border-white/10 text-[11px] text-slate-400 leading-relaxed">
          <div className="font-semibold text-slate-200 mb-0.5">ThresholdFit Trifecta</div>
          Manifest Capacity · QueueFit (Live) &amp; CorridorFit.
        </div>
      )}
    </aside>
  );
}
