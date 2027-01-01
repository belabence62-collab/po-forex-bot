import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, pass TEXT NOT NULL, created TEXT NOT NULL, data TEXT, rev INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS usage (who TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (who, day));
CREATE TABLE IF NOT EXISTS plans (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, started INTEGER NOT NULL, status TEXT NOT NULL, body TEXT, error TEXT);
CREATE TABLE IF NOT EXISTS leaflet (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, store TEXT NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL, pack TEXT NOT NULL, old INTEGER, until TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS offers (id TEXT PRIMARY KEY, chain TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL, pack TEXT NOT NULL, bulk INTEGER NOT NULL, price INTEGER NOT NULL, unit_price REAL, card INTEGER, old INTEGER, until TEXT, varies INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS history (id TEXT NOT NULL, day TEXT NOT NULL, price INTEGER NOT NULL, PRIMARY KEY (id, day)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
`;

// A fejlesztői szerver újratöltéskor újraértékeli a modult, ezért a kapcsolat globális.
const g = globalThis as { falatDb?: DatabaseSync };

export function db() {
  if (!g.falatDb) {
    const dir = process.env.FALAT_DATA_DIR || join(process.cwd(), 'data');
    mkdirSync(dir, { recursive: true });
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    const d = new DatabaseSync(join(dir, 'falat.db'));
    d.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    d.exec(SCHEMA);
    g.falatDb = d;
  }
  return g.falatDb;
}

export function transaction(fn: () => void) {
  const d = db();
  d.exec('BEGIN IMMEDIATE');
  try {
    fn();
    d.exec('COMMIT');
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}

/** Magyar naptári nap ÉÉÉÉ-HH-NN alakban. */
export const budapestDay = (offset = 0) =>
  new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Budapest' });
