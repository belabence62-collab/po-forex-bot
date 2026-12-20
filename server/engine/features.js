// Indikátor-sorozatok kiszámítása egy gyertyasorra, és a pontozáshoz szükséges
// jellemzők kinyerése egy adott (lezárt) gyertyánál.
// A sorozatok okozatiak: az i. érték csak a 0..i. gyertyákból függ, a ZigZag és
// a Fractal pontokat pedig csak megerősítésük után (confirmedAt <= i) használjuk.

import * as ind from './indicators.js';
import { detectPatterns, priceAction } from './patterns.js';
import {
  confirmedPivots, buildLevels, nearestLevels, swingStructure,
  detectFalseBreakout, detectBreakout, detectDivergence, detectStructureBreak,
} from './structure.js';

export function computeSeries(candles) {
  const close = candles.map((c) => c.c);
  const high = candles.map((c) => c.h);
  const low = candles.map((c) => c.l);
  const atr = ind.atr(high, low, close, 14);
  const atrPct = atr.map((a, i) => (close[i] ? a / close[i] : NaN));
  const bb = ind.bollinger(close, 20, 2);
  return {
    candles,
    close, high, low,
    ema9: ind.ema(close, 9),
    ema21: ind.ema(close, 21),
    ema50: ind.ema(close, 50),
    ema200: ind.ema(close, 200),
    rsi: ind.rsi(close, 14),
    macd: ind.macd(close, 12, 26, 9),
    bb,
    atr,
    atrPct,
    adx: ind.adx(high, low, close, 14),
    stoch: ind.stochastic(high, low, close, 14, 3, 3),
    roc: ind.roc(close, 10),
    fractals: ind.fractals(high, low, 2),
    zigzag: ind.zigzag(high, low, atr, 2.0),
  };
}

const ok = (v) => typeof v === 'number' && Number.isFinite(v);

/** EMA9 és EMA21 kereszteződéseinek száma az utolsó `len` gyertyán (rángatózás mértéke). */
function emaCrosses(s, i, len = 30) {
  let n = 0;
  for (let k = Math.max(1, i - len + 1); k <= i; k++) {
    const a = s.ema9[k] - s.ema21[k];
    const b = s.ema9[k - 1] - s.ema21[k - 1];
    if (ok(a) && ok(b) && Math.sign(a) !== Math.sign(b)) n++;
  }
  return n;
}

/**
 * Jellemzők az i. gyertyánál. Csak 0..i adat kerül felhasználásra.
 * @returns {object|null} null, ha nincs elég adat
 */
export function featuresAt(s, i) {
  const c = s.candles[i];
  const atr = s.atr[i];
  const needed = [s.ema9[i], s.ema21[i], s.ema50[i], s.rsi[i], s.macd.hist[i], s.macd.hist[i - 1], s.bb.mid[i], atr, s.adx.adx[i], s.stoch.k[i], s.stoch.d[i]];
  if (!needed.every(ok) || !(atr > 0) || i < 60) return null;

  const fr = confirmedPivots(s.fractals, i);
  const zz = confirmedPivots(s.zigzag.pivots, i);
  const levels = buildLevels([...fr, ...zz], i, atr, 200);
  const near = nearestLevels(levels, c.c);
  const swing = swingStructure(zz);
  const prevAtr = ok(s.atr[i - 1]) ? s.atr[i - 1] : atr;

  // Hirtelen árfolyammozgás az utolsó gyertyákon
  const rangeAtr = (c.h - c.l) / prevAtr;
  const moveAtr = Math.abs(c.c - s.candles[i - 1].c) / prevAtr;
  let recentSpikeBars = 0;
  for (let k = i - 5; k < i; k++) {
    const pa = s.atr[k - 1];
    if (ok(pa) && pa > 0 && (s.candles[k].h - s.candles[k].l) / pa > 2.5) recentSpikeBars++;
  }

  const stochKPrev = s.stoch.k[i - 1];
  const stochDPrev = s.stoch.d[i - 1];
  const kCrossUp = ok(stochKPrev) && ok(stochDPrev) && stochKPrev <= stochDPrev && s.stoch.k[i] > s.stoch.d[i];
  const kCrossDown = ok(stochKPrev) && ok(stochDPrev) && stochKPrev >= stochDPrev && s.stoch.k[i] < s.stoch.d[i];
  const stochMin3 = Math.min(s.stoch.k[i], s.stoch.k[i - 1], s.stoch.k[i - 2]);
  const stochMax3 = Math.max(s.stoch.k[i], s.stoch.k[i - 1], s.stoch.k[i - 2]);
  const rsiMin3 = Math.min(s.rsi[i], s.rsi[i - 1], s.rsi[i - 2]);
  const rsiMax3 = Math.max(s.rsi[i], s.rsi[i - 1], s.rsi[i - 2]);

  let minLow4 = Infinity;
  let maxHigh4 = -Infinity;
  for (let k = i - 3; k <= i; k++) {
    minLow4 = Math.min(minLow4, s.candles[k].l);
    maxHigh4 = Math.max(maxHigh4, s.candles[k].h);
  }
  // A Bollinger szalag érintése az utolsó 3 gyertyán
  let touchedLowerBB = false;
  let touchedUpperBB = false;
  for (let k = i - 2; k <= i; k++) {
    if (s.candles[k].l <= s.bb.lower[k]) touchedLowerBB = true;
    if (s.candles[k].h >= s.bb.upper[k]) touchedUpperBB = true;
  }

  const lastFractalLow = fr.filter((p) => p.type === 'low').at(-1) || null;
  const lastFractalHigh = fr.filter((p) => p.type === 'high').at(-1) || null;
  const prevFractalLow = fr.filter((p) => p.type === 'low').at(-2) || null;
  const prevFractalHigh = fr.filter((p) => p.type === 'high').at(-2) || null;

  return {
    i,
    time: c.t,
    price: c.c,
    candle: c,
    atr,
    ema9: s.ema9[i], ema21: s.ema21[i], ema50: s.ema50[i], ema200: ok(s.ema200[i]) ? s.ema200[i] : NaN,
    ema50Slope: ind.slope(s.ema50, i, 8) / atr,
    ema21Slope: ind.slope(s.ema21, i, 5) / atr,
    rsi: s.rsi[i],
    rsiSlope: s.rsi[i] - s.rsi[i - 2],
    rsiMin3, rsiMax3,
    macd: s.macd.macd[i], macdSignal: s.macd.signal[i], macdHist: s.macd.hist[i],
    macdHistSlope: (s.macd.hist[i] - s.macd.hist[i - 2]) / atr,
    macdHistPrev: s.macd.hist[i - 1],
    bbUpper: s.bb.upper[i], bbLower: s.bb.lower[i], bbMid: s.bb.mid[i], pctB: s.bb.pctB[i],
    bbwRank: ind.percentileRank(s.bb.width, i, 120),
    touchedLowerBB, touchedUpperBB,
    atrRank: ind.percentileRank(s.atrPct, i, 120),
    adx: s.adx.adx[i], pdi: s.adx.pdi[i], mdi: s.adx.mdi[i],
    adxSlope: s.adx.adx[i] - s.adx.adx[i - 3],
    stochK: s.stoch.k[i], stochD: s.stoch.d[i], kCrossUp, kCrossDown, stochMin3, stochMax3,
    roc: s.roc[i],
    patterns: detectPatterns(s.candles, i, prevAtr),
    pa: priceAction(s.candles, i, prevAtr),
    levels,
    support: near.support,
    resistance: near.resistance,
    swing,
    falseBreakout: detectFalseBreakout(s.candles, i, levels, atr, 2),
    breakout: detectBreakout(s.candles, i, levels, atr),
    divergence: detectDivergence(fr, s.rsi, i),
    structureBreak: detectStructureBreak(s.candles, i, swing),
    crosses: emaCrosses(s, i, 30),
    rangeAtr, moveAtr, recentSpikeBars,
    minLow4, maxHigh4,
    lastFractalLow, lastFractalHigh, prevFractalLow, prevFractalHigh,
    zzPivots: zz.slice(-8),
  };
}

/**
 * Magasabb idősík trendje (-1..1) egy adott indexnél.
 * EMA21/EMA50 sorrend, EMA21 meredekség, ár helyzete és MACD hisztogram alapján.
 */
export function htfTrendAt(s, j) {
  if (j < 55) return null;
  const c = s.close[j];
  const e21 = s.ema21[j];
  const e50 = s.ema50[j];
  const atr = s.atr[j];
  const hist = s.macd.hist[j];
  if (![e21, e50, atr, hist].every(ok) || !(atr > 0)) return null;
  const sl = ind.slope(s.ema21, j, 5) / atr;
  const comps = [
    Math.sign(e21 - e50),
    Math.max(-1, Math.min(1, sl * 8)),
    c > e50 ? 1 : c < e50 ? -1 : 0,
    Math.sign(hist),
  ];
  const e200 = s.ema200[j];
  if (ok(e200)) comps.push(c > e200 ? 0.5 : -0.5);
  const score = comps.reduce((a, b) => a + b, 0) / (comps.length - (ok(e200) ? 0.5 : 0));
  return {
    score: Math.max(-1, Math.min(1, score)),
    rsi: s.rsi[j],
    adx: s.adx.adx[j],
    price: c,
    time: s.candles[j].t,
  };
}
