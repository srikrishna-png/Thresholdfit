import React, { Component, Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { api } from './api/client.js';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import OptimizerTab from './tabs/OptimizerTab.jsx';

class TabErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidUpdate(prev) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="tf-card p-6 border border-rose-500/40 space-y-3 text-xs">
          <div className="font-bold text-sm text-rose-500 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" /> This view encountered a runtime error
          </div>
          <pre className="tf-subtle p-3 rounded-xl font-mono-code whitespace-pre-wrap">
            {String(this.state.error?.message || this.state.error)}
          </pre>
          <button onClick={() => this.setState({ error: null })} className="tf-btn-primary">
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Lazy-load secondary tabs so the initial JS bundle stays lean and loads faster.
const CargoPlannerTab = lazy(() => import('./tabs/CargoPlannerTab.jsx'));
const AlgorithmTraceTab = lazy(() => import('./tabs/AlgorithmTraceTab.jsx'));
const BenchmarksTab = lazy(() => import('./tabs/BenchmarksTab.jsx'));
const EdgeCaseLabTab = lazy(() => import('./tabs/EdgeCaseLabTab.jsx'));
const DatasetStudioTab = lazy(() => import('./tabs/DatasetStudioTab.jsx'));
const RunComparisonTab = lazy(() => import('./tabs/RunComparisonTab.jsx'));
const HistoryAnalyticsTab = lazy(() => import('./tabs/HistoryAnalyticsTab.jsx'));
const DocsApiTab = lazy(() => import('./tabs/DocsApiTab.jsx'));

function TabLoader() {
  return (
    <div className="tf-card p-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
      Loading view…
    </div>
  );
}

const DEFAULT_SETTINGS = {
  maxLinearProbes: 10000,
  persistRuns: true,
  compareLinearDefault: true,
};

function loadSavedSettings() {
  try {
    const raw = localStorage.getItem('tf-settings');
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      maxLinearProbes: Math.max(100, Math.min(50000, Number(parsed.maxLinearProbes) || DEFAULT_SETTINGS.maxLinearProbes)),
      persistRuns: typeof parsed.persistRuns === 'boolean' ? parsed.persistRuns : DEFAULT_SETTINGS.persistRuns,
      compareLinearDefault:
        typeof parsed.compareLinearDefault === 'boolean'
          ? parsed.compareLinearDefault
          : DEFAULT_SETTINGS.compareLinearDefault,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadCustomMemoryBatches() {
  try {
    const raw = localStorage.getItem('tf-custom-batches');
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveCustomMemoryBatches(arr) {
  try {
    localStorage.setItem('tf-custom-batches', JSON.stringify(arr.slice(0, 25)));
  } catch {
    /* quota full or private browsing */
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState('optimizer');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 1024,
  );
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('tf-theme') !== 'light');
  const [settings, setSettings] = useState(loadSavedSettings);

  const [health, setHealth] = useState(null);
  const [batches, setBatches] = useState([]);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [runs, setRuns] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [rangeFilter, setRangeFilter] = useState('all');
  const [lastResult, setLastResult] = useState(null);
  const [appError, setAppError] = useState('');
  const [restoredMemPresets, setRestoredMemPresets] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    root.classList.toggle('dark', darkMode);
    localStorage.setItem('tf-theme', darkMode ? 'dark' : 'light');
    const raf = requestAnimationFrame(() => root.classList.remove('theme-switching'));
    return () => cancelAnimationFrame(raf);
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem('tf-settings', JSON.stringify(settings));
    } catch {
      /* ignore storage errors */
    }
  }, [settings]);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 1024) setSidebarCollapsed(true);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setHealth(h);
      return h;
    } catch {
      const off = {
        api: 'offline',
        storage_mode: 'offline',
        mongodb: { connected: false, error: 'Cannot reach FastAPI backend.' },
      };
      setHealth(off);
      return off;
    }
  }, []);

  const refreshBatches = useCallback(async () => {
    try {
      const r = await api.listBatches();
      const list = r.batches || [];
      setBatches(list);
      setSelectedBatchId((prev) => {
        if (prev && list.some((b) => b.batch_id === prev)) return prev;
        const spec = list.find((b) => b.batch_id === 'batch-spec-sample-1');
        return spec ? spec.batch_id : list[0]?.batch_id || '';
      });
      return list;
    } catch {
      return [];
    }
  }, []);

  const refreshRunsAndAnalytics = useCallback(
    async (rng = rangeFilter) => {
      try {
        const [rr, ar] = await Promise.all([api.listRuns({ limit: 100 }), api.analytics(rng)]);
        setRuns(rr.runs || []);
        setAnalytics(ar);
      } catch {
        /* handled by health indicator */
      }
    },
    [rangeFilter],
  );

  useEffect(() => {
    refreshHealth();
    refreshBatches();
    refreshRunsAndAnalytics('all');
  }, [refreshHealth, refreshBatches, refreshRunsAndAnalytics]);

  // Restore user-saved custom presets into built-in memory store across page reloads/restarts
  useEffect(() => {
    if (restoredMemPresets || health?.storage_mode !== 'memory' || batches.length === 0) return;
    setRestoredMemPresets(true);
    const saved = loadCustomMemoryBatches();
    if (!saved.length) return;
    const existingKeys = new Set(batches.map((b) => `${b.name}::${b.parcel_count}::${b.total_weight}`));
    const missing = saved.filter(
      (s) => s && s.name && Array.isArray(s.weights) && s.weights.length > 0 && !existingKeys.has(`${s.name}::${s.weights.length}::${s.weights.reduce((a, b) => a + b, 0)}`),
    );
    if (!missing.length) return;
    Promise.allSettled(
      missing.map((m) =>
        api.createBatch({
          name: m.name,
          weights: m.weights,
          default_days: m.default_days || 3,
          distribution: m.distribution || 'custom',
          description: m.description || 'Restored from localStorage backup',
        }),
      ),
    ).then(() => refreshBatches());
  }, [health?.storage_mode, batches, restoredMemPresets, refreshBatches]);

  const handleBackupCustomBatch = useCallback((entry) => {
    if (health?.storage_mode !== 'memory' || !entry?.name || !Array.isArray(entry.weights) || entry.weights.length > 500) {
      return;
    }
    const existing = loadCustomMemoryBatches().filter((b) => b.name !== entry.name);
    saveCustomMemoryBatches([entry, ...existing]);
  }, [health?.storage_mode]);

  async function handleOptimizeComplete(result) {
    setLastResult(result);
    setAppError('');
    await Promise.all([refreshRunsAndAnalytics(rangeFilter), refreshHealth()]);
  }

  async function handleQuickLoadSample() {
    setAppError('');
    try {
      const hasSample = batches.some((b) => b.batch_id === 'batch-spec-sample-1');
      const data = await api.optimize({
        ...(hasSample ? { batch_id: 'batch-spec-sample-1' } : { weights: [10, 20, 30, 40, 50] }),
        days: 3,
        lo: 50,
        hi: 150,
        algorithm: 'binary',
        compare_linear: true,
        persist: settings.persistRuns,
        measure_memory: true,
        include_sensitivity: true,
      });
      await handleOptimizeComplete({
        ...data,
        input_weights: hasSample ? null : [10, 20, 30, 40, 50],
      });
    } catch (err) {
      setAppError(`Could not load Spec Sample 1: ${err.message}`);
    }
  }

  async function handleReplayRun(runId) {
    setAppError('');
    try {
      const doc = await api.getRun(runId);
      const strategy =
        doc.algorithm === 'linear_scan'
          ? 'min_feasible_linear_up'
          : doc.algorithm === 'exponential_search'
            ? 'min_feasible_gallop_then_floor_mid'
            : 'min_feasible_floor_mid';
      setLastResult({
        engine: doc.engine,
        status: doc.status,
        optimal: doc.optimal_capacity,
        reason: doc.reason,
        bounds: doc.bounds,
        batch: doc.batch_id ? { batch_id: doc.batch_id, name: doc.batch_name, parcel_count: doc.parcel_count } : null,
        run_id: doc.run_id,
        db_load_ms: doc.db_load_ms,
        compute_ms: doc.compute_ms,
        total_end_to_end_ms: doc.total_solve_ms,
        proof: doc.proof,
        comparison: doc.comparison,
        monotonicity: doc.monotonicity,
        day_plan: doc.day_plan,
        theoretical_max_probes: doc.theoretical_max_probes,
        result: {
          status: doc.status,
          optimal: doc.optimal_capacity,
          lo: doc.lo,
          hi: doc.hi,
          algo: doc.algorithm,
          strategy,
          feasible_calls: doc.feasible_calls,
          total_solve_ms: doc.compute_ms,
          min_check_ms: doc.min_check_ms,
          max_check_ms: doc.max_check_ms,
          avg_check_ms: doc.avg_check_ms,
          p95_check_ms: doc.p95_check_ms,
          solves_per_sec: doc.solves_per_sec,
          peak_mem_kb: doc.peak_mem_kb,
          trace: doc.trace || [],
        },
        linear_result: doc.linear_trace ? { trace: doc.linear_trace, feasible_calls: doc.linear_calls } : null,
      });
      setActiveTab('trace');
    } catch (err) {
      setAppError(`Could not load run ${runId}: ${err.message}`);
    }
  }

  function handleUseBatch(batchId) {
    setSelectedBatchId(batchId);
    setActiveTab('optimizer');
  }

  function handleChangeRange(newRange) {
    setRangeFilter(newRange);
    refreshRunsAndAnalytics(newRange);
  }

  const storageMode = health?.storage_mode || (health?.mongodb?.connected ? 'mongo' : 'memory');

  return (
    <div className="min-h-screen flex" style={{ background: 'var(--bg-app)', color: 'var(--text-primary)' }}>
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed((c) => !c)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeTab={activeTab}
          health={health}
          onRefreshHealth={refreshHealth}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          settings={settings}
          onUpdateSettings={setSettings}
        />

        <main className="flex-1 p-5 lg:p-6 overflow-y-auto">
          <div className="max-w-[1440px] mx-auto space-y-4">
            {appError && (
              <div className="p-3 rounded-xl text-xs bg-rose-500/12 border border-rose-500/30 text-rose-500 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> {appError}
                </span>
                <button onClick={() => setAppError('')} aria-label="Dismiss error" className="p-1 hover:bg-rose-500/15 rounded">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <TabErrorBoundary resetKey={activeTab}>
              <Suspense fallback={<TabLoader />}>
              {activeTab === 'optimizer' && (
                <OptimizerTab
                  batches={batches}
                  selectedBatchId={selectedBatchId}
                  onSelectBatch={setSelectedBatchId}
                  onRefreshBatches={refreshBatches}
                  onBackupCustomBatch={handleBackupCustomBatch}
                  lastResult={lastResult}
                  onOptimizeComplete={handleOptimizeComplete}
                  recentRuns={runs}
                  analytics={analytics}
                  storageMode={storageMode}
                  settings={settings}
                  onNavigate={setActiveTab}
                  onReplayRun={handleReplayRun}
                  darkMode={darkMode}
                />
              )}
              {activeTab === 'cargo' && (
                <CargoPlannerTab
                  lastResult={lastResult}
                  darkMode={darkMode}
                  onNavigate={setActiveTab}
                  onQuickLoadSample={handleQuickLoadSample}
                />
              )}
              {activeTab === 'trace' && (
                <AlgorithmTraceTab
                  lastResult={lastResult}
                  onNavigate={setActiveTab}
                  onQuickLoadSample={handleQuickLoadSample}
                />
              )}
              {activeTab === 'benchmarks' && <BenchmarksTab darkMode={darkMode} />}
              {activeTab === 'edges' && (
                <EdgeCaseLabTab
                  onLoadTrace={(payload) => {
                    setLastResult(payload);
                    setActiveTab('trace');
                  }}
                />
              )}
              {activeTab === 'datasets' && (
                <DatasetStudioTab
                  batches={batches}
                  storageMode={storageMode}
                  onRefreshBatches={refreshBatches}
                  onBackupCustomBatch={handleBackupCustomBatch}
                  onUseBatch={handleUseBatch}
                />
              )}
              {activeTab === 'compare' && (
                <RunComparisonTab
                  runs={runs}
                  batches={batches}
                  selectedBatchId={selectedBatchId}
                  onRefreshRuns={() => refreshRunsAndAnalytics(rangeFilter)}
                />
              )}
              {activeTab === 'history' && (
                <HistoryAnalyticsTab
                  runs={runs}
                  analytics={analytics}
                  storageMode={storageMode}
                  rangeFilter={rangeFilter}
                  onChangeRange={handleChangeRange}
                  onReplayRun={handleReplayRun}
                  onRefreshRuns={() => refreshRunsAndAnalytics(rangeFilter)}
                  darkMode={darkMode}
                />
              )}
              {activeTab === 'docs' && <DocsApiTab />}
              </Suspense>
            </TabErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}
