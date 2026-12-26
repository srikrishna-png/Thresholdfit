import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  Database,
  ExternalLink,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  Truck,
  Clock,
  MapPin,
} from 'lucide-react';
import { NAV_GROUPS } from './Sidebar.jsx';

export default function TopBar({
  activeTab,
  health,
  onRefreshHealth,
  darkMode,
  onToggleTheme,
  settings,
  onUpdateSettings,
}) {
  const [openMenu, setOpenMenu] = useState(null); // 'health' | 'settings' | 'engine' | null
  const menuRef = useRef(null);

  useEffect(() => {
    const close = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setOpenMenu(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const currentItem = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeTab);
  const mongoOk = Boolean(health?.mongodb?.connected);
  const memoryMode = Boolean(health && !mongoOk && health.storage_mode === 'memory');
  const shortTarget = health?.mongodb?.target?.startsWith('Atlas') ? 'Atlas' : health?.mongodb?.target;

  return (
    <header
      className="no-print h-16 px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0"
      style={{
        background: 'var(--bg-surface)',
        borderBottom: '1px solid var(--border)',
      }}
      ref={menuRef}
    >
      {/* Left: Page title */}
      <div className="min-w-0 shrink">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-[16px] lg:text-[17px] font-bold tracking-tight whitespace-nowrap truncate">{currentItem?.label || 'ThresholdFit'}</h1>
          <span
            className="hidden xl:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {currentItem?.hint}
          </span>
        </div>
      </div>

      {/* Right: Engine pill, Health pill, Theme, Settings */}
      <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
        {/* Engine selector pill */}
        <div className="relative">
          <button
            onClick={() => setOpenMenu(openMenu === 'engine' ? null : 'engine')}
            aria-expanded={openMenu === 'engine'}
            aria-label="Select engine"
            className="tf-btn-ghost flex items-center gap-1.5 whitespace-nowrap px-2.5 lg:px-3"
          >
            <Truck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="hidden lg:inline">Manifest Capacity</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-70 shrink-0" />
          </button>
          {openMenu === 'engine' && (
            <div className="tf-card absolute right-0 mt-2 w-80 p-2 z-50">
              <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                ThresholdFit Engines
              </div>
              <div className="p-2.5 rounded-xl flex items-start gap-2.5" style={{ background: 'var(--accent-soft)' }}>
                <Truck className="w-4 h-4 text-indigo-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold flex items-center gap-2">
                    Manifest Capacity
                    <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      Active
                    </span>
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    O(M) ordered load-and-split check · floor-mid
                  </div>
                </div>
              </div>
              <a
                href="https://queuefit-seven.vercel.app"
                target="_blank"
                rel="noreferrer"
                className="p-2.5 rounded-xl flex items-start gap-2.5 mt-1 hover:bg-slate-500/10 transition"
              >
                <Clock className="w-4 h-4 text-cyan-500 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold flex items-center justify-between gap-2">
                    <span>Worker Pool Sizing</span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                      Live <ExternalLink className="w-2.5 h-2.5" />
                    </span>
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    O(M log k) min-heap FIFO simulation · QueueFit
                  </div>
                </div>
              </a>
              <div className="p-2.5 rounded-xl flex items-start gap-2.5 mt-1 opacity-85">
                <MapPin className="w-4 h-4 text-indigo-400 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold flex items-center justify-between gap-2">
                    <span>Corridor Spacing</span>
                    <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-indigo-500/15 text-indigo-500 shrink-0">
                      CorridorFit
                    </span>
                  </div>
                  <div className="text-[11px] mt-0.5 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                    Max-min greedy · companion app
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Live MongoDB / API Health pill */}
        <div className="relative">
          <button
            onClick={() => setOpenMenu(openMenu === 'health' ? null : 'health')}
            aria-expanded={openMenu === 'health'}
            aria-label="MongoDB health"
            className="tf-btn-ghost flex items-center gap-1.5 whitespace-nowrap px-2.5 lg:px-3"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                health === null
                  ? 'bg-amber-400 animate-pulse'
                  : mongoOk
                    ? 'bg-emerald-500'
                    : memoryMode
                      ? 'bg-cyan-400'
                      : 'bg-rose-500'
              }`}
            />
            <Database className="w-3.5 h-3.5 opacity-75 shrink-0" />
            <span className="hidden sm:inline text-xs font-medium whitespace-nowrap">
              {health === null
                ? 'Checking…'
                : mongoOk
                  ? `${shortTarget} · ${health.mongodb.ping_ms} ms`
                  : memoryMode
                    ? 'Built-in Store'
                    : 'DB Offline'}
            </span>
          </button>
          {openMenu === 'health' && (
            <div className="tf-card absolute right-0 mt-2 w-80 p-4 z-50 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-cyan-500" />
                  Live System Health
                </div>
                <button
                  onClick={onRefreshHealth}
                  className="text-[11px] font-medium text-indigo-500 hover:underline flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> Ping
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="tf-subtle rounded-lg p-2">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>FastAPI</div>
                  <div className="font-semibold text-emerald-500">{health?.api || 'offline'}</div>
                </div>
                <div className="tf-subtle rounded-lg p-2">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Storage Engine</div>
                  <div className={`font-semibold ${mongoOk ? 'text-emerald-500' : memoryMode ? 'text-cyan-600 dark:text-cyan-400' : 'text-rose-500'}`}>
                    {mongoOk ? `${health.mongodb.ping_ms} ms` : memoryMode ? 'In-Memory' : 'Offline'}
                  </div>
                </div>
              </div>
              {memoryMode && (
                <div className="p-2 rounded-lg text-[11px] bg-cyan-500/10 border border-cyan-500/25 text-cyan-700 dark:text-cyan-300">
                  MongoDB is offline — automatically running on the fast built-in in-memory store (custom presets ≤ 500 parcels back up to localStorage).
                </div>
              )}
              {mongoOk && (
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between gap-2">
                    <span style={{ color: 'var(--text-muted)' }}>Target</span>
                    <span className="font-mono-code font-medium truncate">{health.mongodb.target}</span>
                  </div>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>Database</span>
                    <span className="font-mono-code font-medium">{health.mongodb.db_name}</span>
                  </div>
                  {Object.entries(health.mongodb.collections || {}).map(([col, cnt]) => (
                    <div key={col} className="flex justify-between">
                      <span style={{ color: 'var(--text-muted)' }}>{col}</span>
                      <span className="font-mono-code">{Number(cnt).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}
              {mongoOk && health.mongodb.storage && (
                <div className="space-y-1 text-xs border-t pt-2" style={{ borderColor: 'var(--border)' }}>
                  <div className="flex justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>Storage (Data + Idx)</span>
                    <span className="font-mono-code font-medium">
                      {health.mongodb.storage.total_kb >= 1024
                        ? `${(health.mongodb.storage.total_kb / 1024).toFixed(2)} MB`
                        : `${health.mongodb.storage.total_kb.toFixed(1)} KB`}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden tf-subtle">
                    <div
                      className="h-full bg-indigo-500 rounded-full"
                      style={{ width: `${Math.min(100, Math.max(1, health.mongodb.storage.quota_pct))}%` }}
                    />
                  </div>
                  <div className="text-[10px] font-mono-code" style={{ color: 'var(--text-muted)' }}>
                    {health.mongodb.storage.quota_pct}% of {health.mongodb.storage.quota_mb} MB Atlas M0 cap
                  </div>
                </div>
              )}
              {!mongoOk && health?.mongodb?.error && (
                <div className="text-[11px] text-rose-500 break-words">{health.mongodb.error}</div>
              )}
            </div>
          )}
        </div>

        {/* Theme toggle */}
        <button
          onClick={onToggleTheme}
          aria-label={darkMode ? 'Switch to Light mode' : 'Switch to Dark mode'}
          title={darkMode ? 'Switch to Light mode' : 'Switch to Dark mode'}
          className="tf-btn-ghost p-2"
        >
          {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
        </button>

        {/* Settings popover */}
        <div className="relative">
          <button
            onClick={() => setOpenMenu(openMenu === 'settings' ? null : 'settings')}
            aria-expanded={openMenu === 'settings'}
            aria-label="Workspace settings"
            title="Runtime settings"
            className="tf-btn-ghost p-2"
          >
            <Settings className="w-4 h-4" />
          </button>
          {openMenu === 'settings' && (
            <div className="tf-card absolute right-0 mt-2 w-72 p-4 z-50 space-y-3">
              <div className="text-xs font-bold">Workspace Settings</div>
              <label className="block space-y-1">
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Linear Scan Safety Cap (probes)
                </span>
                <input
                  type="number"
                  min={100}
                  max={50000}
                  step={500}
                  value={settings.maxLinearProbes}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      maxLinearProbes: Math.max(100, Math.min(50000, Number(e.target.value) || 5000)),
                    })
                  }
                  className="tf-input w-full"
                />
              </label>
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Persist runs to MongoDB</span>
                <input
                  type="checkbox"
                  checked={settings.persistRuns}
                  onChange={(e) => onUpdateSettings({ ...settings, persistRuns: e.target.checked })}
                  className="accent-indigo-600 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span>Compare Linear Scan by default</span>
                <input
                  type="checkbox"
                  checked={settings.compareLinearDefault}
                  onChange={(e) => onUpdateSettings({ ...settings, compareLinearDefault: e.target.checked })}
                  className="accent-indigo-600 w-4 h-4"
                />
              </label>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
