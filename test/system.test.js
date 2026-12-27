import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Monitor, sanitizeSettings, ALL_ASSETS } from '../server/monitor.js';
import { createApp } from '../server/index.js';
import { runBacktestOnCandles } from '../server/backtest.js';
import { computeSeries } from '../server/engine/features.js';
import { analyze, lastClosedIndex, MIN_BARS } from '../server/engine/analyzer.js';
import { getAsset } from '../server/assets.js';
import { outcome } from '../server/signals.js';
import { syntheticCandles, aggregate } from './fixtures.js';

const M = 60_000;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'spa-'));

// Teszt-szolgáltató: előre adott (mesterséges) gyertyákból szolgál ki a
// mockolt óra szerint – csak tesztekhez.
function fakeProvider(byTf) {
  return {
    id: 'fake', name: 'Teszt', status: { ok: true, message: 'teszt', at: 0 },
    configured: () => true,
    supportsTf: (tf) => tf in byTf,
    async fetchCandles(asset, tf, count) {
      const d = { M1: M, M5: 5 * M, M15: 15 * M }[tf];
      const now = Date.now();
      const out = byTf[tf].filter((c) => c.t <= now).map((c) => ({ ...c, complete: c.t + d <= now }));
      return out.slice(-count);
    },
    async fetchHistory(asset, tf, count) { return this.fetchCandles(asset, tf, count); },
  };
}

function findSignalIndex(m1, m5, m15, market, minScore) {
  const s = computeSeries(m1); const s5 = computeSeries(m5); const s15 = computeSeries(m15);
  for (let i = 600; i < m1.length - 10; i++) {
    const ct = m1[i].t + M;
    const a = analyze({ market, tf: 'M1', series: s, i, minScore,
      htf: [{ tf: 'M5', series: s5, j: lastClosedIndex(m5, 'M5', ct) }, { tf: 'M15', series: s15, j: lastClosedIndex(m15, 'M15', ct) }] });
    if (a.decision.signal) return { i, a };
  }
  return null;
}

test('Monitor: gyertyazárás → jelzés → lejárat → automatikus kiértékelés', async (t) => {
  const start = Date.UTC(2026, 11, 14, 0, 0);
  const m1 = syntheticCandles({ n: 1600, start, seed: 5, price: 40000 });
  const m5 = aggregate(m1, M, 5 * M);
  const m15 = aggregate(m1, M, 15 * M);
  const found = findSignalIndex(m1, m5, m15, 'crypto', 80);
  assert.ok(found, 'a tesztsorozatban kell lennie legalább egy jelzésnek');
  const { i, a } = found;

  let fakeNow = m1[i].t + M + 3000; // 3 mp-cel a jelzőgyertya zárása után
  t.mock.method(Date, 'now', () => fakeNow);
  const dir = tmp();
  const prov = fakeProvider({ M1: m1, M5: m5, M15: m15 });
  const monitor = new Monitor({ providers: { byMarket: { crypto: prov }, all: { fake: prov }, custom: { save() {} }, for: () => prov }, dataDir: dir });
  monitor.updateSettings({ assets: ['BTCUSD'], timeframes: ['M1'], minScore: 80, running: true, minPayout: 85, payouts: { BTCUSD: 90 } });
  const events = [];
  monitor.on('signal', (s) => events.push(['signal', s]));
  monitor.on('signal-closed', (s) => events.push(['closed', s]));

  const asset = getAsset('BTCUSD');
  await monitor.processClose(asset, 'M1', m1[i].t);
  const open = monitor.book.open();
  assert.equal(open.length, 1, 'egy nyitott jelzés');
  const sig = open[0];
  assert.equal(sig.direction, a.decision.direction);
  assert.equal(sig.entryPrice, m1[i].c, 'belépő = a jelzőgyertya záróára');
  assert.equal(sig.signalTime, m1[i].t + M);
  assert.equal(sig.expiresAt, sig.signalTime + a.decision.expiryMs);
  assert.ok(sig.reasons.length && sig.confirmations.length);
  assert.equal(sig.payout, 90);
  const snapshot = JSON.stringify({ ...sig, status: undefined });

  // Ugyanarra a gyertyára nincs második jelzés
  await monitor.processClose(asset, 'M1', m1[i].t);
  assert.equal(monitor.book.signals.length, 1);

  // Lejárat előtt nincs kiértékelés
  fakeNow = sig.expiresAt - 1000;
  await monitor.evaluate(sig);
  assert.equal(sig.status, 'OPEN');

  // Lejárat után a lejárati gyertya záróára dönt
  fakeNow = sig.expiresAt + 3000;
  await monitor.evaluate(sig);
  const k = a.decision.expiryCandles;
  assert.equal(sig.status, 'CLOSED');
  assert.equal(sig.exitPrice, m1[i + k].c);
  assert.equal(sig.result, outcome(sig.direction, sig.entryPrice, m1[i + k].c));
  // A rögzített elemzési adatok nem változtak
  const after = JSON.parse(snapshot);
  for (const key of ['score', 'reasons', 'confirmations', 'indicators', 'entryPrice', 'signalTime', 'direction']) {
    assert.deepEqual(sig[key], after[key], `${key} nem módosulhat`);
  }
  assert.deepEqual(events.map((e) => e[0]), ['signal', 'closed']);
  monitor.book.flush();
  fs.rmSync(dir, { recursive: true });
});

test('Monitor: a minimális kifizetés alatti vagy ismeretlen kifizetésű párra nincs jelzés', async (t) => {
  const start = Date.UTC(2026, 11, 14, 0, 0);
  const m1 = syntheticCandles({ n: 1600, start, seed: 5, price: 40000 });
  const m5 = aggregate(m1, M, 5 * M);
  const m15 = aggregate(m1, M, 15 * M);
  const { i } = findSignalIndex(m1, m5, m15, 'crypto', 80);
  t.mock.method(Date, 'now', () => m1[i].t + M + 3000);
  const prov = fakeProvider({ M1: m1, M5: m5, M15: m15 });
  for (const payouts of [{}, { BTCUSD: 84 }, { BTCUSD: 88 }]) {
    const dir = tmp();
    const monitor = new Monitor({ providers: { byMarket: { crypto: prov }, all: { fake: prov }, custom: { save() {} }, for: () => prov }, dataDir: dir });
    monitor.updateSettings({ assets: ['BTCUSD'], timeframes: ['M1'], minScore: 80, running: true, minPayout: 90, payouts });
    await monitor.processClose(getAsset('BTCUSD'), 'M1', m1[i].t);
    assert.equal(monitor.book.signals.length, 0, JSON.stringify(payouts));
    const st = monitor.status().pairs[0];
    assert.equal(st.payoutOk, false);
    assert.match(st.message, /kihagyva/);
    fs.rmSync(dir, { recursive: true });
  }
});

test('Monitor: elavult adatnál (pl. piac zárva) nincs jelzés', async (t) => {
  const start = Date.UTC(2026, 11, 14, 0, 0);
  const m1 = syntheticCandles({ n: 1600, start, seed: 5, price: 40000 });
  const m5 = aggregate(m1, M, 5 * M);
  const m15 = aggregate(m1, M, 15 * M);
  const { i } = findSignalIndex(m1, m5, m15, 'crypto', 80);
  // Az óra 10 perccel később jár, mint az utolsó elérhető gyertya
  const fakeNow = m1[i].t + 11 * M + 30_000;
  t.mock.method(Date, 'now', () => fakeNow);
  const dir = tmp();
  const cut = (arr) => arr.filter((c) => c.t <= m1[i].t);
  const prov = fakeProvider({ M1: cut(m1), M5: cut(m5), M15: cut(m15) });
  const monitor = new Monitor({ providers: { byMarket: { crypto: prov }, all: { fake: prov }, custom: { save() {} }, for: () => prov }, dataDir: dir });
  monitor.updateSettings({ assets: ['BTCUSD'], timeframes: ['M1'], minScore: 80, running: true });
  await monitor.processClose(getAsset('BTCUSD'), 'M1', Math.floor(fakeNow / M) * M - M);
  assert.equal(monitor.book.signals.length, 0);
  fs.rmSync(dir, { recursive: true });
});

test('Backtest: a kimenet a lejárati gyertyából jön, jelzések nem fedik egymást', async () => {
  const start = Date.UTC(2026, 11, 1, 0, 0);
  const m1 = syntheticCandles({ n: 3000, start, seed: 21 });
  const m5 = aggregate(m1, M, 5 * M);
  const m15 = aggregate(m1, M, 15 * M);
  const r = await runBacktestOnCandles({ asset: getAsset('EURUSD'), tf: 'M1', candles: m1, htf: [{ tf: 'M5', candles: m5 }, { tf: 'M15', candles: m15 }], minScore: 75, cooldownCandles: 2 });
  assert.equal(r.analyzedBars, m1.length - (MIN_BARS - 1));
  const idx = new Map(m1.map((c, k) => [c.t + M, k]));
  let prevEnd = -Infinity;
  for (const tr of r.trades) {
    const i = idx.get(tr.signalTime);
    assert.equal(tr.entryPrice, m1[i].c);
    assert.equal(tr.exitPrice, m1[i + tr.expiryCandles].c);
    assert.equal(tr.result, outcome(tr.direction, tr.entryPrice, tr.exitPrice));
    assert.ok(tr.signalTime >= prevEnd, 'átfedés nélkül');
    prevEnd = tr.closeTime + 2 * M;
  }
  assert.equal(r.stats.total, r.trades.length);
});

test('Minden pár figyelése: alapértelmezés és egyszeri átállás a régi beállításból', () => {
  const fresh = tmp();
  const m1 = new Monitor({ providers: { byMarket: {}, all: {}, custom: { save() {} }, for: () => null }, dataDir: fresh });
  assert.equal(m1.settings.assets.length, ALL_ASSETS.length, 'új telepítésnél minden pár');
  assert.ok(['forex', 'otc', 'crypto'].every((mk) => m1.settings.assets.some((id) => getAsset(id).market === mk)));
  const old = tmp();
  fs.writeFileSync(path.join(old, 'settings.json'), JSON.stringify({ assets: ['EURUSD'], timeframes: ['M5'], minScore: 85, payouts: { EURUSD: 90 } }));
  const m2 = new Monitor({ providers: { byMarket: {}, all: {}, custom: { save() {} }, for: () => null }, dataDir: old });
  assert.equal(m2.settings.assets.length, ALL_ASSETS.length, 'régi beállításból minden pár');
  assert.deepEqual(m2.settings.timeframes, ['M5'], 'a többi beállítás megmarad');
  assert.equal(m2.settings.payouts.EURUSD, 90);
  // Az átállás egyszeri: utána a felhasználó választása marad
  m2.updateSettings({ assets: ['BTCUSD'] });
  const m3 = new Monitor({ providers: { byMarket: {}, all: {}, custom: { save() {} }, for: () => null }, dataDir: old });
  assert.deepEqual(m3.settings.assets, ['BTCUSD']);
  for (const d of [fresh, old]) fs.rmSync(d, { recursive: true });
});

test('Beállítások validálása', () => {
  const s = sanitizeSettings({ assets: ['EURUSD', 'NINCS', 'EURUSD'], timeframes: ['H1', 'M5'], minScore: 50, cooldownCandles: -3, maxSignalsPerHour: 999, running: 'x' });
  assert.deepEqual(s.assets, ['EURUSD']);
  assert.deepEqual(s.timeframes, ['M5']);
  assert.equal(s.minScore, 70);
  assert.equal(s.cooldownCandles, 0);
  assert.equal(s.maxSignalsPerHour, 60);
  assert.equal(s.running, true);
  assert.equal(s.minPayout, 85, 'alapértelmezés 85%');
  assert.equal(sanitizeSettings({ minPayout: 60 }).minPayout, 85, 'a legkisebb érték 85%');
  assert.equal(sanitizeSettings({ minPayout: 92 }).minPayout, 92);
  assert.equal(sanitizeSettings({ minPayout: 150 }).minPayout, 100);
  assert.deepEqual(sanitizeSettings({ payouts: { EURUSD: '92', BTCUSD: 0, NINCS: 90, GBPUSD: 'x', USDJPY: 101, AUDUSD: null } }).payouts, { EURUSD: 92 });
});

test('HTTP: hozzáférés-védelem, OTC kulcs, biztonsági fejlécek, útvonal-bejárás tiltása', async () => {
  const dir = tmp();
  const app = createApp({
    host: '127.0.0.1', port: 0, accessToken: 'titok', dataDir: dir, publicDir: path.join(ROOT, 'public'),
    oandaToken: '', oandaEnv: 'practice', twelveKey: '', twelveRpm: 8, forexProvider: 'oanda', binanceRest: 'http://127.0.0.1:9', ingestKey: 'ingest-k',
  });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    let res = await fetch(`${base}/api/status`);
    assert.equal(res.status, 401);
    res = await fetch(`${base}/api/status`, { headers: { Authorization: 'Bearer titok' } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const st = await res.json();
    assert.equal(st.markets.forex.configured, false);
    // A titkos kulcsok sosem kerülnek a válaszba
    const meta = await (await fetch(`${base}/api/meta`, { headers: { Authorization: 'Bearer titok' } })).text();
    assert.ok(!meta.includes('ingest-k') && !meta.includes('titok'));

    res = await fetch(`${base}/api/ingest`, { method: 'POST', headers: { 'X-Ingest-Key': 'rossz', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 401);
    res = await fetch(`${base}/api/ingest`, { method: 'POST', headers: { 'X-Ingest-Key': 'ingest-k', 'Content-Type': 'application/json' }, body: JSON.stringify({ asset: 'EURUSD', ticks: [{ t: Date.now(), p: 1.1 }] }) });
    assert.equal(res.status, 400, 'normál piaci eszközre nem lehet OTC adatot tölteni');
    res = await fetch(`${base}/api/ingest`, { method: 'POST', headers: { 'X-Ingest-Key': 'ingest-k', 'Content-Type': 'application/json' }, body: JSON.stringify({ asset: 'EURUSD_OTC', ticks: [{ t: Date.now() - 1000, p: 1.1 }] }) });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).accepted, 1);
    res = await fetch(`${base}/api/ingest`, { method: 'POST', headers: { 'X-Ingest-Key': 'ingest-k', 'Content-Type': 'application/json' }, body: '{nem json' });
    assert.equal(res.status, 400);

    res = await fetch(`${base}/%2e%2e/package.json`);
    assert.ok([403, 404].includes(res.status));
    res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /SMART PRECISION/);

    // Adatforrás nélkül a grafikon nem talál ki árat
    const ch = await (await fetch(`${base}/api/chart?asset=EURUSD&tf=M1`, { headers: { Authorization: 'Bearer titok' } })).json();
    assert.equal(ch.candles.length, 0);
    assert.equal(ch.forming, null);
    assert.match(ch.error, /OANDA_TOKEN/);
  } finally {
    app.close();
    fs.rmSync(dir, { recursive: true });
  }
});

test('A projektben nincs Telegram-integráció', () => {
  const hits = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      if (['node_modules', '.git', 'data', 'test'].includes(f.name)) continue;
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.(js|html|css|json|md|example)$/.test(f.name) || f.name.startsWith('.env')) {
        if (/telegram/i.test(fs.readFileSync(p, 'utf8'))) hits.push(p);
      }
    }
  };
  walk(ROOT);
  assert.deepEqual(hits, []);
});
