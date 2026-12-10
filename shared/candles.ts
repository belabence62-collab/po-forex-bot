// Gyertya-segédfüggvények: időtáv-igazítás, aggregálás, piaci nyitvatartás, árformázás.
import type { Candle, Market } from './types';

/** A gyertya kezdőidőpontja (UNIX mp) az adott időtávban, UTC-hez igazítva. */
export function bucketStart(timeSec: number, tfMin: number): number {
  const s = tfMin * 60;
  return Math.floor(timeSec / s) * s;
}

/** Alacsonyabb időtávú gyertyák összevonása magasabb időtávra. A bemenetnek időrendben kell lennie. */
export function aggregateCandles(candles: Candle[], tfMin: number): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const b = bucketStart(c.time, tfMin);
    const lastC = out[out.length - 1];
    if (lastC && lastC.time === b) {
      lastC.high = Math.max(lastC.high, c.high);
      lastC.low = Math.min(lastC.low, c.low);
      lastC.close = c.close;
      lastC.volume += c.volume;
    } else {
      out.push({ time: b, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
    }
  }
  return out;
}

/** Ellenőrzi, hogy a gyertya értelmes (véges, pozitív árak, high>=low). */
export function isValidCandle(c: Candle | null | undefined): c is Candle {
  if (!c) return false;
  const vals = [c.open, c.high, c.low, c.close];
  if (!vals.every((v) => Number.isFinite(v) && v > 0)) return false;
  if (!Number.isFinite(c.time) || c.time <= 0) return false;
  if (c.high < Math.max(c.open, c.close) - 1e-12) return false;
  if (c.low > Math.min(c.open, c.close) + 1e-12) return false;
  return true;
}

/** Időrendbe teszi és duplikátummentesíti (az utolsó előfordulás nyer). */
export function normalizeCandles(candles: Candle[]): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of candles) if (isValidCandle(c)) map.set(c.time, { ...c, volume: Number.isFinite(c.volume) ? c.volume : 0 });
  return [...map.values()].sort((a, b) => a.time - b.time);
}

/**
 * A valódi Forex piac nyitvatartása (közelítés): vasárnap 22:00 UTC – péntek 22:00 UTC.
 * Ünnepnapokat nem kezel; a tényleges adatfolyam frissessége mindig külön ellenőrzött.
 */
export function isForexOpen(nowMs: number): boolean {
  const d = new Date(nowMs);
  const day = d.getUTCDay();
  const h = d.getUTCHours();
  if (day === 6) return false;
  if (day === 5 && h >= 22) return false;
  if (day === 0 && h < 22) return false;
  return true;
}

export function marketHours(market: Market, nowMs: number): { open: boolean; label: string } {
  if (market === 'crypto') return { open: true, label: 'Nyitva (24/7)' };
  if (market === 'forex') return isForexOpen(nowMs) ? { open: true, label: 'Nyitva' } : { open: false, label: 'Zárva (hétvége)' };
  return { open: true, label: 'Adatforrás-függő' };
}

/** Javasolt tizedesjegyek száma az ár nagysága és a piac alapján. */
export function pricePrecision(market: Market, symbol: string, price: number | null | undefined): number {
  if (market !== 'crypto') return symbol.toUpperCase().includes('JPY') ? 3 : 5;
  if (!price || !Number.isFinite(price)) return 2;
  if (price >= 1000) return 2;
  if (price >= 10) return 3;
  if (price >= 1) return 4;
  if (price >= 0.01) return 5;
  return 8;
}

export function formatPrice(market: Market, symbol: string, price: number | null | undefined): string {
  if (price == null || !Number.isFinite(price)) return '—';
  return price.toFixed(pricePrecision(market, symbol, price));
}
