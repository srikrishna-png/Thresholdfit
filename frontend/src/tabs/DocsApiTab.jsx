import React, { useState } from 'react';
import { BookOpen, Code2, Copy, ExternalLink, HelpCircle, Layers, Zap } from 'lucide-react';

const PAYLOAD_SAMPLES = [
  {
    title: 'POST /api/optimize (Spec Sample 1)',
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
    title: 'POST /api/batches/generate (50% Target)',
    body: `{
  "count": 5000,
  "distribution": "target_percentile",
  "target_pct": 0.5,
  "range_hi": 1000000,
  "save": true
}`,
  },
  {
    title: 'POST /api/scenarios/batch',
    body: `{
  "batch_id": "batch-morning-express",
  "days_list": [2, 3, 5, 7, 10],
  "persist": true
}`,
  },
];

export default function DocsApiTab() {
  const [copiedIdx, setCopiedIdx] = useState(null);

  function copyText(text, idx) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  }

  return (
    <div className="space-y-6">
      {/* Hero Banner (DSA Visualizer aesthetic) */}
      <div className="tf-card p-6 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-indigo-600/12 via-cyan-500/8 to-transparent">
        <div className="space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-indigo-500">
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
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-500 flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-mono-code px-2 py-0.5 rounded-full tf-subtle">F* T*</span>
          </div>
          <div className="font-bold text-sm">Minimum Feasible Loop (App #1 &amp; #2)</div>
          <pre className="tf-subtle rounded-xl p-3 text-[11px] font-mono-code overflow-x-auto leading-relaxed">
{`while lo < hi:
    mid = lo + (hi - lo) // 2   # floor
    if feasible(mid):
        hi = mid       # keep candidate
    else:
        lo = mid + 1   # discard`}
          </pre>
          <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            Pre-checking <span className="font-mono-code">feasible(hi)</span> guarantees the invariant and fast-fails INFEASIBLE cases in 1 call.
          </p>
        </div>

        <div className="tf-card p-5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-mono-code px-2 py-0.5 rounded-full tf-subtle">T* F*</span>
          </div>
          <div className="font-bold text-sm">Maximum Feasible Loop (App #3 Ready)</div>
          <pre className="tf-subtle rounded-xl p-3 text-[11px] font-mono-code overflow-x-auto leading-relaxed">
{`while lo < hi:
    mid = lo + (hi - lo + 1) // 2 # ceil!
    if feasible(mid):
        lo = mid       # keep candidate
    else:
        hi = mid - 1   # discard`}
          </pre>
          <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            <strong>Upper-mid</strong> prevents infinite loops when <span className="font-mono-code">hi == lo + 1</span> and <span className="font-mono-code">lo = mid</span>.
          </p>
        </div>

        <div className="tf-card p-5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <span className="text-[10.5px] font-mono-code px-2 py-0.5 rounded-full tf-subtle">Big-O</span>
          </div>
          <div className="font-bold text-sm">Complexity Comparison</div>
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between tf-subtle rounded-lg px-2.5 py-1.5">
              <span>Linear Scan</span>
              <span className="font-mono-code text-rose-500">O((x* - LO) × M)</span>
            </div>
            <div className="flex justify-between tf-subtle rounded-lg px-2.5 py-1.5">
              <span>Binary Search (#1)</span>
              <span className="font-mono-code text-indigo-500">O(M log(HI - LO))</span>
            </div>
            <div className="flex justify-between tf-subtle rounded-lg px-2.5 py-1.5">
              <span>Worker Pool (#2 later)</span>
              <span className="font-mono-code text-cyan-500">O(M log K log R)</span>
            </div>
            <div className="flex justify-between tf-subtle rounded-lg px-2.5 py-1.5">
              <span>Auxiliary Space</span>
              <span className="font-mono-code text-emerald-500">O(1)</span>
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

      {/* Copy-paste API Payloads */}
      <div className="tf-card p-5 space-y-3">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <Code2 className="w-4 h-4 text-indigo-500" />
          Sample REST API Payloads (Use inside Swagger /docs)
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {PAYLOAD_SAMPLES.map((s, idx) => (
            <div key={s.title} className="tf-subtle rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="truncate">{s.title}</span>
                <button
                  onClick={() => copyText(s.body, idx)}
                  className="text-indigo-500 hover:underline flex items-center gap-1 shrink-0"
                >
                  <Copy className="w-3 h-3" /> {copiedIdx === idx ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <pre className="text-[10.5px] font-mono-code overflow-x-auto">{s.body}</pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
