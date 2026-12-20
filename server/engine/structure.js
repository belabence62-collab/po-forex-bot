// Piaci szerkezet: támasz/ellenállás szintek, swing-szerkezet (HH/HL, LH/LL),
// hamis kitörés és divergencia felismerése.
// Csak az `i` indexig MEGERŐSÍTETT fordulópontokat használja (confirmedAt <= i),
// így a később átrajzolódó ZigZag/Fractal értékek nem szivárognak vissza a múltba.

/** Megerősített pivotok az i. gyertyáig. */
export function confirmedPivots(pivots, i) {
  return pivots.filter((p) => p.confirmedAt <= i);
}

/**
 * Támasz/ellenállás szintek klaszterezése a pivotokból.
 * @returns {Array<{price:number, touches:number, lastIndex:number, kind:'support'|'resistance'|'both'}>}
 */
export function buildLevels(pivots, i, atrVal, lookback = 200) {
  const tol = 0.5 * atrVal;
  const recent = pivots.filter((p) => p.index >= i - lookback && p.index <= i);
  const clusters = [];
  for (const p of recent) {
    let best = null;
    for (const cl of clusters) {
      if (Math.abs(cl.price - p.price) <= tol && (!best || Math.abs(cl.price - p.price) < Math.abs(best.price - p.price))) best = cl;
    }
    if (best) {
      best.price = (best.price * best.touches + p.price) / (best.touches + 1);
      best.touches++;
      best.lastIndex = Math.max(best.lastIndex, p.index);
      best.highs += p.type === 'high' ? 1 : 0;
      best.lows += p.type === 'low' ? 1 : 0;
    } else {
      clusters.push({ price: p.price, touches: 1, lastIndex: p.index, highs: p.type === 'high' ? 1 : 0, lows: p.type === 'low' ? 1 : 0 });
    }
  }
  return clusters.map((c) => ({
    price: c.price,
    touches: c.touches,
    lastIndex: c.lastIndex,
    kind: c.highs && c.lows ? 'both' : c.highs ? 'resistance' : 'support',
  }));
}

/** A jelenlegi árhoz legközelebbi támasz (alatta) és ellenállás (felette). */
export function nearestLevels(levels, price) {
  let support = null;
  let resistance = null;
  for (const lv of levels) {
    if (lv.price <= price && (!support || lv.price > support.price)) support = lv;
    if (lv.price > price && (!resistance || lv.price < resistance.price)) resistance = lv;
  }
  return { support, resistance };
}

/** Swing-szerkezet az utolsó megerősített ZigZag pontokból. */
export function swingStructure(zzPivots) {
  const highs = zzPivots.filter((p) => p.type === 'high').slice(-2);
  const lows = zzPivots.filter((p) => p.type === 'low').slice(-2);
  if (highs.length < 2 || lows.length < 2) return { trend: 0, label: 'nem meghatározható', lastHigh: highs.at(-1) || null, lastLow: lows.at(-1) || null };
  const hh = highs[1].price > highs[0].price;
  const hl = lows[1].price > lows[0].price;
  const lh = highs[1].price < highs[0].price;
  const ll = lows[1].price < lows[0].price;
  let trend = 0;
  let label = 'vegyes szerkezet';
  if (hh && hl) { trend = 1; label = 'HH + HL (emelkedő szerkezet)'; }
  else if (lh && ll) { trend = -1; label = 'LH + LL (csökkenő szerkezet)'; }
  return { trend, label, lastHigh: highs[1], lastLow: lows[1] };
}

/**
 * Hamis kitörés (stop-hunt) felismerése az utolsó `bars` gyertyán:
 * az ár kanóccal áttöri a szintet, de a záróár visszatér a szint mögé.
 * @returns {{dir:1|-1, level:number, name:string}|null} dir=1: lefelé hamis kitörés (bullish jel)
 */
export function detectFalseBreakout(candles, i, levels, atrVal, bars = 2) {
  const pierce = 0.1 * atrVal;
  for (let k = i; k > i - bars && k > 0; k--) {
    const c = candles[k];
    for (const lv of levels) {
      if (lv.touches < 2 || lv.lastIndex >= k - 1) continue;
      // Ellenállás felett kanóc, záró alatta
      if (c.h > lv.price + pierce && c.c < lv.price && candles[i].c < lv.price) {
        return { dir: -1, level: lv.price, name: 'Hamis kitörés felfelé (ellenállás felett elutasítva)' };
      }
      // Támasz alatt kanóc, záró felette
      if (c.l < lv.price - pierce && c.c > lv.price && candles[i].c > lv.price) {
        return { dir: 1, level: lv.price, name: 'Hamis kitörés lefelé (támasz alatt elutasítva)' };
      }
    }
  }
  return null;
}

/**
 * Valódi kitörés: a záróár legalább 0.3 ATR-rel a szint mögött, erős testtel.
 */
export function detectBreakout(candles, i, levels, atrVal) {
  const c = candles[i];
  const body = Math.abs(c.c - c.o);
  if (body < 0.6 * atrVal) return null;
  for (const lv of levels) {
    if (lv.touches < 2) continue;
    if (c.o < lv.price && c.c > lv.price + 0.3 * atrVal) return { dir: 1, level: lv.price };
    if (c.o > lv.price && c.c < lv.price - 0.3 * atrVal) return { dir: -1, level: lv.price };
  }
  return null;
}

/**
 * RSI divergencia megerősített fraktálpontokon.
 * Bullish: az ár alacsonyabb mélypontot ír, az RSI magasabbat.
 */
export function detectDivergence(fractalPivots, rsiArr, i, maxAge = 30) {
  const lows = fractalPivots.filter((p) => p.type === 'low' && p.index >= i - 60).slice(-2);
  const highs = fractalPivots.filter((p) => p.type === 'high' && p.index >= i - 60).slice(-2);
  if (lows.length === 2 && i - lows[1].index <= maxAge) {
    const [a, b] = lows;
    if (b.price < a.price && rsiArr[b.index] > rsiArr[a.index] + 2) return { dir: 1, name: 'Bullish RSI divergencia' };
  }
  if (highs.length === 2 && i - highs[1].index <= maxAge) {
    const [a, b] = highs;
    if (b.price > a.price && rsiArr[b.index] < rsiArr[a.index] - 2) return { dir: -1, name: 'Bearish RSI divergencia' };
  }
  return null;
}

/** Szerkezettörés (CHoCH): a záró átlépi az utolsó megerősített swing szintet. */
export function detectStructureBreak(candles, i, swing) {
  const c = candles[i];
  const prev = candles[i - 1];
  if (swing.lastHigh && prev.c <= swing.lastHigh.price && c.c > swing.lastHigh.price) return { dir: 1, level: swing.lastHigh.price };
  if (swing.lastLow && prev.c >= swing.lastLow.price && c.c < swing.lastLow.price) return { dir: -1, level: swing.lastLow.price };
  return null;
}
