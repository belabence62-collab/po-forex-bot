// Gyertyaalakzat- és Price Action felismerés.
// Kizárólag az `i` indexű (lezárt) gyertyát és az azt megelőzőket vizsgálja.

function parts(c) {
  const range = c.h - c.l;
  const body = Math.abs(c.c - c.o);
  const upper = c.h - Math.max(c.o, c.c);
  const lower = Math.min(c.o, c.c) - c.l;
  return { range, body, upper, lower, bull: c.c > c.o, bear: c.c < c.o };
}

/**
 * @param {Array<{o,h,l,c}>} candles
 * @param {number} i vizsgált (lezárt) gyertya indexe
 * @param {number} atrVal az ATR értéke az i. gyertyánál
 * @returns {Array<{name:string, dir:1|-1|0, strength:number}>}
 */
export function detectPatterns(candles, i, atrVal) {
  const out = [];
  if (i < 3 || !(atrVal > 0)) return out;
  const c0 = candles[i];
  const c1 = candles[i - 1];
  const c2 = candles[i - 2];
  const p0 = parts(c0);
  const p1 = parts(c1);
  const p2 = parts(c2);
  if (p0.range <= 0) return out;

  const bigBody = (p) => p.body >= 0.6 * atrVal;
  const smallBody = (p) => p.body <= 0.3 * p.range || p.body <= 0.15 * atrVal;

  // Bennyelő (engulfing)
  if (p0.bull && p1.bear && c0.c >= c1.o && c0.o <= c1.c && p0.body > p1.body * 1.05 && p0.body >= 0.35 * atrVal) {
    out.push({ name: 'Bullish engulfing', dir: 1, strength: Math.min(1, 0.6 + p0.body / atrVal / 4) });
  }
  if (p0.bear && p1.bull && c0.c <= c1.o && c0.o >= c1.c && p0.body > p1.body * 1.05 && p0.body >= 0.35 * atrVal) {
    out.push({ name: 'Bearish engulfing', dir: -1, strength: Math.min(1, 0.6 + p0.body / atrVal / 4) });
  }

  // Pin bar / kalapács / hullócsillag (elutasító kanóc)
  if (p0.lower >= 2 * Math.max(p0.body, p0.range * 0.05) && p0.upper <= p0.range * 0.25 && p0.range >= 0.6 * atrVal) {
    out.push({ name: 'Bullish pin bar (kalapács)', dir: 1, strength: Math.min(1, 0.5 + p0.lower / p0.range / 2) });
  }
  if (p0.upper >= 2 * Math.max(p0.body, p0.range * 0.05) && p0.lower <= p0.range * 0.25 && p0.range >= 0.6 * atrVal) {
    out.push({ name: 'Bearish pin bar (hullócsillag)', dir: -1, strength: Math.min(1, 0.5 + p0.upper / p0.range / 2) });
  }

  // Doji – határozatlanság
  if (p0.body <= 0.1 * p0.range) {
    out.push({ name: 'Doji', dir: 0, strength: 0.5 });
  }

  // Hajnalcsillag / esticsillag
  if (p2.bear && bigBody(p2) && smallBody(p1) && p0.bull && c0.c > (c2.o + c2.c) / 2 && p0.body >= 0.5 * atrVal) {
    out.push({ name: 'Hajnalcsillag (morning star)', dir: 1, strength: 0.85 });
  }
  if (p2.bull && bigBody(p2) && smallBody(p1) && p0.bear && c0.c < (c2.o + c2.c) / 2 && p0.body >= 0.5 * atrVal) {
    out.push({ name: 'Esticsillag (evening star)', dir: -1, strength: 0.85 });
  }

  // Három fehér katona / három fekete varjú
  if (p0.bull && p1.bull && p2.bull && c0.c > c1.c && c1.c > c2.c && p0.body > 0.4 * atrVal && p1.body > 0.4 * atrVal && p2.body > 0.4 * atrVal
    && p0.upper < p0.body * 0.5 && p1.upper < p1.body * 0.5) {
    out.push({ name: 'Három fehér katona', dir: 1, strength: 0.75 });
  }
  if (p0.bear && p1.bear && p2.bear && c0.c < c1.c && c1.c < c2.c && p0.body > 0.4 * atrVal && p1.body > 0.4 * atrVal && p2.body > 0.4 * atrVal
    && p0.lower < p0.body * 0.5 && p1.lower < p1.body * 0.5) {
    out.push({ name: 'Három fekete varjú', dir: -1, strength: 0.75 });
  }

  // Csipesz alj / tető
  const tol = 0.08 * atrVal;
  if (Math.abs(c0.l - c1.l) <= tol && p1.bear && p0.bull && p0.lower > p0.body * 0.5) {
    out.push({ name: 'Csipesz alj (tweezer bottom)', dir: 1, strength: 0.65 });
  }
  if (Math.abs(c0.h - c1.h) <= tol && p1.bull && p0.bear && p0.upper > p0.body * 0.5) {
    out.push({ name: 'Csipesz tető (tweezer top)', dir: -1, strength: 0.65 });
  }

  // Marubozu – erős lendületgyertya
  if (p0.body >= 0.85 * p0.range && p0.body >= 1.0 * atrVal) {
    out.push({ name: p0.bull ? 'Bullish marubozu' : 'Bearish marubozu', dir: p0.bull ? 1 : -1, strength: 0.6 });
  }

  // Belső gyertya – összehúzódás, önmagában semleges
  if (c0.h <= c1.h && c0.l >= c1.l) {
    out.push({ name: 'Belső gyertya (inside bar)', dir: 0, strength: 0.4 });
  }

  return out;
}

/**
 * Az i. gyertya Price Action jellemzői: a záróár helye a gyertyán belül,
 * testerő ATR-hez képest, és az utolsó 3 gyertya iránya.
 */
export function priceAction(candles, i, atrVal) {
  const c = candles[i];
  const range = c.h - c.l;
  const closePos = range > 0 ? (c.c - c.l) / range : 0.5; // 1 = csúcson zárt
  const bodyAtr = atrVal > 0 ? (c.c - c.o) / atrVal : 0; // előjeles
  let up = 0;
  let down = 0;
  for (let k = Math.max(1, i - 2); k <= i; k++) {
    if (candles[k].c > candles[k - 1].c) up++;
    else if (candles[k].c < candles[k - 1].c) down++;
  }
  return { closePos, bodyAtr, rangeAtr: atrVal > 0 ? range / atrVal : 0, up3: up, down3: down };
}
