// Globális kliens-állapot + WebSocket kapcsolat automatikus újracsatlakozással.
import { useSyncExternalStore } from 'react';
import type {
  AnalysisSnapshot,
  AppSettings,
  Candle,
  Instrument,
  PriceInfo,
  ServerMessage,
  Signal,
  StatsReport,
  SystemStatus,
} from '@shared/types';
import { api } from './api';
import { loadPrefs, savePrefs, type Prefs } from './prefs';
import { playSignalSound } from './sound';

export interface Toast {
  id: number;
  kind: 'CALL' | 'PUT' | 'info' | 'error' | 'win' | 'loss';
  title: string;
  body: string;
  signal?: Signal;
}

export interface State {
  wsState: 'connecting' | 'open' | 'closed';
  status: SystemStatus | null;
  settings: AppSettings | null;
  instruments: Instrument[];
  prices: Record<string, PriceInfo>;
  signals: Signal[];
  analysis: Record<string, AnalysisSnapshot>;
  stats: StatsReport | null;
  chart: { instrumentId: string; tf: number; candles: Candle[]; source: string; loading: boolean; error: string | null; version: number };
  toasts: Toast[];
  selectedSignal: Signal | null;
  serverOffset: number;
  prefs: Prefs;
  page: Page;
}

export type Page = 'dashboard' | 'signals' | 'stats' | 'markets' | 'settings' | 'sources';

const prefs = loadPrefs();
let state: State = {
  wsState: 'connecting',
  status: null,
  settings: null,
  instruments: [],
  prices: {},
  signals: [],
  analysis: {},
  stats: null,
  chart: { instrumentId: prefs.instrumentId, tf: prefs.tf, candles: [], source: '', loading: true, error: null, version: 0 },
  toasts: [],
  selectedSignal: null,
  serverOffset: 0,
  prefs,
  page: (location.hash.replace('#', '') as Page) || 'dashboard',
};

const listeners = new Set<() => void>();
export const getState = () => state;
export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state));
}

/** Élő gyertyafrissítések külön csatornán (a grafikon közvetlenül kapja, nem renderel újra mindent). */
type CandleListener = (instrumentId: string, tf: number, c: Candle) => void;
const candleListeners = new Set<CandleListener>();
export function onCandle(l: CandleListener) {
  candleListeners.add(l);
  return () => {
    candleListeners.delete(l);
  };
}

// ---------------------------------------------------------------- műveletek
export function setPrefs(patch: Partial<Prefs>) {
  const next = { ...state.prefs, ...patch, chart: { ...state.prefs.chart, ...(patch.chart ?? {}) } };
  savePrefs(next);
  setState({ prefs: next });
  applyTheme(next.theme);
}

export function applyTheme(theme: Prefs['theme']) {
  const el = document.documentElement;
  el.classList.toggle('light', theme === 'light');
  el.classList.toggle('dark', theme !== 'light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#eaf0f5' : '#05070a');
}

export function goto(page: Page) {
  location.hash = page;
  setState({ page });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
window.addEventListener('hashchange', () => setState({ page: (location.hash.replace('#', '') as Page) || 'dashboard' }));

let toastId = 1;
export function pushToast(t: Omit<Toast, 'id'>, ttl = 9000) {
  const id = toastId++;
  setState((s) => ({ toasts: [{ ...t, id }, ...s.toasts].slice(0, 5) }));
  setTimeout(() => dismissToast(id), ttl);
}
export function dismissToast(id: number) {
  setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

export function selectChart(instrumentId: string, tf = state.chart.tf) {
  setPrefs({ instrumentId, tf });
  setState({ chart: { instrumentId, tf, candles: [], source: '', loading: true, error: null, version: state.chart.version + 1 } });
  sendWs({ type: 'subscribe', instrumentId, tf });
}

export function serverNow() {
  return Date.now() + state.serverOffset;
}

export async function loadSignals() {
  try {
    const r = await api.signals({ limit: 300 });
    setState({ signals: r.items });
  } catch {
    /* a WebSocket később pótolja */
  }
}

// ---------------------------------------------------------------- WebSocket
let ws: WebSocket | null = null;
let retry = 0;
let retryTimer: number | null = null;

function sendWs(msg: unknown) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function upsertSignal(sig: Signal) {
  setState((s) => {
    const idx = s.signals.findIndex((x) => x.id === sig.id);
    const signals = idx >= 0 ? s.signals.map((x) => (x.id === sig.id ? sig : x)) : [sig, ...s.signals];
    const selectedSignal = s.selectedSignal?.id === sig.id ? sig : s.selectedSignal;
    return { signals: signals.slice(0, 500), selectedSignal };
  });
}

function notifyBrowser(title: string, body: string) {
  if (!state.prefs.browserNotify || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, icon: '/logo.svg', tag: title });
  } catch {
    /* egyes mobilböngészők nem támogatják */
  }
}

function handle(msg: ServerMessage) {
  switch (msg.type) {
    case 'hello':
      setState({ status: msg.status, settings: msg.settings, serverOffset: msg.status.serverTime - Date.now() });
      break;
    case 'status':
      setState({ status: msg.status, serverOffset: msg.status.serverTime - Date.now() });
      break;
    case 'settings':
      setState({ settings: msg.settings });
      break;
    case 'instruments':
      setState({ instruments: msg.instruments });
      break;
    case 'prices': {
      const prices = { ...state.prices };
      for (const p of msg.items) prices[p.instrumentId] = p;
      setState({ prices });
      break;
    }
    case 'analysis': {
      const analysis = { ...state.analysis };
      for (const a of msg.items) analysis[`${a.instrumentId}|${a.timeframe}`] = a;
      setState({ analysis });
      break;
    }
    case 'stats':
      setState({ stats: msg.stats });
      break;
    case 'candles':
      if (msg.instrumentId === state.chart.instrumentId && msg.tf === state.chart.tf) {
        setState({ chart: { ...state.chart, candles: msg.candles, source: msg.source, loading: false, error: msg.error, version: state.chart.version + 1 } });
      }
      break;
    case 'candle':
      candleListeners.forEach((l) => l(msg.instrumentId, msg.tf, msg.candle));
      break;
    case 'signal': {
      upsertSignal(msg.signal);
      const s = msg.signal;
      const body = `${s.symbol} · ${s.market.toUpperCase()} · lejárat ${s.expiryMin} perc · ${s.strength}%`;
      if (state.prefs.popup) pushToast({ kind: s.direction, title: `${s.direction} jelzés – ${s.symbol}`, body, signal: s }, 15000);
      if (state.prefs.sound) playSignalSound(s.direction, state.prefs.volume);
      notifyBrowser(`${s.direction} – ${s.symbol}`, body);
      break;
    }
    case 'signalUpdate': {
      upsertSignal(msg.signal);
      const s = msg.signal;
      if (s.status === 'win' || s.status === 'loss') {
        pushToast({ kind: s.status, title: `${s.symbol} ${s.direction}: ${s.status === 'win' ? 'SIKERES' : 'SIKERTELEN'}`, body: `Belépő ${s.entryPrice} → lejárati ár ${s.closePrice}` }, 7000);
      }
      break;
    }
    case 'error':
      pushToast({ kind: 'error', title: 'Hiba', body: msg.message });
      break;
  }
}

export function connect() {
  if (retryTimer) window.clearTimeout(retryTimer);
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  setState({ wsState: 'connecting' });
  ws.onopen = () => {
    retry = 0;
    setState({ wsState: 'open' });
    sendWs({ type: 'subscribe', instrumentId: state.chart.instrumentId, tf: state.chart.tf });
    void loadSignals();
  };
  ws.onmessage = (ev) => {
    try {
      handle(JSON.parse(ev.data));
    } catch (e) {
      console.error(e);
    }
  };
  ws.onclose = () => {
    setState({ wsState: 'closed' });
    const delay = Math.min(15000, 1000 * 2 ** retry++);
    retryTimer = window.setTimeout(connect, delay);
  };
  ws.onerror = () => ws?.close();
}
