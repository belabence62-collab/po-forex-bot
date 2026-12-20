// REST + SSE kliens. A hozzáférési kulcs (ha a szerver kéri) a böngésző
// localStorage-ében tárolódik; adatforrás-kulcsok sosem kerülnek a böngészőbe.

const TOKEN_KEY = 'spa.token';

export function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
export function setToken(t) { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); }

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function api(path, { method = 'GET', body, timeoutMs = 20_000 } = {}) {
  const headers = { Accept: 'application/json' };
  const tok = getToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new ApiError(err.name === 'TimeoutError' ? 'A szerver nem válaszolt időben' : 'Nincs kapcsolat a szerverrel', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { /* üres válasz */ }
  if (res.status === 401) onUnauthorized();
  if (!res.ok) throw new ApiError(data?.error || `HTTP ${res.status}`, res.status);
  return data;
}

/**
 * Valós idejű eseményfolyam automatikus újrakapcsolódással.
 * @param {Record<string, (data:any)=>void>} handlers
 * @param {(state:'open'|'error')=>void} onState
 */
export function connectEvents(handlers, onState) {
  let es;
  let retry = 1000;
  const open = () => {
    const tok = getToken();
    es = new EventSource(`/api/events${tok ? `?token=${encodeURIComponent(tok)}` : ''}`);
    es.onopen = () => { retry = 1000; onState('open'); };
    es.onerror = () => {
      onState('error');
      es.close();
      setTimeout(open, retry);
      retry = Math.min(retry * 2, 15_000);
    };
    for (const [ev, fn] of Object.entries(handlers)) {
      es.addEventListener(ev, (e) => { try { fn(JSON.parse(e.data)); } catch (err) { console.error(ev, err); } });
    }
  };
  open();
  return () => es && es.close();
}
