// Gyertyatároló. A kulcs a piactípust is tartalmazza, így a normál devizapiac,
// az OTC és a kripto adatai sosem keverednek.
// Csak a ténylegesen lezárt gyertyák kerülnek a `closed` tömbbe; az alakuló
// gyertya külön (`forming`) van, és az elemző nem használja.

import { tfMs } from '../timeframes.js';

const MAX_KEEP = 6000;

export class CandleStore {
  constructor() {
    this.map = new Map();
  }

  key(market, assetId, tf) {
    return `${market}:${assetId}:${tf}`;
  }

  get(market, assetId, tf) {
    const k = this.key(market, assetId, tf);
    let e = this.map.get(k);
    if (!e) {
      e = { closed: [], forming: null, updatedAt: 0, lastFetch: 0, lastError: null };
      this.map.set(k, e);
    }
    return e;
  }

  /**
   * Új gyertyák beolvasztása. Egy gyertya akkor lezárt, ha a szolgáltató
   * `complete: true`-t jelzett, vagy (ha nincs ilyen jelző) a záróideje <= now.
   */
  merge(market, assetId, tf, candles, now = Date.now()) {
    const e = this.get(market, assetId, tf);
    const d = tfMs(tf);
    const closedNew = [];
    let forming = null;
    for (const c of candles) {
      if (!valid(c)) continue;
      const isClosed = c.complete === true || (c.complete === undefined && c.t + d <= now);
      const clean = { t: c.t, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v ?? 0 };
      if (isClosed) closedNew.push(clean);
      else if (!forming || c.t > forming.t) forming = clean;
    }
    closedNew.sort((a, b) => a.t - b.t);
    if (closedNew.length) {
      const arr = e.closed;
      const lastT = arr.length ? arr[arr.length - 1].t : -Infinity;
      if (closedNew[0].t > lastT) {
        arr.push(...closedNew);
      } else {
        // Átfedés: időbélyeg szerinti összefésülés (a lezárt gyertyák értéke a
        // szolgáltatótól jön, felülírás csak azonos időbélyegre történik).
        const byT = new Map(arr.map((c) => [c.t, c]));
        for (const c of closedNew) byT.set(c.t, c);
        e.closed = [...byT.values()].sort((a, b) => a.t - b.t);
      }
      if (e.closed.length > MAX_KEEP) e.closed.splice(0, e.closed.length - MAX_KEEP);
    }
    const lastClosedT = e.closed.length ? e.closed[e.closed.length - 1].t : -Infinity;
    e.forming = forming && forming.t > lastClosedT ? forming : (e.forming && e.forming.t > lastClosedT ? e.forming : null);
    e.updatedAt = now;
    return e;
  }

  /** Lezárt gyertya beállítása (pl. OTC tick-aggregálásból). */
  setForming(market, assetId, tf, candle) {
    const e = this.get(market, assetId, tf);
    e.forming = candle;
    e.updatedAt = Date.now();
  }
}

function valid(c) {
  return c && Number.isFinite(c.t) && [c.o, c.h, c.l, c.c].every((v) => Number.isFinite(v) && v > 0) && c.h >= c.l;
}

/**
 * Adatminőség ellenőrzése: friss-e az utolsó lezárt gyertya, és nincs-e
 * túl sok hiányzó gyertya az utolsó 100-ban.
 */
export function dataQuality(closed, tf, now, maxGapRatio = 0.05) {
  const d = tfMs(tf);
  if (!closed.length) return { ok: false, code: 'NO_DATA', reason: 'Nincs adat' };
  const expected = Math.floor(now / d) * d - d;
  const last = closed[closed.length - 1].t;
  const lagBars = Math.round((expected - last) / d);
  // Egy gyertya késés megengedett (pl. OANDA S30-nál üres gyertya nem jön)
  if (lagBars > 1) {
    return { ok: false, code: 'STALE', reason: `Elavult adat: az utolsó lezárt gyertya ${lagBars} gyertyával korábbi (piac zárva vagy adatkimaradás)`, lagBars };
  }
  const look = closed.slice(-101);
  let missing = 0;
  for (let k = 1; k < look.length; k++) missing += Math.max(0, Math.round((look[k].t - look[k - 1].t) / d) - 1);
  const ratio = look.length > 1 ? missing / (look.length - 1 + missing) : 1;
  if (ratio > maxGapRatio) {
    return { ok: false, code: 'GAPS', reason: `Hiányos adatsor (${(ratio * 100).toFixed(1)}% hiányzó gyertya)`, gapRatio: ratio };
  }
  return { ok: true, code: 'OK', lagBars, gapRatio: ratio };
}
