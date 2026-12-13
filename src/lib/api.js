/**
 * Fetch wrapper for the CBT API. Every response is { success, message, data }.
 * Throws an Error carrying `status`, `data` and `network` so pages can show precise messages.
 */
export const API_BASE = '/cbt-api';
const RETRY_DELAYS = [1000, 2500];
const TIMEOUT_MS = 30000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function once(path, opts) {
  const isForm = opts.body instanceof FormData;
  const timeout = opts.timeoutMs ?? (isForm ? 0 : TIMEOUT_MS);
  const ctrl = timeout > 0 ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      signal: ctrl?.signal,
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: isForm ? { ...(opts.headers || {}) } : { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      body: isForm ? opts.body : opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch (e) {
    clearTimeout(timer);
    const err = new Error(e?.name === 'AbortError'
      ? 'Server tidak merespons. Periksa koneksi internet lalu coba lagi.'
      : 'Tidak dapat terhubung ke server. Periksa koneksi internet lalu coba lagi.');
    err.status = 0;
    err.network = true;
    throw err;
  }
  let invalid = false;
  const json = await res.json().catch(() => {
    invalid = true;
    return { success: false, message: 'Server sedang sibuk atau koneksi terganggu. Coba lagi sebentar.' };
  });
  clearTimeout(timer);
  if (!res.ok || !json.success) {
    const err = new Error(json.message || 'Terjadi kesalahan pada server.');
    err.status = res.status;
    err.data = json.data || null;
    err.invalidResponse = invalid;
    throw err;
  }
  return json;
}

export async function api(path, opts = {}) {
  let attempt = 0;
  for (;;) {
    try {
      return await once(path, opts);
    } catch (err) {
      // GET requests are retried on transient failures only.
      const retriable = (!opts.method || opts.method === 'GET') && (err.network || err.status >= 502);
      if (!retriable || attempt >= RETRY_DELAYS.length) throw err;
      await sleep(RETRY_DELAYS[attempt++]);
    }
  }
}
