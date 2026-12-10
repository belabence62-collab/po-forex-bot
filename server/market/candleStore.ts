// Gyertyatároló: instrumentumonként és időtávonként tartja a gyertyákat, az élő 1 perces
// frissítésekből építi a magasabb időtávokat, és jelzi a gyertyák lezárását.
import { EventEmitter } from 'node:events';
import { bucketStart } from '../../shared/candles';
import type { Candle } from '../../shared/types';

const MAX_CANDLES = 1500;
const TICK_RETENTION_MS = 3 * 3600 * 1000;
const MAX_TICKS = 20000;

export interface Tick {
  t: number;
  p: number;
}

export interface LastPrice {
  price: number;
  time: number;
  source: string;
}

/**
 * Események:
 *  - 'update' (instrumentId, tf, candle)  – az aktuális (alakuló) gyertya változott
 *  - 'close'  (instrumentId, tf, candle)  – egy gyertya lezárult (a következő időszak első adata megérkezett)
 */
export class CandleStore extends EventEmitter {
  private series = new Map<string, Candle[]>();
  private minuteVol = new Map<string, Map<number, number>>();
  private ticks = new Map<string, Tick[]>();
  private lastPrices = new Map<string, LastPrice>();
  private lastClosed = new Map<string, number>();

  private key(inst: string, tf: number) {
    return `${inst}|${tf}`;
  }

  has(inst: string, tf: number) {
    return this.series.has(this.key(inst, tf));
  }

  timeframesOf(inst: string): number[] {
    const out: number[] = [];
    for (const k of this.series.keys()) {
      const [i, tf] = k.split('|');
      if (i === inst) out.push(Number(tf));
    }
    return out;
  }

  get(inst: string, tf: number): Candle[] {
    return this.series.get(this.key(inst, tf)) ?? [];
  }

  /** Csak a lezárt gyertyák (az utolsó, még alakuló gyertya nélkül, ha az még nyitott). */
  closed(inst: string, tf: number, nowMs = Date.now()): Candle[] {
    const arr = this.get(inst, tf);
    if (!arr.length) return arr;
    const lastC = arr[arr.length - 1];
    const open = nowMs < (lastC.time + tf * 60) * 1000;
    return open ? arr.slice(0, -1) : arr;
  }

  /** Történeti gyertyák betöltése; az élőben már megérkezett gyertyákkal összefésüli. */
  seed(inst: string, tf: number, history: Candle[]) {
    const k = this.key(inst, tf);
    const existing = this.series.get(k) ?? [];
    const map = new Map<number, Candle>();
    for (const c of history) map.set(c.time, { ...c });
    for (const c of existing) {
      const h = map.get(c.time);
      map.set(c.time, h ? mergeCandle(h, c) : { ...c });
    }
    const merged = [...map.values()].sort((a, b) => a.time - b.time).slice(-MAX_CANDLES);
    this.series.set(k, merged);
    const lastC = merged[merged.length - 1];
    if (lastC && !this.lastPrices.has(inst) && tf === 1) {
      this.lastPrices.set(inst, { price: lastC.close, time: (lastC.time + 59) * 1000, source: 'history' });
    }
  }

  /** Élő 1 perces gyertyafrissítés feldolgozása. */
  applyM1(inst: string, c: Candle, priceTsMs: number, source: string) {
    // Ár/tick rögzítése a jelzések ellenőrzéséhez
    const prevLp = this.lastPrices.get(inst);
    if (!prevLp || priceTsMs >= prevLp.time || prevLp.source === 'history') {
      this.lastPrices.set(inst, { price: c.close, time: priceTsMs, source });
      const tk = this.ticks.get(inst) ?? [];
      if (!tk.length || priceTsMs >= tk[tk.length - 1].t) tk.push({ t: priceTsMs, p: c.close });
      const cutoff = priceTsMs - TICK_RETENTION_MS;
      while (tk.length && (tk[0].t < cutoff || tk.length > MAX_TICKS)) tk.shift();
      this.ticks.set(inst, tk);
    }

    const tfs = new Set([1, ...this.timeframesOf(inst)]);
    for (const tf of tfs) {
      const k = this.key(inst, tf);
      const arr = this.series.get(k) ?? [];
      if (!this.series.has(k)) this.series.set(k, arr);
      const b = bucketStart(c.time, tf);
      const lastC = arr[arr.length - 1];
      let vols = this.minuteVol.get(k);
      if (!vols) this.minuteVol.set(k, (vols = new Map()));

      if (!lastC || b > lastC.time) {
        if (lastC) this.emitClose(inst, tf, lastC);
        vols.clear();
        vols.set(c.time, c.volume);
        arr.push({ time: b, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
        if (arr.length > MAX_CANDLES) arr.splice(0, arr.length - MAX_CANDLES);
      } else if (b === lastC.time) {
        lastC.high = Math.max(lastC.high, c.high);
        lastC.low = Math.min(lastC.low, c.low);
        lastC.close = c.close;
        if (tf === 1) lastC.volume = Math.max(lastC.volume, c.volume);
        else {
          const prev = vols.get(c.time) ?? 0;
          const nv = Math.max(prev, c.volume);
          vols.set(c.time, nv);
          lastC.volume += nv - prev;
        }
      } else continue; // régi adat
      this.emit('update', inst, tf, { ...arr[arr.length - 1] });
    }
  }

  /** Időzítő alapú lezárás: ha a gyertya ideje lejárt és nem jött új adat. */
  closeExpired(nowMs: number, graceMs: number, filter?: (inst: string, tf: number) => boolean) {
    for (const [k, arr] of this.series) {
      const [inst, tfS] = k.split('|');
      const tf = Number(tfS);
      if (filter && !filter(inst, tf)) continue;
      const lastC = arr[arr.length - 1];
      if (lastC && nowMs >= (lastC.time + tf * 60) * 1000 + graceMs) this.emitClose(inst, tf, lastC);
    }
  }

  private emitClose(inst: string, tf: number, c: Candle) {
    const k = this.key(inst, tf);
    if ((this.lastClosed.get(k) ?? -1) >= c.time) return;
    this.lastClosed.set(k, c.time);
    this.emit('close', inst, tf, { ...c });
  }

  lastPrice(inst: string): LastPrice | null {
    return this.lastPrices.get(inst) ?? null;
  }

  allLastPrices(): Map<string, LastPrice> {
    return this.lastPrices;
  }

  /**
   * Az adott időpontban érvényes ár (az utolsó tick, ami <= ts).
   * `confirmed` igaz, ha már érkezett tick az időpont után is (tehát biztosan nem jön korábbi ár).
   */
  priceAt(inst: string, tsMs: number): { price: number; tickTime: number; confirmed: boolean } | null {
    const tk = this.ticks.get(inst);
    if (!tk?.length) return null;
    let lo = 0;
    let hi = tk.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (tk[mid].t <= tsMs) {
        idx = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    if (idx < 0) return null;
    return { price: tk[idx].p, tickTime: tk[idx].t, confirmed: idx < tk.length - 1 };
  }

  /** Változás %-ban az ~60 perccel korábbi 1 perces záróárhoz képest. */
  changePct(inst: string): number | null {
    const arr = this.get(inst, 1);
    const lp = this.lastPrices.get(inst);
    if (arr.length < 2 || !lp) return null;
    const target = Math.floor(lp.time / 1000) - 3600;
    const ref = arr.find((c) => c.time >= target) ?? arr[0];
    return ref.close ? ((lp.price - ref.close) / ref.close) * 100 : null;
  }

  clearInstrument(inst: string) {
    for (const k of [...this.series.keys()]) if (k.startsWith(inst + '|')) this.series.delete(k);
    this.ticks.delete(inst);
    this.lastPrices.delete(inst);
  }
}

export function mergeCandle(a: Candle, b: Candle): Candle {
  return {
    time: a.time,
    open: a.open,
    high: Math.max(a.high, b.high),
    low: Math.min(a.low, b.low),
    close: b.close,
    volume: Math.max(a.volume, b.volume),
  };
}
