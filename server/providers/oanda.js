// OANDA v20 REST – normál devizapiac valós idejű gyertyái (S30-tól H4-ig).
// Ingyenes "practice" (demo) fiókkal is használható. A token csak a szerveren él.

import { getJson, ProviderError } from './http.js';

const GRAN = { S30: 'S30', M1: 'M1', M5: 'M5', M15: 'M15', H1: 'H1', H4: 'H4' };
const MAX_COUNT = 5000;

export function parseOandaCandles(body) {
  if (!body || !Array.isArray(body.candles)) throw new ProviderError('Váratlan OANDA válasz');
  return body.candles
    .filter((c) => c.mid)
    .map((c) => ({
      t: Date.parse(c.time),
      o: Number(c.mid.o),
      h: Number(c.mid.h),
      l: Number(c.mid.l),
      c: Number(c.mid.c),
      v: Number(c.volume || 0),
      complete: Boolean(c.complete),
    }));
}

export class OandaProvider {
  constructor({ token, env = 'practice' } = {}) {
    this.id = 'oanda';
    this.name = `OANDA v20 (${env === 'live' ? 'éles' : 'practice'})`;
    this.token = token || '';
    this.base = env === 'live' ? 'https://api-fxtrade.oanda.com' : 'https://api-fxpractice.oanda.com';
    this.status = this.token ? { ok: null, message: 'Még nem volt lekérés', at: 0 } : { ok: false, message: 'Nincs OANDA_TOKEN beállítva', at: 0 };
  }

  configured() { return Boolean(this.token); }
  supportsTf(tf) { return tf in GRAN; }

  headers() {
    return { Authorization: `Bearer ${this.token}`, 'Accept-Datetime-Format': 'RFC3339' };
  }

  url(asset, tf, params) {
    const q = new URLSearchParams({ granularity: GRAN[tf], price: 'M', alignmentTimezone: 'UTC', dailyAlignment: '0', ...params });
    return `${this.base}/v3/instruments/${encodeURIComponent(asset.oanda)}/candles?${q}`;
  }

  async fetchCandles(asset, tf, count) {
    if (!this.configured()) throw new ProviderError('Nincs OANDA_TOKEN beállítva', { code: 'NOT_CONFIGURED' });
    try {
      const candles = parseOandaCandles(await getJson(this.url(asset, tf, { count: String(Math.min(count, MAX_COUNT)) }), { headers: this.headers() }));
      this.status = { ok: true, message: 'Kapcsolódva', at: Date.now() };
      return candles;
    } catch (err) {
      this.status = { ok: false, message: err.code === 'AUTH' ? 'Érvénytelen OANDA token' : err.message, at: Date.now() };
      throw err;
    }
  }

  async fetchHistory(asset, tf, count) {
    if (count <= MAX_COUNT) return this.fetchCandles(asset, tf, count);
    // Visszafelé lapozás a `to` paraméterrel
    let to = new Date().toISOString();
    const chunks = [];
    let total = 0;
    while (total < count) {
      const n = Math.min(MAX_COUNT, count - total);
      const part = parseOandaCandles(await getJson(this.url(asset, tf, { count: String(n), to }), { headers: this.headers() }));
      if (!part.length) break;
      chunks.unshift(part);
      total += part.length;
      to = new Date(part[0].t).toISOString();
      if (part.length < n) break;
    }
    const all = chunks.flat();
    const seen = new Set();
    return all.filter((c) => (seen.has(c.t) ? false : seen.add(c.t)));
  }
}
