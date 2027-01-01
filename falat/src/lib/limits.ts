import { createHash, timingSafeEqual } from 'node:crypto';

// Csak a szerveren fut. A számlálók a memóriában élnek: újraindításkor nullázódnak,
// és egyetlen futó példányra érvényesek. A végső fék a Claude Console-ban beállított költési korlát.

const limit = (name: string, fallback: number) => {
  const n = Number(process.env[name] || fallback);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

let day = '';
const counts = new Map<string, number>();

function today() {
  const now = new Date().toISOString().slice(0, 10);
  if (now !== day) {
    day = now;
    counts.clear();
  }
}
const get = (key: string) => counts.get(key) ?? 0;
const bump = (key: string) => counts.set(key, get(key) + 1);

const sha = (s: string) => createHash('sha256').update(s).digest();

/** A hívó címe. A proxy által utoljára hozzáfűzött érték az, amit a hívó nem tud hamisítani. */
function caller(request: Request) {
  return request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',').pop()?.trim() ?? 'local';
}

export type Denied = { status: 401 | 429; code?: 'access'; error: string };

/** Ellenőrzi a belépőkódot és a napi keretet. Ha minden rendben, lefoglal egy kérést. */
export function admit(request: Request): Denied | null {
  today();
  const ip = caller(request);
  const expected = process.env.FALAT_ACCESS_CODE;
  if (expected) {
    if (get(`bad:${ip}`) >= 20) return { status: 429, error: 'Túl sok hibás belépőkód. Próbáld újra holnap.' };
    const given = request.headers.get('x-falat-code') ?? '';
    if (!timingSafeEqual(sha(given), sha(encodeURIComponent(expected.trim())))) {
      if (given) bump(`bad:${ip}`);
      return { status: 401, code: 'access', error: given ? 'Hibás belépőkód.' : 'A receptkéréshez belépőkód kell.' };
    }
  }
  if (get(`ip:${ip}`) >= limit('FALAT_DAILY_PER_USER', 10)) return { status: 429, error: 'Elfogyott a mai kereted. Holnap újra kérhetsz receptet.' };
  if (get('all') >= limit('FALAT_DAILY_TOTAL', 50)) return { status: 429, error: 'Mára mindenki kerete elfogyott. Holnap újra kérhetsz receptet.' };
  bump(`ip:${ip}`);
  bump('all');
  return null;
}
