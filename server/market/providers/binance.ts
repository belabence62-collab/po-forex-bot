// Binance nyilvános piaci adatok: REST (korábbi gyertyák) + WebSocket (élő 1 perces gyertyák).
// Nem igényel API kulcsot. Alapértelmezés: data-api.binance.vision / data-stream.binance.vision (csak piaci adat).
import WebSocket from 'ws';
import { aggregateCandles, normalizeCandles } from '../../../shared/candles';
import type { Candle } from '../../../shared/types';
import { config } from '../../config';
import { createLogger } from '../../logger';
import { Backoff, MarketDataProvider, fetchJson } from './types';

const log = createLogger('binance');
const NATIVE: Record<number, string> = { 1: '1m', 3: '3m', 5: '5m', 15: '15m', 30: '30m', 60: '1h' };

export class BinanceProvider extends MarketDataProvider {
  readonly id = 'binance';
  readonly name = 'Binance';
  readonly market = 'crypto' as const;
  readonly transport = 'websocket' as const;
  readonly disclaimer = `Binance spot árfolyam (${config.binance.quote} jegyzés USD-ként megjelenítve). A Pocket Option saját kripto árfolyama ettől eltérhet.`;

  private ws: WebSocket | null = null;
  private backoff = new Backoff();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  private stopped = true;
  private bySymbol = new Map<string, string>(); // BTCUSDT -> BTC/USD

  isConfigured() {
    return true;
  }

  providerSymbol(symbol: string): string {
    const [base, quote] = symbol.replace(/\s+/g, '').toUpperCase().split('/');
    const q = !quote || quote === 'USD' ? config.binance.quote : quote;
    return `${base}${q}`;
  }

  async setSymbols(symbols: string[]) {
    const before = [...this.symbols].sort().join(',');
    this.symbols = new Set(symbols);
    this.bySymbol = new Map(symbols.map((s) => [this.providerSymbol(s), s]));
    if (!this.stopped && before !== [...this.symbols].sort().join(',')) this.reconnect(0);
  }

  async start() {
    this.stopped = false;
    this.connect();
    this.watchdog = setInterval(() => {
      if (this.state === 'connected' && this.lastDataAt && Date.now() - this.lastDataAt > 60000) {
        log.warn('Nincs adat 60 mp óta – újracsatlakozás');
        this.reconnect(0);
      }
    }, 15000);
  }

  async stop() {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.watchdog) clearInterval(this.watchdog);
    this.ws?.removeAllListeners();
    this.ws?.terminate();
    this.ws = null;
    this.setState('disconnected', 'Leállítva');
  }

  private reconnect(delay: number) {
    if (this.stopped) return;
    this.ws?.removeAllListeners();
    this.ws?.terminate();
    this.ws = null;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private connect() {
    if (this.stopped) return;
    if (!this.symbols.size) {
      this.setState('disconnected', 'Nincs figyelt kriptovaluta');
      return;
    }
    const streams = [...this.bySymbol.keys()].map((s) => `${s.toLowerCase()}@kline_1m`).join('/');
    const url = `${config.binance.wsUrl}/stream?streams=${streams}`;
    this.setState('connecting', 'Kapcsolódás a Binance WebSockethez…');
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.on('open', () => {
      this.backoff.reset();
      this.setState('connected', `WebSocket élő adat (${this.symbols.size} instrumentum)`);
      log.info(`WebSocket kapcsolódva (${this.symbols.size} stream)`);
    });
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        const d = msg.data ?? msg;
        if (d?.e !== 'kline' || !d.k) return;
        const sym = this.bySymbol.get(String(d.s).toUpperCase());
        if (!sym) return;
        const k = d.k;
        const candle: Candle = {
          time: Math.floor(Number(k.t) / 1000),
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v),
        };
        this.emitM1(sym, candle, Number(d.E) || Date.now());
      } catch (e) {
        log.warn('Hibás üzenet', e);
      }
    });
    ws.on('close', () => {
      if (this.stopped) return;
      const d = this.backoff.next();
      this.setState('disconnected', `Kapcsolat megszakadt – újracsatlakozás ${Math.round(d / 1000)} mp múlva`);
      this.reconnect(d);
    });
    ws.on('error', (err) => {
      log.warn('WebSocket hiba', err);
      this.setState('error', `WebSocket hiba: ${err.message}`);
    });
  }

  async fetchHistory(symbol: string, tf: number, limit: number): Promise<Candle[]> {
    const ps = this.providerSymbol(symbol);
    if (NATIVE[tf]) return this.fetchKlines(ps, NATIVE[tf], Math.min(limit, 1000));
    // Nem natív időtáv (pl. 2 perc): 1 perces gyertyákból aggregálunk
    const m1 = await this.fetchKlines(ps, '1m', Math.min(1000, limit * tf));
    return aggregateCandles(m1, tf).slice(-limit);
  }

  private async fetchKlines(ps: string, interval: string, limit: number): Promise<Candle[]> {
    const url = `${config.binance.restUrl}/api/v3/klines?symbol=${encodeURIComponent(ps)}&interval=${interval}&limit=${limit}`;
    const rows = await fetchJson(url);
    if (!Array.isArray(rows)) throw new Error('Váratlan Binance válasz');
    this.lastDataAt = Date.now();
    return normalizeCandles(
      rows.map((r: any[]) => ({
        time: Math.floor(Number(r[0]) / 1000),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[5]),
      })),
    );
  }
}
