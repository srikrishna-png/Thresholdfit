const BASE = '';

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: options.body instanceof FormData ? undefined : { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const detail = typeof data === 'object' && data !== null ? data.detail : data;
    const msg =
      typeof detail === 'string'
        ? detail
        : detail?.message || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.payload = detail;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  optimize: (body) => request('/api/optimize', { method: 'POST', body: JSON.stringify(body) }),
  whatIf: (body, opts = {}) => request('/api/what-if', { method: 'POST', body: JSON.stringify(body), signal: opts.signal }),
  sensitivity: (body) => request('/api/sensitivity', { method: 'POST', body: JSON.stringify(body) }),
  runMultiScenario: (body) => request('/api/scenarios/batch', { method: 'POST', body: JSON.stringify(body) }),

  listBatches: () => request('/api/batches'),
  getBatch: (id, offset = 0, limit = 60) => request(`/api/batches/${encodeURIComponent(id)}?offset=${offset}&limit=${limit}`),
  getBatchAnomalies: (id) => request(`/api/batches/${encodeURIComponent(id)}/anomalies`),
  createBatch: (body) => request('/api/batches', { method: 'POST', body: JSON.stringify(body) }),
  updateBatch: (id, body) => request(`/api/batches/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(body) }),
  uploadBatch: (formData) => request('/api/batches/upload', { method: 'POST', body: formData }),
  generateBatch: (body) => request('/api/batches/generate', { method: 'POST', body: JSON.stringify(body) }),
  seedBatches: (body = {}) => request('/api/batches/seed', { method: 'POST', body: JSON.stringify(body) }),
  deleteBatch: (id) => request(`/api/batches/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listRuns: (params = {}) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
    });
    const qs = q.toString();
    return request(`/api/runs${qs ? `?${qs}` : ''}`);
  },
  getRun: (id) => request(`/api/runs/${encodeURIComponent(id)}`),
  compareRuns: (runIds) => request('/api/runs/compare', { method: 'POST', body: JSON.stringify({ run_ids: runIds }) }),
  deleteRun: (id) => request(`/api/runs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  exportRunUrl: (id, fmt = 'json') => `/api/runs/${encodeURIComponent(id)}/export?format=${fmt}`,

  analytics: (range = 'all') => request(`/api/analytics?range=${encodeURIComponent(range)}`),

  latestBenchmark: () => request('/api/benchmarks/latest'),
  runLiveBenchmark: (body) => request('/api/benchmarks/run', { method: 'POST', body: JSON.stringify(body) }),
  chartUrl: (name) => `/api/benchmarks/charts/${encodeURIComponent(name)}`,

  listEdgeCases: () => request('/api/edge-cases'),
  runEdgeCases: (presetId = null) =>
    request('/api/edge-cases/run', { method: 'POST', body: JSON.stringify({ preset_id: presetId }) }),
  runFuzz: (body) => request('/api/edge-cases/fuzz', { method: 'POST', body: JSON.stringify(body) }),
};

export function fmtNum(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtMs(ms) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return '—';
  const v = Number(ms);
  if (v === 0) return '0 ms';
  if (v < 0.01) return `${(v * 1000).toFixed(1)} µs`;
  if (v < 1) return `${v.toFixed(3)} ms`;
  if (v < 1000) return `${v.toFixed(2)} ms`;
  return `${(v / 1000).toFixed(2)} s`;
}

export function downloadTextFile(filename, content, mime = 'application/json') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function csvSafe(val) {
  if (val === null || val === undefined) return '';
  let s = String(val);
  if (s && ['=', '+', '-', '@', '\t', '\r'].includes(s[0])) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
