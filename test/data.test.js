import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CandleStore, dataQuality } from '../server/data/candleStore.js';
import { CustomFeedProvider } from '../server/providers/custom.js';
import { parseKlines, aggregateTo } from '../server/providers/binance.js';
import { parseOandaCandles } from '../server/providers/oanda.js';
import { parseTwelve } from '../server/providers/twelvedata.js';
import { outcome, Cooldown, SignalBook } from '../server/signals.js';
import { computeStats } from '../server/stats.js';
import { getAsset } from '../server/assets.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const M = 60_000;

test('CandleStore: lezárt és alakuló gyertya szétválasztása, piactípusonként külön kulcs', () => {
  const st = new CandleStore();
  const now = 10 * M + 30_000;
  st.merge('forex', 'EURUSD', 'M1', [
    { t: 8 * M, o: 1, h: 1.1, l: 0.9, c: 1.05 },
    { t: 9 * M, o: 1.05, h: 1.1, l: 1, c: 1.02 },
    { t: 10 * M, o: 1.02, h: 1.03, l: 1.01, c: 1.025 },
  ], now);
  const e = st.get('forex', 'EURUSD', 'M1');
  assert.equal(e.closed.length, 2);
  assert.equal(e.forming.t, 10 * M);
  assert.equal(st.get('otc', 'EURUSD', 'M1').closed.length, 0, 'OTC és normál adat nem keveredhet');
  // A szolgáltató explicit complete:false jelzése felülírja az időt
  st.merge('forex', 'EURUSD', 'M1', [{ t: 9 * M, o: 1.05, h: 1.1, l: 1, c: 1.03, complete: true }], now);
  assert.equal(e.closed.at(-1).c, 1.03);
  // Érvénytelen gyertya elutasítva
  st.merge('forex', 'EURUSD', 'M1', [{ t: 7 * M, o: -1, h: 1, l: 1, c: 1 }], now);
  assert.equal(e.closed.length, 2);
});

test('dataQuality: elavult adat és hiányos sorozat felismerése', () => {
  const now = 1000 * M + 5000;
  const mk = (ts) => ts.map((t) => ({ t: t * M, o: 1, h: 1, l: 1, c: 1 }));
  const fresh = mk(Array.from({ length: 120 }, (_, i) => 880 + i));
  assert.equal(dataQuality(fresh, 'M1', now).ok, true);
  const stale = mk(Array.from({ length: 120 }, (_, i) => 800 + i));
  assert.equal(dataQuality(stale, 'M1', now).code, 'STALE');
  const gappy = mk(Array.from({ length: 120 }, (_, i) => 999 - i * 2).reverse());
  assert.equal(dataQuality(gappy, 'M1', now).code, 'GAPS');
  assert.equal(dataQuality([], 'M1', now).code, 'NO_DATA');
});

test('OTC betöltés: tickekből gyertyák, lezárt gyertya nem módosul, jövőbeli tick elutasítva', async () => {
  const p = new CustomFeedProvider({ key: 'k' });
  const asset = getAsset('EURUSD_OTC');
  const base = 100 * M;
  const now = base + 3 * M + 10_000;
  p.ingestTicks(asset.id, [
    { t: base + 1000, p: 1.1 }, { t: base + 20_000, p: 1.2 }, { t: base + 50_000, p: 1.05 },
    { t: base + M + 1000, p: 1.15 }, { t: base + 2 * M + 1000, p: 1.16 },
    { t: now + 60_000, p: 9.99 }, // jövőbeli – elutasítva
  ], now);
  const c = await p.fetchCandles(asset, 'M1', 10, now);
  const closed = c.filter((x) => x.complete);
  assert.equal(closed[0].o, 1.1);
  assert.equal(closed[0].h, 1.2);
  assert.equal(closed[0].l, 1.05);
  assert.equal(closed[0].c, 1.05);
  assert.ok(!c.some((x) => x.h === 9.99));
  // Késve érkező tick egy már lezárt gyertyába nem íródik
  p.ingestTicks(asset.id, [{ t: base + 2000, p: 5 }], now);
  const again = await p.fetchCandles(asset, 'M1', 10, now);
  assert.equal(again[0].h, 1.2);
});

test('OTC betöltés: gyertya-előzmény felépíti a magasabb idősíkokat (csak teljes gyertyákból)', async () => {
  const p = new CustomFeedProvider({ key: 'k' });
  const asset = getAsset('GBPUSD_OTC');
  const now = 1000 * M;
  const candles = Array.from({ length: 30 }, (_, i) => ({ t: (900 + i) * M, o: 1, h: 1.01 + i / 1000, l: 0.99, c: 1 + i / 1000 }));
  assert.equal(p.ingestCandles(asset.id, 'M1', candles, now), 30);
  const m5 = (await p.fetchCandles(asset, 'M5', 50, now)).filter((x) => x.complete);
  assert.equal(m5.length, 6);
  assert.equal(m5[0].h, 1.01 + 4 / 1000);
  const m15 = (await p.fetchCandles(asset, 'M15', 50, now)).filter((x) => x.complete);
  assert.equal(m15.length, 2);
});

test('OTC kulcs nélkül kikapcsolva; adat nélkül hibát ad (nem talál ki árat)', async () => {
  const off = new CustomFeedProvider({ key: '' });
  await assert.rejects(off.fetchCandles(getAsset('EURUSD_OTC'), 'M1', 10), /kikapcsolva/);
  const on = new CustomFeedProvider({ key: 'k' });
  await assert.rejects(on.fetchCandles(getAsset('EURUSD_OTC'), 'M1', 10), /nem érkezett adat/);
});

test('Binance válasz feldolgozása és S30 aggregálás', () => {
  const rows = Array.from({ length: 60 }, (_, i) => [i * 1000, '1', String(1 + i / 100), '0.5', String(1 + i / 200), '2', i * 1000 + 999]);
  const k = parseKlines(rows);
  assert.equal(k.length, 60);
  const s30 = aggregateTo(k, 30_000);
  assert.equal(s30.length, 2);
  assert.equal(s30[0].h, 1 + 29 / 100);
  assert.equal(s30[0].c, 1 + 29 / 200);
  assert.equal(s30[0].v, 60);
  assert.throws(() => parseKlines({ code: -1 }));
});

test('OANDA és Twelve Data válasz feldolgozása', () => {
  const o = parseOandaCandles({ candles: [{ complete: true, volume: 5, time: '2026-12-18T10:00:00.000000000Z', mid: { o: '1.1', h: '1.2', l: '1.0', c: '1.15' } }, { complete: false, volume: 1, time: '2026-12-18T10:01:00.000000000Z', mid: { o: '1.15', h: '1.16', l: '1.14', c: '1.155' } }] });
  assert.equal(o[0].t, Date.UTC(2026, 11, 18, 10, 0));
  assert.equal(o[0].complete, true);
  assert.equal(o[1].complete, false);
  const t = parseTwelve({ status: 'ok', values: [{ datetime: '2026-12-18 10:01:00', open: '1', high: '2', low: '0.5', close: '1.5' }, { datetime: '2026-12-18 10:00:00', open: '1', high: '2', low: '0.5', close: '1.2' }] });
  assert.equal(t[0].t, Date.UTC(2026, 11, 18, 10, 0));
  assert.throws(() => parseTwelve({ status: 'error', code: 401, message: 'bad key' }), /bad key/);
});

test('Eredmény: BUY/SELL nyer, veszít, döntetlen', () => {
  assert.equal(outcome('BUY', 1, 1.1), 'WIN');
  assert.equal(outcome('BUY', 1, 0.9), 'LOSS');
  assert.equal(outcome('SELL', 1, 0.9), 'WIN');
  assert.equal(outcome('SELL', 1, 1.1), 'LOSS');
  assert.equal(outcome('BUY', 1, 1), 'DRAW');
  assert.equal(outcome('BUY', 1, NaN), null);
});

test('Cooldown: a lejárat + szünet előtt nincs új jelzés', () => {
  const cd = new Cooldown(2);
  assert.ok(cd.allowed('A', 0));
  cd.register('A', 10 * M, 3 * M, M);
  assert.ok(!cd.allowed('A', 14 * M));
  assert.ok(cd.allowed('A', 15 * M));
  assert.ok(cd.allowed('B', 11 * M));
});

test('Statisztika: a találati arány csak ellenőrzött nyertes/vesztes alapján', () => {
  const t = Date.UTC(2026, 11, 14, 12);
  const items = [
    { result: 'WIN', direction: 'BUY', asset: 'X', tf: 'M1', closeTime: t, score: 91, status: 'CLOSED' },
    { result: 'WIN', direction: 'SELL', asset: 'X', tf: 'M1', closeTime: t, score: 85, status: 'CLOSED' },
    { result: 'LOSS', direction: 'BUY', asset: 'Y', tf: 'M5', closeTime: t + 86_400_000 * 8, score: 82, status: 'CLOSED' },
    { result: 'DRAW', direction: 'BUY', asset: 'Y', tf: 'M5', closeTime: t, score: 75, status: 'CLOSED' },
    { result: 'VOID', direction: 'BUY', asset: 'Y', tf: 'M5', closeTime: t, score: 75, status: 'VOID' },
    { result: null, direction: 'BUY', asset: 'Y', tf: 'M5', closeTime: t, score: 75, status: 'OPEN' },
  ];
  const s = computeStats(items);
  assert.equal(s.total, 4);
  assert.equal(s.wins, 2);
  assert.equal(s.losses, 1);
  assert.equal(s.draws, 1);
  assert.equal(s.winRate, 66.7);
  assert.equal(s.open, 1);
  assert.equal(s.void, 1);
  assert.equal(s.byDirection.BUY.winRate, 50);
  assert.equal(s.byDirection.SELL.winRate, 100);
  assert.equal(s.byAsset.X.total, 2);
  assert.equal(s.byTf.M5.total, 2);
  assert.ok(s.daily['2026-12-14']);
  assert.equal(Object.keys(s.weekly).length, 2);
  assert.ok(s.monthly['2026-12']);
  assert.equal(s.byGrade['90-100'].total, 1);
});

test('Statisztika: nettó eredmény és nullszaldós arány a kifizetésből', () => {
  const t = Date.UTC(2026, 11, 14, 12);
  const mk = (result, payout) => ({ result, payout, direction: 'BUY', asset: 'X', tf: 'M1', closeTime: t, score: 85, status: 'CLOSED' });
  const s = computeStats([mk('WIN', 90), mk('WIN', 90), mk('LOSS', 90), mk('DRAW', 90), mk('WIN', null)]);
  assert.equal(s.net, 0.8, '+0.9 +0.9 −1 +0 = 0.8 (ismeretlen kifizetés nem számít)');
  assert.equal(s.avgPayout, 90);
  assert.equal(s.breakEven, 52.6);
  assert.equal(computeStats([mk('WIN', null)]).breakEven, null);
});

test('Jelzéskönyv: lezárt jelzés nem módosítható, duplikátum elutasítva, tárolás', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spa-'));
  const file = path.join(dir, 'signals.json');
  const book = new SignalBook(file);
  const s = book.add({ id: 'a', asset: 'X', tf: 'M1', direction: 'BUY', entryPrice: 1, score: 85, reasons: ['r'] });
  assert.ok(s);
  assert.equal(book.add({ id: 'a' }), null);
  assert.ok(book.close('a', { result: 'WIN', exitPrice: 1.1 }));
  assert.equal(book.close('a', { result: 'LOSS', exitPrice: 0.9 }), null);
  assert.equal(book.byId.get('a').result, 'WIN');
  assert.deepEqual(book.byId.get('a').reasons, ['r']);
  book.flush();
  const reloaded = new SignalBook(file);
  assert.equal(reloaded.byId.get('a').result, 'WIN');
  fs.rmSync(dir, { recursive: true });
});
