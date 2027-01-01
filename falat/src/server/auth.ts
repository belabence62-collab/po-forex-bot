import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { db } from './db';
import { callerIp, UserError } from './http';
import { attempt } from './limits';

const kdf = promisify(scrypt) as (pass: string, salt: string, len: number) => Promise<Buffer>;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const SESSION_DAYS = 180;

async function hash(pass: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await kdf(pass, salt, 32)).toString('hex')}`;
}
async function matches(pass: string, stored: string) {
  const [salt, key] = stored.split(':');
  return timingSafeEqual(await kdf(pass, salt, 32), Buffer.from(key, 'hex'));
}
// Ismeretlen e-mailnél ezzel számolunk, hogy a válaszidő ne árulja el, létezik-e a fiók.
const DUMMY = `${'0'.repeat(32)}:${'0'.repeat(64)}`;

function openSession(userId: number, email: string) {
  const token = randomBytes(32).toString('base64url');
  db().prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  db().prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(sha(token), userId, Date.now() + SESSION_DAYS * 86_400_000);
  return { token, email };
}

export async function register(request: Request, email: string, password: string, invite: string) {
  const expected = process.env.FALAT_ACCESS_CODE?.trim();
  if (expected && sha(invite.trim()) !== sha(expected)) {
    attempt(`kod:${callerIp(request)}`, 20);
    throw new UserError(403, invite.trim() ? 'Hibás meghívókód.' : 'A regisztrációhoz meghívókód kell.');
  }
  attempt(`reg:${callerIp(request)}`, 10);
  const pass = await hash(password);
  const r = db().prepare('INSERT INTO users (email, pass, created) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(email, pass, new Date().toISOString());
  if (!r.changes) throw new UserError(409, 'Ezzel az e-mail-címmel már van fiók. Lépj be.');
  return openSession(Number(r.lastInsertRowid), email);
}

export async function login(request: Request, email: string, password: string) {
  attempt(`login:${callerIp(request)}:${email}`, 20);
  attempt(`login:${callerIp(request)}`, 100);
  const u = db().prepare('SELECT id, pass FROM users WHERE email = ?').get(email) as { id: number; pass: string } | undefined;
  if (!(await matches(password, u?.pass ?? DUMMY)) || !u) throw new UserError(403, 'Hibás e-mail-cím vagy jelszó.');
  return openSession(u.id, email);
}

const bearer = (request: Request) => sha(request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '');

export function requireUser(request: Request) {
  const s = db().prepare('SELECT user_id FROM sessions WHERE token = ? AND expires > ?').get(bearer(request), Date.now());
  if (!s) throw new UserError(401, 'Lejárt a belépésed. Lépj be újra.');
  return s.user_id as number;
}

export function logout(request: Request) {
  db().prepare('DELETE FROM sessions WHERE token = ?').run(bearer(request));
}

export async function deleteAccount(request: Request, password: string) {
  const id = requireUser(request);
  attempt(`torles:${id}`, 10);
  const u = db().prepare('SELECT pass FROM users WHERE id = ?').get(id) as { pass: string };
  if (!(await matches(password, u.pass))) throw new UserError(403, 'Hibás jelszó.');
  db().prepare('DELETE FROM users WHERE id = ?').run(id);
}
