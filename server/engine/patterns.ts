// Gyertyaalakzat-felismerés lezárt gyertyákon.
import type { Candle, Direction } from '../../shared/types';

export interface PatternHit {
  name: string;
  direction: Direction;
  strength: number; // 0.5 – 1
}

const body = (c: Candle) => Math.abs(c.close - c.open);
const range = (c: Candle) => c.high - c.low;
const upperWick = (c: Candle) => c.high - Math.max(c.open, c.close);
const lowerWick = (c: Candle) => Math.min(c.open, c.close) - c.low;
const bull = (c: Candle) => c.close > c.open;
const bear = (c: Candle) => c.close < c.open;

/**
 * A legutolsó (lezárt) gyertyá(k)on keres alakzatokat.
 * @param candles lezárt gyertyák, időrendben
 * @param localTrend az alakzat előtti rövid irány (fordulós alakzatokhoz)
 */
export function detectPatterns(candles: Candle[], localTrend: 'up' | 'down' | 'sideways'): PatternHit[] {
  const hits: PatternHit[] = [];
  if (candles.length < 3) return hits;
  const c = candles[candles.length - 1];
  const p = candles[candles.length - 2];
  const pp = candles[candles.length - 3];
  const r = range(c);
  if (r <= 0) return hits;

  // Bullish / Bearish engulfing
  if (bear(p) && bull(c) && c.close >= p.open && c.open <= p.close && body(c) > body(p) * 1.05) {
    hits.push({ name: 'Bullish engulfing', direction: 'CALL', strength: localTrend === 'down' ? 1 : 0.7 });
  }
  if (bull(p) && bear(c) && c.close <= p.open && c.open >= p.close && body(c) > body(p) * 1.05) {
    hits.push({ name: 'Bearish engulfing', direction: 'PUT', strength: localTrend === 'up' ? 1 : 0.7 });
  }

  // Hammer / pin bar alul (bullish)
  if (lowerWick(c) >= 2 * body(c) && upperWick(c) <= 0.35 * r && body(c) <= 0.4 * r && localTrend !== 'up') {
    hits.push({ name: 'Kalapács / alsó pin bar', direction: 'CALL', strength: localTrend === 'down' ? 0.9 : 0.6 });
  }
  // Shooting star / pin bar felül (bearish)
  if (upperWick(c) >= 2 * body(c) && lowerWick(c) <= 0.35 * r && body(c) <= 0.4 * r && localTrend !== 'down') {
    hits.push({ name: 'Hullócsillag / felső pin bar', direction: 'PUT', strength: localTrend === 'up' ? 0.9 : 0.6 });
  }

  // Morning star / Evening star (3 gyertyás)
  if (bear(pp) && body(p) < body(pp) * 0.5 && bull(c) && c.close > (pp.open + pp.close) / 2) {
    hits.push({ name: 'Morning star', direction: 'CALL', strength: 0.9 });
  }
  if (bull(pp) && body(p) < body(pp) * 0.5 && bear(c) && c.close < (pp.open + pp.close) / 2) {
    hits.push({ name: 'Evening star', direction: 'PUT', strength: 0.9 });
  }

  // Three white soldiers / three black crows (momentum)
  if (bull(pp) && bull(p) && bull(c) && p.close > pp.close && c.close > p.close && body(c) > 0.5 * r) {
    hits.push({ name: 'Három fehér katona', direction: 'CALL', strength: 0.6 });
  }
  if (bear(pp) && bear(p) && bear(c) && p.close < pp.close && c.close < p.close && body(c) > 0.5 * r) {
    hits.push({ name: 'Három fekete varjú', direction: 'PUT', strength: 0.6 });
  }

  // Tweezer bottom / top
  const tol = r * 0.05;
  if (bear(p) && bull(c) && Math.abs(p.low - c.low) <= tol && localTrend === 'down') {
    hits.push({ name: 'Tweezer bottom', direction: 'CALL', strength: 0.7 });
  }
  if (bull(p) && bear(c) && Math.abs(p.high - c.high) <= tol && localTrend === 'up') {
    hits.push({ name: 'Tweezer top', direction: 'PUT', strength: 0.7 });
  }
  return hits;
}

export function isDoji(c: Candle): boolean {
  const r = range(c);
  return r > 0 && body(c) <= r * 0.1;
}
