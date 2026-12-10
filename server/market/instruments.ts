// Instrumentumok kezelése: alapértelmezett listák, felhasználói bővítés, adatbázisban tárolva.
import type { Instrument, Market } from '../../shared/types';
import type { Store } from '../db/store';

export const DEFAULT_INSTRUMENTS: Record<Market, string[]> = {
  forex: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD', 'USD/CAD', 'EUR/JPY', 'GBP/JPY', 'USD/CHF', 'EUR/GBP', 'AUD/JPY'],
  otc: [
    'EUR/USD OTC', 'GBP/USD OTC', 'USD/JPY OTC', 'AUD/USD OTC', 'EUR/JPY OTC',
    'GBP/JPY OTC', 'EUR/GBP OTC', 'AUD/CAD OTC', 'AUD/CHF OTC', 'GBP/AUD OTC',
  ],
  crypto: ['BTC/USD', 'ETH/USD', 'LTC/USD', 'XRP/USD', 'SOL/USD', 'DOGE/USD', 'ADA/USD'],
};

export const instrumentId = (market: Market, symbol: string) => `${market}:${symbol}`;

/** Szimbólum egységesítése: "eurusd" -> "EUR/USD", "btc-usd" -> "BTC/USD", OTC esetén " OTC" utótag. */
export function normalizeSymbol(market: Market, raw: string): string | null {
  let s = raw.trim().toUpperCase().replace(/\s+OTC$/, '').replace(/[-_\s]/g, '/');
  s = s.replace(/\/+/g, '/');
  if (!s.includes('/')) {
    if (market === 'crypto') {
      const m = s.match(/^([A-Z0-9]{2,10}?)(USDT|USD|EUR|BTC)?$/);
      if (!m) return null;
      s = `${m[1]}/${m[2] === 'USDT' || !m[2] ? 'USD' : m[2]}`;
    } else {
      if (!/^[A-Z]{6}$/.test(s)) return null;
      s = `${s.slice(0, 3)}/${s.slice(3)}`;
    }
  }
  const [a, b] = s.split('/');
  if (!a || !b) return null;
  if (market !== 'crypto' && !(/^[A-Z]{3}$/.test(a) && /^[A-Z]{3}$/.test(b))) return null;
  if (market === 'crypto' && !(/^[A-Z0-9]{2,10}$/.test(a) && /^[A-Z]{3,4}$/.test(b))) return null;
  const pair = `${a}/${b === 'USDT' ? 'USD' : b}`;
  return market === 'otc' ? `${pair} OTC` : pair;
}

export class InstrumentService {
  private items = new Map<string, Instrument>();
  constructor(private store: Store) {}

  async init() {
    const saved = await this.store.listInstruments();
    if (!saved.length) {
      for (const market of Object.keys(DEFAULT_INSTRUMENTS) as Market[]) {
        DEFAULT_INSTRUMENTS[market].forEach((symbol, idx) => {
          const inst: Instrument = { id: instrumentId(market, symbol), market, symbol, enabled: true, custom: false, sort: idx };
          this.items.set(inst.id, inst);
        });
      }
      for (const i of this.items.values()) await this.store.upsertInstrument(i);
    } else {
      for (const i of saved) this.items.set(i.id, i);
    }
  }

  list(): Instrument[] {
    return [...this.items.values()].sort((a, b) => a.market.localeCompare(b.market) || a.sort - b.sort);
  }
  get(id: string) {
    return this.items.get(id);
  }
  enabled(market?: Market) {
    return this.list().filter((i) => i.enabled && (!market || i.market === market));
  }

  async add(market: Market, symbol: string): Promise<Instrument> {
    const id = instrumentId(market, symbol);
    const existing = this.items.get(id);
    if (existing) {
      existing.enabled = true;
      await this.store.upsertInstrument(existing);
      return existing;
    }
    const sort = Math.max(-1, ...this.list().filter((i) => i.market === market).map((i) => i.sort)) + 1;
    const inst: Instrument = { id, market, symbol, enabled: true, custom: true, sort };
    this.items.set(id, inst);
    await this.store.upsertInstrument(inst);
    return inst;
  }

  async setEnabled(id: string, enabled: boolean) {
    const i = this.items.get(id);
    if (!i) throw new Error('Ismeretlen instrumentum');
    i.enabled = enabled;
    await this.store.upsertInstrument(i);
    return i;
  }

  async remove(id: string) {
    const i = this.items.get(id);
    if (!i) throw new Error('Ismeretlen instrumentum');
    this.items.delete(id);
    await this.store.deleteInstrument(id);
  }

  /** Dinamikus OTC lista (pl. az OTC forrás által küldött instrumentumok) – csak hozzáad, nem töröl. */
  async mergeDynamic(market: Market, symbols: string[]) {
    let changed = false;
    for (const raw of symbols) {
      const s = normalizeSymbol(market, raw);
      if (!s || this.items.has(instrumentId(market, s))) continue;
      const sort = Math.max(-1, ...this.list().filter((i) => i.market === market).map((i) => i.sort)) + 1;
      const inst: Instrument = { id: instrumentId(market, s), market, symbol: s, enabled: false, custom: false, sort };
      this.items.set(inst.id, inst);
      await this.store.upsertInstrument(inst);
      changed = true;
    }
    return changed;
  }
}
