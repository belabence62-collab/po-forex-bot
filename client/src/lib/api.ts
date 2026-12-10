// REST API hívások a saját szerverhez (API kulcsok soha nem kerülnek a böngészőbe).
import type { AppSettings, Instrument, Market, Signal, SignalStatus, StatsReport, SystemStatus } from '@shared/types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as any)?.error ?? `HTTP ${res.status}`);
  return json as T;
}

export const api = {
  status: () => req<SystemStatus>('GET', '/api/status'),
  settings: () => req<AppSettings>('GET', '/api/settings'),
  saveSettings: (s: Partial<AppSettings>) => req<AppSettings>('PUT', '/api/settings', s),
  start: (markets: Record<Market, boolean>) => req<SystemStatus>('POST', '/api/engine/start', { markets }),
  stop: () => req<SystemStatus>('POST', '/api/engine/stop'),
  signals: (q: { limit?: number; offset?: number; market?: Market; status?: SignalStatus; instrumentId?: string } = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v != null && v !== '') p.set(k, String(v));
    return req<{ items: Signal[]; total: number }>('GET', `/api/signals?${p}`);
  },
  stats: () => req<StatsReport>('GET', '/api/stats'),
  addInstrument: (market: Market, symbol: string) => req<Instrument>('POST', '/api/instruments', { market, symbol }),
  setInstrumentEnabled: (id: string, enabled: boolean) => req<Instrument>('PATCH', `/api/instruments/${encodeURIComponent(id)}`, { enabled }),
  removeInstrument: (id: string) => req<{ ok: true }>('DELETE', `/api/instruments/${encodeURIComponent(id)}`),
  sources: () => req<any>('GET', '/api/sources'),
};
