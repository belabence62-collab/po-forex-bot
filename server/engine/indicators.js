// Technikai indikátorok – tiszta függvények, külső függőség nélkül.
// Minden függvény a bemenettel azonos hosszúságú tömböt ad vissza;
// a bemelegedési szakaszon az érték NaN. Egyik függvény sem néz előre:
// az i. elem kizárólag a 0..i. adatokból számolódik.

const NaNArr = (n) => new Array(n).fill(NaN);

export function sma(src, period) {
  const out = NaNArr(src.length);
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i];
    if (i >= period) sum -= src[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** EMA, SMA-val inicializálva. */
export function ema(src, period) {
  const out = NaNArr(src.length);
  if (src.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += src[i];
  let prev = seed / period;
  out[period - 1] = prev;
  for (let i = period; i < src.length; i++) {
    prev = src[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder-féle simítás (RMA), NaN-mentes forrásra az `start` indextől. */
function rma(src, period, start = 0) {
  const out = NaNArr(src.length);
  if (src.length - start < period) return out;
  let sum = 0;
  for (let i = start; i < start + period; i++) sum += src[i];
  let prev = sum / period;
  out[start + period - 1] = prev;
  for (let i = start + period; i < src.length; i++) {
    prev = (prev * (period - 1) + src[i]) / period;
    out[i] = prev;
  }
  return out;
}

/** RSI (Wilder). */
export function rsi(close, period = 14) {
  const n = close.length;
  const out = NaNArr(n);
  if (n <= period) return out;
  const gains = new Array(n).fill(0);
  const losses = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const d = close[i] - close[i - 1];
    gains[i] = d > 0 ? d : 0;
    losses[i] = d < 0 ? -d : 0;
  }
  const ag = rma(gains, period, 1);
  const al = rma(losses, period, 1);
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(ag[i])) continue;
    if (al[i] === 0) out[i] = ag[i] === 0 ? 50 : 100;
    else out[i] = 100 - 100 / (1 + ag[i] / al[i]);
  }
  return out;
}

/** MACD (12, 26, 9). */
export function macd(close, fast = 12, slow = 26, signal = 9) {
  const ef = ema(close, fast);
  const es = ema(close, slow);
  const line = close.map((_, i) => ef[i] - es[i]);
  const firstValid = line.findIndex((v) => !Number.isNaN(v));
  const sig = NaNArr(close.length);
  if (firstValid >= 0) {
    const tail = ema(line.slice(firstValid), signal);
    for (let i = 0; i < tail.length; i++) sig[firstValid + i] = tail[i];
  }
  const hist = line.map((v, i) => v - sig[i]);
  return { macd: line, signal: sig, hist };
}

/** Bollinger szalagok (20, 2). width = (felső-alsó)/közép, pctB = helyzet a szalagon belül. */
export function bollinger(close, period = 20, mult = 2) {
  const n = close.length;
  const mid = sma(close, period);
  const upper = NaNArr(n);
  const lower = NaNArr(n);
  const width = NaNArr(n);
  const pctB = NaNArr(n);
  for (let i = period - 1; i < n; i++) {
    let s = 0;
    for (let j = i - period + 1; j <= i; j++) s += (close[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / period);
    upper[i] = mid[i] + mult * sd;
    lower[i] = mid[i] - mult * sd;
    width[i] = mid[i] !== 0 ? (upper[i] - lower[i]) / mid[i] : NaN;
    const range = upper[i] - lower[i];
    pctB[i] = range > 0 ? (close[i] - lower[i]) / range : 0.5;
  }
  return { mid, upper, lower, width, pctB };
}

export function trueRange(high, low, close) {
  return high.map((h, i) => {
    if (i === 0) return h - low[i];
    const pc = close[i - 1];
    return Math.max(h - low[i], Math.abs(h - pc), Math.abs(low[i] - pc));
  });
}

/** ATR (Wilder). */
export function atr(high, low, close, period = 14) {
  return rma(trueRange(high, low, close), period, 0);
}

/** ADX, +DI, -DI (Wilder). */
export function adx(high, low, close, period = 14) {
  const n = close.length;
  const pdm = new Array(n).fill(0);
  const mdm = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const up = high[i] - high[i - 1];
    const down = low[i - 1] - low[i];
    pdm[i] = up > down && up > 0 ? up : 0;
    mdm[i] = down > up && down > 0 ? down : 0;
  }
  const tr = trueRange(high, low, close);
  const str = rma(tr, period, 1);
  const spdm = rma(pdm, period, 1);
  const smdm = rma(mdm, period, 1);
  const pdi = NaNArr(n);
  const mdi = NaNArr(n);
  const dx = NaNArr(n);
  let first = -1;
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(str[i]) || str[i] === 0) continue;
    pdi[i] = (100 * spdm[i]) / str[i];
    mdi[i] = (100 * smdm[i]) / str[i];
    const s = pdi[i] + mdi[i];
    dx[i] = s === 0 ? 0 : (100 * Math.abs(pdi[i] - mdi[i])) / s;
    if (first < 0) first = i;
  }
  const adxArr = first >= 0 ? rma(dx.map((v) => (Number.isNaN(v) ? 0 : v)), period, first) : NaNArr(n);
  return { adx: adxArr, pdi, mdi };
}

/** Lassú sztochasztikus (14, 3, 3). */
export function stochastic(high, low, close, kPeriod = 14, kSmooth = 3, dPeriod = 3) {
  const n = close.length;
  const raw = NaNArr(n);
  for (let i = kPeriod - 1; i < n; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      if (high[j] > hh) hh = high[j];
      if (low[j] < ll) ll = low[j];
    }
    raw[i] = hh === ll ? 50 : (100 * (close[i] - ll)) / (hh - ll);
  }
  const k = smaSkipNaN(raw, kSmooth);
  const d = smaSkipNaN(k, dPeriod);
  return { k, d };
}

function smaSkipNaN(src, period) {
  const out = NaNArr(src.length);
  const first = src.findIndex((v) => !Number.isNaN(v));
  if (first < 0) return out;
  const tail = sma(src.slice(first), period);
  for (let i = 0; i < tail.length; i++) out[first + i] = tail[i];
  return out;
}

/** Változási ütem (ROC) százalékban. */
export function roc(close, period = 10) {
  return close.map((c, i) => (i >= period && close[i - period] !== 0 ? ((c - close[i - period]) / close[i - period]) * 100 : NaN));
}

/**
 * Bill Williams fraktálok. Egy fraktál csak `span` gyertyával később válik
 * megerősítetté (confirmedAt), az elemző kizárólag megerősített fraktálokat használ.
 */
export function fractals(high, low, span = 2) {
  const out = [];
  for (let i = span; i < high.length - span; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = 1; j <= span; j++) {
      if (!(high[i] > high[i - j] && high[i] >= high[i + j])) isHigh = false;
      if (!(low[i] < low[i - j] && low[i] <= low[i + j])) isLow = false;
    }
    if (isHigh) out.push({ index: i, type: 'high', price: high[i], confirmedAt: i + span });
    if (isLow) out.push({ index: i, type: 'low', price: low[i], confirmedAt: i + span });
  }
  return out;
}

/**
 * ZigZag ATR-alapú küszöbbel. Egy fordulópont akkor megerősített, amikor az ár
 * a szélsőértéktől legalább `mult * ATR` távolságra visszafordult. A visszaadott
 * lista csak megerősített pontokat tartalmaz, a `confirmedAt` indexszel együtt;
 * a még alakuló utolsó szakasz külön (`pending`) jön vissza, és a pontozás nem használja.
 */
export function zigzag(high, low, atrArr, mult = 2) {
  const n = high.length;
  const pivots = [];
  let dir = 0; // 1: emelkedő szakasz, -1: csökkenő
  let extIdx = 0;
  let extPrice = NaN;
  let start = atrArr.findIndex((v) => !Number.isNaN(v));
  if (start < 0) return { pivots, pending: null };
  let hiIdx = start;
  let loIdx = start;
  for (let i = start; i < n; i++) {
    const th = atrArr[i] * mult;
    if (dir === 0) {
      if (high[i] > high[hiIdx]) hiIdx = i;
      if (low[i] < low[loIdx]) loIdx = i;
      if (high[hiIdx] - low[i] >= th && hiIdx < i) {
        pivots.push({ index: hiIdx, type: 'high', price: high[hiIdx], confirmedAt: i });
        dir = -1; extIdx = i; extPrice = low[i];
      } else if (high[i] - low[loIdx] >= th && loIdx < i) {
        pivots.push({ index: loIdx, type: 'low', price: low[loIdx], confirmedAt: i });
        dir = 1; extIdx = i; extPrice = high[i];
      }
      continue;
    }
    if (dir === 1) {
      if (high[i] >= extPrice) { extPrice = high[i]; extIdx = i; }
      else if (extPrice - low[i] >= th) {
        pivots.push({ index: extIdx, type: 'high', price: extPrice, confirmedAt: i });
        dir = -1; extIdx = i; extPrice = low[i];
      }
    } else {
      if (low[i] <= extPrice) { extPrice = low[i]; extIdx = i; }
      else if (high[i] - extPrice >= th) {
        pivots.push({ index: extIdx, type: 'low', price: extPrice, confirmedAt: i });
        dir = 1; extIdx = i; extPrice = high[i];
      }
    }
  }
  const pending = dir === 0 ? null : { index: extIdx, type: dir === 1 ? 'high' : 'low', price: extPrice };
  return { pivots, pending };
}

/** Az adott index százalékrangja az előző `lookback` értékhez viszonyítva (0..1). */
export function percentileRank(arr, i, lookback = 100) {
  const v = arr[i];
  if (Number.isNaN(v)) return NaN;
  let below = 0;
  let count = 0;
  for (let j = Math.max(0, i - lookback); j < i; j++) {
    if (Number.isNaN(arr[j])) continue;
    count++;
    if (arr[j] < v) below++;
  }
  return count < 20 ? NaN : below / count;
}

/** Egy sorozat meredeksége az utolsó `len` pontra (legkisebb négyzetek). */
export function slope(arr, i, len = 5) {
  if (i - len + 1 < 0) return NaN;
  let sx = 0, sy = 0, sxy = 0, sxx = 0;
  for (let k = 0; k < len; k++) {
    const y = arr[i - len + 1 + k];
    if (Number.isNaN(y)) return NaN;
    sx += k; sy += y; sxy += k * y; sxx += k * k;
  }
  return (len * sxy - sx * sy) / (len * sxx - sx * sx);
}
