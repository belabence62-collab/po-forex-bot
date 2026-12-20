// OTC / egyéni adatforrás. A Pocket Option OTC árfolyamai nem érhetők el
// nyilvános API-n, ezért a rendszer KIZÁRÓLAG a saját /api/ingest végponton
// beküldött (tick vagy gyertya) adatokból dolgozik. Adat nélkül nincs jelzés,
// és a rendszer soha nem helyettesíti az OTC adatot normál piaci adattal.

import fs from 'node:fs';
import path from 'node:path';
import { ProviderError } from './http.js';
import { TF, tfMs, bucketStart } from '../timeframes.js';

const TFS = Object.keys(TF); // S30..H4
const KEEP = 6000;

export class CustomFeedProvider {
  constructor({ key, dataDir } = {}) {
    this.id = 'custom';
    this.name = 'OTC adatbetöltés (/api/ingest)';
    this.key = key || '';
    this.file = dataDir ? path.join(dataDir, 'otc-candles.json') : null;
    this.series = new Map(); // `${asset}:${tf}` -> { closed: [], forming }
    this.lastIngest = new Map(); // asset -> ms
    this.status = this.key ? { ok: null, message: 'Várakozás OTC adatra', at: 0 } : { ok: false, message: 'Nincs INGEST_KEY beállítva – OTC betöltés kikapcsolva', at: 0 };
    this.dirty = false;
    this.load();
  }

  configured() { return Boolean(this.key); }
  supportsTf(tf) { return TFS.includes(tf); }

  s(asset, tf) {
    const k = `${asset}:${tf}`;
    if (!this.series.has(k)) this.series.set(k, { closed: [], forming: null });
    return this.series.get(k);
  }

  /** Tickek feldolgozása: minden idősíkra gyertyákat épít. */
  ingestTicks(assetId, ticks, now = Date.now()) {
    let accepted = 0;
    const sorted = [...ticks].filter((x) => Number.isFinite(x.t) && Number.isFinite(x.p) && x.p > 0).sort((a, b) => a.t - b.t);
    for (const tick of sorted) {
      if (tick.t > now + 5_000) continue; // jövőbeli időbélyeg elutasítva
      let used = false;
      for (const tf of TFS) {
        const ser = this.s(assetId, tf);
        const b = bucketStart(tick.t, tf);
        const last = ser.closed[ser.closed.length - 1];
        if (last && b <= last.t) continue; // már lezárt gyertyába nem írunk
        if (ser.forming && b < ser.forming.t) continue; // sorrenden kívüli tick
        if (ser.forming && b > ser.forming.t) {
          ser.closed.push(ser.forming);
          ser.forming = null;
        }
        if (!ser.forming) ser.forming = { t: b, o: tick.p, h: tick.p, l: tick.p, c: tick.p, v: 0 };
        const f = ser.forming;
        f.h = Math.max(f.h, tick.p);
        f.l = Math.min(f.l, tick.p);
        f.c = tick.p;
        f.v += 1;
        used = true;
        if (ser.closed.length > KEEP) ser.closed.splice(0, ser.closed.length - KEEP);
      }
      if (used) accepted++;
    }
    if (accepted) this.touch(assetId);
    return accepted;
  }

  /** Lezárt gyertyák betöltése (pl. előzmény feltöltése); a magasabb idősíkokat is felépíti. */
  ingestCandles(assetId, tf, candles, now = Date.now()) {
    if (!this.supportsTf(tf)) throw new ProviderError(`Ismeretlen idősík: ${tf}`);
    const d = tfMs(tf);
    const clean = candles
      .filter((c) => [c.t, c.o, c.h, c.l, c.c].every(Number.isFinite) && c.h >= c.l && c.t % d === 0 && c.t + d <= now)
      .map((c) => ({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v || 0 }))
      .sort((a, b) => a.t - b.t);
    if (!clean.length) return 0;
    for (const target of TFS) {
      const td = tfMs(target);
      if (td < d || td % d !== 0) continue;
      const agg = [];
      for (const c of clean) {
        const t = Math.floor(c.t / td) * td;
        const last = agg[agg.length - 1];
        if (last && last.t === t) { last.h = Math.max(last.h, c.h); last.l = Math.min(last.l, c.l); last.c = c.c; last.v += c.v; last.n++; }
        else agg.push({ ...c, t, n: 1 });
      }
      const ser = this.s(assetId, target);
      const per = td / d;
      const byT = new Map(ser.closed.map((c) => [c.t, c]));
      for (const a of agg) {
        // Csak teljes és lezárt magasabb idősíkú gyertyát fogadunk el
        if (a.n !== per || a.t + td > now) continue;
        const { n, ...c } = a;
        byT.set(c.t, c);
      }
      ser.closed = [...byT.values()].sort((a, b) => a.t - b.t).slice(-KEEP);
      if (ser.forming && ser.closed.length && ser.forming.t <= ser.closed[ser.closed.length - 1].t) ser.forming = null;
    }
    this.touch(assetId);
    return clean.length;
  }

  touch(assetId) {
    this.lastIngest.set(assetId, Date.now());
    this.status = { ok: true, message: `Adat érkezett (${this.lastIngest.size} OTC eszköz)`, at: Date.now() };
    this.dirty = true;
  }

  finalize(assetId, tf, now) {
    const ser = this.s(assetId, tf);
    if (ser.forming && ser.forming.t + tfMs(tf) <= now) {
      ser.closed.push(ser.forming);
      ser.forming = null;
    }
    return ser;
  }

  async fetchCandles(asset, tf, count, now = Date.now()) {
    if (!this.configured()) throw new ProviderError('OTC adatbetöltés kikapcsolva (nincs INGEST_KEY)', { code: 'NOT_CONFIGURED' });
    const last = this.lastIngest.get(asset.id);
    if (!last) throw new ProviderError('Ehhez az OTC eszközhöz még nem érkezett adat', { code: 'NO_DATA' });
    const ser = this.finalize(asset.id, tf, now);
    const out = ser.closed.slice(-count).map((c) => ({ ...c, complete: true }));
    if (ser.forming) out.push({ ...ser.forming, complete: false });
    return out;
  }

  async fetchHistory(asset, tf, count, now) {
    return this.fetchCandles(asset, tf, count, now);
  }

  load() {
    if (!this.file || !fs.existsSync(this.file)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const [k, v] of Object.entries(raw.series || {})) this.series.set(k, { closed: v, forming: null });
      for (const [k, v] of Object.entries(raw.lastIngest || {})) this.lastIngest.set(k, v);
    } catch (err) {
      console.error('[otc] Nem sikerült betölteni a mentett OTC adatokat:', err.message);
    }
  }

  save() {
    if (!this.file || !this.dirty) return;
    const series = {};
    for (const [k, v] of this.series) series[k] = v.closed;
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ series, lastIngest: Object.fromEntries(this.lastIngest) }));
    fs.renameSync(tmp, this.file);
    this.dirty = false;
  }
}
