// Yahoo Finance chart végpont – kulcs nélküli Forex adatforrás (lekérdezéses / polling).
// FIGYELEM: nem hivatalos, dokumentálatlan végpont; késhet, és bármikor megváltozhat.
// Pontosabb, valós idejű Forexhez használd az OANDA vagy Twelve Data modult (.env: FOREX_PROVIDER).
import { aggregateCandles, normalizeCandles } from '../../../shared/candles';
import type { Candle } from '../../../shared/types';
import { config } from '../../config';
import { createLogger } from '../../logger';
import { MarketDataProvider, fetchJson } from './types';

const log = createLogger('yahoo');
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36' };

export class YahooForexProvider extends MarketDataProvider {
  readonly id = 'yahoo';
  readonly name = 'Yahoo Finance';
  readonly market = 'forex' as const;
  readonly transport = 'polling' as const;
  readonly disclaimer =
    'Bankközi Forex árfolyam (Yahoo Finance, nem hivatalos végpont, néhány másodperc – perc késés lehetséges). A Pocket Option árfolyama ettől eltérhet.';

  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  private queue: string[] = [];
  private failures = 0;
  private lastOk = new Map<string, number>();

  isConfigured() {
    return true;
  }

  providerSymbol(symbol: string) {
    return `${symbol.replace(/\s|\//g, '').toUpperCase()}=X`;
  }

  async start() {
    this.stopped = false;
    this.setState('connecting', 'Lekérdezés indítása…');
    this.schedule(0);
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.setState('disconnected', 'Leállítva');
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), delay);
  }

  /** A szimbólumokat egyenletesen elosztva kérdezzük le, hogy egy szimbólum kb. pollMs-enként frissüljön. */
  private async tick() {
    if (this.stopped) return;
    const syms = [...this.symbols];
    if (!syms.length) {
      this.setState('disconnected', 'Nincs figyelt devizapár');
      return this.schedule(5000);
    }
    if (!this.queue.length) this.queue = syms;
    const sym = this.queue.shift()!;
    const gap = Math.max(400, Math.floor(config.yahoo.pollMs / syms.length));
    try {
      const now = Math.floor(Date.now() / 1000);
      const { candles, marketTime } = await this.fetchChartRaw(sym, '1m', now - 600, now);
      const lastC = candles[candles.length - 1];
      // Az ár időpontja a forrás által közölt utolsó kereskedési idő (nem a lekérdezés ideje)
      const priceTs = marketTime ? Math.min(Date.now(), marketTime * 1000) : (lastC?.time ?? now) * 1000;
      if (lastC) this.emitM1(sym, lastC, priceTs);
      this.failures = 0;
      this.lastOk.set(sym, Date.now());
      const fresh = [...this.lastOk.values()].filter((t) => Date.now() - t < config.yahoo.pollMs * 3).length;
      this.setState(
        fresh >= syms.length ? 'connected' : 'degraded',
        `Lekérdezés ~${Math.round(config.yahoo.pollMs / 1000)} mp-enként (${fresh}/${syms.length} pár friss)`,
      );
    } catch (e: any) {
      this.failures++;
      log.warn(`${sym} lekérdezés sikertelen`, e);
      this.setState(this.failures > syms.length ? 'error' : 'degraded', `Lekérdezési hiba: ${e.message ?? e}`);
    }
    this.schedule(this.failures > syms.length ? 10000 : gap);
  }

  private async fetchChart(symbol: string, interval: string, period1: number, period2: number): Promise<Candle[]> {
    return (await this.fetchChartRaw(symbol, interval, period1, period2)).candles;
  }

  private async fetchChartRaw(
    symbol: string,
    interval: string,
    period1: number,
    period2: number,
  ): Promise<{ candles: Candle[]; marketTime: number | null }> {
    const url = `${config.yahoo.baseUrl}/v8/finance/chart/${encodeURIComponent(this.providerSymbol(symbol))}?interval=${interval}&period1=${period1}&period2=${period2}&includePrePost=false`;
    const json = await fetchJson(url, { headers: HEADERS });
    const r = json?.chart?.result?.[0];
    if (!r) throw new Error(json?.chart?.error?.description ?? 'Üres válasz');
    const ts: number[] = r.timestamp ?? [];
    const q = r.indicators?.quote?.[0] ?? {};
    const out: Candle[] = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q.open?.[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const c = q.close?.[i];
      if ([o, h, l, c].some((v) => v == null)) continue;
      out.push({ time: ts[i], open: o, high: Math.max(h, o, c), low: Math.min(l, o, c), close: c, volume: Number(q.volume?.[i] ?? 0) });
    }
    const mt = Number(r.meta?.regularMarketTime);
    return { candles: normalizeCandles(out), marketTime: Number.isFinite(mt) && mt > 0 ? mt : null };
  }

  async fetchHistory(symbol: string, tf: number, limit: number): Promise<Candle[]> {
    const now = Math.floor(Date.now() / 1000);
    // 1 perces adat legfeljebb ~7 napra visszamenőleg érhető el; 5 és 15 perces natív.
    if (tf === 5 || tf === 15) {
      const c = await this.fetchChart(symbol, `${tf}m`, now - limit * tf * 60 * 3, now);
      return c.slice(-limit);
    }
    const span = Math.min(7 * 86400 - 600, limit * tf * 60 * 3 + 3 * 86400);
    const m1 = await this.fetchChart(symbol, '1m', now - span, now);
    return (tf === 1 ? m1 : aggregateCandles(m1, tf)).slice(-limit);
  }
}
