// Adattároló interfész + SQLite (alapértelmezett) és PostgreSQL (DATABASE_URL esetén) megvalósítás.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Instrument, Market, Signal, SignalStatus } from '../../shared/types';

export interface SignalQuery {
  limit?: number;
  offset?: number;
  market?: Market;
  status?: SignalStatus;
  instrumentId?: string;
  since?: number;
}

export interface Store {
  kind: 'sqlite' | 'postgres';
  init(): Promise<void>;
  close(): Promise<void>;
  ping(): Promise<boolean>;
  getSetting<T>(key: string): Promise<T | null>;
  setSetting(key: string, value: unknown): Promise<void>;
  listInstruments(): Promise<Instrument[]>;
  upsertInstrument(i: Instrument): Promise<void>;
  deleteInstrument(id: string): Promise<void>;
  insertSignal(s: Signal): Promise<void>;
  updateSignalResult(id: string, status: SignalStatus, closePrice: number | null, closedAt: number | null): Promise<void>;
  listSignals(q?: SignalQuery): Promise<Signal[]>;
  countSignals(q?: SignalQuery): Promise<number>;
  activeSignals(): Promise<Signal[]>;
}

const SIGNAL_COLS = [
  'id', 'instrument_id', 'symbol', 'market', 'direction', 'timeframe', 'expiry_min', 'entry_price', 'entry_time',
  'expiry_time', 'candle_time', 'strength', 'confirmations', 'total_checks', 'trend', 'indicators', 'reasons', 'status',
  'close_price', 'closed_at', 'source', 'created_at',
] as const;

function signalToRow(s: Signal): unknown[] {
  return [
    s.id, s.instrumentId, s.symbol, s.market, s.direction, s.timeframe, s.expiryMin, s.entryPrice, s.entryTime,
    s.expiryTime, s.candleTime, s.strength, s.confirmations, s.totalChecks, s.trend, JSON.stringify(s.indicators),
    JSON.stringify(s.reasons), s.status, s.closePrice, s.closedAt, s.source, s.createdAt,
  ];
}

function rowToSignal(r: Record<string, any>): Signal {
  return {
    id: r.id,
    instrumentId: r.instrument_id,
    symbol: r.symbol,
    market: r.market,
    direction: r.direction,
    timeframe: Number(r.timeframe),
    expiryMin: Number(r.expiry_min),
    entryPrice: Number(r.entry_price),
    entryTime: Number(r.entry_time),
    expiryTime: Number(r.expiry_time),
    candleTime: Number(r.candle_time),
    strength: Number(r.strength),
    confirmations: Number(r.confirmations),
    totalChecks: Number(r.total_checks),
    trend: r.trend,
    indicators: JSON.parse(r.indicators || '[]'),
    reasons: JSON.parse(r.reasons || '[]'),
    status: r.status,
    closePrice: r.close_price == null ? null : Number(r.close_price),
    closedAt: r.closed_at == null ? null : Number(r.closed_at),
    source: r.source,
    createdAt: Number(r.created_at),
  };
}

function rowToInstrument(r: Record<string, any>): Instrument {
  return {
    id: r.id,
    market: r.market,
    symbol: r.symbol,
    enabled: !!Number(r.enabled),
    custom: !!Number(r.custom),
    sort: Number(r.sort),
  };
}

function buildWhere(q: SignalQuery, ph: (n: number) => string): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  const add = (cond: string, v: unknown) => {
    params.push(v);
    parts.push(cond.replace('?', ph(params.length)));
  };
  if (q.market) add('market = ?', q.market);
  if (q.status) add('status = ?', q.status);
  if (q.instrumentId) add('instrument_id = ?', q.instrumentId);
  if (q.since != null) add('entry_time >= ?', q.since);
  return { sql: parts.length ? `WHERE ${parts.join(' AND ')}` : '', params };
}

const SCHEMA = (big: string, real: string) => `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS instruments (
  id TEXT PRIMARY KEY,
  market TEXT NOT NULL,
  symbol TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  custom INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS signals (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  market TEXT NOT NULL,
  direction TEXT NOT NULL,
  timeframe INTEGER NOT NULL,
  expiry_min INTEGER NOT NULL,
  entry_price ${real} NOT NULL,
  entry_time ${big} NOT NULL,
  expiry_time ${big} NOT NULL,
  candle_time ${big} NOT NULL,
  strength ${real} NOT NULL,
  confirmations INTEGER NOT NULL,
  total_checks INTEGER NOT NULL,
  trend TEXT NOT NULL,
  indicators TEXT NOT NULL,
  reasons TEXT NOT NULL,
  status TEXT NOT NULL,
  close_price ${real},
  closed_at ${big},
  source TEXT NOT NULL,
  created_at ${big} NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_signals_entry ON signals(entry_time);
CREATE INDEX IF NOT EXISTS idx_signals_status ON signals(status);
CREATE INDEX IF NOT EXISTS idx_signals_instr ON signals(instrument_id);
`;

// ---------------------------------------------------------------- SQLite
export class SqliteStore implements Store {
  kind = 'sqlite' as const;
  private db: any;
  constructor(private file: string) {}

  async init() {
    // A node:sqlite beépített modul (Node 22.13+), nincs szükség natív fordításra Windowson sem.
    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
    if (this.file !== ':memory:') fs.mkdirSync(path.dirname(this.file), { recursive: true });
    this.db = new DatabaseSync(this.file);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA('INTEGER', 'REAL'));
  }
  async close() {
    this.db?.close();
  }
  async ping() {
    try {
      this.db.prepare('SELECT 1').get();
      return true;
    } catch {
      return false;
    }
  }
  async getSetting<T>(key: string): Promise<T | null> {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return r ? (JSON.parse(r.value) as T) : null;
  }
  async setSetting(key: string, value: unknown) {
    this.db
      .prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value));
  }
  async listInstruments() {
    return this.db.prepare('SELECT * FROM instruments ORDER BY market, sort, symbol').all().map(rowToInstrument);
  }
  async upsertInstrument(i: Instrument) {
    this.db
      .prepare(
        `INSERT INTO instruments(id, market, symbol, enabled, custom, sort) VALUES(?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, sort = excluded.sort, symbol = excluded.symbol`,
      )
      .run(i.id, i.market, i.symbol, i.enabled ? 1 : 0, i.custom ? 1 : 0, i.sort);
  }
  async deleteInstrument(id: string) {
    this.db.prepare('DELETE FROM instruments WHERE id = ?').run(id);
  }
  async insertSignal(s: Signal) {
    const ph = SIGNAL_COLS.map(() => '?').join(',');
    this.db.prepare(`INSERT INTO signals(${SIGNAL_COLS.join(',')}) VALUES(${ph})`).run(...(signalToRow(s) as any[]));
  }
  async updateSignalResult(id: string, status: SignalStatus, closePrice: number | null, closedAt: number | null) {
    this.db.prepare('UPDATE signals SET status = ?, close_price = ?, closed_at = ? WHERE id = ?').run(status, closePrice, closedAt, id);
  }
  async listSignals(q: SignalQuery = {}) {
    const w = buildWhere(q, () => '?');
    const rows = this.db
      .prepare(`SELECT * FROM signals ${w.sql} ORDER BY entry_time DESC LIMIT ? OFFSET ?`)
      .all(...(w.params as any[]), q.limit ?? 200, q.offset ?? 0);
    return rows.map(rowToSignal);
  }
  async countSignals(q: SignalQuery = {}) {
    const w = buildWhere(q, () => '?');
    const r = this.db.prepare(`SELECT COUNT(*) AS n FROM signals ${w.sql}`).get(...(w.params as any[]));
    return Number(r.n);
  }
  async activeSignals() {
    return this.db.prepare(`SELECT * FROM signals WHERE status = 'active' ORDER BY entry_time`).all().map(rowToSignal);
  }
}

// ---------------------------------------------------------------- PostgreSQL
export class PostgresStore implements Store {
  kind = 'postgres' as const;
  private pool: any;
  constructor(private url: string) {}

  async init() {
    const pg = await import('pg');
    const Pool = (pg as any).default?.Pool ?? (pg as any).Pool;
    this.pool = new Pool({ connectionString: this.url });
    await this.pool.query(SCHEMA('BIGINT', 'DOUBLE PRECISION'));
  }
  async close() {
    await this.pool?.end();
  }
  async ping() {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
  async getSetting<T>(key: string): Promise<T | null> {
    const r = await this.pool.query('SELECT value FROM settings WHERE key = $1', [key]);
    return r.rows[0] ? (JSON.parse(r.rows[0].value) as T) : null;
  }
  async setSetting(key: string, value: unknown) {
    await this.pool.query(
      'INSERT INTO settings(key, value) VALUES($1, $2) ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value',
      [key, JSON.stringify(value)],
    );
  }
  async listInstruments() {
    const r = await this.pool.query('SELECT * FROM instruments ORDER BY market, sort, symbol');
    return r.rows.map(rowToInstrument);
  }
  async upsertInstrument(i: Instrument) {
    await this.pool.query(
      `INSERT INTO instruments(id, market, symbol, enabled, custom, sort) VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(id) DO UPDATE SET enabled = EXCLUDED.enabled, sort = EXCLUDED.sort, symbol = EXCLUDED.symbol`,
      [i.id, i.market, i.symbol, i.enabled ? 1 : 0, i.custom ? 1 : 0, i.sort],
    );
  }
  async deleteInstrument(id: string) {
    await this.pool.query('DELETE FROM instruments WHERE id = $1', [id]);
  }
  async insertSignal(s: Signal) {
    const ph = SIGNAL_COLS.map((_, i) => `$${i + 1}`).join(',');
    await this.pool.query(`INSERT INTO signals(${SIGNAL_COLS.join(',')}) VALUES(${ph})`, signalToRow(s));
  }
  async updateSignalResult(id: string, status: SignalStatus, closePrice: number | null, closedAt: number | null) {
    await this.pool.query('UPDATE signals SET status = $1, close_price = $2, closed_at = $3 WHERE id = $4', [status, closePrice, closedAt, id]);
  }
  async listSignals(q: SignalQuery = {}) {
    const w = buildWhere(q, (n) => `$${n}`);
    const n = w.params.length;
    const r = await this.pool.query(
      `SELECT * FROM signals ${w.sql} ORDER BY entry_time DESC LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...w.params, q.limit ?? 200, q.offset ?? 0],
    );
    return r.rows.map(rowToSignal);
  }
  async countSignals(q: SignalQuery = {}) {
    const w = buildWhere(q, (n) => `$${n}`);
    const r = await this.pool.query(`SELECT COUNT(*) AS n FROM signals ${w.sql}`, w.params);
    return Number(r.rows[0].n);
  }
  async activeSignals() {
    const r = await this.pool.query(`SELECT * FROM signals WHERE status = 'active' ORDER BY entry_time`);
    return r.rows.map(rowToSignal);
  }
}

export async function createStore(opts: { databaseUrl?: string; sqlitePath: string }): Promise<Store> {
  const store: Store = opts.databaseUrl ? new PostgresStore(opts.databaseUrl) : new SqliteStore(opts.sqlitePath);
  await store.init();
  return store;
}
