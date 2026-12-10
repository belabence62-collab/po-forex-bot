// OANDA v20 REST + Streaming API – ajánlott, valós idejű Forex adatforrás.
// Ingyenes demo (practice) fiókkal is működik: OANDA_API_KEY + OANDA_ACCOUNT_ID a .env fájlban.
import { aggregateCandles, normalizeCandles } from '../../../shared/candles';
import type { Candle } from '../../../shared/types';
import { config } from '../../config';
import { createLogger } from '../../logger';
import { Backoff, MarketDataProvider, TickAggregator, fetchJson } from './types';

const log = createLogger('oanda');
const NATIVE: Record<number, string> = { 1: 'M1', 2: 'M2', 5: 'M5', 15: 'M15' };

export class OandaProvider extends MarketDataProvider {
  readonly id = 'oanda';
  readonly name = 'OANDA v20';
  readonly market = 'forex' as const;
  readonly transport = 'stream' as const;
  readonly disclaimer = 'OANDA élő bid/ask középárfolyam (tick volumen). A Pocket Option árfolyama ettől kis mértékben eltérhet.';

  private stopped = true;
  private abort: AbortController | null = null;
  private backoff = new Backoff();
  private agg = new TickAggregator();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private lastHeartbeat = 0;
  private watchdog: NodeJS.Timeout | null = null;

  private get rest() {
    return config.oanda.env === 'live' ? 'https://api-fxtrade.oanda.com' : 'https://api-fxpractice.oanda.com';
  }
  private get stream() {
    return config.oanda.env === 'live' ? 'https://stream-fxtrade.oanda.com' : 'https://stream-fxpractice.oanda.com';
  }
  private get headers() {
    return { Authorization: `Bearer ${config.oanda.apiKey}`, 'Accept-Datetime-Format': 'UNIX' };
  }

  isConfigured() {
    return !!config.oanda.apiKey && !!config.oanda.accountId;
  }

  providerSymbol(symbol: string) {
    return symbol.replace(/\s/g, '').toUpperCase().replace('/', '_');
  }

  async setSymbols(symbols: string[]) {
    const before = [...this.symbols].sort().join(',');
    this.symbols = new Set(symbols);
    if (!this.stopped && before !== [...this.symbols].sort().join(',')) this.restart(0);
  }

  async start() {
    if (!this.isConfigured()) {
      this.setState('not_configured', 'Hiányzó OANDA_API_KEY / OANDA_ACCOUNT_ID a .env fájlban');
      return;
    }
    this.stopped = false;
    this.connect();
    this.watchdog = setInterval(() => {
      if (this.state === 'connected' && Date.now() - this.lastHeartbeat > 30000) {
        log.warn('Nincs heartbeat 30 mp óta – újracsatlakozás');
        this.restart(0);
      }
    }, 10000);
  }

  async stop() {
    this.stopped = true;
    this.abort?.abort();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.watchdog) clearInterval(this.watchdog);
    this.setState('disconnected', 'Leállítva');
  }

  private restart(delay: number) {
    this.abort?.abort();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.stopped) return;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private async connect() {
    if (this.stopped) return;
    if (!this.symbols.size) return this.setState('disconnected', 'Nincs figyelt devizapár');
    const instruments = [...this.symbols].map((s) => this.providerSymbol(s)).join(',');
    const url = `${this.stream}/v3/accounts/${config.oanda.accountId}/pricing/stream?instruments=${instruments}`;
    this.abort = new AbortController();
    this.setState('connecting', 'Kapcsolódás az OANDA streamhez…');
    try {
      const res = await fetch(url, { headers: this.headers, signal: this.abort.signal });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      this.backoff.reset();
      this.lastHeartbeat = Date.now();
      this.setState('connected', `Élő stream (${this.symbols.size} devizapár)`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (line) this.handleLine(line);
        }
      }
      throw new Error('A stream lezárult');
    } catch (e: any) {
      if (this.stopped) return;
      const d = this.backoff.next();
      log.warn('Stream hiba', e);
      this.setState('disconnected', `Kapcsolat megszakadt (${e.message ?? e}) – újra ${Math.round(d / 1000)} mp múlva`);
      this.restart(d);
    }
  }

  private handleLine(line: string) {
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.type === 'HEARTBEAT') {
      this.lastHeartbeat = Date.now();
      return;
    }
    if (msg.type !== 'PRICE') return;
    this.lastHeartbeat = Date.now();
    const bid = Number(msg.bids?.[0]?.price);
    const ask = Number(msg.asks?.[0]?.price);
    if (!Number.isFinite(bid) || !Number.isFinite(ask)) return;
    const mid = (bid + ask) / 2;
    const ts = msg.time && /^\d+(\.\d+)?$/.test(String(msg.time)) ? Number(msg.time) * 1000 : Date.parse(msg.time);
    const sym = [...this.symbols].find((s) => this.providerSymbol(s) === msg.instrument);
    if (!sym || !Number.isFinite(ts)) return;
    const candle = this.agg.update(sym, mid, ts);
    this.emitM1(sym, candle, ts);
  }

  async fetchHistory(symbol: string, tf: number, limit: number): Promise<Candle[]> {
    if (!this.isConfigured()) throw new Error('OANDA nincs beállítva');
    const inst = this.providerSymbol(symbol);
    const gran = NATIVE[tf];
    const count = gran ? Math.min(limit, 5000) : Math.min(5000, limit * tf);
    const url = `${this.rest}/v3/instruments/${inst}/candles?granularity=${gran ?? 'M1'}&count=${count}&price=M`;
    const json = await fetchJson(url, { headers: this.headers });
    const candles = normalizeCandles(
      (json.candles ?? []).map((c: any) => ({
        time: /^\d+(\.\d+)?$/.test(String(c.time)) ? Math.floor(Number(c.time)) : Math.floor(Date.parse(c.time) / 1000),
        open: Number(c.mid?.o),
        high: Number(c.mid?.h),
        low: Number(c.mid?.l),
        close: Number(c.mid?.c),
        volume: Number(c.volume ?? 0),
      })),
    );
    return gran ? candles : aggregateCandles(candles, tf).slice(-limit);
  }
}
