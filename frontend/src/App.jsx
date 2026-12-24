import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api/client.js';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import OptimizerTab from './tabs/OptimizerTab.jsx';
import CargoPlannerTab from './tabs/CargoPlannerTab.jsx';
import AlgorithmTraceTab from './tabs/AlgorithmTraceTab.jsx';
import BenchmarksTab from './tabs/BenchmarksTab.jsx';
import EdgeCaseLabTab from './tabs/EdgeCaseLabTab.jsx';
import DatasetStudioTab from './tabs/DatasetStudioTab.jsx';
import RunComparisonTab from './tabs/RunComparisonTab.jsx';
import HistoryAnalyticsTab from './tabs/HistoryAnalyticsTab.jsx';
import DocsApiTab from './tabs/DocsApiTab.jsx';

export default function App() {
  const [activeTab, setActiveTab] = useState('optimizer');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('tf-theme') === 'dark');
  const [settings, setSettings] = useState({
    maxLinearProbes: 10000,
    persistRuns: true,
    compareLinearDefault: true,
  });

  const [health, setHealth] = useState(null);
  const [batches, setBatches] = useState([]);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [runs, setRuns] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [rangeFilter, setRangeFilter] = useState('all');
  const [lastResult, setLastResult] = useState(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('tf-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setHealth(h);
    } catch {
      setHealth({ api: 'offline', mongodb: { connected: false, error: 'Cannot reach FastAPI backend.' } });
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
    } catch {
      /* ignore if DB offline */
    }
  }, []);

  const refreshRunsAndAnalytics = useCallback(
    async (rng = rangeFilter) => {
      try {
        const [rr, ar] = await Promise.all([api.listRuns({ limit: 100 }), api.analytics(rng)]);
        setRuns(rr.runs || []);
        setAnalytics(ar);
      } catch {
        /* ignore if DB offline */
      }
    },
    [rangeFilter],
  );

  useEffect(() => {
    refreshHealth();
    refreshBatches();
    refreshRunsAndAnalytics('all');
  }, [refreshHealth, refreshBatches, refreshRunsAndAnalytics]);

  async function handleOptimizeComplete(result) {
    setLastResult(result);
    await Promise.all([refreshRunsAndAnalytics(rangeFilter), refreshHealth()]);
  }

  async function handleReplayRun(runId) {
    try {
      const doc = await api.getRun(runId);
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
          strategy: doc.algorithm === 'linear_scan' ? 'min_feasible_linear_up' : 'min_feasible_floor_mid',
          feasible_calls: doc.feasible_calls,
          total_solve_ms: doc.compute_ms,
          p95_check_ms: doc.p95_check_ms,
          solves_per_sec: doc.solves_per_sec,
          peak_mem_kb: doc.peak_mem_kb,
          trace: doc.trace || [],
        },
        linear_result: doc.linear_trace ? { trace: doc.linear_trace, feasible_calls: doc.linear_calls } : null,
      });
      setActiveTab('trace');
    } catch {
      /* ignore */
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
          <div className="max-w-[1440px] mx-auto">
            {activeTab === 'optimizer' && (
              <OptimizerTab
                batches={batches}
                selectedBatchId={selectedBatchId}
                onSelectBatch={setSelectedBatchId}
                lastResult={lastResult}
                onOptimizeComplete={handleOptimizeComplete}
                recentRuns={runs}
                analytics={analytics}
                settings={settings}
                onNavigate={setActiveTab}
                onReplayRun={handleReplayRun}
                darkMode={darkMode}
              />
            )}
            {activeTab === 'cargo' && (
              <CargoPlannerTab lastResult={lastResult} darkMode={darkMode} onNavigate={setActiveTab} />
            )}
            {activeTab === 'trace' && (
              <AlgorithmTraceTab lastResult={lastResult} onNavigate={setActiveTab} />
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
                onRefreshBatches={refreshBatches}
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
                rangeFilter={rangeFilter}
                onChangeRange={handleChangeRange}
                onReplayRun={handleReplayRun}
                onRefreshRuns={() => refreshRunsAndAnalytics(rangeFilter)}
                darkMode={darkMode}
              />
            )}
            {activeTab === 'docs' && <DocsApiTab />}
          </div>
        </main>
      </div>
    </div>
  );
}
