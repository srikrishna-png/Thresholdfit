import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CopyPlus,
  Database,
  Download,
  Eye,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, downloadTextFile, fmtNum } from '../api/client.js';

const SAMPLE_MANIFEST_CSV = `parcel_id,weight,zone,priority
PRC-00001,10,North,Standard
PRC-00002,20,East,Express
PRC-00003,30,South,Standard
PRC-00004,40,West,Same Day
PRC-00005,50,North,Standard
`;

export default function DatasetStudioTab({ batches, storageMode, onRefreshBatches, onBackupCustomBatch, onUseBatch }) {
  const [subTab, setSubTab] = useState('batches'); // 'batches' | 'generate' | 'upload'
  const [batchSearch, setBatchSearch] = useState('');
  const [previewBatch, setPreviewBatch] = useState(null);
  const [previewParcels, setPreviewParcels] = useState([]);
  const [anomalyReport, setAnomalyReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Inline Edit / Clone state
  const [editor, setEditor] = useState(null); // { mode: 'edit' | 'clone', batch_id, name, default_days, description, weightsText }

  const isMemoryStore = storageMode === 'memory';
  const filteredBatches = batchSearch.trim()
    ? batches.filter((b) => {
        const q = batchSearch.trim().toLowerCase();
        return (
          b.name?.toLowerCase().includes(q) ||
          b.batch_id?.toLowerCase().includes(q) ||
          b.source?.toLowerCase().includes(q) ||
          b.distribution?.toLowerCase().includes(q)
        );
      })
    : batches;

  // Generator state
  const [genName, setGenName] = useState('');
  const [genCount, setGenCount] = useState(200);
  const [genDist, setGenDist] = useState('uniform');
  const [genMinW, setGenMinW] = useState(5);
  const [genMaxW, setGenMaxW] = useState(50);
  const [genSort, setGenSort] = useState('unsorted');
  const [genTargetPct, setGenTargetPct] = useState(0.5);
  const [genRangeHi, setGenRangeHi] = useState(1_000_000);
  const [genDays, setGenDays] = useState(5);
  const [genSeed, setGenSeed] = useState(42);

  // Upload state
  const fileRef = useRef(null);
  const [upName, setUpName] = useState('');
  const [upDays, setUpDays] = useState(5);
  const [upAllowDups, setUpAllowDups] = useState(false);

  async function inspectBatch(batchId) {
    setErr('');
    try {
      const [detail, anom] = await Promise.all([
        api.getBatch(batchId, 0, 60),
        api.getBatchAnomalies(batchId),
      ]);
      setPreviewBatch(detail.batch);
      setPreviewParcels(detail.parcels || []);
      setAnomalyReport(anom.anomalies);
    } catch (e) {
      setErr(e.message);
    }
  }

  async function openEditor(batch, mode) {
    setErr('');
    setMsg('');
    if (batch.parcel_count > 500) {
      setErr('Inline Edit/Clone supports batches up to 500 parcels (download or regenerate larger ones).');
      return;
    }
    try {
      const detail = await api.getBatch(batch.batch_id, 0, 500);
      const ws = (detail.parcels || []).map((p) => p.weight).join(', ');
      setEditor({
        mode,
        batch_id: batch.batch_id,
        name: mode === 'clone' ? `${batch.name} (Copy)` : batch.name,
        default_days: batch.default_days || 3,
        description: batch.description || '',
        distribution: batch.distribution || 'manual',
        weightsText: ws,
      });
    } catch (e) {
      setErr(e.message);
    }
  }

  async function handleSaveEditor(e) {
    e.preventDefault();
    if (!editor) return;
    setErr('');
    setMsg('');
    const name = editor.name.trim();
    if (!name) {
      setErr('Batch name is required.');
      return;
    }
    const tokens = editor.weightsText.split(/[\s,]+/).filter(Boolean);
    if (!tokens.length) {
      setErr('Enter at least one parcel weight.');
      return;
    }
    const weights = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const n = Number(tokens[i]);
      if (!/^\d+$/.test(tokens[i]) || !Number.isSafeInteger(n)) {
        setErr(`Invalid weight "${tokens[i]}" at position ${i + 1}. Use non-negative integers.`);
        return;
      }
      weights.push(n);
    }
    const dNum = Math.max(1, Math.floor(Number(editor.default_days) || 1));
    setBusy(true);
    try {
      const payload = {
        name,
        weights,
        default_days: dNum,
        distribution: editor.distribution || 'manual',
        description: editor.description || '',
      };
      const r =
        editor.mode === 'edit'
          ? await api.updateBatch(editor.batch_id, payload)
          : await api.createBatch(payload);
      onBackupCustomBatch?.(payload);
      setMsg(
        editor.mode === 'edit'
          ? `Updated "${r.batch.name}" (v${r.batch.version}).`
          : `Cloned into "${r.batch.name}" (${fmtNum(r.batch.parcel_count)} parcels).`,
      );
      setAnomalyReport(r.anomalies);
      setEditor(null);
      await onRefreshBatches();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(batchId) {
    setErr('');
    setBusy(true);
    try {
      await api.deleteBatch(batchId);
      if (previewBatch?.batch_id === batchId) {
        setPreviewBatch(null);
        setPreviewParcels([]);
        setAnomalyReport(null);
      }
      setMsg(`Deleted batch ${batchId}.`);
      await onRefreshBatches();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSeedDemo(include50k = false) {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const r = await api.seedBatches(include50k ? { include_50k_pct: 0.5 } : {});
      setMsg(
        include50k
          ? `Seeded demo batches + 50k benchmark batch (${r.benchmark_50k?.created ? 'created' : 'already existed'}).`
          : `Seed complete: ${r.created_batches?.length || 0} created, ${r.skipped_batches?.length || 0} skipped.`,
      );
      await onRefreshBatches();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerate(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const r = await api.generateBatch({
        name: genName.trim() || null,
        count: Number(genCount),
        distribution: genDist,
        min_w: Number(genMinW),
        max_w: Number(genMaxW),
        sorted_mode: genSort,
        target_pct: Number(genTargetPct),
        range_hi: Number(genRangeHi),
        default_days: Number(genDays),
        seed: Number(genSeed),
        save: true,
      });
      setMsg(
        `Saved "${r.batch.name}" (${fmtNum(r.batch.parcel_count)} parcels)` +
          (r.target_info ? ` · verified x* = ${fmtNum(r.target_info.actual_x)} (${(r.target_info.actual_pct * 100).toFixed(2)}%)` : ''),
      );
      setPreviewBatch(r.batch);
      setPreviewParcels(r.preview || []);
      setAnomalyReport(r.anomalies);
      await onRefreshBatches();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(e) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setErr('Choose a .csv or .json file first.');
      return;
    }
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (upName.trim()) fd.append('name', upName.trim());
      fd.append('default_days', String(upDays));
      fd.append('allow_anomalies', String(upAllowDups));
      const r = await api.uploadBatch(fd);
      setMsg(`Uploaded "${r.batch.name}" (${fmtNum(r.batch.parcel_count)} parcels).`);
      setPreviewBatch(r.batch);
      setPreviewParcels(r.preview || []);
      setAnomalyReport(r.anomalies);
      if (fileRef.current) fileRef.current.value = '';
      await onRefreshBatches();
    } catch (e2) {
      setErr(e2.message);
      if (e2.payload?.anomalies) setAnomalyReport(e2.payload.anomalies);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Sub-navigation + Seed buttons */}
      <div className="tf-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-xl p-1 tf-subtle gap-1 text-xs">
          {[
            ['batches', `Saved Batches (${batches.length})`],
            ['generate', 'Dataset Generator'],
            ['upload', 'CSV / JSON Upload'],
          ].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 rounded-lg font-medium transition ${
                subTab === id ? 'bg-indigo-600 text-white shadow' : ''
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => handleSeedDemo(false)} disabled={busy} className="tf-btn-ghost text-xs flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5" /> Seed Demo Batches
          </button>
          <button onClick={() => handleSeedDemo(true)} disabled={busy} className="tf-btn-ghost text-xs flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5" /> Seed 50k (Local)
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl text-xs bg-emerald-500/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl text-xs bg-rose-500/12 border border-rose-500/30 text-rose-500 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {err}
        </div>
      )}

      {/* Saved Batches Table */}
      {subTab === 'batches' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="text"
                value={batchSearch}
                onChange={(e) => setBatchSearch(e.target.value)}
                placeholder="Search batches…"
                className="tf-input pl-8 py-1.5 text-xs w-64"
              />
            </div>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Showing {filteredBatches.length} of {batches.length} batch(es)
            </span>
          </div>

          {editor && (
            <form onSubmit={handleSaveEditor} className="tf-card p-4 space-y-3 border border-indigo-500/40">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  {editor.mode === 'edit' ? <Pencil className="w-3.5 h-3.5 text-indigo-500" /> : <CopyPlus className="w-3.5 h-3.5 text-cyan-500" />}
                  {editor.mode === 'edit' ? `Edit Batch (${editor.batch_id})` : 'Clone Batch as New Preset'}
                </h3>
                <button type="button" onClick={() => setEditor(null)} aria-label="Close editor" className="tf-btn-ghost p-1">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1 sm:col-span-2">
                  <span>Name</span>
                  <input
                    value={editor.name}
                    onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                    className="tf-input w-full text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span>Default Days (D)</span>
                  <input
                    type="number"
                    min={1}
                    value={editor.default_days}
                    onChange={(e) => setEditor({ ...editor, default_days: e.target.value })}
                    className="tf-input w-full text-xs font-mono-code"
                  />
                </label>
                <label className="space-y-1">
                  <span>Description</span>
                  <input
                    value={editor.description}
                    onChange={(e) => setEditor({ ...editor, description: e.target.value })}
                    className="tf-input w-full text-xs"
                  />
                </label>
              </div>
              <label className="block space-y-1 text-xs">
                <span>Ordered Parcel Weights</span>
                <textarea
                  rows={2}
                  value={editor.weightsText}
                  onChange={(e) => setEditor({ ...editor, weightsText: e.target.value })}
                  className="tf-input w-full font-mono-code text-xs"
                />
              </label>
              <div className="flex items-center gap-2">
                <button type="submit" disabled={busy} className="tf-btn-primary text-xs py-1.5 px-3">
                  {busy ? 'Saving…' : editor.mode === 'edit' ? 'Save Changes' : 'Create Clone'}
                </button>
                <button type="button" onClick={() => setEditor(null)} className="tf-btn-ghost text-xs py-1.5 px-3">
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="tf-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="tf-subtle">
                  <tr className="text-left whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-2.5">Source / Dist</th>
                    <th className="py-3 px-2.5">Parcels</th>
                    <th className="py-3 px-2.5">Min / Max</th>
                    <th className="py-3 px-2.5">Total Sum</th>
                    <th className="py-3 px-2.5">D</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBatches.map((b) => (
                    <tr key={b.batch_id} className="border-t" style={{ borderColor: 'var(--border)' }}>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold">{b.name}</div>
                        <div className="text-[10.5px] font-mono-code" style={{ color: 'var(--text-muted)' }}>
                          {b.batch_id}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-full tf-subtle text-[10.5px] whitespace-nowrap">
                          {b.source} · {b.distribution}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 font-mono-code font-bold">{fmtNum(b.parcel_count)}</td>
                      <td className="py-2.5 px-2.5 font-mono-code whitespace-nowrap">
                        {fmtNum(b.min_weight)} / {fmtNum(b.max_weight)}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono-code">{fmtNum(b.total_weight)}</td>
                      <td className="py-2.5 px-2.5 font-mono-code">{b.default_days}</td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                        <button onClick={() => onUseBatch(b.batch_id)} className="tf-btn-primary text-[11px] py-1 px-2">
                          Optimize
                        </button>
                        <button
                          onClick={() => inspectBatch(b.batch_id)}
                          className="tf-btn-ghost text-[11px] py-1 px-2"
                          title="Preview & Anomaly Scan"
                          aria-label={`Preview ${b.name}`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openEditor(b, 'edit')}
                          className="tf-btn-ghost text-[11px] py-1 px-2"
                          title="Edit Batch"
                          aria-label={`Edit ${b.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openEditor(b, 'clone')}
                          className="tf-btn-ghost text-[11px] py-1 px-2"
                          title="Clone Batch"
                          aria-label={`Clone ${b.name}`}
                        >
                          <CopyPlus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(b.batch_id)}
                          className="tf-btn-ghost text-[11px] py-1 px-2 text-rose-500"
                          title="Delete"
                          aria-label={`Delete ${b.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredBatches.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                        {batches.length === 0
                          ? `No batches in ${isMemoryStore ? 'built-in store' : 'MongoDB'} yet. Click Seed Demo Batches above!`
                          : 'No batches match your search.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Generator */}
      {subTab === 'generate' && (
        <form onSubmit={handleGenerate} className="tf-card p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-500" />
              Synthetic Parcel Dataset Generator
            </h3>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Generate reproducible datasets straight into MongoDB — including exact 1% / 50% / 99% target x* manifests.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span>Batch Name (optional)</span>
              <input value={genName} onChange={(e) => setGenName(e.target.value)} className="tf-input w-full" placeholder="Auto-named" />
            </label>
            <label className="space-y-1">
              <span>Parcel Count (max 50,000)</span>
              <input type="number" min={1} max={50000} value={genCount} onChange={(e) => setGenCount(e.target.value)} className="tf-input w-full font-mono-code" />
            </label>
            <label className="space-y-1">
              <span>Distribution</span>
              <select value={genDist} onChange={(e) => setGenDist(e.target.value)} className="tf-input w-full">
                <option value="uniform">Uniform Random</option>
                <option value="skewed_outliers">Skewed + Heavy Outliers</option>
                <option value="bimodal">Bimodal Surge</option>
                <option value="normal_like">Normal-like</option>
                <option value="duplicates">Heavy Duplicates</option>
                <option value="identical">All Identical</option>
                <option value="target_percentile">Target x* Percentile (1%/50%/99%)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span>RNG Seed</span>
              <input type="number" value={genSeed} onChange={(e) => setGenSeed(e.target.value)} className="tf-input w-full font-mono-code" />
            </label>

            {genDist === 'target_percentile' ? (
              <>
                <label className="space-y-1">
                  <span>Target Answer Position</span>
                  <select value={genTargetPct} onChange={(e) => setGenTargetPct(Number(e.target.value))} className="tf-input w-full font-mono-code">
                    <option value={0.01}>1% of range</option>
                    <option value={0.5}>50% of range</option>
                    <option value={0.99}>99% of range</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span>Search Range HI</span>
                  <input type="number" min={100} max={10000000} value={genRangeHi} onChange={(e) => setGenRangeHi(e.target.value)} className="tf-input w-full font-mono-code" />
                </label>
              </>
            ) : (
              <>
                <label className="space-y-1">
                  <span>Min Weight</span>
                  <input type="number" min={1} value={genMinW} onChange={(e) => setGenMinW(e.target.value)} className="tf-input w-full font-mono-code" />
                </label>
                <label className="space-y-1">
                  <span>Max Weight</span>
                  <input type="number" min={1} value={genMaxW} onChange={(e) => setGenMaxW(e.target.value)} className="tf-input w-full font-mono-code" />
                </label>
                <label className="space-y-1">
                  <span>Order Mode</span>
                  <select value={genSort} onChange={(e) => setGenSort(e.target.value)} className="tf-input w-full">
                    <option value="unsorted">Unsorted (random)</option>
                    <option value="asc">Sorted Ascending</option>
                    <option value="desc">Sorted Descending</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span>Default Days (D)</span>
                  <input type="number" min={1} value={genDays} onChange={(e) => setGenDays(e.target.value)} className="tf-input w-full font-mono-code" />
                </label>
              </>
            )}
          </div>
          <button type="submit" disabled={busy} className="tf-btn-primary">
            {busy ? 'Generating & Saving…' : isMemoryStore ? 'Generate & Save (Built-in Store)' : 'Generate & Save to MongoDB'}
          </button>
        </form>
      )}

      {/* Upload */}
      {subTab === 'upload' && (
        <form onSubmit={handleUpload} className="tf-card p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Upload className="w-4 h-4 text-cyan-500" />
                Upload CSV or JSON Manifest
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                CSV accepts <span className="font-mono-code">weight</span> or <span className="font-mono-code">weight_kg</span> (optional <span className="font-mono-code">parcel_id, zone, priority</span>). Automatically validated via IQR/MAD Anomaly Detector. Deployed Vercel serverless uploads cap at <strong>4.5 MB</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadTextFile('sample_manifest.csv', SAMPLE_MANIFEST_CSV, 'text/csv')}
              className="tf-btn-ghost text-xs flex items-center gap-1.5 shrink-0"
            >
              <Download className="w-3.5 h-3.5" /> Sample CSV Template
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1 sm:col-span-2">
              <span>File (.csv or .json)</span>
              <input ref={fileRef} type="file" accept=".csv,.json" className="tf-input w-full" />
            </label>
            <label className="space-y-1">
              <span>Default Days (D)</span>
              <input type="number" min={1} value={upDays} onChange={(e) => setUpDays(e.target.value)} className="tf-input w-full font-mono-code" />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span>Custom Batch Name (optional)</span>
              <input value={upName} onChange={(e) => setUpName(e.target.value)} className="tf-input w-full" placeholder="Uses filename if blank" />
            </label>
            <label className="flex items-center gap-2 pt-4 cursor-pointer">
              <input type="checkbox" checked={upAllowDups} onChange={(e) => setUpAllowDups(e.target.checked)} className="accent-indigo-600" />
              <span>Allow duplicate parcel_ids</span>
            </label>
          </div>
          <button type="submit" disabled={busy} className="tf-btn-primary">
            {busy ? 'Validating & Uploading…' : isMemoryStore ? 'Validate & Save (Built-in Store)' : 'Validate & Save to MongoDB'}
          </button>
        </form>
      )}

      {/* Anomaly Report + Parcel Preview */}
      {(anomalyReport || previewParcels.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {anomalyReport && (
            <div className="tf-card p-5 lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">Dataset Anomaly Detector (IQR / MAD)</h3>
                <span
                  className="text-[11px] font-bold px-2 py-0.5 rounded-full"
                  style={{
                    background: anomalyReport.healthy && anomalyReport.outlier_count === 0 ? 'var(--ok-soft)' : 'var(--warn-soft)',
                    color: anomalyReport.healthy && anomalyReport.outlier_count === 0 ? 'var(--ok)' : 'var(--warn)',
                  }}
                >
                  {anomalyReport.healthy && anomalyReport.outlier_count === 0 ? 'CLEAN' : `${anomalyReport.anomaly_count} FLAG(S)`}
                </span>
              </div>
              {anomalyReport.stats && (
                <div className="grid grid-cols-3 gap-2 text-xs font-mono-code">
                  {Object.entries(anomalyReport.stats).slice(0, 6).map(([k, v]) => (
                    <div key={k} className="tf-subtle rounded-lg p-2">
                      <div className="text-[10px] font-sans uppercase" style={{ color: 'var(--text-muted)' }}>{k}</div>
                      <div className="font-bold">{fmtNum(v, typeof v === 'number' && !Number.isInteger(v) ? 1 : 0)}</div>
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-2 text-xs">
                {anomalyReport.flags?.length ? (
                  anomalyReport.flags.map((f, idx) => (
                    <div key={idx} className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25">
                      <div className="font-bold text-amber-600 dark:text-amber-400">{f.type}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{f.message}</div>
                    </div>
                  ))
                ) : (
                  <div className="text-emerald-500 font-medium flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> Zero anomalies, invalid values, or extreme outliers detected.
                  </div>
                )}
              </div>
            </div>
          )}

          {previewParcels.length > 0 && (
            <div className="tf-card overflow-hidden lg:col-span-7">
              <div className="px-4 py-3 border-b text-sm font-bold flex justify-between" style={{ borderColor: 'var(--border)' }}>
                <span>Preview: {previewBatch?.name || 'Dataset'}</span>
                <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                  First {previewParcels.length} rows
                </span>
              </div>
              <div className="overflow-auto max-h-72">
                <table className="w-full text-xs font-mono-code">
                  <thead className="tf-subtle sticky top-0">
                    <tr className="text-left font-sans" style={{ color: 'var(--text-muted)' }}>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">parcel_id</th>
                      <th className="py-2 px-3">weight</th>
                      <th className="py-2 px-3">zone</th>
                      <th className="py-2 px-3">priority</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewParcels.map((p, i) => (
                      <tr key={`${p.parcel_id}-${i}`} className="border-t" style={{ borderColor: 'var(--border)' }}>
                        <td className="py-1.5 px-3">{p.seq ?? i}</td>
                        <td className="py-1.5 px-3">{p.parcel_id}</td>
                        <td className="py-1.5 px-3 font-bold">{String(p.weight)}</td>
                        <td className="py-1.5 px-3 font-sans">{p.zone}</td>
                        <td className="py-1.5 px-3 font-sans">{p.priority}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
