// SMART PRECISION pontozó: az összes indikátor eredményét egyetlen súlyozott
// pontszámba (0–100) vonja össze, irányonként (BUY = +1, SELL = -1).
// Az indikátorok nem adnak külön jelzést: mindegyik egy csoport-pontszámhoz és
// egy "szavazathoz" járul hozzá; a szavazatok egyetértése szűri az ellentmondást.

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ok = (v) => typeof v === 'number' && Number.isFinite(v);
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

export function gradeFor(score) {
  if (score >= 90) return { code: 'VERY_STRONG', label: 'Nagyon erős megerősítés' };
  if (score >= 80) return { code: 'STRONG', label: 'Erős megerősítés' };
  if (score >= 70) return { code: 'WEAK', label: 'Gyenge lehetőség' };
  return { code: 'NONE', label: 'Nincs jelzés' };
}

/**
 * Egy irány pontozása.
 * @param {object} f featuresAt() eredménye
 * @param {object} reg detectRegime() eredménye
 * @param {Array<{tf:string, score:number}|null>} htfs magasabb idősíkok trendje
 * @param {1|-1} d irány
 * @param {'trend'|'range'|'reversal'} mode
 */
export function scoreDirection(f, reg, htfs, d, mode, profile) {
  const W = profile.weights[mode];
  const votes = [];
  const vote = (name, v, weight = 1) => votes.push({ name, v: Math.sign(v), weight });
  const reasons = [];
  const penalties = [];
  const vetoes = [];
  const buy = d === 1;

  // ---------- 1. TREND ----------
  let gTrend;
  if (mode === 'trend') {
    const parts = [
      clamp01(reg.trend.align * d),
      (buy ? f.price > f.ema50 : f.price < f.ema50) ? 1 : 0,
      clamp01(f.ema50Slope * d * 12),
      f.adx >= 20 && (buy ? f.pdi > f.mdi : f.mdi > f.pdi) ? clamp01(f.adx / 35) : 0,
      reg.trend.swing === d ? 1 : reg.trend.swing === 0 ? 0.4 : 0,
    ];
    gTrend = mean(parts);
    vote('EMA 9/21/50/200 rendezettség', reg.trend.align * d > 0.2 ? 1 : reg.trend.align * d < -0.2 ? -1 : 0, 1.5);
    if (ok(f.ema200)) vote('EMA 200 (fő trend)', (f.price - f.ema200) * d, 1);
    vote('ADX / DMI', f.adx >= 20 ? (f.pdi - f.mdi) * d : 0, 1);
    vote('ZigZag szerkezet', reg.trend.swing * d, 1);
    if (gTrend > 0.6) reasons.push(`Trend irányába mutató EMA-rendezettség, ADX ${f.adx.toFixed(1)}`);
  } else if (mode === 'range') {
    gTrend = clamp01(1 - Math.abs(reg.trend.score) * 1.5);
    vote('ADX (oldalazás)', f.adx < 22 ? 1 : -1, 1);
    if (gTrend > 0.6) reasons.push(`Kiegyensúlyozott, oldalazó piac (ADX ${f.adx.toFixed(1)})`);
  } else {
    const sb = f.structureBreak && f.structureBreak.dir === d ? 0.7 : 0;
    const dv = f.divergence && f.divergence.dir === d ? 0.5 : 0;
    gTrend = clamp01(sb + dv + (reg.strong ? 0 : 0.2));
    vote('Szerkezettörés / divergencia', sb || dv ? 1 : 0, 1.5);
    vote('ADX erősödés', f.adxSlope > 0 && (buy ? f.pdi > f.mdi : f.mdi > f.pdi) ? 1 : 0, 0.5);
    if (reg.reversal) reasons.push(reg.reversal.reason);
  }

  // ---------- 2. MOMENTUM ----------
  let gMom;
  if (mode === 'trend') {
    const rsiZone = buy ? (f.rsi >= 48 && f.rsi <= 68) : (f.rsi <= 52 && f.rsi >= 32);
    const stochTurn = buy ? (f.kCrossUp && f.stochMin3 < 60) || (f.stochK > f.stochD && f.stochK < 85)
      : (f.kCrossDown && f.stochMax3 > 40) || (f.stochK < f.stochD && f.stochK > 15);
    const parts = [
      f.macdHist * d > 0 ? 1 : 0.2,
      clamp01(0.5 + f.macdHistSlope * d * 20),
      rsiZone ? 1 : 0.2,
      clamp01(0.5 + f.rsiSlope * d / 10),
      stochTurn ? 1 : 0.2,
      ok(f.roc) && f.roc * d > 0 ? 1 : 0.3,
    ];
    gMom = mean(parts);
    vote('MACD hisztogram', f.macdHist * d, 1);
    vote('MACD lendület', f.macdHistSlope * d, 0.5);
    vote('RSI (14)', rsiZone ? 1 : (buy ? f.rsi > 72 : f.rsi < 28) ? -1 : 0, 1);
    vote('Stochastic', stochTurn ? 1 : (buy ? f.kCrossDown : f.kCrossUp) ? -1 : 0, 1);
    vote('Momentum (ROC)', ok(f.roc) ? f.roc * d : 0, 0.5);
    if (gMom > 0.65) reasons.push(`Lendület megerősítve: MACD hiszt. ${d > 0 ? 'pozitív' : 'negatív'}, RSI ${f.rsi.toFixed(1)}`);
  } else {
    // Oldalazás / fordulás: túlnyúlásból visszaforduló oszcillátorok
    const rsiExt = buy ? f.rsiMin3 <= 36 : f.rsiMax3 >= 64;
    const stochExt = buy ? f.stochMin3 <= 25 && f.stochK > f.stochD : f.stochMax3 >= 75 && f.stochK < f.stochD;
    const parts = [
      rsiExt ? 1 : 0.15,
      clamp01(0.5 + f.rsiSlope * d / 8),
      stochExt ? 1 : (buy ? f.kCrossUp : f.kCrossDown) ? 0.6 : 0.1,
      clamp01(0.5 + f.macdHistSlope * d * 20),
    ];
    gMom = mean(parts);
    vote('RSI (14) visszafordulás', rsiExt && f.rsiSlope * d > 0 ? 1 : f.rsiSlope * d < -2 ? -1 : 0, 1);
    vote('Stochastic keresztezés', stochExt ? 1 : (buy ? f.kCrossDown : f.kCrossUp) ? -1 : 0, 1);
    vote('MACD lendületváltás', f.macdHistSlope * d, 1);
    if (gMom > 0.6) reasons.push(`Oszcillátorok ${buy ? 'túladott' : 'túlvett'} zónából fordulnak (RSI ${f.rsi.toFixed(1)}, Stoch ${f.stochK.toFixed(0)})`);
  }

  // ---------- 3. SZERKEZET (S/R, ZigZag, Fractal) ----------
  const opp = buy ? f.resistance : f.support;
  const own = buy ? f.support : f.resistance;
  const roomAtr = opp ? Math.abs(opp.price - f.price) / f.atr : 5;
  let gStruct;
  if (mode === 'trend') {
    const pullbackRef = buy ? f.minLow4 : f.maxHigh4;
    const touched21 = buy ? pullbackRef <= f.ema21 + 0.35 * f.atr : pullbackRef >= f.ema21 - 0.35 * f.atr;
    const touched50 = buy ? pullbackRef <= f.ema50 + 0.35 * f.atr : pullbackRef >= f.ema50 - 0.35 * f.atr;
    const reclaimed = buy ? f.price > f.ema21 : f.price < f.ema21;
    const pullback = (touched21 || touched50) && reclaimed;
    const higherLow = buy
      ? f.lastFractalLow && f.prevFractalLow && f.lastFractalLow.price > f.prevFractalLow.price
      : f.lastFractalHigh && f.prevFractalHigh && f.lastFractalHigh.price < f.prevFractalHigh.price;
    const retest = f.breakout && f.breakout.dir === d;
    const parts = [
      pullback ? 1 : reclaimed ? 0.35 : 0,
      clamp01((roomAtr - 0.6) / 1.2),
      higherLow ? 1 : 0.3,
      retest ? 1 : 0.5,
    ];
    gStruct = mean(parts);
    vote('Visszahúzódás az EMA 21/50-re', pullback ? 1 : reclaimed ? 0 : -1, 1.2);
    vote('Fractal szerkezet', higherLow ? 1 : 0, 0.8);
    vote('Támasz / ellenállás tér', roomAtr >= 1 ? 1 : roomAtr < 0.7 ? -1 : 0, 1);
    if (pullback) reasons.push(`Visszahúzódás a${touched21 ? 'z EMA 21' : 'z EMA 50'} dinamikus ${buy ? 'támaszra' : 'ellenállásra'}, majd visszazárás`);
    if (higherLow) reasons.push(buy ? 'Fractal: magasabb mélypont (HL)' : 'Fractal: alacsonyabb csúcs (LH)');
  } else {
    const dist = own ? Math.abs(f.price - own.price) / f.atr : 9;
    const atLevel = dist <= 0.7 || (buy ? f.minLow4 <= (own?.price ?? -Infinity) + 0.2 * f.atr : f.maxHigh4 >= (own?.price ?? Infinity) - 0.2 * f.atr);
    const fb = f.falseBreakout && f.falseBreakout.dir === d;
    const strength = own ? clamp01(own.touches / 4) : 0;
    const parts = [
      atLevel || fb ? 1 : clamp01(1 - dist / 2),
      strength,
      clamp01((roomAtr - 0.8) / 1.5),
      fb ? 1 : 0.4,
    ];
    gStruct = mean(parts);
    vote(buy ? 'Támasz szint' : 'Ellenállás szint', atLevel ? 1 : dist > 2 ? -1 : 0, 1.5);
    vote('Hamis kitörés', fb ? 1 : f.falseBreakout ? -1 : 0, 1);
    vote('Tér a következő szintig', roomAtr >= 1.2 ? 1 : roomAtr < 0.8 ? -1 : 0, 1);
    if (atLevel && own) reasons.push(`Ár ${buy ? 'támasz' : 'ellenállás'} szinten (${own.touches} érintés, ${own.price.toPrecision(6)})`);
    if (fb) reasons.push(f.falseBreakout.name);
  }
  if (roomAtr < 0.8) penalties.push({ pts: 12, why: `Közel az ellentétes ${buy ? 'ellenállás' : 'támasz'} (${roomAtr.toFixed(2)} ATR)` });

  // ---------- 4. PRICE ACTION + GYERTYAALAKZATOK ----------
  const pro = f.patterns.filter((p) => p.dir === d);
  const con = f.patterns.filter((p) => p.dir === -d);
  const doji = f.patterns.some((p) => p.name === 'Doji');
  const bestPro = pro.reduce((m, p) => Math.max(m, p.strength), 0);
  const closeOk = buy ? f.pa.closePos >= 0.6 : f.pa.closePos <= 0.4;
  const bodyOk = f.pa.bodyAtr * d > 0.15;
  const gPA = mean([
    bestPro || (bodyOk ? 0.45 : 0.1),
    closeOk ? 1 : 0.2,
    bodyOk ? clamp01(0.5 + f.pa.bodyAtr * d / 2) : 0,
    con.length ? 0 : 1,
  ]);
  vote('Gyertyaalakzat', pro.length ? 1 : con.length ? -1 : 0, 1.2);
  vote('Price Action (záróár helye)', closeOk ? 1 : (buy ? f.pa.closePos < 0.35 : f.pa.closePos > 0.65) ? -1 : 0, 1);
  if (pro.length) reasons.push(`Gyertyaalakzat: ${pro.map((p) => p.name).join(', ')}`);
  if (con.length) penalties.push({ pts: 10, why: `Ellentétes gyertyaalakzat: ${con.map((p) => p.name).join(', ')}` });
  if (doji) penalties.push({ pts: 6, why: 'Doji – határozatlan záró gyertya' });

  // ---------- 5. VOLATILITÁS + BOLLINGER ----------
  const volHealthy = ok(f.atrRank) ? (f.atrRank >= 0.2 && f.atrRank <= 0.88 ? 1 : f.atrRank < 0.2 ? 0.4 : 0.3) : 0.5;
  let bbScore;
  if (mode === 'trend') {
    bbScore = buy ? (f.pctB > 0.45 && f.pctB <= 1.0 ? 1 : f.pctB > 1.0 ? 0.1 : 0.4) : (f.pctB < 0.55 && f.pctB >= 0 ? 1 : f.pctB < 0 ? 0.1 : 0.4);
    vote('Bollinger Bands', bbScore >= 1 ? 1 : bbScore <= 0.1 ? -1 : 0, 0.8);
  } else {
    const touched = buy ? f.touchedLowerBB : f.touchedUpperBB;
    bbScore = touched ? 1 : buy ? clamp01(1 - f.pctB * 2) : clamp01(f.pctB * 2 - 1);
    vote('Bollinger Bands', touched ? 1 : (buy ? f.pctB > 0.8 : f.pctB < 0.2) ? -1 : 0, 1);
    if (touched) reasons.push(`Bollinger ${buy ? 'alsó' : 'felső'} szalag érintése`);
  }
  const gVol = mean([volHealthy, bbScore]);
  if (ok(f.atrRank) && f.atrRank > 0.9) penalties.push({ pts: 8, why: 'Magas volatilitás' });
  if (f.recentSpikeBars > 0) penalties.push({ pts: 8, why: 'Kiugró gyertya az utolsó 5 gyertyában' });
  const ext = Math.abs(f.price - f.ema9) / f.atr;
  if (mode === 'trend' && ext > 1.8) penalties.push({ pts: 10, why: `Túlnyúlt ár az EMA 9-től (${ext.toFixed(1)} ATR)` });

  // ---------- 6. TÖBB IDŐSÍK ----------
  const valid = htfs.filter(Boolean);
  let gMtf = 0.5;
  if (!valid.length) {
    vetoes.push('Nincs elérhető magasabb idősíkú adat a megerősítéshez');
  } else {
    const aligns = valid.map((h) => h.score * d);
    if (mode === 'trend') {
      gMtf = mean(aligns.map((a) => clamp01(a)));
      if (aligns.some((a) => a < -0.35)) vetoes.push('A magasabb idősík trendje ellentétes');
    } else {
      gMtf = mean(aligns.map((a) => clamp01(1 + Math.min(0, a) * 1.4)));
      if (aligns.some((a) => a < -0.6)) vetoes.push('A magasabb idősíkon erős ellentétes trend van');
    }
    valid.forEach((h) => vote(`${h.tf} trend`, h.score * d > 0.25 ? 1 : h.score * d < -0.25 ? -1 : 0, 1.2));
    if (gMtf > 0.6) reasons.push(`Magasabb idősík (${valid.map((h) => h.tf).join(', ')}) ${mode === 'trend' ? 'megerősíti az irányt' : 'nem mond ellent'}`);
  }

  // ---------- ÖSSZESÍTÉS ----------
  const groups = { trend: gTrend, momentum: gMom, structure: gStruct, priceAction: gPA, volatility: gVol, mtf: gMtf };
  let raw = 0;
  for (const k of Object.keys(W)) raw += W[k] * groups[k];

  const proW = votes.filter((v) => v.v > 0).reduce((a, v) => a + v.weight, 0);
  const conW = votes.filter((v) => v.v < 0).reduce((a, v) => a + v.weight, 0);
  const agreement = proW + conW > 0 ? proW / (proW + conW) : 0;
  if (agreement < profile.minAgreement) vetoes.push(`Ellentmondó indikátorok (egyetértés ${(agreement * 100).toFixed(0)}%)`);

  let score = raw * 100 - (1 - agreement) * 30;
  for (const p of penalties) score -= p.pts;
  if (mode === 'reversal') score -= profile.reversalExtra;
  score = Math.max(0, Math.min(100, score));

  return {
    dir: d,
    mode,
    score: Math.round(score * 10) / 10,
    raw: Math.round(raw * 1000) / 10,
    groups,
    agreement,
    confirmations: votes.filter((v) => v.v > 0).map((v) => v.name),
    against: votes.filter((v) => v.v < 0).map((v) => v.name),
    reasons,
    penalties,
    vetoes,
  };
}
