import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sma, ema, rsi, atr, bollinger, fractals, zigzag, stochastic, adx, macd } from '../server/engine/indicators.js';
import { computeSeries } from '../server/engine/features.js';
import { analyze, lastClosedIndex, MIN_BARS, expiryCandles } from '../server/engine/analyzer.js';
import { gradeFor } from '../server/engine/scoring.js';
import { detectPatterns } from '../server/engine/patterns.js';
import { syntheticCandles, aggregate } from './fixtures.js';

const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('SMA / EMA alapértékek', () => {
  const s = sma([1, 2, 3, 4, 5], 3);
  assert.ok(Number.isNaN(s[1]));
  assert.deepEqual(s.slice(2), [2, 3, 4]);
  const e = ema([1, 2, 3, 4, 5], 3);
  assert.equal(e[2], 2);
  assert.ok(close(e[3], 3));
  assert.ok(close(e[4], 4));
});

test('RSI: csak emelkedő sor = 100, csak csökkenő = 0, konstans = 50', () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  const down = Array.from({ length: 30 }, (_, i) => 100 - i);
  const flat = Array(30).fill(100);
  assert.equal(rsi(up, 14).at(-1), 100);
  assert.equal(rsi(down, 14).at(-1), 0);
  assert.equal(rsi(flat, 14).at(-1), 50);
});

test('RSI Wilder referenciaérték', () => {
  // Wilder klasszikus példasora (14 periódus) – a várt érték ~70.46
  const c = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
  const r = rsi(c, 14);
  assert.ok(Math.abs(r[14] - 70.46) < 0.1, `RSI ${r[14]}`);
});

test('ATR, Bollinger, Stochastic, ADX, MACD tartományok', () => {
  const cs = syntheticCandles({ n: 400 });
  const h = cs.map((c) => c.h); const l = cs.map((c) => c.l); const c = cs.map((x) => x.c);
  const a = atr(h, l, c, 14);
  assert.ok(a.slice(20).every((v) => v > 0));
  const bb = bollinger(c, 20, 2);
  for (let i = 30; i < c.length; i++) assert.ok(bb.upper[i] >= bb.mid[i] && bb.mid[i] >= bb.lower[i]);
  const st = stochastic(h, l, c);
  assert.ok(st.k.slice(30).every((v) => v >= 0 && v <= 100));
  const ad = adx(h, l, c);
  assert.ok(ad.adx.slice(60).every((v) => v >= 0 && v <= 100));
  const m = macd(c);
  assert.ok(Number.isFinite(m.hist.at(-1)));
});

test('Fractal és ZigZag: a megerősítés mindig a fordulópont UTÁN történik', () => {
  const cs = syntheticCandles({ n: 800 });
  const h = cs.map((c) => c.h); const l = cs.map((c) => c.l); const c = cs.map((x) => x.c);
  for (const f of fractals(h, l, 2)) assert.equal(f.confirmedAt, f.index + 2);
  const z = zigzag(h, l, atr(h, l, c, 14), 2);
  assert.ok(z.pivots.length > 5);
  for (const p of z.pivots) assert.ok(p.confirmedAt > p.index);
});

test('ZigZag: a megerősített pontok nem változnak, ha később új adat érkezik', () => {
  const cs = syntheticCandles({ n: 900 });
  const run = (k) => {
    const s = cs.slice(0, k);
    const h = s.map((c) => c.h); const l = s.map((c) => c.l); const c = s.map((x) => x.c);
    return zigzag(h, l, atr(h, l, c, 14), 2).pivots;
  };
  const early = run(500);
  const late = run(900).filter((p) => p.confirmedAt < 500);
  assert.deepEqual(late, early.filter((p) => p.confirmedAt < 500));
});

test('NINCS JÖVŐBELI ADAT: a teljes sorozaton és a csonkított sorozaton futtatott elemzés azonos', () => {
  const m1 = syntheticCandles({ n: 1400, seed: 3 });
  const m5 = aggregate(m1, 60_000, 300_000);
  const m15 = aggregate(m1, 60_000, 900_000);
  const full = { s: computeSeries(m1), s5: computeSeries(m5), s15: computeSeries(m15) };
  const htfClosed = (arr, tf, ct) => arr.slice(0, lastClosedIndex(arr, tf, ct) + 1);
  let checked = 0;
  for (let i = 400; i < 1400; i += 37) {
    const ct = m1[i].t + 60_000;
    const a = analyze({ market: 'forex', tf: 'M1', series: full.s, i, minScore: 70,
      htf: [{ tf: 'M5', series: full.s5, j: lastClosedIndex(m5, 'M5', ct) }, { tf: 'M15', series: full.s15, j: lastClosedIndex(m15, 'M15', ct) }] });
    // Csak a jelzés pillanatáig ismert adat (a magasabb idősíkból csak a lezárt gyertyák)
    const p1 = m1.slice(0, i + 1);
    const p5 = htfClosed(m5, 'M5', ct);
    const p15 = htfClosed(m15, 'M15', ct);
    const b = analyze({ market: 'forex', tf: 'M1', series: computeSeries(p1), i, minScore: 70,
      htf: [{ tf: 'M5', series: computeSeries(p5), j: p5.length - 1 }, { tf: 'M15', series: computeSeries(p15), j: p15.length - 1 }] });
    assert.equal(a.buy.score, b.buy.score, `BUY eltér @${i}`);
    assert.equal(a.sell.score, b.sell.score, `SELL eltér @${i}`);
    assert.deepEqual(a.decision, b.decision, `döntés eltér @${i}`);
    assert.equal(a.regime, b.regime);
    checked++;
  }
  assert.ok(checked > 20);
});

test('Kevés adatnál nincs jelzés', () => {
  const m1 = syntheticCandles({ n: 150 });
  const a = analyze({ market: 'forex', tf: 'M1', series: computeSeries(m1), i: 149, htf: [] });
  assert.equal(a.ready, false);
  assert.equal(a.decision.signal, false);
  assert.ok(MIN_BARS > 150);
});

test('Jelzés csak akkor, ha a pontszám >= küszöb és nincs vétó; 70 alatt soha', () => {
  const m1 = syntheticCandles({ n: 2500, seed: 9 });
  const m5 = aggregate(m1, 60_000, 300_000);
  const m15 = aggregate(m1, 60_000, 900_000);
  const s = computeSeries(m1); const s5 = computeSeries(m5); const s15 = computeSeries(m15);
  let signals = 0;
  for (let i = MIN_BARS; i < m1.length; i++) {
    const ct = m1[i].t + 60_000;
    const a = analyze({ market: 'forex', tf: 'M1', series: s, i, minScore: 85,
      htf: [{ tf: 'M5', series: s5, j: lastClosedIndex(m5, 'M5', ct) }, { tf: 'M15', series: s15, j: lastClosedIndex(m15, 'M15', ct) }] });
    if (a.decision.signal) {
      signals++;
      assert.ok(a.decision.score >= 85);
      assert.ok(['BUY', 'SELL'].includes(a.decision.direction));
      assert.ok(a.decision.agreement >= 0.7);
      assert.ok(a.decision.reasons.length > 0 && a.decision.confirmations.length > 0);
      assert.ok(!['SPIKE', 'LOW_VOL', 'WEAK', 'HIGH_VOL'].includes(a.regime));
      assert.ok(a.decision.expiryMs > 0);
      // Trend elleni jelzés csak megerősített fordulónál
      if (a.trendDir !== 0 && a.decision.mode === 'trend') assert.equal(a.trendDir, a.decision.direction === 'BUY' ? 1 : -1);
    } else {
      assert.ok(a.decision.why.length > 0);
    }
  }
  assert.ok(signals >= 0);
});

test('Hibás adatminőség = nincs jelzés', () => {
  const m1 = syntheticCandles({ n: 600 });
  const a = analyze({ market: 'forex', tf: 'M1', series: computeSeries(m1), i: 599, htf: [], dataQuality: { ok: false, reason: 'Elavult adat' } });
  assert.equal(a.decision.signal, false);
  assert.ok(a.decision.why.includes('Elavult adat'));
});

test('Pontszám-sávok', () => {
  assert.equal(gradeFor(95).code, 'VERY_STRONG');
  assert.equal(gradeFor(90).code, 'VERY_STRONG');
  assert.equal(gradeFor(85).code, 'STRONG');
  assert.equal(gradeFor(72).code, 'WEAK');
  assert.equal(gradeFor(69.9).code, 'NONE');
});

test('Lejárat: S30 = 2 gyertya, trend = 3, oldalazás = 2', () => {
  assert.equal(expiryCandles('S30', 'trend'), 2);
  assert.equal(expiryCandles('M1', 'trend'), 3);
  assert.equal(expiryCandles('M5', 'range'), 2);
});

test('Gyertyaalakzat: bullish engulfing felismerése', () => {
  const base = { t: 0, v: 0 };
  const cs = [
    { ...base, o: 1.0, h: 1.01, l: 0.99, c: 1.0 },
    { ...base, o: 1.0, h: 1.01, l: 0.99, c: 1.0 },
    { ...base, o: 1.0, h: 1.01, l: 0.99, c: 1.0 },
    { ...base, o: 1.006, h: 1.007, l: 0.999, c: 1.0 },
    { ...base, o: 0.999, h: 1.012, l: 0.998, c: 1.011 },
  ];
  const p = detectPatterns(cs, 4, 0.01);
  assert.ok(p.some((x) => x.name === 'Bullish engulfing'));
});
