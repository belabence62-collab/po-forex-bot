import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type AppSettings, type Candle, type Signal } from '../shared/types';
import { analyze } from '../server/engine/analyzer';
import { computeStats } from '../server/engine/stats';
import { SqliteStore } from '../server/db/store';
import { CandleStore } from '../server/market/candleStore';
import { FeedManager } from '../server/market/feedManager';
import { InstrumentService, normalizeSymbol } from '../server/market/instruments';
import { MarketDataProvider } from '../server/market/providers/types';
import { NoOtcProvider } from '../server/market/providers/otc';
import { SignalEngine } from '../server/engine/signalEngine';
import { sanitizeSettings } from '../server/settings';

const LOOSE: AppSettings = { ...DEFAULT_SETTINGS, minStrength: 40, minConfirmations: 2, minAtrPct: 0, cooldownBars: 0 };

function trendCandles(n: number, endTimeSec: number, step = 0.05): Candle[] {
  const out: Candle[] = [];
  let prev = 100;
  for (let i = 0; i < n; i++) {
    const close = 100 + i * step + Math.sin(i / 2) * 0.04;
    out.push({
      time: endTimeSec - (n - 1 - i) * 60,
      open: prev,
      high: Math.max(prev, close) + 0.02,
      low: Math.min(prev, close) - 0.02,
      close,
      volume: 10,
    });
    prev = close;
  }
  return out;
}

class FakeProvider extends MarketDataProvider {
  readonly id = 'fake';
  readonly name = 'Fake';
  readonly market = 'crypto' as const;
  readonly transport = 'websocket' as const;
  readonly disclaimer = 'teszt';
  constructor(private history: Candle[]) {
    super();
  }
  isConfigured() {
    return true;
  }
  providerSymbol(s: string) {
    return s;
  }
  async start() {
    this.setState('connected', 'ok');
  }
  async stop() {}
  async fetchHistory(_s: string, tf: number) {
    return tf === 1 ? this.history.map((c) => ({ ...c })) : [];
  }
  push(symbol: string, c: Candle, ts: number) {
    this.emitM1(symbol, c, ts);
  }
}

describe('elemzőmotor', () => {
  it('kevés adatnál nem ad jelzést', () => {
    const r = analyze(trendCandles(30, 1_700_000_000), DEFAULT_SETTINGS);
    expect(r.ok).toBe(false);
    expect(r.state).toBe('insufficient_data');
  });

  it('teljesen lapos piacon a volatilitásszűrő letilt', () => {
    const flat = Array.from({ length: 120 }, (_, i) => ({ time: 1_700_000_000 + i * 60, open: 1, high: 1.000001, low: 0.999999, close: 1, volume: 0 }));
    const r = analyze(flat, DEFAULT_SETTINGS);
    expect(r.ok).toBe(false);
    expect(r.state).toBe('filtered');
  });

  it('emelkedő trendben CALL irányt ad, determinisztikusan, pontozással', () => {
    const c = trendCandles(200, 1_700_000_000);
    const a = analyze(c, LOOSE);
    const b = analyze(c, LOOSE);
    expect(a).toEqual(b);
    expect(a.direction).toBe('CALL');
    expect(a.callScore).toBeGreaterThan(a.putScore);
    expect(a.strength).toBeGreaterThan(0);
    expect(a.strength).toBeLessThanOrEqual(100);
    expect(a.votes.length).toBeGreaterThanOrEqual(9);
  });

  it('a kikapcsolt indikátorok nem szavaznak', () => {
    const c = trendCandles(200, 1_700_000_000);
    const s = { ...LOOSE, indicators: { ...LOOSE.indicators, rsi: false, macd: false } };
    const a = analyze(c, s);
    expect(a.votes.find((v) => v.key === 'rsi')).toBeUndefined();
    expect(a.votes.find((v) => v.key === 'macd')).toBeUndefined();
  });
});

describe('statisztika', () => {
  const base = { market: 'crypto', expiryMin: 1, entryTime: Date.now() } as Signal;
  it('csak ellenőrzött eredményekből számol találati arányt', () => {
    const rows = [
      { ...base, status: 'win' },
      { ...base, status: 'win' },
      { ...base, status: 'loss' },
      { ...base, status: 'expired' },
      { ...base, status: 'active' },
      { ...base, status: 'draw' },
    ] as Signal[];
    const s = computeStats(rows);
    expect(s.periods.today.total).toBe(6);
    expect(s.periods.today.winRate).toBeCloseTo(66.7, 1);
    expect(s.byMarket.crypto.all.expired).toBe(1);
    expect(s.byMarket.forex.all.winRate).toBeNull();
  });
});

describe('beállítások és szimbólumok', () => {
  it('érvénytelen értékek korrigálása', () => {
    const s = sanitizeSettings({ minStrength: 500, emaFast: 30, emaSlow: 10, analysisTimeframes: [7, 2, 1] as number[] });
    expect(s.minStrength).toBe(100);
    expect(s.emaSlow).toBeGreaterThan(s.emaFast);
    expect(s.analysisTimeframes).toEqual([1, 2]);
  });
  it('szimbólum normalizálás', () => {
    expect(normalizeSymbol('forex', 'gbpchf')).toBe('GBP/CHF');
    expect(normalizeSymbol('crypto', 'AVAXUSDT')).toBe('AVAX/USD');
    expect(normalizeSymbol('otc', 'eur/usd otc')).toBe('EUR/USD OTC');
    expect(normalizeSymbol('forex', 'xx')).toBeNull();
  });
});

describe('gyertyatároló', () => {
  it('élő 1 perces adatból magasabb időtávot épít és jelzi a zárást', () => {
    const cs = new CandleStore();
    cs.seed('x', 1, []);
    cs.seed('x', 3, []);
    const closes: [number, number][] = [];
    cs.on('close', (_i: string, tf: number, c: Candle) => closes.push([tf, c.time]));
    const t0 = 1_700_000_100 - (1_700_000_100 % 180);
    for (let m = 0; m < 4; m++) {
      cs.applyM1('x', { time: t0 + m * 60, open: 1 + m, high: 2 + m, low: 0.5 + m, close: 1.5 + m, volume: 5 }, (t0 + m * 60 + 30) * 1000, 'T');
    }
    const m3 = cs.get('x', 3);
    expect(m3).toHaveLength(2);
    expect(m3[0]).toMatchObject({ open: 1, high: 4, low: 0.5, close: 3.5, volume: 15 });
    expect(closes).toContainEqual([3, t0]);
    expect(closes.filter(([tf]) => tf === 1)).toHaveLength(3);
    const p = cs.priceAt('x', (t0 + 100) * 1000)!;
    expect(p.price).toBe(2.5);
    expect(p.confirmed).toBe(true);
  });
});

describe('jelzésmotor (integráció, memóriabeli adatbázis)', () => {
  let stopFns: (() => void)[] = [];
  afterEach(() => {
    stopFns.forEach((f) => f());
    stopFns = [];
  });

  it('gyertyazáráskor jelzést ad, majd a lejárati ár alapján ellenőrzi', async () => {
    const store = new SqliteStore(':memory:');
    await store.init();
    await store.setSetting('instruments-seeded', true);
    const instruments = new InstrumentService(store);
    await instruments.init();
    const nowSec = Math.floor(Date.now() / 1000);
    const curMinute = nowSec - (nowSec % 60);
    const history = trendCandles(200, curMinute - 60);
    const fake = new FakeProvider(history);
    const candles = new CandleStore();
    const feeds = new FeedManager(candles, instruments, { crypto: fake, forex: new NoOtcProvider() as any, otc: new NoOtcProvider() });
    const settings = { ...LOOSE };
    const engine = new SignalEngine(store, feeds, instruments, () => settings);
    await engine.init();
    stopFns.push(() => engine.shutdown());
    await feeds.start([1]);
    await feeds.ensureSeries('crypto:BTC/USD', 1);
    await engine.start({ forex: false, otc: false, crypto: true });

    const signals: Signal[] = [];
    const updates: Signal[] = [];
    engine.on('signal', (s) => signals.push(s));
    engine.on('signalUpdate', (s) => updates.push(s));

    const lastH = history[history.length - 1];
    const px = lastH.close + 0.05;
    // Új perc első adata → az előző gyertya lezárul → elemzés
    fake.push('BTC/USD', { time: curMinute, open: lastH.close, high: px, low: lastH.close, close: px, volume: 1 }, Date.now());
    await new Promise((r) => setTimeout(r, 50));

    expect(signals).toHaveLength(1);
    const sig = signals[0];
    expect(sig.direction).toBe('CALL');
    expect(sig.entryPrice).toBe(px);
    expect(sig.expiryMin).toBe(1);
    expect(engine.activeSignals()).toHaveLength(1);

    // Ugyanazon a gyertyán nem ad újra jelzést (nincs kényszerített jelzés)
    fake.push('BTC/USD', { time: curMinute, open: lastH.close, high: px + 0.01, low: lastH.close, close: px + 0.01, volume: 2 }, Date.now());
    await new Promise((r) => setTimeout(r, 20));
    expect(signals).toHaveLength(1);

    // Lejárat előtti és utáni ár → ellenőrzés
    const exp = sig.expiryTime;
    fake.push('BTC/USD', { time: Math.floor((exp - 1000) / 60000) * 60, open: px, high: px + 0.2, low: px, close: px + 0.2, volume: 3 }, exp - 1000);
    await engine.evaluate(exp + 500);
    expect(updates).toHaveLength(0); // még nincs lejárat utáni ár → nem dönt
    fake.push('BTC/USD', { time: Math.floor((exp + 1000) / 60000) * 60, open: px, high: px + 0.3, low: px, close: px - 1, volume: 4 }, exp + 1000);
    await engine.evaluate(exp + 1500);
    expect(updates).toHaveLength(1);
    expect(updates[0].status).toBe('win');
    expect(updates[0].closePrice).toBeCloseTo(px + 0.2);

    const saved = await store.listSignals();
    expect(saved[0].status).toBe('win');
    expect(computeStats(saved).periods.today.winRate).toBe(100);
  });

  it('ár hiányában a jelzés "Lejárt" lesz, nem sikeres', async () => {
    const store = new SqliteStore(':memory:');
    await store.init();
    const instruments = new InstrumentService(store);
    await instruments.init();
    const candles = new CandleStore();
    const feeds = new FeedManager(candles, instruments, { crypto: new FakeProvider([]), forex: new NoOtcProvider() as any, otc: new NoOtcProvider() });
    const engine = new SignalEngine(store, feeds, instruments, () => LOOSE);
    const now = Date.now();
    const sig: Signal = {
      id: 't1', instrumentId: 'crypto:ETH/USD', symbol: 'ETH/USD', market: 'crypto', direction: 'PUT', timeframe: 1, expiryMin: 1,
      entryPrice: 100, entryTime: now - 300000, expiryTime: now - 240000, candleTime: 0, strength: 70, confirmations: 5, totalChecks: 9,
      trend: 'down', indicators: [], reasons: [], status: 'active', closePrice: null, closedAt: null, source: 'Fake', createdAt: now - 300000,
    };
    await store.insertSignal(sig);
    await engine.init();
    stopFns.push(() => engine.shutdown());
    await engine.evaluate(now);
    const saved = await store.listSignals();
    expect(saved[0].status).toBe('expired');
    const st = computeStats(saved);
    expect(st.periods.all.winRate).toBeNull();
  });
});
