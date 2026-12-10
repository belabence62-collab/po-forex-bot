import { describe, expect, it } from 'vitest';
import { atr, bollinger, ema, fractals, macd, rsi, sma, stochastic, vortex, zigzag } from '../shared/indicators';
import { aggregateCandles, bucketStart, isForexOpen, normalizeCandles } from '../shared/candles';
import type { Candle } from '../shared/types';

// Wilder / StockCharts RSI példa-adatsor
const RSI_DATA = [
  44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.0, 46.03, 46.41, 46.22,
];

const mkCandles = (closes: number[], start = 1_700_000_000): Candle[] =>
  closes.map((c, i) => ({ time: start + i * 60, open: closes[i - 1] ?? c, high: Math.max(c, closes[i - 1] ?? c) + 0.1, low: Math.min(c, closes[i - 1] ?? c) - 0.1, close: c, volume: 1 }));

describe('indikátorok', () => {
  it('SMA és EMA', () => {
    expect(sma([1, 2, 3, 4, 5], 3).slice(2)).toEqual([2, 3, 4]);
    const e = ema([1, 2, 3, 4, 5], 3);
    expect(e[2]).toBeCloseTo(2);
    expect(e[3]).toBeCloseTo(3);
    expect(e[4]).toBeCloseTo(4);
    expect(Number.isNaN(e[1])).toBe(true);
  });

  it('RSI egyezik a Wilder-féle referenciaértékekkel', () => {
    const r = rsi(RSI_DATA, 14);
    expect(r[14]).toBeCloseTo(70.46, 0);
    expect(r[15]).toBeCloseTo(66.25, 0);
    expect(r[18]).toBeCloseTo(66.48, 0);
    expect(Number.isNaN(r[13])).toBe(true);
  });

  it('MACD hisztogram = MACD − jelvonal', () => {
    const closes = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 5) * 3 + i * 0.05);
    const m = macd(closes, 12, 26, 9);
    const i = 79;
    expect(m.histogram[i]).toBeCloseTo(m.macd[i] - m.signal[i], 10);
    expect(Number.isFinite(m.signal[26 + 8 - 1])).toBe(true);
  });

  it('Bollinger sávok szimmetrikusak a középvonalra', () => {
    const closes = Array.from({ length: 40 }, (_, i) => 10 + (i % 5));
    const b = bollinger(closes, 20, 2);
    expect(b.upper[30] - b.middle[30]).toBeCloseTo(b.middle[30] - b.lower[30], 10);
    expect(b.upper[30]).toBeGreaterThan(b.lower[30]);
  });

  it('Stochastic 0–100 között marad', () => {
    const c = mkCandles(Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 3) * 5));
    const s = stochastic(c, 14, 3, 3);
    for (const v of [...s.k, ...s.d].filter(Number.isFinite)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });

  it('ATR pozitív, Vortex emelkedő trendben VI+ > VI−', () => {
    const c = mkCandles(Array.from({ length: 60 }, (_, i) => 100 + i));
    const a = atr(c, 14);
    expect(a[59]).toBeGreaterThan(0);
    const v = vortex(c, 14);
    expect(v.plus[59]).toBeGreaterThan(v.minus[59]);
  });

  it('Fraktálok és ZigZag megtalálja a fordulópontokat', () => {
    const closes = [1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7, 6, 5].map((x) => 100 + x);
    const c = mkCandles(closes);
    const f = fractals(c);
    expect(f.some((x) => x.type === 'high' && x.index === 4)).toBe(true);
    expect(f.some((x) => x.type === 'low' && x.index === 8)).toBe(true);
    const z = zigzag(c, 2);
    for (let i = 1; i < z.length; i++) expect(z[i].type).not.toBe(z[i - 1].type);
    // Egyenlő csúcsoknál a ZigZag a későbbi gyertyát tartja meg
    expect([4, 5]).toContain(z.find((p) => p.type === 'high')?.index);
    expect([8, 9]).toContain(z.find((p) => p.type === 'low' && p.index > 4)?.index);
    expect(z[z.length - 1].confirmed).toBe(false);
  });
});

describe('gyertya segédfüggvények', () => {
  it('időtáv-igazítás és aggregálás', () => {
    expect(bucketStart(1_700_000_130, 2)).toBe(1_700_000_040);
    const m1: Candle[] = [0, 1, 2, 3, 4, 5].map((i) => ({ time: 1_699_999_920 + i * 60, open: 10 + i, high: 11 + i, low: 9 + i, close: 10.5 + i, volume: 1 }));
    const m3 = aggregateCandles(m1, 3);
    expect(m3).toHaveLength(2);
    expect(m3[0]).toMatchObject({ open: 10, high: 13, low: 9, close: 12.5, volume: 3 });
  });

  it('hibás gyertyák kiszűrése', () => {
    const out = normalizeCandles([
      { time: 2, open: 1, high: 2, low: 0.5, close: 1.5, volume: 0 },
      { time: 1, open: 1, high: 0.5, low: 0.4, close: 1, volume: 0 },
      { time: 3, open: NaN, high: 2, low: 1, close: 1, volume: 0 },
    ]);
    expect(out.map((c) => c.time)).toEqual([2]);
  });

  it('Forex nyitvatartás', () => {
    expect(isForexOpen(Date.UTC(2026, 11, 12, 12))).toBe(false); // szombat
    expect(isForexOpen(Date.UTC(2026, 11, 10, 12))).toBe(true); // csütörtök
    expect(isForexOpen(Date.UTC(2026, 11, 13, 22, 30))).toBe(true); // vasárnap este
  });
});
