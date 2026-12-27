// Automatikus piacfigyelő. Minden kiválasztott eszköz + idősík párosnál a
// gyertya LEZÁRÁSA után (megerősítés) frissíti az adatokat, lefuttatja az
// elemzőmotort, és ha minden feltétel teljesül, jelzést rögzít.
// A lejárt jelzéseket automatikusan ellenőrzi és lezárja.

import { EventEmitter } from 'node:events';
import path from 'node:path';
import { ASSETS, getAsset } from './assets.js';
import { tfMs, lastClosedStart, HIGHER_TF, ENTRY_TIMEFRAMES } from './timeframes.js';
import { CandleStore, dataQuality } from './data/candleStore.js';
import { computeSeries } from './engine/features.js';
import { analyze, lastClosedIndex, MIN_BARS, MIN_SIGNAL_SCORE, ENGINE_VERSION } from './engine/analyzer.js';
import { profileFor } from './engine/profiles.js';
import { ema, bollinger, rsi as rsiFn, macd as macdFn } from './engine/indicators.js';
import { SignalBook, Cooldown, outcome } from './signals.js';
import { computeStats } from './stats.js';
import { runBacktestOnCandles } from './backtest.js';
import { JsonFile } from './storage.js';
import { DEFAULT_SETTINGS } from './config.js';

const SETTLE_MS = 2500;        // várakozás a gyertyazárás után (a szolgáltató véglegesítse)
const LATE_LIMIT_MS = 25_000;  // ennyi után a késő gyertyát elavultnak tekintjük
const VOID_AFTER_MS = 15 * 60_000;
const CONCURRENCY = 3;

export class Monitor extends EventEmitter {
  constructor({ providers, dataDir }) {
    super();
    this.providers = providers;
    this.store = new CandleStore();
    this.book = new SignalBook(path.join(dataDir, 'signals.json'));
    this.settingsFile = new JsonFile(path.join(dataDir, 'settings.json'), DEFAULT_SETTINGS);
    const stored = this.settingsFile.read();
    this.settings = sanitizeSettings({ ...DEFAULT_SETTINGS, ...stored });
    // Egyszeri átállás: a korábbi (pár eszközös) beállításból minden pár figyelése lesz
    if (!(stored.assetsVersion >= 2)) {
      this.settings = sanitizeSettings({ ...this.settings, assets: ASSETS.map((a) => a.id), assetsVersion: 2 });
      try { this.settingsFile.writeNow(this.settings); } catch { /* a mappa később jön létre */ }
    }
    this.backtestFile = new JsonFile(path.join(dataDir, 'backtests.json'), { runs: [] });
    this.backtests = this.backtestFile.read().runs || [];
    this.cooldown = new Cooldown(this.settings.cooldownCandles);
    this.lastAnalyzed = new Map();   // asset:tf -> utoljára elemzett gyertya nyitási ideje
    this.analyses = new Map();       // asset:tf -> utolsó elemzés
    this.assetStatus = new Map();    // asset:tf -> {ok, message, at}
    this.inflight = new Set();
    this.queue = [];
    this.active = 0;
    this.locks = new Map();
    this.retryAt = new Map();        // asset:tf -> legközelebbi újrapróbálás ideje hiba után
    this.backtestRunning = null;
    this.startedAt = Date.now();
    this.lastTick = 0;
    this.restoreCooldowns();
  }

  // ---------- Beállítások ----------
  updateSettings(patch) {
    const next = sanitizeSettings({ ...this.settings, ...patch });
    this.settings = next;
    this.cooldown.cooldownCandles = next.cooldownCandles;
    this.settingsFile.writeNow(next);
    this.emit('settings', next);
    return next;
  }

  setRunning(running) {
    return this.updateSettings({ running: Boolean(running) });
  }

  restoreCooldowns() {
    for (const s of this.book.signals) {
      this.cooldown.register(`${s.asset}:${s.tf}`, s.signalTime, s.expiryMs, tfMs(s.tf));
    }
  }

  // ---------- Ütemező ----------
  start() {
    this.timer = setInterval(() => this.tick().catch((e) => console.error('[monitor] tick hiba:', e)), 1000);
    this.saveTimer = setInterval(() => { try { this.providers.custom.save(); } catch (e) { console.error('[otc] mentési hiba:', e.message); } }, 60_000);
  }

  stop() {
    clearInterval(this.timer);
    clearInterval(this.saveTimer);
    try { this.providers.custom.save(); } catch { /* ignore */ }
    this.book.flush();
  }

  /** Az eszköz megadott kifizetése (%), vagy null, ha nincs megadva. */
  payoutOf(assetId) {
    const v = this.settings.payouts[assetId];
    return Number.isFinite(v) ? v : null;
  }

  /** Csak a minimális kifizetést elérő eszközt figyeljük (a kifizetést a felhasználó adja meg). */
  payoutOk(assetId) {
    const p = this.payoutOf(assetId);
    return p !== null && p >= this.settings.minPayout;
  }

  payoutMessage(assetId) {
    const p = this.payoutOf(assetId);
    if (p === null) return 'Nincs megadva kifizetés – kihagyva';
    return `Kifizetés ${p}% a minimum (${this.settings.minPayout}%) alatt – kihagyva`;
  }

  pairs() {
    const out = [];
    for (const id of this.settings.assets) {
      const asset = getAsset(id);
      if (!asset) continue;
      for (const tf of this.settings.timeframes) out.push({ asset, tf, payoutOk: this.payoutOk(id) });
    }
    return out;
  }

  async tick(now = Date.now()) {
    this.lastTick = now;
    if (this.settings.running) {
      for (const { asset, tf, payoutOk } of this.pairs()) {
        if (!payoutOk) continue;
        const key = `${asset.id}:${tf}`;
        const expected = lastClosedStart(now, tf);
        const closeAt = expected + tfMs(tf);
        if ((this.lastAnalyzed.get(key) ?? -Infinity) >= expected) continue;
        if (now < closeAt + SETTLE_MS) continue;
        if ((this.retryAt.get(key) ?? 0) > now) continue;
        this.enqueue(`close:${key}`, () => this.processClose(asset, tf, expected));
      }
    }
    for (const s of this.book.open()) {
      if (now >= s.expiresAt + SETTLE_MS && (this.retryAt.get(`eval:${s.id}`) ?? 0) <= now) this.enqueue(`eval:${s.id}`, () => this.evaluate(s));
    }
  }

  enqueue(id, fn) {
    if (this.inflight.has(id)) return;
    this.inflight.add(id);
    this.queue.push({ id, fn });
    this.drain();
  }

  drain() {
    while (this.active < CONCURRENCY && this.queue.length) {
      const job = this.queue.shift();
      this.active++;
      job.fn()
        .catch((e) => console.error(`[monitor] ${job.id}:`, e.message))
        .finally(() => { this.active--; this.inflight.delete(job.id); this.drain(); });
    }
  }

  // ---------- Adatfrissítés ----------
  provider(asset) { return this.providers.for(asset); }

  /** Egy (eszköz, idősík) gyertyáinak frissítése, kulcsonként sorba rendezve. */
  async refresh(asset, tf, { count, minIntervalMs = 0 } = {}) {
    const prov = this.provider(asset);
    const e = this.store.get(asset.market, asset.id, tf);
    // Hiányos előzménynél a frissítési korlát nem érvényes
    if (e.closed.length < MIN_BARS + 40 && count === undefined) minIntervalMs = 0;
    if (minIntervalMs && Date.now() - e.lastFetch < minIntervalMs) return e;
    const lockKey = `${asset.market}:${asset.id}:${tf}`;
    while (this.locks.get(lockKey)) await this.locks.get(lockKey);
    if (minIntervalMs && Date.now() - e.lastFetch < minIntervalMs) return e;
    let release;
    this.locks.set(lockKey, new Promise((r) => { release = r; }));
    try {
      if (!prov.configured()) throw Object.assign(new Error(prov.status.message), { code: 'NOT_CONFIGURED' });
      if (!prov.supportsTf(tf)) throw Object.assign(new Error(`${prov.name}: a(z) ${tf} idősík nem támogatott`), { code: 'UNSUPPORTED_TF' });
      const n = count ?? (e.closed.length < MIN_BARS + 40 ? 400 : 12);
      const candles = await prov.fetchCandles(asset, tf, n);
      this.store.merge(asset.market, asset.id, tf, candles, Date.now());
      e.lastFetch = Date.now();
      e.lastError = null;
      return e;
    } catch (err) {
      e.lastFetch = Date.now();
      e.lastError = { message: err.message, code: err.code || 'ERROR', at: Date.now() };
      throw err;
    } finally {
      this.locks.delete(lockKey);
      release();
    }
  }

  /** Belépési + magasabb idősíkok frissítése. */
  async ensure(asset, tf, { minIntervalMs = 0 } = {}) {
    const base = await this.refresh(asset, tf, { minIntervalMs });
    const htf = [];
    for (const h of HIGHER_TF[tf]) {
      const e = this.store.get(asset.market, asset.id, h);
      const stale = !e.closed.length || e.closed[e.closed.length - 1].t < lastClosedStart(Date.now(), h);
      const need = e.closed.length < 150 ? 260 : 8;
      if (stale || e.closed.length < 150) {
        try { await this.refresh(asset, h, { count: need, minIntervalMs: minIntervalMs ? Math.max(minIntervalMs, 10_000) : 0 }); } catch { /* a hiányt az elemző jelzi */ }
      }
      htf.push({ tf: h, entry: e });
    }
    return { base, htf };
  }

  runAnalysis(asset, tf, base, htf, uptoT, now = Date.now()) {
    const profile = profileFor(asset.market);
    let closed = base.closed;
    if (uptoT !== undefined) {
      const idx = closed.findIndex((c) => c.t === uptoT);
      if (idx >= 0) closed = closed.slice(0, idx + 1);
    }
    const window = closed.slice(-700);
    const quality = dataQuality(closed, tf, now, profile.maxGapRatio);
    if (!window.length) return { quality, analysis: null, series: null, window };
    const series = computeSeries(window);
    const i = window.length - 1;
    const closeTime = window[i].t + tfMs(tf);
    const htfInput = htf.map((h) => {
      const hc = h.entry.closed.slice(-400);
      return { tf: h.tf, series: computeSeries(hc), j: lastClosedIndex(hc, h.tf, closeTime) };
    });
    const analysis = analyze({ market: asset.market, tf, series, i, htf: htfInput, minScore: this.settings.minScore, dataQuality: quality });
    return { quality, analysis, series, window };
  }

  async processClose(asset, tf, expected) {
    const key = `${asset.id}:${tf}`;
    const now = Date.now();
    let data;
    try {
      data = await this.ensure(asset, tf);
    } catch (err) {
      this.setStatus(key, false, err.message);
      // Konfigurációs hibánál, vagy ha már túl késő, ezt a gyertyát kihagyjuk;
      // átmeneti hálózati hibánál 5 mp múlva újrapróbálja.
      const permanent = err.code === 'NOT_CONFIGURED' || err.code === 'UNSUPPORTED_TF' || err.code === 'NO_DATA' || err.code === 'AUTH';
      if (permanent || now > expected + tfMs(tf) + LATE_LIMIT_MS) this.lastAnalyzed.set(key, expected);
      else this.retryAt.set(key, now + 5000);
      return;
    }
    const last = data.base.closed[data.base.closed.length - 1];
    if (!last || last.t < expected) {
      if (now <= expected + tfMs(tf) + LATE_LIMIT_MS) { this.retryAt.set(key, now + 2000); return; } // még nem érkezett meg – újrapróbálja
      this.lastAnalyzed.set(key, expected);
      this.setStatus(key, false, 'Nincs friss lezárt gyertya (piac zárva vagy adatkimaradás) – nincs jelzés');
      this.publishAnalysis(asset, tf, this.runAnalysis(asset, tf, data.base, data.htf, undefined, now).analysis);
      return;
    }
    this.lastAnalyzed.set(key, expected);
    const { analysis, quality } = this.runAnalysis(asset, tf, data.base, data.htf, expected, now);
    this.setStatus(key, quality.ok, quality.ok ? 'Elemzés kész' : quality.reason);
    if (!analysis) return;
    this.publishAnalysis(asset, tf, analysis);
    if (analysis.decision.signal) this.maybeSignal(asset, tf, analysis, data.base);
  }

  publishAnalysis(asset, tf, analysis) {
    if (!analysis) return;
    const a = { ...analysis, asset: asset.id, assetName: asset.name, analyzedAt: Date.now() };
    this.analyses.set(`${asset.id}:${tf}`, a);
    this.emit('analysis', compactAnalysis(a));
  }

  setStatus(key, ok, message) {
    this.assetStatus.set(key, { ok, message, at: Date.now() });
  }

  maybeSignal(asset, tf, a, base) {
    const key = `${asset.id}:${tf}`;
    const d = a.decision;
    const id = `${asset.id}-${tf}-${a.candleTime}`;
    if (this.book.has(id)) return null;
    if (!this.payoutOk(asset.id)) return null;
    if (!this.cooldown.allowed(key, a.closeTime)) return null;
    if (this.book.open().some((s) => s.asset === asset.id && s.tf === tf)) return null;
    const hourAgo = Date.now() - 3_600_000;
    if (this.book.signals.filter((s) => s.createdAt >= hourAgo).length >= this.settings.maxSignalsPerHour) {
      this.setStatus(key, true, 'Óránkénti jelzéskorlát elérve – jelzés visszatartva');
      return null;
    }
    this.cooldown.register(key, a.closeTime, d.expiryMs, tfMs(tf));
    const prov = this.provider(asset);
    const sig = this.book.add({
      id,
      asset: asset.id,
      assetName: asset.name,
      market: asset.market,
      tf,
      direction: d.direction,
      score: d.score,
      grade: d.grade,
      gradeLabel: d.gradeLabel,
      setup: d.setup,
      mode: d.mode,
      regime: a.regime,
      regimeLabel: a.regimeLabel,
      trendLabel: a.trendLabel,
      trendDir: a.trendDir,
      entryPrice: a.price,
      currentPrice: base.forming?.c ?? a.price,
      candleTime: a.candleTime,
      signalTime: a.closeTime,
      createdAt: Date.now(),
      expiryCandles: d.expiryCandles,
      expiryMs: d.expiryMs,
      payout: this.payoutOf(asset.id),
      expiresAt: a.closeTime + d.expiryMs,
      reasons: d.reasons,
      confirmations: d.confirmations,
      against: d.against,
      penalties: d.penalties,
      agreement: d.agreement,
      htf: a.htf,
      indicators: a.indicators,
      engine: ENGINE_VERSION,
      source: prov.name,
    });
    if (sig) this.emit('signal', sig);
    return sig;
  }

  async evaluate(s) {
    const asset = getAsset(s.asset);
    if (!asset) { this.book.close(s.id, { result: 'VOID', note: 'Ismeretlen eszköz' }); return; }
    const d = tfMs(s.tf);
    const targetT = s.expiresAt - d; // a lejáratkor záródó gyertya
    const e = this.store.get(asset.market, asset.id, s.tf);
    let c = e.closed.find((x) => x.t === targetT);
    if (!c) {
      const count = Math.min(5000, Math.ceil((Date.now() - targetT) / d) + 5);
      try { await this.refresh(asset, s.tf, { count: Math.max(12, count) }); } catch { /* lent kezeljük */ }
      c = e.closed.find((x) => x.t === targetT);
    }
    if (c) {
      const res = outcome(s.direction, s.entryPrice, c.c);
      const closed = this.book.close(s.id, { result: res, exitPrice: c.c });
      if (closed) this.emit('signal-closed', closed);
    } else if (Date.now() <= s.expiresAt + VOID_AFTER_MS) {
      this.retryAt.set(`eval:${s.id}`, Date.now() + 5000);
    } else {
      const closed = this.book.close(s.id, { result: 'VOID', note: 'A lejárati gyertya nem érhető el – nem értékelhető, a statisztikába nem számít' });
      if (closed) this.emit('signal-closed', closed);
    }
  }

  // ---------- Grafikon / élő nézet ----------
  async chart(assetId, tf, limit = 300) {
    const asset = getAsset(assetId);
    if (!asset) throw httpError(404, 'Ismeretlen eszköz');
    if (!ENTRY_TIMEFRAMES.includes(tf)) throw httpError(400, 'Nem támogatott idősík');
    const prov = this.provider(asset);
    let error = null;
    let data;
    try {
      data = await this.ensure(asset, tf, { minIntervalMs: prov.minLiveRefreshMs ?? 2000 });
    } catch (err) {
      error = err.message;
      data = { base: this.store.get(asset.market, asset.id, tf), htf: HIGHER_TF[tf].map((h) => ({ tf: h, entry: this.store.get(asset.market, asset.id, h) })) };
    }
    const key = `${asset.id}:${tf}`;
    let analysis = this.analyses.get(key);
    const lastClosed = data.base.closed[data.base.closed.length - 1];
    let quality = dataQuality(data.base.closed, tf, Date.now(), profileFor(asset.market).maxGapRatio);
    if (lastClosed && (!analysis || analysis.candleTime !== lastClosed.t)) {
      const r = this.runAnalysis(asset, tf, data.base, data.htf);
      quality = r.quality;
      // Csak megjelenítés: a grafikon-nézet elemzése NEM hoz létre jelzést
      if (r.analysis) analysis = { ...r.analysis, asset: asset.id, assetName: asset.name, analyzedAt: Date.now(), preview: true };
    }
    const closed = data.base.closed.slice(-(limit + 200));
    const close = closed.map((c) => c.c);
    const bb = bollinger(close, 20, 2);
    const m = macdFn(close);
    const cut = (arr) => arr.slice(-limit).map((v) => (Number.isFinite(v) ? v : null));
    return {
      asset: { id: asset.id, name: asset.name, market: asset.market, digits: asset.digits, note: asset.note || null },
      tf,
      source: prov.name,
      providerStatus: prov.status,
      error: error || data.base.lastError?.message || null,
      quality,
      serverTime: Date.now(),
      candles: closed.slice(-limit),
      forming: data.base.forming,
      overlays: {
        ema9: cut(ema(close, 9)), ema21: cut(ema(close, 21)), ema50: cut(ema(close, 50)), ema200: cut(ema(close, 200)),
        bbUpper: cut(bb.upper), bbMid: cut(bb.mid), bbLower: cut(bb.lower),
        rsi: cut(rsiFn(close, 14)), macdHist: cut(m.hist),
      },
      analysis: analysis || null,
      signals: this.book.query({ asset: asset.id, tf, limit: 50 }),
    };
  }

  // ---------- Backtest ----------
  async backtest({ asset: assetId, tf, bars = 2000, minScore = 80, cooldownCandles, payout }) {
    const asset = getAsset(assetId);
    if (!asset) throw httpError(404, 'Ismeretlen eszköz');
    if (!ENTRY_TIMEFRAMES.includes(tf)) throw httpError(400, 'Nem támogatott idősík');
    if (this.backtestRunning) throw httpError(409, 'Már fut egy backtest');
    const prov = this.provider(asset);
    if (!prov.configured()) throw httpError(503, prov.status.message);
    if (!prov.supportsTf(tf)) throw httpError(400, `${prov.name}: a(z) ${tf} idősík nem támogatott`);
    bars = Math.max(300, Math.min(Number(bars) || 2000, asset.market === 'crypto' ? 10000 : 5000));
    minScore = Math.max(MIN_SIGNAL_SCORE, Math.min(100, Number(minScore) || 80));
    const cd = Number.isFinite(Number(cooldownCandles)) ? Math.max(0, Math.min(20, Number(cooldownCandles))) : this.settings.cooldownCandles;
    this.backtestRunning = { asset: asset.id, tf, progress: 0, startedAt: Date.now() };
    this.emit('backtest-progress', this.backtestRunning);
    try {
      const now = Date.now();
      const keepClosed = (arr, t) => arr.filter((c) => c.t + tfMs(t) <= now).map(({ t: tt, o, h, l, c }) => ({ t: tt, o, h, l, c }));
      const total = bars + MIN_BARS;
      const base = keepClosed(await prov.fetchHistory(asset, tf, total, now), tf);
      if (base.length < MIN_BARS + 50) throw httpError(422, `Kevés történeti adat (${base.length} gyertya)`);
      const htf = [];
      for (const h of HIGHER_TF[tf]) {
        const cnt = Math.min(5000, Math.ceil((base.length * tfMs(tf)) / tfMs(h)) + 220);
        htf.push({ tf: h, candles: keepClosed(await prov.fetchHistory(asset, h, cnt, now), h) });
      }
      const pay = Number.isFinite(Number(payout)) && Number(payout) > 0 ? Math.min(100, Number(payout)) : this.payoutOf(asset.id);
      const result = await runBacktestOnCandles({
        asset, tf, candles: base, htf, minScore, cooldownCandles: cd, payout: pay,
        onProgress: (p) => { this.backtestRunning.progress = p; this.emit('backtest-progress', this.backtestRunning); },
      });
      const run = { id: `bt-${Date.now()}`, createdAt: Date.now(), assetName: asset.name, source: prov.name, engine: ENGINE_VERSION, ...result, trades: result.trades.slice(-1500) };
      this.backtests.unshift(run);
      this.backtests = this.backtests.slice(0, 10);
      this.backtestFile.writeSoon(() => ({ runs: this.backtests }));
      return run;
    } finally {
      this.backtestRunning = null;
      this.emit('backtest-progress', { done: true });
    }
  }

  // ---------- Állapot ----------
  stats() {
    return computeStats(this.book.signals);
  }

  status() {
    const providers = Object.fromEntries(Object.entries(this.providers.all).map(([k, p]) => [k, { name: p.name, configured: p.configured(), ...p.status }]));
    const markets = Object.fromEntries(Object.entries(this.providers.byMarket).map(([m, p]) => [m, { provider: p.id, name: p.name, configured: p.configured(), ok: p.status.ok, message: p.status.message, at: p.status.at }]));
    const pairs = this.pairs().map(({ asset, tf, payoutOk }) => {
      const key = `${asset.id}:${tf}`;
      const st = this.assetStatus.get(key);
      const e = this.store.get(asset.market, asset.id, tf);
      return {
        asset: asset.id, name: asset.name, market: asset.market, tf, payout: this.payoutOf(asset.id), payoutOk,
        ok: payoutOk ? st?.ok ?? null : null,
        message: !payoutOk ? this.payoutMessage(asset.id) : st?.message ?? (this.settings.running ? 'Várakozás az első gyertyazárásra' : 'Figyelés leállítva'),
        bars: e.closed.length, lastCandle: e.closed.at(-1)?.t ?? null, price: e.forming?.c ?? e.closed.at(-1)?.c ?? null,
      };
    });
    return {
      serverTime: Date.now(),
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      engine: ENGINE_VERSION,
      running: this.settings.running,
      lastTick: this.lastTick,
      queue: this.queue.length + this.active,
      openSignals: this.book.open().length,
      backtest: this.backtestRunning,
      providers,
      markets,
      pairs,
    };
  }

  analysesList() {
    return this.pairs().map(({ asset, tf }) => {
      const a = this.analyses.get(`${asset.id}:${tf}`);
      return a ? compactAnalysis(a) : { asset: asset.id, assetName: asset.name, market: asset.market, tf, pending: true };
    });
  }
}

export function compactAnalysis(a) {
  return {
    asset: a.asset, assetName: a.assetName, market: a.market, tf: a.tf, ready: a.ready,
    candleTime: a.candleTime, closeTime: a.closeTime, analyzedAt: a.analyzedAt, price: a.price,
    regime: a.regime, regimeLabel: a.regimeLabel, trendDir: a.trendDir, trendLabel: a.trendLabel, trendScore: a.trendScore,
    swing: a.swing, flags: a.flags, htf: a.htf, patterns: a.patterns,
    buy: a.buy ? { score: a.buy.score, mode: a.buy.mode } : null,
    sell: a.sell ? { score: a.sell.score, mode: a.sell.mode } : null,
    decision: a.decision,
    indicators: a.indicators,
  };
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function sanitizeSettings(s) {
  const assets = Array.isArray(s.assets) ? [...new Set(s.assets.filter((id) => getAsset(id)))] : DEFAULT_SETTINGS.assets;
  const tfs = Array.isArray(s.timeframes) ? [...new Set(s.timeframes.filter((t) => ENTRY_TIMEFRAMES.includes(t)))] : DEFAULT_SETTINGS.timeframes;
  const num = (v, lo, hi, dflt) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : dflt);
  return {
    running: Boolean(s.running),
    assets,
    assetsVersion: Number(s.assetsVersion) || 1,
    timeframes: tfs.length ? tfs : ['M1'],
    minScore: num(s.minScore, MIN_SIGNAL_SCORE, 100, 80),
    cooldownCandles: num(s.cooldownCandles, 0, 20, 2),
    maxSignalsPerHour: num(s.maxSignalsPerHour, 1, 60, 10),
    // Minimális kifizetés: legalább 85%
    minPayout: num(s.minPayout, MIN_PAYOUT, 100, MIN_PAYOUT),
    // Eszközönkénti kifizetés (%), a felhasználó adja meg a Pocket Option felületéről
    payouts: sanitizePayouts(s.payouts),
  };
}

export const MIN_PAYOUT = 85;

function sanitizePayouts(p) {
  const out = {};
  if (!p || typeof p !== 'object') return out;
  for (const [id, v] of Object.entries(p)) {
    const n = Number(v);
    if (getAsset(id) && v !== null && v !== '' && Number.isFinite(n) && n >= 1 && n <= 100) out[id] = Math.round(n);
  }
  return out;
}

export const ALL_ASSETS = ASSETS;
