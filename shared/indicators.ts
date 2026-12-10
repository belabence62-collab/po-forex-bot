// Technikai indikátorok. Minden függvény a bemenettel azonos hosszú tömböt ad vissza;
// ahol az érték még nem számolható, ott NaN szerepel.
import type { Candle } from './types';

export function sma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  let prev = seed / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder-féle simítás (RMA) */
export function rma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (values.length < period) return out;
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  let prev = seed / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = (prev * (period - 1) + values[i]) / period;
    out[i] = prev;
  }
  return out;
}

export function rsi(closes: number[], period = 14): number[] {
  const out = new Array<number>(closes.length).fill(NaN);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgG = gain / period;
  let avgL = loss / period;
  out[period] = avgL === 0 ? (avgG === 0 ? 50 : 100) : 100 - 100 / (1 + avgG / avgL);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgG = (avgG * (period - 1) + Math.max(d, 0)) / period;
    avgL = (avgL * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = avgL === 0 ? (avgG === 0 ? 50 : 100) : 100 - 100 / (1 + avgG / avgL);
  }
  return out;
}

export interface MacdResult {
  macd: number[];
  signal: number[];
  histogram: number[];
}

export function macd(closes: number[], fast = 12, slow = 26, signalPeriod = 9): MacdResult {
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
  const line = closes.map((_, i) => (Number.isFinite(ef[i]) && Number.isFinite(es[i]) ? ef[i] - es[i] : NaN));
  const firstValid = line.findIndex((v) => Number.isFinite(v));
  const signal = new Array<number>(closes.length).fill(NaN);
  if (firstValid >= 0) {
    const sig = ema(line.slice(firstValid), signalPeriod);
    for (let i = 0; i < sig.length; i++) signal[firstValid + i] = sig[i];
  }
  const histogram = line.map((v, i) => (Number.isFinite(v) && Number.isFinite(signal[i]) ? v - signal[i] : NaN));
  return { macd: line, signal, histogram };
}

export interface BollingerResult {
  upper: number[];
  middle: number[];
  lower: number[];
}

export function bollinger(closes: number[], period = 20, mult = 2): BollingerResult {
  const middle = sma(closes, period);
  const upper = new Array<number>(closes.length).fill(NaN);
  const lower = new Array<number>(closes.length).fill(NaN);
  for (let i = period - 1; i < closes.length; i++) {
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (closes[j] - middle[i]) ** 2;
    const sd = Math.sqrt(v / period);
    upper[i] = middle[i] + mult * sd;
    lower[i] = middle[i] - mult * sd;
  }
  return { upper, middle, lower };
}

export interface StochasticResult {
  k: number[];
  d: number[];
}

/** Lassú sztochasztikus: %K = SMA(nyers %K, smooth), %D = SMA(%K, dPeriod) */
export function stochastic(candles: Candle[], kPeriod = 14, dPeriod = 3, smooth = 3): StochasticResult {
  const raw = new Array<number>(candles.length).fill(NaN);
  for (let i = kPeriod - 1; i < candles.length; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      hh = Math.max(hh, candles[j].high);
      ll = Math.min(ll, candles[j].low);
    }
    raw[i] = hh === ll ? 50 : ((candles[i].close - ll) / (hh - ll)) * 100;
  }
  const k = smaSkipNaN(raw, smooth);
  const d = smaSkipNaN(k, dPeriod);
  return { k, d };
}

function smaSkipNaN(values: number[], period: number): number[] {
  const first = values.findIndex((v) => Number.isFinite(v));
  const out = new Array<number>(values.length).fill(NaN);
  if (first < 0) return out;
  const s = sma(values.slice(first), period);
  for (let i = 0; i < s.length; i++) out[first + i] = s[i];
  return out;
}

export function trueRange(candles: Candle[]): number[] {
  return candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const pc = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
  });
}

export function atr(candles: Candle[], period = 14): number[] {
  return rma(trueRange(candles), period);
}

export interface VortexResult {
  plus: number[];
  minus: number[];
}

export function vortex(candles: Candle[], period = 14): VortexResult {
  const n = candles.length;
  const plus = new Array<number>(n).fill(NaN);
  const minus = new Array<number>(n).fill(NaN);
  const tr = trueRange(candles);
  for (let i = period; i < n; i++) {
    let vmP = 0;
    let vmM = 0;
    let trSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      vmP += Math.abs(candles[j].high - candles[j - 1].low);
      vmM += Math.abs(candles[j].low - candles[j - 1].high);
      trSum += tr[j];
    }
    plus[i] = trSum === 0 ? 1 : vmP / trSum;
    minus[i] = trSum === 0 ? 1 : vmM / trSum;
  }
  return { plus, minus };
}

export interface Fractal {
  index: number;
  time: number;
  price: number;
  type: 'high' | 'low';
}

/** Bill Williams fraktálok (2-2 gyertya mindkét oldalon). Csak megerősített fraktálokat ad vissza. */
export function fractals(candles: Candle[], span = 2): Fractal[] {
  const out: Fractal[] = [];
  for (let i = span; i < candles.length - span; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = 1; j <= span; j++) {
      if (!(candles[i].high > candles[i - j].high && candles[i].high >= candles[i + j].high)) isHigh = false;
      if (!(candles[i].low < candles[i - j].low && candles[i].low <= candles[i + j].low)) isLow = false;
    }
    if (isHigh) out.push({ index: i, time: candles[i].time, price: candles[i].high, type: 'high' });
    if (isLow) out.push({ index: i, time: candles[i].time, price: candles[i].low, type: 'low' });
  }
  return out;
}

export interface ZigZagPoint {
  index: number;
  time: number;
  price: number;
  type: 'high' | 'low';
  /** Az utolsó pont még nem megerősített (a láb még alakulhat) */
  confirmed: boolean;
}

/**
 * ZigZag: fordulópont akkor jön létre, ha az ár az utolsó szélsőértéktől legalább
 * `threshold` (abszolút ártávolság, tipikusan ATR többszöröse) mértékben visszafordul.
 */
export function zigzag(candles: Candle[], threshold: number[] | number): ZigZagPoint[] {
  const pts: ZigZagPoint[] = [];
  if (candles.length < 3) return pts;
  const th = (i: number) => {
    const v = typeof threshold === 'number' ? threshold : threshold[i];
    return Number.isFinite(v) && v > 0 ? v : Infinity;
  };
  let dir: 'up' | 'down' | null = null;
  let extIdx = 0;
  let extHigh = candles[0].high;
  let extLow = candles[0].low;
  let hiIdx = 0;
  let loIdx = 0;
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    if (dir === null) {
      if (c.high > extHigh) {
        extHigh = c.high;
        hiIdx = i;
      }
      if (c.low < extLow) {
        extLow = c.low;
        loIdx = i;
      }
      if (extHigh - c.low >= th(i) && hiIdx < i) {
        pts.push({ index: hiIdx, time: candles[hiIdx].time, price: extHigh, type: 'high', confirmed: true });
        dir = 'down';
        extIdx = i;
        extLow = c.low;
      } else if (c.high - extLow >= th(i) && loIdx < i) {
        pts.push({ index: loIdx, time: candles[loIdx].time, price: extLow, type: 'low', confirmed: true });
        dir = 'up';
        extIdx = i;
        extHigh = c.high;
      }
      continue;
    }
    if (dir === 'up') {
      if (c.high >= extHigh) {
        extHigh = c.high;
        extIdx = i;
      } else if (extHigh - c.low >= th(i)) {
        pts.push({ index: extIdx, time: candles[extIdx].time, price: extHigh, type: 'high', confirmed: true });
        dir = 'down';
        extIdx = i;
        extLow = c.low;
      }
    } else {
      if (c.low <= extLow) {
        extLow = c.low;
        extIdx = i;
      } else if (c.high - extLow >= th(i)) {
        pts.push({ index: extIdx, time: candles[extIdx].time, price: extLow, type: 'low', confirmed: true });
        dir = 'up';
        extIdx = i;
        extHigh = c.high;
      }
    }
  }
  if (dir === 'up') pts.push({ index: extIdx, time: candles[extIdx].time, price: extHigh, type: 'high', confirmed: false });
  if (dir === 'down') pts.push({ index: extIdx, time: candles[extIdx].time, price: extLow, type: 'low', confirmed: false });
  return pts;
}

export function last<T>(arr: T[], back = 0): T {
  return arr[arr.length - 1 - back];
}
