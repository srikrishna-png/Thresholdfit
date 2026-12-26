import React, { useState } from 'react';
import { BookOpen, Code2, Copy, ExternalLink, HelpCircle, Layers, Send, Zap } from 'lucide-react';
import { fmtMs } from '../api/client.js';

const ENDPOINTS = [
  {
    id: 'optimize',
    label: 'POST /api/optimize (Spec Sample 1)',
    method: 'POST',
    path: '/api/optimize',
    body: `{
  "batch_id": "batch-spec-sample-1",
  "days": 3,
  "lo": 50,
  "hi": 150,
  "compare_linear": true,
  "persist": true
}`,
  },
  {
    id: 'health',
    label: 'GET /api/health',
    method: 'GET',
    path: '/api/health',
    body: '',
  },
  {
    id: 'batches',
    label: 'GET /api/batches',
    method: 'GET',
    path: '/api/batches',
    body: '',
  },
  {
    id: 'generate',
    label: 'POST /api/batches/generate (50% Target)',
    method: 'POST',
    path: '/api/batches/generate',
    body: `{
  "count": 500,
  "distribution": "target_percentile",
  "target_pct": 0.5,
  "range_hi": 100000,
  "save": false
}`,
  },
  {
    id: 'scenarios',
    label: 'POST /api/scenarios/batch',
    method: 'POST',
    path: '/api/scenarios/batch',
    body: `{
  "batch_id": "batch-morning-express",
  "days_list": [2, 3, 5, 7, 10],
  "persist": false
}`,
  },
  {
    id: 'analytics',
    label: 'GET /api/analytics?range=all',
    method: 'GET',
    path: '/api/analytics?range=all',
    body: '',
  },
];

export default function DocsApiTab() {
  const [selectedEp, setSelectedEp] = useState(ENDPOINTS[0].id);
  const [bodyText, setBodyText] = useState(ENDPOINTS[0].body);
  const [sending, setSending] = useState(false);
  const [pgResult, setPgResult] = useState(null);
  const [copied, setCopied] = useState(false);

  const ep = ENDPOINTS.find((x) => x.id === selectedEp) || ENDPOINTS[0];

  function selectEndpoint(id) {
    const next = ENDPOINTS.find((x) => x.id === id) || ENDPOINTS[0];
    setSelectedEp(next.id);
    setBodyText(next.body);
    setPgResult(null);
  }

  async function sendRequest() {
    setSending(true);
    const t0 = performance.now();
    try {
      const opts = { method: ep.method, headers: {} };
      if (ep.method !== 'GET') {
        try {
          JSON.parse(bodyText || '{}');
        } catch (err) {
          setPgResult({
            status: 'JSON Error',
            ok: false,
            elapsedMs: 0,
            serverTiming: '',
            text: `Invalid JSON body: ${err.message}`,
          });
          return;
        }
        opts.headers['Content-Type'] = 'application/json';
        opts.body = bodyText || '{}';
      }
      const res = await fetch(ep.path, opts);
      const elapsedMs = performance.now() - t0;
      const serverTiming = res.headers.get('server-timing') || '';
      const raw = await res.text();
      let formatted = raw;
      try {
        formatted = JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        /* non-JSON body */
      }
      setPgResult({
        status: `${res.status} ${res.statusText || ''}`.trim(),
        ok: res.ok,
        elapsedMs,
        serverTiming,
        text: formatted,
      });
    } catch (err) {
      setPgResult({
        status: 'Network Error',
        ok: false,
        elapsedMs: performance.now() - t0,
        serverTiming: '',
        text: err.message,
      });
    } finally {
      setSending(false);
    }
  }

  function copyResponse() {
    if (!pgResult?.text) return;
    navigator.clipboard?.writeText(pgResult.text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="space-y-6">
      {/* Hero Banner (DSA Visualizer aesthetic) */}
      <div className="tf-card p-6 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-indigo-600/12 via-cyan-500/8 to-transparent">
        <div className="space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Learning Center &amp; API Reference
          </div>
          <h2 className="text-xl font-extrabold tracking-tight">Binary Search on Answer — Complete Guide</h2>
          <p className="text-xs max-w-2xl" style={{ color: 'var(--text-secondary)' }}>
            Exact boundary optimization over a monotonic feasibility predicate <span className="font-mono-code">feasible(x)</span>. Zero approximation, <span className="font-mono-code">O(log(HI - LO) × check)</span> time, <span className="font-mono-code">O(1)</span> auxiliary space.
          </p>
        </div>
        <a
          href="/docs"
          target="_blank"
          rel="noreferrer"
          className="tf-btn-primary flex items-center gap-2 text-xs shrink-0"
        >
          <ExternalLink className="w-4 h-4" /> Open Live Swagger UI (/docs)
        </a>
      </div>

      {/* Concept Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <div className="tf-card p-5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-mono-code px-2 py-0.5 rounded-full tf-subtle">F* T*</span>
          </div>
          <div className="font-bold text-sm">Minimum Feasible Loop (App #1 &amp; #2)</div>
          <pre className="tf-subtle rounded-xl p-3 text-[11px] font-mono-code overflow-x-auto leading-relaxed">
{`while lo < hi:
    # floor midpoint
    mid = lo + (hi - lo) // 2
    if feasible(mid):
        # keep feasible candidate
        hi = mid
    else:
        # discard infeasible half
        lo = mid + 1`}
          </pre>
          <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            Pre-checking <span className="font-mono-code">feasible(hi)</span> guarantees the invariant and fast-fails INFEASIBLE cases in 1 call.
          </p>
        </div>

        <div className="tf-card p-5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-mono-code px-2 py-0.5 rounded-full tf-subtle">T* F*</span>
          </div>
          <div className="font-bold text-sm">Maximum Feasible Loop (CorridorFit)</div>
          <pre className="tf-subtle rounded-xl p-3 text-[11px] font-mono-code overflow-x-auto leading-relaxed">
{`while lo < hi:
    # ceil midpoint prevents hang!
    mid = lo + (hi - lo + 1) // 2
    if feasible(mid):
        # keep feasible candidate
        lo = mid
    else:
        # discard infeasible half
        hi = mid - 1`}
          </pre>
          <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            <strong>Upper-mid</strong> prevents infinite loops when <span className="font-mono-code">hi == lo + 1</span> and <span className="font-mono-code">lo = mid</span>.
          </p>
        </div>

        <div className="tf-card p-5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-mono-code px-2 py-0.5 rounded-full tf-subtle">Big-O</span>
          </div>
          <div className="font-bold text-sm">Complexity Comparison</div>
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between tf-subtle rounded-lg px-2.5 py-1.5">
              <span>Linear Scan</span>
              <span className="font-mono-code text-rose-600 dark:text-rose-400">O((x* - LO) × M)</span>
            </div>
            <div className="flex justify-between tf-subtle rounded-lg px-2.5 py-1.5">
              <span>Binary Search (#1)</span>
              <span className="font-mono-code text-indigo-600 dark:text-indigo-400">O(M log(HI - LO))</span>
            </div>
            <a
              href="https://queuefit-seven.vercel.app"
              target="_blank"
              rel="noreferrer"
              className="flex justify-between items-center tf-subtle rounded-lg px-2.5 py-1.5 hover:border-cyan-500/60 transition"
            >
              <span className="inline-flex items-center gap-1 underline decoration-dotted">
                QueueFit (Live #2) <ExternalLink className="w-3 h-3" />
              </span>
              <span className="font-mono-code text-cyan-700 dark:text-cyan-400">O(M log K log R)</span>
            </a>
            <div className="flex justify-between tf-subtle rounded-lg px-2.5 py-1.5">
              <span>Auxiliary Space (#1)</span>
              <span className="font-mono-code text-emerald-700 dark:text-emerald-400">O(1)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Interview Q&A + Spec Notes */}
      <div className="tf-card p-5 space-y-3">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-amber-500" />
          Interview Questions &amp; Spec Verification Notes
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="tf-subtle rounded-xl p-3.5 space-y-1">
            <div className="font-bold">Q1: How do you prove monotonicity?</div>
            <p style={{ color: 'var(--text-secondary)' }}>
              Prove mathematically (larger capacity can never increase required days) and verify empirically with <span className="font-mono-code">verify_monotonicity()</span> plus 1,000-case fuzz tests in Edge Case Lab.
            </p>
          </div>
          <div className="tf-subtle rounded-xl p-3.5 space-y-1">
            <div className="font-bold">Q2: Why do loop updates differ for min vs max?</div>
            <p style={{ color: 'var(--text-secondary)' }}>
              Floor-mid rounds down, matching <span className="font-mono-code">hi = mid / lo = mid + 1</span>. Ceil-mid rounds up, matching <span className="font-mono-code">lo = mid / hi = mid - 1</span>. Mixing them causes infinite loops on 2-element ranges.
            </p>
          </div>
          <div className="tf-subtle rounded-xl p-3.5 space-y-1">
            <div className="font-bold">Q3: INFEASIBLE &amp; zero-demand traps?</div>
            <p style={{ color: 'var(--text-secondary)' }}>
              Reject <span className="font-mono-code">w &gt; capacity</span> immediately (a single 90-min job breaks a 60-min SLA regardless of workers!), handle empty/all-zero manifests explicitly as <span className="font-mono-code">EMPTY_DEMAND</span>, and fast-fail when <span className="font-mono-code">feasible(HI) == False</span>.
            </p>
          </div>
          <div className="tf-subtle rounded-xl p-3.5 space-y-1">
            <div className="font-bold">Spec Sample 1 &amp; Corridor Exercise Verified</div>
            <p style={{ color: 'var(--text-secondary)' }}>
              <strong>Sample 1:</strong> upward linear scan from 50 to 60 takes <strong>11 checks</strong> (not 101, which is the full span 150−50+1).<br />
              <strong>Corridor Exercise:</strong> <span className="font-mono-code">[0,2,5,9,14,20], K=3 → x* = 9</span> (chargers at 0, 9, 20).
            </p>
          </div>
        </div>
      </div>

      {/* Live Interactive API Playground */}
      <div className="tf-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Code2 className="w-4 h-4 text-indigo-500" />
              Live Interactive API Playground
            </h3>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Hit the live FastAPI endpoints directly from this tab and inspect HTTP status, <span className="font-mono-code">Server-Timing</span>, and JSON responses.
            </p>
          </div>
          <button onClick={sendRequest} disabled={sending} className="tf-btn-primary text-xs flex items-center gap-1.5">
            <Send className="w-3.5 h-3.5" /> {sending ? 'Sending…' : 'Send Request'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="font-semibold">Endpoint</span>
              <select
                value={selectedEp}
                onChange={(e) => selectEndpoint(e.target.value)}
                className="tf-input w-full font-mono-code text-xs"
              >
                {ENDPOINTS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="tf-subtle rounded-xl px-3 py-2 flex items-center gap-2 font-mono-code text-[11px]">
              <span
                className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                  ep.method === 'GET' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-400'
                }`}
              >
                {ep.method}
              </span>
              <span className="truncate">{ep.path}</span>
            </div>
            {ep.method !== 'GET' ? (
              <label className="block space-y-1">
                <span className="font-semibold">Request JSON Body</span>
                <textarea
                  rows={8}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  className="tf-input w-full font-mono-code text-[11px]"
                />
              </label>
            ) : (
              <div className="tf-subtle rounded-xl p-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                No request body needed for <span className="font-mono-code">GET</span>. Click <strong>Send Request</strong> to execute.
              </div>
            )}
          </div>

          <div className="lg:col-span-7 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold">Response</span>
                {pgResult && (
                  <>
                    <span
                      className="px-2 py-0.5 rounded-full font-mono-code font-bold text-[10.5px]"
                      style={{
                        background: pgResult.ok ? 'var(--ok-soft)' : 'var(--bad-soft)',
                        color: pgResult.ok ? 'var(--ok)' : 'var(--bad)',
                      }}
                    >
                      {pgResult.status}
                    </span>
                    <span className="font-mono-code text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      {fmtMs(pgResult.elapsedMs)}
                    </span>
                    {pgResult.serverTiming && (
                      <span className="font-mono-code text-[10.5px] text-cyan-700 dark:text-cyan-400">
                        Server-Timing: {pgResult.serverTiming}
                      </span>
                    )}
                  </>
                )}
              </div>
              {pgResult?.text && (
                <button
                  type="button"
                  onClick={copyResponse}
                  className="tf-btn-ghost py-1 px-2 text-[11px] flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" /> {copied ? 'Copied!' : 'Copy'}
                </button>
              )}
            </div>
            <pre className="tf-subtle rounded-xl p-3 text-[11px] font-mono-code overflow-auto max-h-72 min-h-[180px] leading-relaxed">
              {pgResult ? pgResult.text : '// Click "Send Request" to inspect the live response JSON here.'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
