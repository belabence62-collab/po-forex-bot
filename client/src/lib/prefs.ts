// Böngészőben tárolt (kliensoldali) beállítások.
export interface Prefs {
  theme: 'dark' | 'light';
  sound: boolean;
  volume: number;
  browserNotify: boolean;
  popup: boolean;
  chart: { ema: boolean; bb: boolean; volume: boolean; rsi: boolean; macd: boolean; markers: boolean };
  instrumentId: string;
  tf: number;
  watchTab: 'forex' | 'otc' | 'crypto';
}

export const DEFAULT_PREFS: Prefs = {
  theme: 'dark',
  sound: true,
  volume: 0.6,
  browserNotify: false,
  popup: true,
  chart: { ema: true, bb: true, volume: true, rsi: true, macd: true, markers: true },
  instrumentId: 'crypto:BTC/USD',
  tf: 1,
  watchTab: 'crypto',
};

const KEY = 'po-ai-signal-pro-prefs';

export function loadPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULT_PREFS, ...raw, chart: { ...DEFAULT_PREFS.chart, ...(raw.chart ?? {}) } };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: Prefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
}
