// Twelve Data – Forex adatforrás API kulccsal (TWELVEDATA_API_KEY).
// Élő adat WebSocketen (ha a csomagod tartalmazza), egyébként automatikus visszaesés REST lekérdezésre.
import WebSocket from 'ws';
import { aggregateCandles, normalizeCandles } from '../../../shared/candles';
import type { Candle } from '../../../shared/types';
import { config } from '../../config';
import { createLogger } from '../../logger';
import { Backoff, MarketDataProvider, TickAggregator, fetchJson } from './types';

const log = createLogger('twelvedata');
const NATIVE: Record<number, string> = { 1: '1min', 5: '5min', 15: '15min' };

export class TwelveDataProvider extends MarketDataProvider {
  readonly id = 'twelvedata';
  readonly name = 'Twelve Data';
  readonly market = 'forex' as const;
  readonly transport = 'websocket' as const;
  readonly disclaimer = 'Twelve Data Forex árfolyam. Az ingyenes csomag kreditkorlátos; a Pocket Option árfolyama ettől eltérhet.';

  private ws: WebSocket | null = null;
  private stopped = true;
  private backoff = new Backoff(2000, 60000);
  private agg = new TickAggregator();
  private heartbeat: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private mode: 'ws' | 'poll' = 'ws';

  isConfigured() {
    return !!config.twelvedata.apiKey;
  }

  providerSymbol(symbol: string) {
    return symbol.replace(/\s/g, '').toUpperCase();
  }

  async setSymbols(symbols: string[]) {
    const before = [...this.symbols].sort().join(',');
    this.symbols = new Set(symbols);
    if (!this.stopped && before !== [...this.symbols].sort().join(',')) this.reconnect(0);
  }

  async start() {
    if (!this.isConfigured()) {
      this.setState('not_configured', 'Hiányzó TWELVEDATA_API_KEY a .env fájlban');
      return;
    }
    this.stopped = false;
    this.connect();
  }

  async stop() {
    this.stopped = true;
    this.cleanup();
    this.setState('disconnected', 'Leállítva');
  }

  private cleanup() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.removeAllListeners();
    this.ws?.terminate();
    this.ws = null;
  }

  private reconnect(delay: number) {
    this.cleanup();
    if (this.stopped) return;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private connect() {
    if (this.stopped) return;
    if (!this.symbols.size) return this.setState('disconnected', 'Nincs figyelt devizapár');
    if (this.mode === 'poll') return this.poll();
    this.setState('connecting', 'Kapcsolódás a Twelve Data WebSockethez…');
    const ws = new WebSocket(`${config.twelvedata.wsUrl}?apikey=${encodeURIComponent(config.twelvedata.apiKey)}`);
    this.ws = ws;
    ws.on('open', () => {
      ws.send(JSON.stringify({ action: 'subscribe', params: { symbols: [...this.symbols].map((s) => this.providerSymbol(s)).join(',') } }));
      this.heartbeat = setInterval(() => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ action: 'heartbeat' })), 10000);
    });
    ws.on('message', (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.event === 'subscribe-status') {
        if (msg.status === 'ok' && (msg.success?.length ?? 0) > 0) {
          this.backoff.reset();
          this.setState('connected', `WebSocket élő adat (${msg.success.length} pár)`);
        } else {
          log.warn('WebSocket feliratkozás sikertelen – REST lekérdezésre váltás', msg);
          this.mode = 'poll';
          this.reconnect(0);
        }
      } else if (msg.event === 'price') {
        const sym = [...this.symbols].find((s) => this.providerSymbol(s) === msg.symbol);
        const price = Number(msg.price);
        const ts = Number(msg.timestamp) * 1000;
        if (!sym || !Number.isFinite(price) || !Number.isFinite(ts)) return;
        this.emitM1(sym, this.agg.update(sym, price, ts), ts);
      }
    });
    ws.on('close', () => {
      if (this.stopped) return;
      const d = this.backoff.next();
      this.setState('disconnected', `Kapcsolat megszakadt – újra ${Math.round(d / 1000)} mp múlva`);
      this.reconnect(d);
    });
    ws.on('error', (e) => this.setState('error', `WebSocket hiba: ${e.message}`));
  }

  /** REST visszaesés: az összes pár utolsó 1 perces gyertyája egy kérésben, pollMs-enként. */
  private async poll() {
    if (this.stopped) return;
    const syms = [...this.symbols];
    try {
      const list = syms.map((s) => this.providerSymbol(s)).join(',');
      const json = await fetchJson(
        `${config.twelvedata.restUrl}/time_series?symbol=${encodeURIComponent(list)}&interval=1min&outputsize=2&timezone=UTC&apikey=${encodeURIComponent(config.twelvedata.apiKey)}`,
      );
      for (const s of syms) {
        const entry = syms.length === 1 ? json : json[this.providerSymbol(s)];
        const v = entry?.values?.[0];
        if (!v) continue;
        const c = this.parseValue(v);
        if (c) this.emitM1(s, c, Date.now());
      }
      this.setState('degraded', `REST lekérdezés ${Math.round(config.twelvedata.pollMs / 1000)} mp-enként (WebSocket nem elérhető a csomagban)`);
    } catch (e: any) {
      this.setState('error', `Lekérdezési hiba: ${e.message ?? e}`);
    }
    this.pollTimer = setTimeout(() => this.poll(), config.twelvedata.pollMs);
  }

  private parseValue(v: any): Candle | null {
    const t = Date.parse(String(v.datetime).replace(' ', 'T') + 'Z');
    if (!Number.isFinite(t)) return null;
    return { time: Math.floor(t / 1000), open: +v.open, high: +v.high, low: +v.low, close: +v.close, volume: Number(v.volume ?? 0) };
  }

  async fetchHistory(symbol: string, tf: number, limit: number): Promise<Candle[]> {
    if (!this.isConfigured()) throw new Error('Twelve Data nincs beállítva');
    const interval = NATIVE[tf] ?? '1min';
    const size = NATIVE[tf] ? limit : Math.min(5000, limit * tf);
    const json = await fetchJson(
      `${config.twelvedata.restUrl}/time_series?symbol=${encodeURIComponent(this.providerSymbol(symbol))}&interval=${interval}&outputsize=${size}&timezone=UTC&apikey=${encodeURIComponent(config.twelvedata.apiKey)}`,
    );
    if (json.status === 'error') throw new Error(json.message);
    const candles = normalizeCandles((json.values ?? []).map((v: any) => this.parseValue(v)).filter(Boolean));
    return NATIVE[tf] ? candles : aggregateCandles(candles, tf).slice(-limit);
  }
}
