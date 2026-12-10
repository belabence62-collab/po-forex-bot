// Adatforrás-kezelő: piaconként külön adatforrás, történeti betöltés, élő adat a gyertyatárolóba.
import { EventEmitter } from 'node:events';
import type { Candle, FeedStatus, Market } from '../../shared/types';
import { config } from '../config';
import { createLogger } from '../logger';
import { CandleStore } from './candleStore';
import { InstrumentService } from './instruments';
import { BinanceProvider } from './providers/binance';
import { OandaProvider } from './providers/oanda';
import { CustomOtcProvider, NoOtcProvider } from './providers/otc';
import { TwelveDataProvider } from './providers/twelvedata';
import { MarketDataProvider } from './providers/types';
import { YahooForexProvider } from './providers/yahoo';

const log = createLogger('feeds');
const HISTORY_LIMIT = 500;

class DisabledProvider extends MarketDataProvider {
  readonly id: string;
  readonly name = 'Kikapcsolva';
  readonly transport = 'none' as const;
  readonly disclaimer = 'Ehhez a piachoz nincs adatforrás kiválasztva (.env).';
  constructor(readonly market: Market) {
    super();
    this.id = `${market}-none`;
  }
  isConfigured() {
    return false;
  }
  providerSymbol(s: string) {
    return s;
  }
  async start() {
    this.setState('not_configured', 'Adatforrás kikapcsolva a .env fájlban');
  }
  async stop() {}
  async fetchHistory(): Promise<Candle[]> {
    throw new Error('Adatforrás kikapcsolva');
  }
}

export function createProvider(market: Market): MarketDataProvider {
  if (market === 'crypto') return config.cryptoProvider === 'binance' ? new BinanceProvider() : new DisabledProvider('crypto');
  if (market === 'otc') return config.otcProvider === 'custom-ws' ? new CustomOtcProvider() : new NoOtcProvider();
  switch (config.forexProvider) {
    case 'oanda':
      return new OandaProvider();
    case 'twelvedata':
      return new TwelveDataProvider();
    case 'yahoo':
      return new YahooForexProvider();
    default:
      return new DisabledProvider('forex');
  }
}

/**
 * Események: 'status' (FeedStatus[]), 'instruments' (változott a lista)
 */
export class FeedManager extends EventEmitter {
  readonly providers: Record<Market, MarketDataProvider>;
  private seeding = new Map<string, Promise<void>>();
  private seeded = new Set<string>();

  constructor(
    readonly store: CandleStore,
    private instruments: InstrumentService,
    providers?: Partial<Record<Market, MarketDataProvider>>,
  ) {
    super();
    this.providers = {
      forex: providers?.forex ?? createProvider('forex'),
      otc: providers?.otc ?? createProvider('otc'),
      crypto: providers?.crypto ?? createProvider('crypto'),
    };
    for (const [market, p] of Object.entries(this.providers) as [Market, MarketDataProvider][]) {
      p.on('m1', (symbol: string, c: Candle, ts: number) => this.store.applyM1(`${market}:${symbol}`, c, ts, p.name));
      p.on('status', () => this.emit('status', this.statuses()));
      p.on('instruments', async (symbols: string[]) => {
        if (await this.instruments.mergeDynamic(market, symbols)) this.emit('instruments');
      });
    }
  }

  provider(market: Market) {
    return this.providers[market];
  }

  statuses(): FeedStatus[] {
    return (Object.values(this.providers) as MarketDataProvider[]).map((p) => p.getStatus());
  }

  async start(analysisTfs: number[]) {
    for (const market of Object.keys(this.providers) as Market[]) {
      const p = this.providers[market];
      await p.setSymbols(this.instruments.enabled(market).map((i) => i.symbol));
      try {
        await p.start();
      } catch (e) {
        log.error(`${p.name} indítása sikertelen`, e);
      }
    }
    void this.seedAll(analysisTfs);
  }

  async stop() {
    for (const p of Object.values(this.providers)) await p.stop();
  }

  /** Engedélyezett instrumentumok frissítése az adatforrásoknál (pl. hozzáadás/törlés után) */
  async refreshSymbols(analysisTfs: number[]) {
    for (const market of Object.keys(this.providers) as Market[]) {
      await this.providers[market].setSymbols(this.instruments.enabled(market).map((i) => i.symbol));
    }
    void this.seedAll(analysisTfs);
  }

  async seedAll(tfs: number[]) {
    const jobs: (() => Promise<void>)[] = [];
    for (const inst of this.instruments.enabled()) {
      if (!this.providers[inst.market].isConfigured()) continue;
      for (const tf of new Set([1, ...tfs])) jobs.push(() => this.ensureSeries(inst.id, tf).catch(() => undefined));
    }
    // Párhuzamosság korlátozása, hogy ne terheljük túl az adatforrást
    const workers = Array.from({ length: 3 }, async () => {
      while (jobs.length) await jobs.shift()!();
    });
    await Promise.all(workers);
  }

  /** Biztosítja, hogy az adott idősáv történeti gyertyái be legyenek töltve. */
  ensureSeries(instrumentId: string, tf: number): Promise<void> {
    const key = `${instrumentId}|${tf}`;
    if (this.seeded.has(key)) return Promise.resolve();
    const inflight = this.seeding.get(key);
    if (inflight) return inflight;
    const inst = this.instruments.get(instrumentId);
    if (!inst) return Promise.reject(new Error('Ismeretlen instrumentum'));
    const p = this.providers[inst.market];
    const job = (async () => {
      try {
        const candles = await p.fetchHistory(inst.symbol, tf, HISTORY_LIMIT);
        this.store.seed(instrumentId, tf, candles);
        this.seeded.add(key);
        log.debug(`${instrumentId} M${tf}: ${candles.length} gyertya betöltve`);
      } catch (e) {
        // Ha nincs történeti adat (pl. egyedi OTC forrás), az élő adatból épül fel a sorozat
        if (!this.store.has(instrumentId, tf)) this.store.seed(instrumentId, tf, []);
        log.warn(`${instrumentId} M${tf} történeti adat nem tölthető`, e);
        throw e;
      } finally {
        this.seeding.delete(key);
      }
    })();
    this.seeding.set(key, job);
    return job;
  }

  forget(instrumentId: string) {
    for (const k of [...this.seeded]) if (k.startsWith(instrumentId + '|')) this.seeded.delete(k);
    this.store.clearInstrument(instrumentId);
  }

  /** Időzítő-alapú gyertyazárás türelmi ideje az adott piachoz (polling forrásnál hosszabb). */
  closeGraceMs(market: Market) {
    const p = this.providers[market];
    if (p.transport === 'polling') return config.yahoo.pollMs + 3000;
    return 3000;
  }

  /** Mennyi idő telhet el két ár között, hogy az ellenőrzés még megbízható legyen. */
  maxTickGapMs(market: Market) {
    const p = this.providers[market];
    if (p.transport === 'polling') return Math.max(30000, config.yahoo.pollMs * 2.5);
    return 60000;
  }
}
