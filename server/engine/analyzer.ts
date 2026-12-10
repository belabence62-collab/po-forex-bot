// AI technikai elemzőmotor: több indikátor együttes, súlyozott pontozása.
// Az elemzés kizárólag LEZÁRT gyertyákon fut, így ugyanarra az adatsorra mindig ugyanazt adja.
import type { AppSettings, Candle, Direction, IndicatorVote, Trend } from '../../shared/types';
import { atr, bollinger, ema, fractals, macd, rsi, stochastic, vortex, zigzag } from '../../shared/indicators';
import { detectPatterns } from './patterns';

export interface AnalysisResult {
  ok: boolean;
  /** Ha nincs jelzés, miért nincs */
  state: 'signal' | 'no_entry' | 'insufficient_data' | 'filtered';
  direction: Direction | null;
  strength: number;
  callScore: number;
  putScore: number;
  confirmations: number;
  totalChecks: number;
  trend: Trend;
  votes: IndicatorVote[];
  reasons: string[];
  message: string;
}

export const MIN_CANDLES = 60;

const W = {
  ema: 1.5,
  rsi: 1,
  macd: 1,
  bollinger: 1,
  stochastic: 1,
  vortex: 1,
  fractal: 1,
  zigzag: 1,
  patterns: 1,
};

const fmt = (v: number, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');

export function analyze(candles: Candle[], s: AppSettings): AnalysisResult {
  const base: AnalysisResult = {
    ok: false,
    state: 'insufficient_data',
    direction: null,
    strength: 0,
    callScore: 0,
    putScore: 0,
    confirmations: 0,
    totalChecks: 0,
    trend: 'sideways',
    votes: [],
    reasons: [],
    message: '',
  };
  const need = Math.max(MIN_CANDLES, s.emaSlow + 10, s.macdSlow + s.macdSignal + 5, s.bbPeriod + 5);
  if (candles.length < need) {
    return { ...base, message: `Kevés adat az elemzéshez (${candles.length}/${need} gyertya)` };
  }

  const n = candles.length;
  const i = n - 1;
  const closes = candles.map((c) => c.close);
  const c = candles[i];
  const prev = candles[i - 1];
  const ind = s.indicators;

  const atrArr = atr(candles, s.atrPeriod);
  const atrNow = atrArr[i];
  const emaF = ema(closes, s.emaFast);
  const emaS = ema(closes, s.emaSlow);

  // Trendirány: EMA-k viszonya + a lassú EMA meredeksége
  const slope = emaS[i] - emaS[i - 5];
  const slopeTh = Number.isFinite(atrNow) ? atrNow * 0.15 : 0;
  let trend: Trend = 'sideways';
  if (emaF[i] > emaS[i] && slope > slopeTh) trend = 'up';
  else if (emaF[i] < emaS[i] && slope < -slopeTh) trend = 'down';

  // Rövid távú irány a gyertyaalakzatokhoz
  const shortChange = closes[i - 1] - closes[Math.max(0, i - 6)];
  const localTrend: Trend =
    Number.isFinite(atrNow) && Math.abs(shortChange) > atrNow * 0.8 ? (shortChange > 0 ? 'up' : 'down') : 'sideways';

  const votes: IndicatorVote[] = [];
  const add = (key: keyof typeof W, name: string, vote: Direction | 'NEUTRAL', factor: number, detail: string) => {
    votes.push({ key, name, vote, weight: vote === 'NEUTRAL' ? 0 : +(W[key] * factor).toFixed(2), detail });
  };

  // 1) EMA trend és kereszteződés
  if (ind.ema) {
    const crossUp = emaF[i] > emaS[i] && emaF[i - 2] <= emaS[i - 2];
    const crossDown = emaF[i] < emaS[i] && emaF[i - 2] >= emaS[i - 2];
    if (crossUp) add('ema', `EMA ${s.emaFast}/${s.emaSlow}`, 'CALL', 1, 'Emelkedő EMA kereszteződés – lehetséges trendforduló felfelé');
    else if (crossDown) add('ema', `EMA ${s.emaFast}/${s.emaSlow}`, 'PUT', 1, 'Csökkenő EMA kereszteződés – lehetséges trendforduló lefelé');
    else if (emaF[i] > emaS[i] && c.close > emaF[i]) add('ema', `EMA ${s.emaFast}/${s.emaSlow}`, 'CALL', trend === 'up' ? 1 : 0.6, 'Ár a gyors EMA felett, gyors EMA a lassú felett – emelkedő trend');
    else if (emaF[i] < emaS[i] && c.close < emaF[i]) add('ema', `EMA ${s.emaFast}/${s.emaSlow}`, 'PUT', trend === 'down' ? 1 : 0.6, 'Ár a gyors EMA alatt, gyors EMA a lassú alatt – csökkenő trend');
    else add('ema', `EMA ${s.emaFast}/${s.emaSlow}`, 'NEUTRAL', 0, 'Az EMA-k nem adnak egyértelmű irányt');
  }

  // 2) RSI – túlvettség / túladottság / momentum
  if (ind.rsi) {
    const r = rsi(closes, s.rsiPeriod);
    const rn = r[i];
    const rp = r[i - 1];
    const name = `RSI ${s.rsiPeriod}`;
    if (rp < s.rsiOversold && rn >= s.rsiOversold) add('rsi', name, 'CALL', 1, `RSI kilépett a túladott zónából (${fmt(rp, 1)} → ${fmt(rn, 1)})`);
    else if (rp > s.rsiOverbought && rn <= s.rsiOverbought) add('rsi', name, 'PUT', 1, `RSI kilépett a túlvett zónából (${fmt(rp, 1)} → ${fmt(rn, 1)})`);
    else if (rn < s.rsiOversold && rn > rp) add('rsi', name, 'CALL', 0.8, `Túladott (${fmt(rn, 1)}) és fordul felfelé`);
    else if (rn > s.rsiOverbought && rn < rp) add('rsi', name, 'PUT', 0.8, `Túlvett (${fmt(rn, 1)}) és fordul lefelé`);
    else if (rn > 50 && rn < s.rsiOverbought && rn > rp) add('rsi', name, 'CALL', 0.5, `Pozitív momentum (${fmt(rn, 1)}, emelkedik)`);
    else if (rn < 50 && rn > s.rsiOversold && rn < rp) add('rsi', name, 'PUT', 0.5, `Negatív momentum (${fmt(rn, 1)}, csökken)`);
    else add('rsi', name, 'NEUTRAL', 0, `Semleges (${fmt(rn, 1)})`);
  }

  // 3) MACD
  if (ind.macd) {
    const m = macd(closes, s.macdFast, s.macdSlow, s.macdSignal);
    const h = m.histogram[i];
    const hp = m.histogram[i - 1];
    const name = `MACD ${s.macdFast},${s.macdSlow},${s.macdSignal}`;
    if (h > 0 && hp <= 0) add('macd', name, 'CALL', 1, 'MACD felfelé metszette a jelvonalat');
    else if (h < 0 && hp >= 0) add('macd', name, 'PUT', 1, 'MACD lefelé metszette a jelvonalat');
    else if (h > 0 && h > hp) add('macd', name, 'CALL', 0.7, 'Pozitív, növekvő hisztogram');
    else if (h < 0 && h < hp) add('macd', name, 'PUT', 0.7, 'Negatív, csökkenő hisztogram');
    else add('macd', name, 'NEUTRAL', 0, h > 0 ? 'Pozitív, de gyengülő hisztogram' : 'Negatív, de gyengülő hisztogram');
  }

  // 4) Bollinger Bands – visszautasítás a sávszélen
  if (ind.bollinger) {
    const bb = bollinger(closes, s.bbPeriod, s.bbStdDev);
    const name = `Bollinger ${s.bbPeriod},${s.bbStdDev}`;
    const lowerTouch = c.low <= bb.lower[i] || prev.low <= bb.lower[i - 1];
    const upperTouch = c.high >= bb.upper[i] || prev.high >= bb.upper[i - 1];
    const width = (bb.upper[i] - bb.lower[i]) / bb.middle[i];
    const prevWidth = (bb.upper[i - 5] - bb.lower[i - 5]) / bb.middle[i - 5];
    if (lowerTouch && c.close > bb.lower[i] && c.close > c.open) add('bollinger', name, 'CALL', 1, 'Alsó sáv érintése után visszapattanás (túladott)');
    else if (upperTouch && c.close < bb.upper[i] && c.close < c.open) add('bollinger', name, 'PUT', 1, 'Felső sáv érintése után visszautasítás (túlvett)');
    else if (c.close > bb.upper[i] && width > prevWidth * 1.15 && trend === 'up') add('bollinger', name, 'CALL', 0.6, 'Kitörés a felső sáv fölé táguló sávokkal');
    else if (c.close < bb.lower[i] && width > prevWidth * 1.15 && trend === 'down') add('bollinger', name, 'PUT', 0.6, 'Kitörés az alsó sáv alá táguló sávokkal');
    else add('bollinger', name, 'NEUTRAL', 0, 'Ár a sávokon belül');
  }

  // 5) Stochastic
  if (ind.stochastic) {
    const st = stochastic(candles, s.stochK, s.stochD, s.stochSmooth);
    const k = st.k[i];
    const d = st.d[i];
    const kp = st.k[i - 1];
    const dp = st.d[i - 1];
    const name = `Stochastic ${s.stochK},${s.stochD},${s.stochSmooth}`;
    if (k > d && kp <= dp && Math.min(k, kp) < 30) add('stochastic', name, 'CALL', 1, `%K felfelé metszi %D-t túladott zónában (${fmt(k, 1)})`);
    else if (k < d && kp >= dp && Math.max(k, kp) > 70) add('stochastic', name, 'PUT', 1, `%K lefelé metszi %D-t túlvett zónában (${fmt(k, 1)})`);
    else if (k < 20 && k > d) add('stochastic', name, 'CALL', 0.6, `Túladott, %K %D felett (${fmt(k, 1)})`);
    else if (k > 80 && k < d) add('stochastic', name, 'PUT', 0.6, `Túlvett, %K %D alatt (${fmt(k, 1)})`);
    else add('stochastic', name, 'NEUTRAL', 0, `Semleges (%K ${fmt(k, 1)}, %D ${fmt(d, 1)})`);
  }

  // 6) Vortex
  if (ind.vortex) {
    const v = vortex(candles, s.vortexPeriod);
    const p = v.plus[i];
    const m = v.minus[i];
    const pp = v.plus[i - 1];
    const mp = v.minus[i - 1];
    const name = `Vortex ${s.vortexPeriod}`;
    if (p > m && pp <= mp) add('vortex', name, 'CALL', 1, `VI+ felfelé metszette VI−-t (${fmt(p, 3)} / ${fmt(m, 3)})`);
    else if (p < m && pp >= mp) add('vortex', name, 'PUT', 1, `VI− felfelé metszette VI+-t (${fmt(p, 3)} / ${fmt(m, 3)})`);
    else if (p - m > 0.05) add('vortex', name, 'CALL', 0.6, `VI+ domináns (${fmt(p, 3)} / ${fmt(m, 3)})`);
    else if (m - p > 0.05) add('vortex', name, 'PUT', 0.6, `VI− domináns (${fmt(p, 3)} / ${fmt(m, 3)})`);
    else add('vortex', name, 'NEUTRAL', 0, 'VI+ és VI− közel azonos');
  }

  // 7) Fraktálok – támasz / ellenállás, kitörés
  if (ind.fractal && Number.isFinite(atrNow)) {
    const fr = fractals(candles.slice(0, n));
    const lastHigh = [...fr].reverse().find((f) => f.type === 'high' && f.index < i - 1);
    const lastLow = [...fr].reverse().find((f) => f.type === 'low' && f.index < i - 1);
    const tol = atrNow * 0.35;
    const name = 'Fractal S/R';
    if (lastHigh && c.close > lastHigh.price && prev.close <= lastHigh.price) add('fractal', name, 'CALL', 1, `Kitörés az ellenállás (${lastHigh.price}) fölé`);
    else if (lastLow && c.close < lastLow.price && prev.close >= lastLow.price) add('fractal', name, 'PUT', 1, `Letörés a támasz (${lastLow.price}) alá`);
    else if (lastLow && Math.abs(c.low - lastLow.price) <= tol && c.close > c.open) add('fractal', name, 'CALL', 0.8, `Visszapattanás a támaszról (${lastLow.price})`);
    else if (lastHigh && Math.abs(c.high - lastHigh.price) <= tol && c.close < c.open) add('fractal', name, 'PUT', 0.8, `Visszautasítás az ellenállásról (${lastHigh.price})`);
    else add('fractal', name, 'NEUTRAL', 0, 'Nincs közeli támasz/ellenállás reakció');
  }

  // 8) ZigZag – piaci szerkezet (magasabb mélypontok / alacsonyabb csúcsok)
  if (ind.zigzag) {
    const th = atrArr.map((a) => a * s.zigzagAtrMult);
    const zz = zigzag(candles, th);
    const confirmed = zz.filter((p) => p.confirmed);
    const lastPt = zz[zz.length - 1];
    const lows = confirmed.filter((p) => p.type === 'low').slice(-2);
    const highs = confirmed.filter((p) => p.type === 'high').slice(-2);
    const name = `ZigZag (${s.zigzagAtrMult}×ATR)`;
    const higherLow = lows.length === 2 && lows[1].price > lows[0].price;
    const lowerHigh = highs.length === 2 && highs[1].price < highs[0].price;
    if (lastPt && !lastPt.confirmed && lastPt.type === 'high' && higherLow) add('zigzag', name, 'CALL', 1, 'Emelkedő láb, magasabb mélypont (bullish szerkezet)');
    else if (lastPt && !lastPt.confirmed && lastPt.type === 'low' && lowerHigh) add('zigzag', name, 'PUT', 1, 'Csökkenő láb, alacsonyabb csúcs (bearish szerkezet)');
    else if (lastPt && !lastPt.confirmed && lastPt.type === 'high') add('zigzag', name, 'CALL', 0.5, 'Aktuális láb felfelé tart');
    else if (lastPt && !lastPt.confirmed && lastPt.type === 'low') add('zigzag', name, 'PUT', 0.5, 'Aktuális láb lefelé tart');
    else add('zigzag', name, 'NEUTRAL', 0, 'Nincs kialakult swing szerkezet');
  }

  // 9) Gyertyaalakzatok
  if (ind.patterns) {
    const hits = detectPatterns(candles, localTrend);
    const callHits = hits.filter((h) => h.direction === 'CALL');
    const putHits = hits.filter((h) => h.direction === 'PUT');
    const best = (arr: typeof hits) => arr.reduce((a, b) => (b.strength > a.strength ? b : a));
    if (callHits.length && !putHits.length) {
      const b = best(callHits);
      add('patterns', 'Gyertyaalakzat', 'CALL', b.strength, callHits.map((h) => h.name).join(', '));
    } else if (putHits.length && !callHits.length) {
      const b = best(putHits);
      add('patterns', 'Gyertyaalakzat', 'PUT', b.strength, putHits.map((h) => h.name).join(', '));
    } else add('patterns', 'Gyertyaalakzat', 'NEUTRAL', 0, hits.length ? 'Ellentmondó alakzatok' : 'Nincs jelentős alakzat');
  }

  const callScore = +votes.filter((v) => v.vote === 'CALL').reduce((a, v) => a + v.weight, 0).toFixed(2);
  const putScore = +votes.filter((v) => v.vote === 'PUT').reduce((a, v) => a + v.weight, 0).toFixed(2);
  const totalChecks = votes.length;
  const maxWeight = votes.reduce((a, v) => a + W[v.key as keyof typeof W], 0);
  const neutralWeight = Math.max(0, maxWeight - callScore - putScore);
  const direction: Direction | null = callScore > putScore ? 'CALL' : putScore > callScore ? 'PUT' : null;
  const dirScore = direction === 'CALL' ? callScore : direction === 'PUT' ? putScore : 0;
  const oppScore = direction === 'CALL' ? putScore : direction === 'PUT' ? callScore : 0;
  const denom = callScore + putScore + 0.35 * neutralWeight;
  const strength = denom > 0 && direction ? Math.round((100 * dirScore) / denom) : 0;
  const confirmations = direction ? votes.filter((v) => v.vote === direction).length : 0;

  // ATR volatilitásszűrő (nem szavaz, hanem tilt)
  const filters: string[] = [];
  if (ind.atr && Number.isFinite(atrNow)) {
    const atrPct = (atrNow / c.close) * 100;
    const lastRange = c.high - c.low;
    votes.push({
      key: 'atr',
      name: `ATR ${s.atrPeriod}`,
      vote: 'NEUTRAL',
      weight: 0,
      detail: `Volatilitás: ${fmt(atrPct, 4)}% (min. ${s.minAtrPct}%)`,
    });
    if (atrPct < s.minAtrPct) filters.push(`Túl alacsony volatilitás (ATR ${fmt(atrPct, 4)}% < ${s.minAtrPct}%)`);
    if (lastRange > atrNow * 3.5) filters.push('Kiugró gyertya (hír / spike) – bizonytalan piac');
  }

  const result: AnalysisResult = {
    ...base,
    direction,
    strength,
    callScore,
    putScore,
    confirmations,
    totalChecks,
    trend,
    votes,
  };

  if (filters.length) {
    return { ...result, state: 'filtered', message: filters.join('; ') };
  }
  if (!direction) return { ...result, state: 'no_entry', message: 'Kiegyensúlyozott jelek – nincs irány' };
  if (confirmations < s.minConfirmations) {
    return { ...result, state: 'no_entry', message: `Kevés megerősítés (${confirmations}/${s.minConfirmations})` };
  }
  if (oppScore > dirScore * 0.5) {
    return { ...result, state: 'no_entry', message: 'Erős ellentétes jelek (konfliktus)' };
  }
  if (strength < s.minStrength) {
    return { ...result, state: 'no_entry', message: `Gyenge erősség (${strength}% < ${s.minStrength}%)` };
  }

  const trendTxt = trend === 'up' ? 'emelkedő' : trend === 'down' ? 'csökkenő' : 'oldalazó';
  const reasons = [
    `${confirmations}/${totalChecks} feltétel erősíti meg a(z) ${direction} irányt (pontszám ${dirScore} vs ${oppScore}).`,
    `Trend: ${trendTxt}.`,
    ...votes.filter((v) => v.vote === direction).map((v) => `${v.name}: ${v.detail}`),
  ];
  return { ...result, ok: true, state: 'signal', reasons, message: `${direction} jelzés ${strength}% erősséggel` };
}
