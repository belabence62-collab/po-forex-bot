// Jelzésmotor: piacfigyelés START/STOP, elemzés gyertyazáráskor, jelzések létrehozása és ellenőrzése.
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { isForexOpen } from '../../shared/candles';
import type { AnalysisSnapshot, AppSettings, Candle, EngineStatus, Market, Signal } from '../../shared/types';
import { config } from '../config';
import type { Store } from '../db/store';
import { createLogger } from '../logger';
import type { FeedManager } from '../market/feedManager';
import type { InstrumentService } from '../market/instruments';
import { analyze } from './analyzer';

const log = createLogger('engine');
/** Ennyi idő után, ha a lejárati ár nem állapítható meg megbízhatóan, a jelzés "Lejárt" (nem ellenőrizhető). */
const EVAL_TIMEOUT_MS = 3 * 60 * 1000;
const ANALYSIS_WINDOW = 400;

/**
 * Események:
 *  - 'signal' (Signal)          új jelzés
 *  - 'signalUpdate' (Signal)    eredmény / állapotváltozás
 *  - 'analysis' (AnalysisSnapshot)
 *  - 'status' (EngineStatus)
 */
export class SignalEngine extends EventEmitter {
  private running = false;
  private startedAt: number | null = null;
  private markets: Record<Market, boolean> = { forex: true, otc: true, crypto: true };
  private active = new Map<string, Signal>();
  private lastSignalEnd = new Map<string, number>();
  private snapshots = new Map<string, AnalysisSnapshot>();
  private lastAnalysisAt: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private evaluating = false;

  constructor(
    private store: Store,
    private feeds: FeedManager,
    private instruments: InstrumentService,
    private getSettings: () => AppSettings,
  ) {
    super();
    this.feeds.store.on('close', (inst: string, tf: number, candle: Candle) => {
      this.onCandleClose(inst, tf, candle).catch((e) => log.error('Elemzési hiba', e));
    });
  }

  async init() {
    for (const s of await this.store.activeSignals()) this.active.set(s.id, s);
    const saved = await this.store.getSetting<{ running: boolean; markets: Record<Market, boolean> }>('engine');
    if (saved?.markets) this.markets = saved.markets;
    this.timer = setInterval(() => this.tick(), 1000);
    if (saved?.running && this.getSettings().autoStart) await this.start(this.markets);
  }

  shutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async start(markets?: Record<Market, boolean>) {
    if (markets) this.markets = { ...markets };
    if (!Object.values(this.markets).some(Boolean)) throw new Error('Legalább egy piacot ki kell választani');
    this.running = true;
    this.startedAt = Date.now();
    await this.store.setSetting('engine', { running: true, markets: this.markets });
    log.info(`Piacfigyelés elindítva: ${Object.entries(this.markets).filter(([, v]) => v).map(([k]) => k).join(', ')}`);
    await this.feeds.seedAll(this.getSettings().analysisTimeframes);
    this.emit('status', this.status());
  }

  async stop() {
    this.running = false;
    this.startedAt = null;
    await this.store.setSetting('engine', { running: false, markets: this.markets });
    log.info('Piacfigyelés leállítva');
    this.emit('status', this.status());
  }

  isRunning() {
    return this.running;
  }

  activeSignals(): Signal[] {
    return [...this.active.values()].sort((a, b) => b.entryTime - a.entryTime);
  }

  analysisSnapshots(): AnalysisSnapshot[] {
    return [...this.snapshots.values()];
  }

  status(): EngineStatus {
    const watched = this.watchedInstruments();
    const live = watched.filter((i) => this.isFresh(i.id));
    let state: EngineStatus['state'] = 'stopped';
    let message = 'A piacfigyelés áll. Nyomd meg a START gombot.';
    if (this.running) {
      if (!watched.length) {
        state = 'idle';
        message = 'Nincs figyelt instrumentum a kiválasztott piacokon.';
      } else if (!live.length) {
        state = 'waiting_data';
        message = 'Várakozás friss piaci adatra (nincs élő adatkapcsolat vagy zárt piac).';
      } else {
        state = 'analyzing';
        message = `${live.length} instrumentum elemzése folyamatban (${this.getSettings().analysisTimeframes.map((t) => `M${t}`).join(', ')}).`;
      }
    }
    return {
      running: this.running,
      startedAt: this.startedAt,
      markets: this.markets,
      analyzedInstruments: this.running ? live.length : 0,
      lastAnalysisAt: this.lastAnalysisAt,
      state,
      message,
    };
  }

  watchedInstruments() {
    return this.instruments.enabled().filter((i) => this.markets[i.market]);
  }

  isFresh(instrumentId: string, now = Date.now()) {
    const lp = this.feeds.store.lastPrice(instrumentId);
    return !!lp && lp.source !== 'history' && now - lp.time <= config.staleAfterMs;
  }

  private snapshot(s: AnalysisSnapshot) {
    this.snapshots.set(`${s.instrumentId}|${s.timeframe}`, s);
    this.emit('analysis', s);
  }

  private async onCandleClose(instrumentId: string, tf: number, closedCandle: Candle) {
    const settings = this.getSettings();
    if (!this.running || !settings.analysisTimeframes.includes(tf)) return;
    const inst = this.instruments.get(instrumentId);
    if (!inst || !inst.enabled || !this.markets[inst.market]) return;
    const now = Date.now();
    const base: AnalysisSnapshot = {
      instrumentId,
      timeframe: tf,
      time: now,
      state: 'no_entry',
      direction: null,
      strength: 0,
      callScore: 0,
      putScore: 0,
      confirmations: 0,
      totalChecks: 0,
      trend: 'sideways',
      message: '',
    };

    // Adatminőség-ellenőrzés: friss élő ár és friss gyertya nélkül nincs jelzés
    if (inst.market === 'forex' && !isForexOpen(now)) {
      return this.snapshot({ ...base, state: 'stale_data', message: 'A Forex piac zárva van' });
    }
    if (!this.isFresh(instrumentId, now)) {
      return this.snapshot({ ...base, state: 'stale_data', message: 'Nincs friss élő árfolyam – jelzés letiltva' });
    }
    const candleEnd = (closedCandle.time + tf * 60) * 1000;
    if (now - candleEnd > Math.max(120000, this.feeds.closeGraceMs(inst.market) + 60000)) {
      return this.snapshot({ ...base, state: 'stale_data', message: 'A lezárt gyertya túl régi (adatkimaradás)' });
    }

    // Egy instrumentumon egyszerre csak egy aktív jelzés + türelmi idő
    const busy = [...this.active.values()].some((s) => s.instrumentId === instrumentId);
    const coolUntil = (this.lastSignalEnd.get(instrumentId) ?? 0) + settings.cooldownBars * tf * 60000;
    if (busy || now < coolUntil) {
      return this.snapshot({ ...base, state: 'cooldown', message: busy ? 'Aktív jelzés fut ezen az instrumentumon' : 'Türelmi idő az előző jelzés után' });
    }

    const all = this.feeds.store.get(instrumentId, tf);
    const idx = all.findIndex((c) => c.time === closedCandle.time);
    const candles = (idx >= 0 ? all.slice(0, idx + 1) : all.filter((c) => c.time <= closedCandle.time)).slice(-ANALYSIS_WINDOW);
    const r = analyze(candles, settings);
    this.lastAnalysisAt = now;

    const snap: AnalysisSnapshot = {
      ...base,
      state: r.state === 'signal' ? 'ok' : r.state === 'insufficient_data' ? 'insufficient_data' : r.state === 'filtered' ? 'filtered' : 'no_entry',
      direction: r.direction,
      strength: r.strength,
      callScore: r.callScore,
      putScore: r.putScore,
      confirmations: r.confirmations,
      totalChecks: r.totalChecks,
      trend: r.trend,
      message: r.message,
    };
    this.snapshot(snap);
    if (!r.ok || !r.direction) return;

    const lp = this.feeds.store.lastPrice(instrumentId)!;
    const expiryMin = settings.expiryMode === 'auto' ? Math.min(3, Math.max(1, tf)) : settings.expiryMode;
    const entryTime = Date.now();
    const signal: Signal = {
      id: randomUUID(),
      instrumentId,
      symbol: inst.symbol,
      market: inst.market,
      direction: r.direction,
      timeframe: tf,
      expiryMin,
      entryPrice: lp.price,
      entryTime,
      expiryTime: entryTime + expiryMin * 60000,
      candleTime: closedCandle.time,
      strength: r.strength,
      confirmations: r.confirmations,
      totalChecks: r.totalChecks,
      trend: r.trend,
      indicators: r.votes,
      reasons: r.reasons,
      status: 'active',
      closePrice: null,
      closedAt: null,
      source: this.feeds.provider(inst.market).name,
      createdAt: entryTime,
    };
    this.active.set(signal.id, signal);
    await this.store.insertSignal(signal);
    log.info(`ÚJ JELZÉS ${signal.symbol} ${signal.direction} M${tf} lejárat ${expiryMin}p @ ${signal.entryPrice} (${signal.strength}%)`);
    this.emit('signal', signal);
  }

  /** Másodpercenként: időzítő-alapú gyertyazárás és lejárt jelzések ellenőrzése. */
  private tick() {
    const now = Date.now();
    if (this.running) {
      const tfs = this.getSettings().analysisTimeframes;
      this.feeds.store.closeExpired(now, 0, (inst, tf) => {
        if (!tfs.includes(tf)) return false;
        const i = this.instruments.get(inst);
        if (!i) return false;
        const lastC = this.feeds.store.get(inst, tf).at(-1);
        return !!lastC && now >= (lastC.time + tf * 60) * 1000 + this.feeds.closeGraceMs(i.market);
      });
    }
    if (!this.evaluating) {
      this.evaluating = true;
      this.evaluate(now)
        .catch((e) => log.error('Ellenőrzési hiba', e))
        .finally(() => (this.evaluating = false));
    }
  }

  /**
   * Eredmény-ellenőrzés: a lejárat pillanatában érvényes ár (utolsó tick <= lejárat) összevetése a belépési árral.
   * Csak akkor dönt, ha a lejárat után is érkezett már ár (így biztos, hogy nincs későbbi korábbi ár),
   * és a lejárati ár nem túl régi. Különben a jelzés "Lejárt" (nem ellenőrizhető) – NEM számít sikeresnek.
   */
  async evaluate(now = Date.now()) {
    for (const s of [...this.active.values()]) {
      if (now < s.expiryTime) continue;
      const inst = this.instruments.get(s.instrumentId);
      const maxGap = this.feeds.maxTickGapMs(s.market);
      const p = this.feeds.store.priceAt(s.instrumentId, s.expiryTime);
      const usable = p && p.tickTime >= s.entryTime && s.expiryTime - p.tickTime <= maxGap;
      if (usable && p.confirmed) {
        const diff = p.price - s.entryPrice;
        const eps = Math.abs(s.entryPrice) * 1e-9;
        const status = Math.abs(diff) <= eps ? 'draw' : (diff > 0) === (s.direction === 'CALL') ? 'win' : 'loss';
        await this.close(s, status, p.price, now);
      } else if (now - s.expiryTime > EVAL_TIMEOUT_MS || !inst) {
        await this.close(s, 'expired', null, now);
      }
    }
  }

  private async close(s: Signal, status: Signal['status'], closePrice: number | null, now: number) {
    s.status = status;
    s.closePrice = closePrice;
    s.closedAt = now;
    this.active.delete(s.id);
    this.lastSignalEnd.set(s.instrumentId, now);
    await this.store.updateSignalResult(s.id, status, closePrice, now);
    log.info(`Jelzés lezárva ${s.symbol} ${s.direction}: ${status}${closePrice != null ? ` @ ${closePrice}` : ''}`);
    this.emit('signalUpdate', s);
  }
}
