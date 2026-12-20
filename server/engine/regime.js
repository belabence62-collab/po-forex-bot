// Piaci helyzet felismerése: trend, oldalazás, hirtelen mozgás, alacsony
// volatilitás, gyenge/kiszámíthatatlan piac, trendforduló, túlvettség/túladottság.

const clamp = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));
const ok = (v) => typeof v === 'number' && Number.isFinite(v);

export const REGIME_LABELS = {
  STRONG_UP: 'Erős emelkedő trend',
  UP: 'Emelkedő trend',
  STRONG_DOWN: 'Erős csökkenő trend',
  DOWN: 'Csökkenő trend',
  RANGE: 'Oldalazó piac',
  SPIKE: 'Hirtelen árfolyammozgás',
  LOW_VOL: 'Alacsony volatilitás',
  HIGH_VOL: 'Szélsőséges volatilitás',
  WEAK: 'Gyenge / kiszámíthatatlan piac',
};

/** Trend pontszám (-1..1) és összetevői. */
export function trendScore(f) {
  let align = 0;
  let n = 0;
  const pairs = [[f.ema9, f.ema21], [f.ema21, f.ema50]];
  if (ok(f.ema200)) pairs.push([f.ema50, f.ema200], [f.price, f.ema200]);
  for (const [a, b] of pairs) { align += Math.sign(a - b); n++; }
  align /= n;
  const slope = clamp(f.ema50Slope * 10);
  const diSum = f.pdi + f.mdi;
  const di = diSum > 0 ? clamp(((f.pdi - f.mdi) / diSum) * 2.5) * clamp(f.adx / 25, 0, 1) : 0;
  const swing = f.swing.trend;
  const score = 0.3 * align + 0.25 * slope + 0.25 * di + 0.2 * swing;
  return { score: clamp(score), align, slope, di, swing };
}

export function detectRegime(f, profile) {
  const t = trendScore(f);
  const flags = [];
  const spike = f.rangeAtr > profile.spikeMult || f.moveAtr > profile.spikeMult * 0.75;
  const lowVol = ok(f.atrRank) && ok(f.bbwRank) && f.atrRank < profile.lowVolRank && f.bbwRank < profile.lowVolRank + 0.08;
  const highVol = ok(f.atrRank) && f.atrRank > profile.highVolRank && f.rangeAtr > 1.6;

  if (f.rsi >= 70 && f.stochK >= 80) flags.push({ code: 'OVERBOUGHT', label: 'Túlvett állapot' });
  if (f.rsi <= 30 && f.stochK <= 20) flags.push({ code: 'OVERSOLD', label: 'Túladott állapot' });
  if (f.falseBreakout) flags.push({ code: 'FALSE_BREAKOUT', label: f.falseBreakout.name, dir: f.falseBreakout.dir });
  if (f.recentSpikeBars > 0) flags.push({ code: 'RECENT_SPIKE', label: 'Közelmúltbeli kiugró gyertya' });

  // Trendforduló jelölt: szerkezettörés VAGY divergencia + ellentétes irányú előző trend
  let reversal = null;
  const prevTrendDir = Math.sign(t.swing || t.align);
  if (f.structureBreak && f.structureBreak.dir === -prevTrendDir && prevTrendDir !== 0) {
    reversal = { dir: f.structureBreak.dir, reason: 'Szerkezettörés (CHoCH) a korábbi trenddel szemben' };
  } else if (f.divergence && f.divergence.dir === -Math.sign(t.score) && Math.abs(t.score) > 0.2) {
    reversal = { dir: f.divergence.dir, reason: f.divergence.name };
  }
  if (reversal) flags.push({ code: 'REVERSAL', label: `Trendforduló jel: ${reversal.reason}`, dir: reversal.dir });

  let regime;
  if (spike) regime = 'SPIKE';
  else if (highVol) regime = 'HIGH_VOL';
  else if (lowVol) regime = 'LOW_VOL';
  else if (t.score >= 0.55 && f.adx >= 25) regime = 'STRONG_UP';
  else if (t.score <= -0.55 && f.adx >= 25) regime = 'STRONG_DOWN';
  else if (t.score >= 0.3 && f.adx >= 18) regime = 'UP';
  else if (t.score <= -0.3 && f.adx >= 18) regime = 'DOWN';
  else if (isRange(f)) regime = 'RANGE';
  else regime = 'WEAK';

  const unpredictable = ['SPIKE', 'HIGH_VOL', 'LOW_VOL', 'WEAK'].includes(regime);
  const trendDir = regime.includes('UP') ? 1 : regime.includes('DOWN') ? -1 : 0;

  return {
    regime,
    label: REGIME_LABELS[regime],
    trend: t,
    trendDir,
    trendLabel: trendDir > 0 ? 'Emelkedő' : trendDir < 0 ? 'Csökkenő' : 'Semleges',
    strong: regime.startsWith('STRONG'),
    unpredictable,
    reversal,
    flags,
  };
}

function isRange(f) {
  if (f.adx >= 23) return false;
  if (!f.support || !f.resistance) return false;
  if (f.support.touches < 2 || f.resistance.touches < 2) return false;
  const width = (f.resistance.price - f.support.price) / f.atr;
  if (width < 2 || width > 14) return false;
  return f.crosses <= 7;
}
