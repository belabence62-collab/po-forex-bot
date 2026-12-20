// Binance nyilvános piaci adatok (kulcs nélkül) – kriptovalutákhoz.
// Az S30 idősíkot a Binance nem adja közvetlenül: 1 másodperces gyertyákból
// aggregáljuk, 30 másodperces határokra igazítva.

import { getJson, ProviderError } from './http.js';
import { tfMs, bucketStart } from '../timeframes.js';

const INTERVAL = { M1: '1m', M5: '5m', M15: '15m', H1: '1h', H4: '4h' };
const LIMIT = 1000;

export function parseKlines(rows) {
  if (!Array.isArray(rows)) throw new ProviderError('Váratlan Binance válasz');
  return rows.map((r) => ({
    t: Number(r[0]),
    o: Number(r[1]),
    h: Number(r[2]),
    l: Number(r[3]),
    c: Number(r[4]),
    v: Number(r[5]),
  }));
}

/** 1 mp-es gyertyák aggregálása 30 mp-esre. Csak a teljes (határra igazított) csoportok maradnak. */
export function aggregateTo(candles, targetMs) {
  const out = [];
  for (const c of candles) {
    const t = Math.floor(c.t / targetMs) * targetMs;
    const last = out[out.length - 1];
    if (last && last.t === t) {
      last.h = Math.max(last.h, c.h);
      last.l = Math.min(last.l, c.l);
      last.c = c.c;
      last.v += c.v;
    } else {
      out.push({ t, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v });
    }
  }
  return out;
}

export class BinanceProvider {
  constructor({ rest = 'https://data-api.binance.vision' } = {}) {
    this.id = 'binance';
    this.name = 'Binance (nyilvános piaci adat)';
    this.rest = rest.replace(/\/$/, '');
    this.status = { ok: null, message: 'Még nem volt lekérés', at: 0 };
  }

  configured() { return true; }
  supportsTf(tf) { return tf === 'S30' || tf in INTERVAL; }

  async fetchRange(symbol, interval, startTime, maxRows) {
    const out = [];
    let start = startTime;
    while (out.length < maxRows) {
      const limit = Math.min(LIMIT, maxRows - out.length);
      const url = `${this.rest}/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&startTime=${start}&limit=${limit}`;
      const rows = parseKlines(await getJson(url));
      if (!rows.length) break;
      out.push(...rows);
      if (rows.length < limit) break;
      start = rows[rows.length - 1].t + 1;
    }
    return out;
  }

  /** @returns {Promise<Array>} utolsó `count` gyertya (az alakuló is benne lehet) */
  async fetchCandles(asset, tf, count, now = Date.now()) {
    try {
      let candles;
      if (tf === 'S30') {
        const d = tfMs('S30');
        const start = bucketStart(now, 'S30') - (count - 1) * d;
        const secs = await this.fetchRange(asset.binance, '1s', start, count * 30 + 30);
        candles = aggregateTo(secs, d).filter((c) => c.t >= start);
      } else {
        const d = tfMs(tf);
        const start = bucketStart(now, tf) - (count - 1) * d;
        candles = await this.fetchRange(asset.binance, INTERVAL[tf], start, count);
      }
      this.status = { ok: true, message: 'Kapcsolódva', at: Date.now() };
      return candles;
    } catch (err) {
      this.status = { ok: false, message: err.code === 'GEO_BLOCKED' ? 'A Binance ebből a régióból nem érhető el (HTTP 451) – állíts be másik BINANCE_REST címet' : err.message, at: Date.now() };
      throw err;
    }
  }

  /** Történeti adat backtesthez: `count` gyertya a jelenig. */
  async fetchHistory(asset, tf, count, now = Date.now()) {
    return this.fetchCandles(asset, tf, count, now);
  }
}
