// Cserélhető adatforrás-modul interfész.
import { EventEmitter } from 'node:events';
import type { Candle, FeedState, FeedStatus, Market } from '../../../shared/types';

/**
 * Minden adatforrás az alábbi eseményeket bocsátja ki:
 *  - 'm1'     (symbol: string, candle: Candle, tsMs: number)  – 1 perces gyertya frissítése (élő)
 *  - 'status' (status: FeedStatus)
 *  - 'instruments' (symbols: string[]) – dinamikus instrumentumlista (pl. OTC forrásból)
 */
export abstract class MarketDataProvider extends EventEmitter {
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly market: Market;
  abstract readonly transport: FeedStatus['transport'];
  abstract readonly disclaimer: string;

  protected state: FeedState = 'disconnected';
  protected message = '';
  protected lastDataAt: number | null = null;
  protected symbols = new Set<string>();

  /** Az adatforrás be van-e állítva (pl. megvan-e az API kulcs) */
  abstract isConfigured(): boolean;
  /** Kapcsolódás és feliratkozás a megadott szimbólumokra */
  abstract start(): Promise<void>;
  abstract stop(): Promise<void>;
  /** Korábbi gyertyák letöltése (REST). tf percben. */
  abstract fetchHistory(symbol: string, tf: number, limit: number): Promise<Candle[]>;
  /** Szimbólum lista frissítése futás közben */
  async setSymbols(symbols: string[]): Promise<void> {
    this.symbols = new Set(symbols);
  }
  /** Ellenőrzi, hogy a szimbólum érvényes-e a forrásnál (hozzáadáskor) */
  async validateSymbol(symbol: string): Promise<boolean> {
    try {
      const h = await this.fetchHistory(symbol, 1, 5);
      return h.length > 0;
    } catch {
      return false;
    }
  }
  /** A forrás szerinti azonosító (pl. BTCUSDT) */
  abstract providerSymbol(symbol: string): string;

  getStatus(): FeedStatus {
    return {
      providerId: this.id,
      providerName: this.name,
      market: this.market,
      state: this.state,
      message: this.message,
      lastDataAt: this.lastDataAt,
      transport: this.transport,
      disclaimer: this.disclaimer,
      instrumentCount: this.symbols.size,
    };
  }

  protected setState(state: FeedState, message = '') {
    const changed = state !== this.state || message !== this.message;
    this.state = state;
    this.message = message;
    if (changed) this.emit('status', this.getStatus());
  }

  protected emitM1(symbol: string, candle: Candle, tsMs: number) {
    this.lastDataAt = Date.now();
    this.emit('m1', symbol, candle, tsMs);
  }
}

/** Exponenciális visszalépés az újracsatlakozáshoz */
export class Backoff {
  private attempt = 0;
  constructor(private baseMs = 1000, private maxMs = 30000) {}
  next(): number {
    const d = Math.min(this.maxMs, this.baseMs * 2 ** this.attempt);
    this.attempt++;
    return d + Math.floor(Math.random() * 250);
  }
  reset() {
    this.attempt = 0;
  }
}

/** Tick → 1 perces gyertya aggregátor (stream/tick alapú forrásokhoz) */
export class TickAggregator {
  private current = new Map<string, Candle>();
  update(symbol: string, price: number, tsMs: number, volume = 1): Candle {
    const t = Math.floor(tsMs / 60000) * 60;
    let c = this.current.get(symbol);
    if (!c || c.time !== t) {
      if (c && t < c.time) return c; // késve érkező régi tick – figyelmen kívül hagyjuk
      c = { time: t, open: price, high: price, low: price, close: price, volume: 0 };
      this.current.set(symbol, c);
    }
    c.high = Math.max(c.high, price);
    c.low = Math.min(c.low, price);
    c.close = price;
    c.volume += volume;
    return { ...c };
  }
}

export async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    return JSON.parse(text);
  } finally {
    clearTimeout(t);
  }
}
