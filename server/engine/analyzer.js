// SMART PRECISION AI elemzőmotor – belépési pont.
// Összeköti a jellemzőket, a piaci helyzet felismerését, a több idősíkú
// megerősítést és a pontozást, és döntést hoz: BUY / SELL / nincs jelzés.

import { computeSeries, featuresAt, htfTrendAt } from './features.js';
import { detectRegime } from './regime.js';
import { scoreDirection, gradeFor } from './scoring.js';
import { profileFor } from './profiles.js';
import { tfMs } from '../timeframes.js';

export const ENGINE_VERSION = 'SPA-1.0';
export const MIN_SIGNAL_SCORE = 70;
export const MIN_BARS = 220;

/** Ajánlott lejárat: trendkövetésnél 3, oldalazásnál/fordulásnál 2 gyertya. S30-on 2 gyertya (1 perc). */
export function expiryCandles(tf, mode) {
  if (tf === 'S30') return 2;
  return mode === 'trend' ? 3 : 2;
}

/** Forex napi rollover sáv (alacsony likviditás, kiszélesedő spread) UTC 20:55–22:10. */
function inRollover(timeMs) {
  const d = new Date(timeMs);
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m >= 20 * 60 + 55 && m <= 22 * 60 + 10;
}

const r = (v, p = 5) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toPrecision(p)) : null);

/**
 * @param {object} p
 * @param {'forex'|'otc'|'crypto'} p.market
 * @param {string} p.tf belépési idősík
 * @param {object} p.series computeSeries() eredménye a belépési idősíkra
 * @param {number} p.i az elemzett LEZÁRT gyertya indexe
 * @param {Array<{tf:string, series:object, j:number}>} p.htf magasabb idősíkok (j = az adott időpontig lezárt utolsó gyertya)
 * @param {number} [p.minScore] minimális jelzési pontszám (>= 70)
 * @param {{ok:boolean, reason?:string}} [p.dataQuality]
 */
export function analyze(p) {
  const profile = profileFor(p.market);
  const minScore = Math.max(MIN_SIGNAL_SCORE, p.minScore ?? 80);
  const f = featuresAt(p.series, p.i);
  const tfDur = tfMs(p.tf);
  const base = {
    engine: ENGINE_VERSION,
    market: p.market,
    tf: p.tf,
    candleTime: p.series.candles[p.i]?.t ?? null,
    closeTime: (p.series.candles[p.i]?.t ?? 0) + tfDur,
    price: p.series.candles[p.i]?.c ?? null,
  };
  if (!f || p.i < MIN_BARS - 1) {
    return { ...base, ready: false, decision: noSignal(['Nincs elég előzményadat az elemzéshez (min. ' + MIN_BARS + ' gyertya)']) };
  }

  const reg = detectRegime(f, profile);
  const htfs = (p.htf || []).map((h) => {
    const t = h.j >= 0 ? htfTrendAt(h.series, h.j) : null;
    return t ? { tf: h.tf, ...t } : null;
  });

  const globalVetoes = [];
  if (p.dataQuality && !p.dataQuality.ok) globalVetoes.push(p.dataQuality.reason || 'Nem megfelelő adatminőség');
  if (reg.unpredictable) globalVetoes.push(`Kiszámíthatatlan piac: ${reg.label}`);
  if (profile.sessionFilter && inRollover(base.closeTime)) globalVetoes.push('Napi rollover időszak (alacsony likviditás)');
  if (htfs.filter(Boolean).length < (p.htf || []).length) globalVetoes.push('Hiányos magasabb idősíkú adat');

  // Mód kiválasztása a piaci helyzet alapján
  let buy;
  let sell;
  if (reg.regime === 'RANGE') {
    buy = scoreDirection(f, reg, htfs, 1, 'range', profile);
    sell = scoreDirection(f, reg, htfs, -1, 'range', profile);
  } else if (reg.trendDir !== 0) {
    const withTrend = scoreDirection(f, reg, htfs, reg.trendDir, 'trend', profile);
    let counter;
    if (reg.reversal && reg.reversal.dir === -reg.trendDir && !reg.strong) {
      counter = scoreDirection(f, reg, htfs, -reg.trendDir, 'reversal', profile);
    } else {
      counter = blocked(-reg.trendDir, `Trend elleni belépés tiltva (${reg.label})`);
    }
    buy = reg.trendDir > 0 ? withTrend : counter;
    sell = reg.trendDir > 0 ? counter : withTrend;
  } else {
    // Kiszámíthatatlan piac: kijelzéshez számolunk, de jelzés nem lesz
    buy = scoreDirection(f, reg, htfs, 1, 'trend', profile);
    sell = scoreDirection(f, reg, htfs, -1, 'trend', profile);
  }

  // Mindkét irány erős = ellentmondás
  if (buy.score >= 60 && sell.score >= 60) globalVetoes.push('Mindkét irány egyszerre erős – ellentmondó piaci kép');

  const best = buy.score >= sell.score ? buy : sell;
  const vetoes = [...globalVetoes, ...best.vetoes];
  const passes = best.score >= minScore && vetoes.length === 0;
  const grade = gradeFor(best.score);

  const indicators = {
    rsi: r(f.rsi, 4), macd: r(f.macd), macdSignal: r(f.macdSignal), macdHist: r(f.macdHist),
    ema9: r(f.ema9, 7), ema21: r(f.ema21, 7), ema50: r(f.ema50, 7), ema200: r(f.ema200, 7),
    bbUpper: r(f.bbUpper, 7), bbMid: r(f.bbMid, 7), bbLower: r(f.bbLower, 7), pctB: r(f.pctB, 3),
    atr: r(f.atr), atrRank: r(f.atrRank, 2), adx: r(f.adx, 4), pdi: r(f.pdi, 4), mdi: r(f.mdi, 4),
    stochK: r(f.stochK, 4), stochD: r(f.stochD, 4), roc: r(f.roc, 3),
  };

  const out = {
    ...base,
    ready: true,
    regime: reg.regime,
    regimeLabel: reg.label,
    trendDir: reg.trendDir,
    trendLabel: reg.trendLabel,
    trendScore: r(reg.trend.score, 3),
    swing: f.swing.label,
    flags: reg.flags,
    patterns: f.patterns.map((x) => x.name),
    support: f.support ? { price: r(f.support.price, 7), touches: f.support.touches } : null,
    resistance: f.resistance ? { price: r(f.resistance.price, 7), touches: f.resistance.touches } : null,
    levels: f.levels.filter((l) => l.touches >= 2).map((l) => ({ price: r(l.price, 7), touches: l.touches, kind: l.kind })),
    zigzag: f.zzPivots.map((z) => ({ t: p.series.candles[z.index].t, price: z.price, type: z.type })),
    htf: htfs.map((h, k) => (h ? { tf: h.tf, score: r(h.score, 3), dir: h.score > 0.25 ? 1 : h.score < -0.25 ? -1 : 0 } : { tf: p.htf[k].tf, score: null, dir: null })),
    indicators,
    buy: summarize(buy),
    sell: summarize(sell),
    decision: null,
  };

  if (passes) {
    const candles = expiryCandles(p.tf, best.mode);
    out.decision = {
      signal: true,
      direction: best.dir > 0 ? 'BUY' : 'SELL',
      score: best.score,
      grade: grade.code,
      gradeLabel: grade.label,
      mode: best.mode,
      setup: best.mode === 'trend' ? 'Trendkövető visszahúzódás' : best.mode === 'range' ? 'Oldalazó piac – szintről visszafordulás' : 'Megerősített trendforduló',
      expiryCandles: candles,
      expiryMs: candles * tfDur,
      reasons: best.reasons,
      confirmations: best.confirmations,
      against: best.against,
      penalties: best.penalties,
      agreement: r(best.agreement, 3),
    };
  } else {
    const why = [...vetoes];
    if (best.score < minScore) why.push(`Pontszám (${best.score.toFixed(1)}) a küszöb (${minScore}) alatt`);
    out.decision = noSignal(why, best.score, best.dir);
  }
  return out;
}

function noSignal(why, score = 0, dir = 0) {
  return { signal: false, direction: null, score, leaning: dir > 0 ? 'BUY' : dir < 0 ? 'SELL' : null, grade: gradeFor(score).code, why };
}

function blocked(d, why) {
  return { dir: d, mode: 'blocked', score: 0, raw: 0, groups: {}, agreement: 0, confirmations: [], against: [], reasons: [], penalties: [], vetoes: [why] };
}

function summarize(s) {
  return {
    score: s.score,
    mode: s.mode,
    agreement: r(s.agreement, 3),
    groups: Object.fromEntries(Object.entries(s.groups).map(([k, v]) => [k, r(v, 3)])),
    confirmations: s.confirmations,
    against: s.against,
    vetoes: s.vetoes,
  };
}

/**
 * Kényelmi függvény: lezárt gyertyákból teljes elemzés az utolsó lezárt gyertyára.
 * @param {object} p {market, tf, candles, htf: [{tf, candles}], minScore, dataQuality}
 */
export function analyzeLatest(p) {
  const series = computeSeries(p.candles);
  const i = p.candles.length - 1;
  const closeTime = p.candles[i].t + tfMs(p.tf);
  const htf = (p.htf || []).map((h) => {
    const s = computeSeries(h.candles);
    return { tf: h.tf, series: s, j: lastClosedIndex(h.candles, h.tf, closeTime) };
  });
  return { analysis: analyze({ ...p, series, i, htf }), series };
}

/** A `closeTime` időpontig LEZÁRT utolsó gyertya indexe (bináris kereséssel). */
export function lastClosedIndex(candles, tf, closeTime) {
  const d = tfMs(tf);
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].t + d <= closeTime) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}
