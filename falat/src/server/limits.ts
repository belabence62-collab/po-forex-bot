import { budapestDay, db } from './db';
import { UserError } from './http';

const env = (name: string, fallback: number) => {
  const n = Number(process.env[name] || fallback);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const PER_USER = { recept: () => env('FALAT_DAILY_PER_USER', 10), heti: () => env('FALAT_DAILY_PLANS', 3), ujsag: () => 15 };

const used = (who: string) => (db().prepare('SELECT n FROM usage WHERE who = ? AND day = ?').get(who, budapestDay())?.n as number) ?? 0;
function bump(who: string) {
  db().prepare('INSERT INTO usage VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1').run(who, budapestDay());
}

/** Fizetős AI-kérés előtt: ellenőrzi a napi keretet, és lefoglal egy kérést. */
export function spend(userId: number, kind: keyof typeof PER_USER) {
  const who = `${kind}:${userId}`;
  if (used(who) >= PER_USER[kind]()) throw new UserError(429, 'Erre mára elfogyott a kereted. Holnap újra próbálhatod.');
  if (used('ossz') >= env('FALAT_DAILY_TOTAL', 50)) throw new UserError(429, 'Mára mindenki kerete elfogyott. Holnap újra próbálhatod.');
  bump(who);
  bump('ossz');
  db().prepare('DELETE FROM usage WHERE day < ?').run(budapestDay(-2));
}

/** Napi korlát belépési próbálkozásokra és regisztrációra. */
export function attempt(key: string, max: number) {
  if (used(key) >= max) throw new UserError(429, 'Túl sok próbálkozás. Próbáld újra holnap.');
  bump(key);
}
