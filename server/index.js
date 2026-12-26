// SMART PRECISION AI PRO – HTTP szerver (külső függőség nélkül).
// Kiszolgálja a webes felületet, a REST API-t és a valós idejű eseményfolyamot (SSE).
// Automatikus kereskedés NINCS: a rendszer kizárólag elemez és jelez.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { createProviders } from './providers/index.js';
import { Monitor, compactAnalysis } from './monitor.js';
import { ASSETS, getAsset, MARKET_LABELS } from './assets.js';
import { ENTRY_TIMEFRAMES, HIGHER_TF } from './timeframes.js';
import { ENGINE_VERSION, MIN_SIGNAL_SCORE } from './engine/analyzer.js';
import { PROFILES } from './engine/profiles.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const MAX_BODY = 2 * 1024 * 1024;

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Túl nagy kérés'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(Object.assign(new Error('Érvénytelen JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

export function createApp(cfg = loadConfig()) {
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  const providers = createProviders(cfg);
  const monitor = new Monitor({ providers, dataDir: cfg.dataDir });
  const clients = new Set();

  const broadcast = (event, data) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) res.write(msg);
  };
  monitor.on('signal', (s) => broadcast('signal', s));
  monitor.on('signal-closed', (s) => broadcast('signal-closed', s));
  monitor.on('analysis', (a) => broadcast('analysis', a));
  monitor.on('settings', (s) => broadcast('settings', s));
  monitor.on('backtest-progress', (p) => broadcast('backtest-progress', p));
  const statusTimer = setInterval(() => broadcast('status', monitor.status()), 5000);
  const pingTimer = setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20_000);

  const authorized = (req, url) => {
    if (!cfg.accessToken) return true;
    const h = req.headers.authorization || '';
    const tok = h.startsWith('Bearer ') ? h.slice(7) : url.searchParams.get('token') || '';
    return tok && safeEqual(tok, cfg.accessToken);
  };

  function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(cfg.publicDir, rel));
    if (!file.startsWith(cfg.publicDir + path.sep)) return send(res, 403, { error: 'Tiltott' });
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return send(res, 404, { error: 'Nem található' });
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
      fs.createReadStream(file).pipe(res);
    });
  }

  async function api(req, res, url) {
    const p = url.pathname;
    const m = req.method;

    // OTC adatbetöltés – saját kulccsal védve
    if (p === '/api/ingest' && m === 'POST') {
      if (!cfg.ingestKey) return send(res, 503, { error: 'OTC betöltés kikapcsolva (nincs INGEST_KEY)' });
      if (!safeEqual(req.headers['x-ingest-key'] || '', cfg.ingestKey)) return send(res, 401, { error: 'Érvénytelen betöltési kulcs' });
      const body = await readBody(req);
      const asset = getAsset(body.asset);
      if (!asset || asset.market !== 'otc') return send(res, 400, { error: 'Csak OTC eszközre lehet adatot betölteni (pl. EURUSD_OTC)' });
      let accepted = 0;
      if (Array.isArray(body.ticks)) accepted += providers.custom.ingestTicks(asset.id, body.ticks.map((x) => ({ t: Number(x.t), p: Number(x.p) })));
      if (Array.isArray(body.candles)) accepted += providers.custom.ingestCandles(asset.id, String(body.tf || ''), body.candles.map((c) => ({ t: Number(c.t), o: Number(c.o), h: Number(c.h), l: Number(c.l), c: Number(c.c), v: Number(c.v || 0) })));
      return send(res, 200, { ok: true, accepted });
    }

    if (!authorized(req, url)) return send(res, 401, { error: 'Hozzáférési kulcs szükséges' });

    if (p === '/api/events' && m === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', ...SECURITY_HEADERS });
      res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ status: monitor.status(), settings: monitor.settings })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/meta' && m === 'GET') {
      return send(res, 200, {
        engine: ENGINE_VERSION,
        minSignalScore: MIN_SIGNAL_SCORE,
        timeframes: ENTRY_TIMEFRAMES,
        higherTf: HIGHER_TF,
        markets: MARKET_LABELS,
        profiles: Object.fromEntries(Object.entries(PROFILES).map(([k, v]) => [k, { label: v.label, minAgreement: v.minAgreement, spikeMult: v.spikeMult }])),
        assets: ASSETS.map((a) => ({ id: a.id, name: a.name, market: a.market, digits: a.digits, note: a.note || null })),
      });
    }
    if (p === '/api/status' && m === 'GET') return send(res, 200, monitor.status());
    if (p === '/api/settings' && m === 'GET') return send(res, 200, monitor.settings);
    if (p === '/api/settings' && m === 'PUT') return send(res, 200, monitor.updateSettings(await readBody(req)));
    if (p === '/api/monitor/start' && m === 'POST') return send(res, 200, monitor.setRunning(true));
    if (p === '/api/monitor/stop' && m === 'POST') return send(res, 200, monitor.setRunning(false));
    if (p === '/api/analyses' && m === 'GET') return send(res, 200, monitor.analysesList());
    if (p === '/api/chart' && m === 'GET') {
      const limit = Math.max(50, Math.min(600, Number(url.searchParams.get('limit')) || 300));
      const data = await monitor.chart(url.searchParams.get('asset'), url.searchParams.get('tf') || 'M1', limit);
      if (data.analysis) data.analysisCompact = compactAnalysis(data.analysis);
      return send(res, 200, data);
    }
    if (p === '/api/signals' && m === 'GET') {
      const q = Object.fromEntries(url.searchParams);
      return send(res, 200, monitor.book.query({ ...q, limit: Math.max(1, Math.min(2000, Number(q.limit) || 200)) }));
    }
    if (p === '/api/stats' && m === 'GET') return send(res, 200, monitor.stats());
    if (p === '/api/backtest' && m === 'POST') {
      const body = await readBody(req);
      const run = await monitor.backtest(body);
      return send(res, 200, run);
    }
    if (p === '/api/backtests' && m === 'GET') {
      return send(res, 200, monitor.backtests.map(({ trades, stats, ...rest }) => ({ ...rest, total: stats.total, winRate: stats.winRate, wins: stats.wins, losses: stats.losses })));
    }
    const bt = p.match(/^\/api\/backtests\/([\w-]+)$/);
    if (bt && m === 'GET') {
      const run = monitor.backtests.find((r) => r.id === bt[1]);
      return run ? send(res, 200, run) : send(res, 404, { error: 'Nem található' });
    }
    return send(res, 404, { error: 'Ismeretlen végpont' });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
      else send(res, 405, { error: 'Nem engedélyezett metódus' });
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error('[http]', req.method, url.pathname, err);
      if (!res.headersSent) send(res, status, { error: err.message || 'Szerverhiba' });
      else res.end();
    }
  });

  const close = () => {
    clearInterval(statusTimer);
    clearInterval(pingTimer);
    for (const r of clients) r.end();
    monitor.stop();
    server.close();
  };

  return { server, monitor, providers, close };
}

/**
 * Szerver indítása (a `node server/index.js` és az indító `launcher.js` is ezt használja).
 * @returns {Promise<{app, url}>}
 */
export function startServer(cfg = loadConfig()) {
  if (cfg.host !== '127.0.0.1' && cfg.host !== 'localhost' && !cfg.accessToken) {
    console.warn('[figyelem] A szerver hálózaton elérhető (HOST=%s), de nincs ACCESS_TOKEN beállítva!', cfg.host);
  }
  const app = createApp(cfg);
  return new Promise((resolve, reject) => {
    app.server.once('error', (err) => { app.close(); reject(err); });
    app.server.listen(cfg.port, cfg.host, () => {
      app.monitor.start();
      const host = cfg.host === '0.0.0.0' || cfg.host === '::' ? '127.0.0.1' : cfg.host;
      const url = `http://${host}:${cfg.port}`;
      console.log(`SMART PRECISION AI PRO fut: ${url}`);
      const st = app.monitor.status().markets;
      for (const [mkt, s] of Object.entries(st)) console.log(`  ${MARKET_LABELS[mkt].padEnd(20)} → ${s.name}${s.configured ? '' : '  (NINCS BEÁLLÍTVA: ' + s.message + ')'}`);
      const shutdown = () => { console.log('\nLeállítás…'); app.close(); setTimeout(() => process.exit(0), 300); };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
      resolve({ app, url });
    });
  });
}

// Közvetlen indítás: `node server/index.js`
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  startServer().catch((err) => {
    console.error(err.code === 'EADDRINUSE' ? `A port foglalt (${err.port}). Állíts be másik PORT-ot a .env fájlban.` : err.message);
    process.exit(1);
  });
}
