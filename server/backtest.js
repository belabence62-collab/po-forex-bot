// Visszatesztelés (walk-forward). Minden gyertyánál pontosan ugyanaz az
// elemzőmotor fut, mint élőben, és KIZÁRÓLAG az adott gyertya záróidejéig
// ismert adatot látja:
//   - az indikátorsorozatok okozatiak (i. érték csak 0..i adatból),
//   - a ZigZag/Fractal pontok csak megerősítésük után számítanak,
//   - a magasabb idősíkból csak a már LEZÁRT gyertyák látszanak.
// Az eredmény a lejárati gyertya záróárából számolódik – ezt az elemző nem látja.

import { computeSeries } from './engine/features.js';
import { analyze, lastClosedIndex, MIN_BARS } from './engine/analyzer.js';
import { tfMs } from './timeframes.js';
import { outcome, Cooldown } from './signals.js';
import { computeStats } from './stats.js';
import { profileFor } from './engine/profiles.js';

export async function runBacktestOnCandles({ asset, tf, candles, htf = [], minScore = 80, cooldownCandles = 2, payout = null, onProgress } = {}) {
  const d = tfMs(tf);
  const series = computeSeries(candles);
  const htfSeries = htf.map((h) => ({ tf: h.tf, candles: h.candles, series: computeSeries(h.candles) }));
  const cd = new Cooldown(cooldownCandles);
  const trades = [];
  const regimes = {};
  const vetoCount = {};
  let analyzed = 0;
  const start = Math.max(MIN_BARS - 1, 0);
  const n = candles.length;
  const maxGap = profileFor(asset.market).maxGapRatio;

  for (let i = start; i < n; i++) {
    const closeTime = candles[i].t + d;
    const htfInput = htfSeries.map((h) => ({ tf: h.tf, series: h.series, j: lastClosedIndex(h.candles, h.tf, closeTime) }));
    const a = analyze({ market: asset.market, tf, series, i, htf: htfInput, minScore, dataQuality: localQuality(candles, i, d, maxGap) });
    analyzed++;
    if (a.ready) regimes[a.regime] = (regimes[a.regime] || 0) + 1;
    if (!a.decision.signal) {
      for (const w of a.decision.why || []) {
        const k = w.replace(/\s*\([^)]*\)/g, '').replace(/:.*/, '').trim();
        vetoCount[k] = (vetoCount[k] || 0) + 1;
      }
    } else {
      const key = `${asset.id}:${tf}`;
      const k = a.decision.expiryCandles;
      if (i + k < n && cd.allowed(key, closeTime)) {
        // Lejárati gyertya: a k. gyertya a jelzés után; záróideje = closeTime + k*d
        const exitCandle = candles[i + k];
        if (exitCandle.t + d === closeTime + k * d) {
          cd.register(key, closeTime, a.decision.expiryMs, d);
          const entry = candles[i].c;
          trades.push({
            id: `${asset.id}-${tf}-${candles[i].t}`,
            asset: asset.id,
            market: asset.market,
            tf,
            direction: a.decision.direction,
            score: a.decision.score,
            grade: a.decision.grade,
            setup: a.decision.setup,
            regime: a.regime,
            signalTime: closeTime,
            closeTime: closeTime + a.decision.expiryMs,
            entryPrice: entry,
            exitPrice: exitCandle.c,
            expiryCandles: k,
            payout,
            result: outcome(a.decision.direction, entry, exitCandle.c),
            status: 'CLOSED',
          });
        } else {
          vetoCount['Hiányzó lejárati gyertya (nem értékelhető)'] = (vetoCount['Hiányzó lejárati gyertya (nem értékelhető)'] || 0) + 1;
        }
      }
    }
    if (i % 150 === 0) {
      onProgress?.((i - start) / Math.max(1, n - start));
      await new Promise((r) => setImmediate(r));
    }
  }
  onProgress?.(1);

  return {
    asset: asset.id,
    market: asset.market,
    tf,
    minScore,
    cooldownCandles,
    payout,
    bars: n,
    analyzedBars: analyzed,
    from: candles[start]?.t ?? null,
    to: candles[n - 1] ? candles[n - 1].t + d : null,
    regimes,
    noSignalReasons: Object.fromEntries(Object.entries(vetoCount).sort((a, b) => b[1] - a[1]).slice(0, 12)),
    stats: computeStats(trades),
    trades,
  };
}

/** Folytonosság ellenőrzése a backtestben: az utolsó 100 gyertyán belüli hiányok aránya. */
function localQuality(candles, i, d, maxGap) {
  const from = Math.max(1, i - 100);
  let missing = 0;
  for (let k = from; k <= i; k++) missing += Math.max(0, Math.round((candles[k].t - candles[k - 1].t) / d) - 1);
  const ratio = missing / (i - from + 1 + missing);
  // Közvetlenül nagy szünet (pl. hétvége) utáni gyertyák kizárva
  const gapNow = Math.round((candles[i].t - candles[i - 1].t) / d) - 1;
  if (gapNow > 3 || ratio > maxGap) return { ok: false, reason: 'Hiányos adatsor' };
  return { ok: true };
}
