// Twelve Data REST – normál devizapiac (alternatíva). S30 idősíkot nem ad.
// Beépített kérés-korlátozás (alapértelmezés: 8 kérés / perc, ingyenes csomag).

import { getJson, ProviderError } from './http.js';
import { tfMs } from '../timeframes.js';

const INTERVAL = { M1: '1min', M5: '5min', M15: '15min', H1: '1h', H4: '4h' };

export function parseTwelve(body) {
  if (!body || body.status === 'error') {
    throw new ProviderError(`Twelve Data: ${body?.message || 'ismeretlen hiba'}`, {
      status: body?.code || 0,
      code: body?.code === 401 ? 'AUTH' : body?.code === 429 ? 'RATE_LIMIT' : 'HTTP',
      retryable: body?.code === 429,
    });
  }
  if (!Array.isArray(body.values)) throw new ProviderError('Váratlan Twelve Data válasz');
  return body.values
    .map((v) => ({
      t: Date.parse(v.datetime.replace(' ', 'T') + 'Z'),
      o: Number(v.open),
      h: Number(v.high),
      l: Number(v.low),
      c: Number(v.close),
      v: Number(v.volume || 0),
    }))
    .sort((a, b) => a.t - b.t);
}

export class TwelveDataProvider {
  constructor({ key, rpm = 8 } = {}) {
    this.id = 'twelvedata';
    this.name = 'Twelve Data';
    this.key = key || '';
    this.rpm = rpm;
    this.calls = [];
    this.chain = Promise.resolve();
    this.status = this.key ? { ok: null, message: 'Még nem volt lekérés', at: 0 } : { ok: false, message: 'Nincs TWELVEDATA_KEY beállítva', at: 0 };
    // Élő grafikonfrissítést ritkábban engedünk, hogy a keret a jelzésekre maradjon
    this.minLiveRefreshMs = 60_000;
  }

  configured() { return Boolean(this.key); }
  supportsTf(tf) { return tf in INTERVAL; }

  /** Sorba állítja a kéréseket, hogy percenként legfeljebb `rpm` menjen ki. */
  throttle() {
    const run = async () => {
      const now = Date.now();
      this.calls = this.calls.filter((t) => now - t < 60_000);
      if (this.calls.length >= this.rpm) {
        const wait = 60_000 - (now - this.calls[0]) + 50;
        await new Promise((r) => setTimeout(r, wait));
      }
      this.calls.push(Date.now());
    };
    this.chain = this.chain.then(run, run);
    return this.chain;
  }

  async fetchCandles(asset, tf, count) {
    if (!this.configured()) throw new ProviderError('Nincs TWELVEDATA_KEY beállítva', { code: 'NOT_CONFIGURED' });
    if (!this.supportsTf(tf)) throw new ProviderError(`A Twelve Data nem támogatja a(z) ${tf} idősíkot`, { code: 'UNSUPPORTED_TF' });
    await this.throttle();
    const q = new URLSearchParams({
      symbol: asset.twelve, interval: INTERVAL[tf], outputsize: String(Math.min(count, 5000)), timezone: 'UTC', order: 'ASC', apikey: this.key,
    });
    try {
      const candles = parseTwelve(await getJson(`https://api.twelvedata.com/time_series?${q}`, { retries: 0 }));
      // A Twelve Data nem jelöli a lezártságot: idő alapján döntünk (candleStore)
      const d = tfMs(tf);
      const now = Date.now();
      this.status = { ok: true, message: 'Kapcsolódva', at: now };
      return candles.map((c) => ({ ...c, complete: c.t + d <= now }));
    } catch (err) {
      this.status = { ok: false, message: err.message, at: Date.now() };
      throw err;
    }
  }

  async fetchHistory(asset, tf, count) {
    return this.fetchCandles(asset, tf, Math.min(count, 5000));
  }
}
