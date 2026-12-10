// OTC adatforrások.
//
// FONTOS: A Pocket Option nem biztosít nyilvános, hivatalos API-t az OTC árfolyamaihoz.
// Az OTC árak a bróker saját, szintetikus árai – valódi Forex árfolyammal NEM helyettesíthetők.
// Ezért alapértelmezésben ("none") az OTC piac "nincs adatkapcsolat" állapotú: nincs grafikon és nincs jelzés.
//
// Ha rendelkezel engedélyezett OTC adatfolyammal, a "custom-ws" modul csatlakoztatja:
//   OTC_PROVIDER=custom-ws
//   OTC_WS_URL=wss://sajat-forras.example/otc
//   OTC_WS_TOKEN=...               (opcionális, Authorization: Bearer fejlécként megy)
//   OTC_HISTORY_URL=https://sajat-forras.example/history?symbol={symbol}&tf={tf}&limit={limit}  (opcionális)
//
// Elvárt WebSocket üzenetformátumok (JSON):
//   {"type":"tick","symbol":"EUR/USD OTC","price":1.08321,"time":1733822400123}
//   {"type":"candle","symbol":"EUR/USD OTC","candle":{"time":1733822400,"open":..,"high":..,"low":..,"close":..,"volume":0}}  (1 perces)
//   {"type":"instruments","symbols":["EUR/USD OTC","GBP/USD OTC", ...]}   (dinamikus instrumentumlista)
// A történeti végpont válasza: Candle[] JSON tömb (time UNIX mp-ben).
import WebSocket from 'ws';
import { aggregateCandles, normalizeCandles } from '../../../shared/candles';
import type { Candle } from '../../../shared/types';
import { config } from '../../config';
import { createLogger } from '../../logger';
import { Backoff, MarketDataProvider, TickAggregator, fetchJson } from './types';

const log = createLogger('otc');

export const OTC_NOT_AVAILABLE_MSG =
  'Nincs valódi OTC adatkapcsolat. A Pocket Option nem biztosít nyilvános OTC API-t, ezért OTC grafikon és jelzés nem érhető el. ' +
  'Valódi Forex árfolyam OTC-ként való használata hamis eredményt adna, ezért a rendszer ezt nem teszi.';

/** Nincs OTC forrás – őszintén jelzi, hogy nincs adat. */
export class NoOtcProvider extends MarketDataProvider {
  readonly id = 'otc-none';
  readonly name = 'Nincs OTC adatforrás';
  readonly market = 'otc' as const;
  readonly transport = 'none' as const;
  readonly disclaimer = OTC_NOT_AVAILABLE_MSG;
  isConfigured() {
    return false;
  }
  providerSymbol(symbol: string) {
    return symbol;
  }
  async start() {
    this.setState('not_configured', OTC_NOT_AVAILABLE_MSG);
  }
  async stop() {}
  async fetchHistory(): Promise<Candle[]> {
    throw new Error(OTC_NOT_AVAILABLE_MSG);
  }
  async validateSymbol() {
    return true; // listába felvehető, de adat nélkül marad
  }
}

/** Egyedi, felhasználó által biztosított (engedélyezett) OTC adatfolyam. */
export class CustomOtcProvider extends MarketDataProvider {
  readonly id = 'otc-custom';
  readonly name = config.otc.sourceName;
  readonly market = 'otc' as const;
  readonly transport = 'websocket' as const;
  readonly disclaimer = `OTC árak forrása: ${config.otc.sourceName}. Csak akkor egyezik a Pocket Option árfolyamával, ha a forrás ezt garantálja.`;

  private ws: WebSocket | null = null;
  private stopped = true;
  private backoff = new Backoff();
  private agg = new TickAggregator();
  private reconnectTimer: NodeJS.Timeout | null = null;

  isConfigured() {
    return !!config.otc.wsUrl;
  }
  providerSymbol(symbol: string) {
    return symbol;
  }

  async start() {
    if (!this.isConfigured()) return this.setState('not_configured', 'Hiányzó OTC_WS_URL a .env fájlban');
    this.stopped = false;
    this.connect();
  }

  async stop() {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.removeAllListeners();
    this.ws?.terminate();
    this.setState('disconnected', 'Leállítva');
  }

  private connect() {
    if (this.stopped) return;
    this.setState('connecting', 'Kapcsolódás az OTC adatforráshoz…');
    const headers: Record<string, string> = {};
    if (config.otc.token) headers.Authorization = `Bearer ${config.otc.token}`;
    const ws = new WebSocket(config.otc.wsUrl, { headers });
    this.ws = ws;
    ws.on('open', () => {
      this.backoff.reset();
      this.setState('connected', 'OTC adatfolyam élő');
      ws.send(JSON.stringify({ type: 'subscribe', symbols: [...this.symbols] }));
    });
    ws.on('message', (raw) => {
      let m: any;
      try {
        m = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (m.type === 'instruments' && Array.isArray(m.symbols)) {
        this.emit('instruments', m.symbols.map(String));
      } else if (m.type === 'tick' && this.symbols.has(m.symbol)) {
        const price = Number(m.price);
        const ts = Number(m.time);
        if (Number.isFinite(price) && price > 0 && Number.isFinite(ts)) this.emitM1(m.symbol, this.agg.update(m.symbol, price, ts), ts);
      } else if (m.type === 'candle' && this.symbols.has(m.symbol) && m.candle) {
        const c = normalizeCandles([m.candle])[0];
        if (c) this.emitM1(m.symbol, c, Number(m.time) || Date.now());
      }
    });
    ws.on('close', () => {
      if (this.stopped) return;
      const d = this.backoff.next();
      this.setState('disconnected', `OTC kapcsolat megszakadt – újra ${Math.round(d / 1000)} mp múlva`);
      this.reconnectTimer = setTimeout(() => this.connect(), d);
    });
    ws.on('error', (e) => {
      log.warn('OTC WebSocket hiba', e);
      this.setState('error', `OTC WebSocket hiba: ${e.message}`);
    });
  }

  async setSymbols(symbols: string[]) {
    this.symbols = new Set(symbols);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'subscribe', symbols }));
  }

  async fetchHistory(symbol: string, tf: number, limit: number): Promise<Candle[]> {
    if (!config.otc.historyUrl) return []; // csak élő adatból épül a grafikon
    const url = config.otc.historyUrl
      .replace('{symbol}', encodeURIComponent(symbol))
      .replace('{tf}', '1')
      .replace('{limit}', String(Math.min(5000, limit * tf)));
    const headers: Record<string, string> = {};
    if (config.otc.token) headers.Authorization = `Bearer ${config.otc.token}`;
    const m1 = normalizeCandles(await fetchJson(url, { headers }));
    return (tf === 1 ? m1 : aggregateCandles(m1, tf)).slice(-limit);
  }

  async validateSymbol() {
    return true;
  }
}
