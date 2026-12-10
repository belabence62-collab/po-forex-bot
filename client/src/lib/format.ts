import { formatPrice } from '@shared/candles';
import type { Market, SignalStatus, Trend } from '@shared/types';

export const fmtPrice = (market: Market, symbol: string, p: number | null | undefined) => formatPrice(market, symbol, p);

export const fmtTime = (ms: number | null | undefined, withSec = true) =>
  ms ? new Date(ms).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit', second: withSec ? '2-digit' : undefined }) : '—';

export const fmtDateTime = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleString('hu-HU', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';

export const fmtAgo = (ms: number | null | undefined, now = Date.now()) => {
  if (!ms) return 'nincs adat';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s} mp`;
  if (s < 3600) return `${Math.floor(s / 60)} perc`;
  if (s < 86400) return `${Math.floor(s / 3600)} óra`;
  return `${Math.floor(s / 86400)} nap`;
};

export const fmtCountdown = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export const STATUS_LABEL: Record<SignalStatus, string> = {
  active: 'Aktív',
  win: 'Sikeres',
  loss: 'Sikertelen',
  draw: 'Döntetlen',
  expired: 'Lejárt (nem ellenőrizhető)',
};

export const TREND_LABEL: Record<Trend, string> = { up: 'Emelkedő', down: 'Csökkenő', sideways: 'Oldalazó' };

export const pct = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(1)}%`);
