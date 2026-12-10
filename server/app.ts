// Alkalmazás összeállítása: adatbázis, adatforrások, motor, REST API, WebSocket.
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { marketHours } from '../shared/candles';
import { CHART_TIMEFRAMES, MARKETS, type ClientMessage, type Market, type PriceInfo, type ServerMessage, type SystemStatus } from '../shared/types';
import { config } from './config';
import { createStore, type Store } from './db/store';
import { computeStats } from './engine/stats';
import { SignalEngine } from './engine/signalEngine';
import { createLogger } from './logger';
import { CandleStore } from './market/candleStore';
import { FeedManager } from './market/feedManager';
import { InstrumentService, instrumentId, normalizeSymbol } from './market/instruments';
import type { MarketDataProvider } from './market/providers/types';
import { OTC_NOT_AVAILABLE_MSG } from './market/providers/otc';
import { SettingsService } from './settings';

const log = createLogger('app');

export interface AppOptions {
  port?: number;
  host?: string;
  store?: Store;
  providers?: Partial<Record<Market, MarketDataProvider>>;
  staticDir?: string;
}

interface ClientState {
  sub: { instrumentId: string; tf: number } | null;
}

export async function createApp(opts: AppOptions = {}) {
  const store = opts.store ?? (await createStore({ databaseUrl: config.databaseUrl, sqlitePath: path.join(config.dataDir, config.sqliteFile) }));
  const settings = new SettingsService(store);
  await settings.init();
  const instruments = new InstrumentService(store);
  await instruments.init();
  const candles = new CandleStore();
  const feeds = new FeedManager(candles, instruments, opts.providers);
  const engine = new SignalEngine(store, feeds, instruments, () => settings.get());

  const app = express();
  app.use(express.json({ limit: '256kb' }));
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Map<WebSocket, ClientState>();
  let dbOk = true;
  let lastUpdateAt: number | null = null;

  const send = (ws: WebSocket, msg: ServerMessage) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };
  const broadcast = (msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    for (const ws of clients.keys()) if (ws.readyState === WebSocket.OPEN) ws.send(data);
  };

  // ------------------------------------------------------------ állapot
  function systemStatus(): SystemStatus {
    const now = Date.now();
    const all = instruments.list();
    const enabled = all.filter((i) => i.enabled);
    const live = enabled.filter((i) => engine.isFresh(i.id, now));
    const liveMarkets = new Set(live.map((i) => i.market));
    return {
      serverTime: now,
      engine: engine.status(),
      feeds: feeds.statuses(),
      activeSignals: engine.activeSignals().length,
      instrumentsTotal: all.length,
      instrumentsEnabled: enabled.length,
      instrumentsLive: live.length,
      activeMarkets: liveMarkets.size,
      lastUpdateAt,
      db: { kind: store.kind, ok: dbOk },
      marketHours: Object.fromEntries(MARKETS.map((m) => [m, marketHours(m, now)])) as SystemStatus['marketHours'],
    };
  }

  async function stats() {
    const rows = await store.listSignals({ limit: 100000 });
    return computeStats(rows);
  }

  function prices(): PriceInfo[] {
    const out: PriceInfo[] = [];
    for (const [id, lp] of candles.allLastPrices()) {
      out.push({ instrumentId: id, price: lp.price, time: lp.time, changePct: candles.changePct(id), source: lp.source === 'history' ? 'előzmény' : lp.source });
    }
    return out;
  }

  // ------------------------------------------------------------ események → WebSocket
  candles.on('update', (inst: string, tf: number, candle) => {
    lastUpdateAt = Date.now();
    for (const [ws, st] of clients) if (st.sub && st.sub.instrumentId === inst && st.sub.tf === tf) send(ws, { type: 'candle', instrumentId: inst, tf, candle });
  });
  engine.on('signal', async (signal) => {
    broadcast({ type: 'signal', signal });
    broadcast({ type: 'stats', stats: await stats() });
  });
  engine.on('signalUpdate', async (signal) => {
    broadcast({ type: 'signalUpdate', signal });
    broadcast({ type: 'stats', stats: await stats() });
  });
  let pendingAnalysis: ReturnType<SignalEngine['analysisSnapshots']> = [];
  engine.on('analysis', (s) => pendingAnalysis.push(s));
  engine.on('status', () => broadcast({ type: 'status', status: systemStatus() }));
  feeds.on('status', () => broadcast({ type: 'status', status: systemStatus() }));
  feeds.on('instruments', () => broadcast({ type: 'instruments', instruments: instruments.list() }));

  const timers = [
    setInterval(() => broadcast({ type: 'prices', items: prices() }), 1000),
    setInterval(async () => {
      dbOk = await store.ping();
      broadcast({ type: 'status', status: systemStatus() });
    }, 2000),
    setInterval(() => {
      if (!pendingAnalysis.length) return;
      broadcast({ type: 'analysis', items: pendingAnalysis });
      pendingAnalysis = [];
    }, 500),
  ];

  wss.on('connection', async (ws) => {
    clients.set(ws, { sub: null });
    send(ws, { type: 'hello', status: systemStatus(), settings: settings.get() });
    send(ws, { type: 'instruments', instruments: instruments.list() });
    send(ws, { type: 'prices', items: prices() });
    send(ws, { type: 'analysis', items: engine.analysisSnapshots() });
    send(ws, { type: 'stats', stats: await stats() });
    (ws as any).isAlive = true;
    ws.on('pong', () => ((ws as any).isAlive = true));
    ws.on('message', async (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const st = clients.get(ws);
      if (!st) return;
      if (msg.type === 'subscribe') {
        const inst = instruments.get(msg.instrumentId);
        const tf = Number(msg.tf);
        if (!inst || !(CHART_TIMEFRAMES as readonly number[]).includes(tf)) return send(ws, { type: 'error', message: 'Érvénytelen feliratkozás' });
        st.sub = { instrumentId: inst.id, tf };
        const p = feeds.provider(inst.market);
        let error: string | null = null;
        if (p.isConfigured()) {
          try {
            await feeds.ensureSeries(inst.id, tf);
          } catch (e: any) {
            error = `${inst.symbol}: történeti adat nem érhető el (${e.message ?? e})`;
          }
        } else {
          error = p.getStatus().message || p.disclaimer;
        }
        if (st.sub?.instrumentId === inst.id && st.sub.tf === tf) {
          const data = candles.get(inst.id, tf);
          send(ws, { type: 'candles', instrumentId: inst.id, tf, candles: data, source: p.name, error: data.length ? null : error });
        }
      } else if (msg.type === 'unsubscribe') st.sub = null;
    });
    ws.on('close', () => clients.delete(ws));
  });
  const heartbeat = setInterval(() => {
    for (const ws of clients.keys()) {
      if ((ws as any).isAlive === false) {
        ws.terminate();
        continue;
      }
      (ws as any).isAlive = false;
      ws.ping();
    }
  }, 30000);

  // ------------------------------------------------------------ REST API
  const wrap = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) => (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e) => res.status(400).json({ error: e?.message ?? String(e) }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: Date.now() }));
  app.get('/api/status', (_req, res) => res.json(systemStatus()));
  app.get('/api/settings', (_req, res) => res.json(settings.get()));
  app.put(
    '/api/settings',
    wrap(async (req, res) => {
      const prevTfs = settings.get().analysisTimeframes.join(',');
      const s = await settings.update(req.body ?? {});
      broadcast({ type: 'settings', settings: s });
      if (s.analysisTimeframes.join(',') !== prevTfs) void feeds.seedAll(s.analysisTimeframes);
      res.json(s);
    }),
  );

  app.get('/api/instruments', (_req, res) => res.json(instruments.list()));
  app.post(
    '/api/instruments',
    wrap(async (req, res) => {
      const market = req.body?.market as Market;
      if (!MARKETS.includes(market)) throw new Error('Érvénytelen piac');
      const symbol = normalizeSymbol(market, String(req.body?.symbol ?? ''));
      if (!symbol) throw new Error('Érvénytelen szimbólum. Példa: GBP/CHF vagy AVAX/USD');
      const p = feeds.provider(market);
      if (p.isConfigured() && !instruments.get(instrumentId(market, symbol))) {
        const ok = await p.validateSymbol(symbol);
        if (!ok) throw new Error(`A(z) ${p.name} adatforrás nem ismeri ezt az instrumentumot: ${symbol}`);
      }
      const inst = await instruments.add(market, symbol);
      await feeds.refreshSymbols(settings.get().analysisTimeframes);
      broadcast({ type: 'instruments', instruments: instruments.list() });
      res.json(inst);
    }),
  );
  app.patch(
    '/api/instruments/:id',
    wrap(async (req, res) => {
      const inst = await instruments.setEnabled(decodeURIComponent(req.params.id), !!req.body?.enabled);
      if (!inst.enabled) feeds.forget(inst.id);
      await feeds.refreshSymbols(settings.get().analysisTimeframes);
      broadcast({ type: 'instruments', instruments: instruments.list() });
      res.json(inst);
    }),
  );
  app.delete(
    '/api/instruments/:id',
    wrap(async (req, res) => {
      const id = decodeURIComponent(req.params.id);
      await instruments.remove(id);
      feeds.forget(id);
      await feeds.refreshSymbols(settings.get().analysisTimeframes);
      broadcast({ type: 'instruments', instruments: instruments.list() });
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/engine/start',
    wrap(async (req, res) => {
      const m = req.body?.markets;
      const markets = m ? { forex: !!m.forex, otc: !!m.otc, crypto: !!m.crypto } : settings.get().markets;
      await settings.update({ markets });
      await engine.start(markets);
      res.json(systemStatus());
    }),
  );
  app.post(
    '/api/engine/stop',
    wrap(async (_req, res) => {
      await engine.stop();
      res.json(systemStatus());
    }),
  );

  app.get(
    '/api/signals',
    wrap(async (req, res) => {
      const q = {
        limit: Math.min(1000, Number(req.query.limit) || 100),
        offset: Number(req.query.offset) || 0,
        market: MARKETS.includes(req.query.market as Market) ? (req.query.market as Market) : undefined,
        status: ['active', 'win', 'loss', 'draw', 'expired'].includes(String(req.query.status)) ? (req.query.status as any) : undefined,
        instrumentId: req.query.instrumentId ? String(req.query.instrumentId) : undefined,
      };
      const [items, total] = await Promise.all([store.listSignals(q), store.countSignals(q)]);
      res.json({ items, total });
    }),
  );
  app.get('/api/stats', wrap(async (_req, res) => res.json(await stats())));
  app.get(
    '/api/candles/:id',
    wrap(async (req, res) => {
      const id = decodeURIComponent(req.params.id);
      const tf = Number(req.query.tf) || 1;
      const inst = instruments.get(id);
      if (!inst) throw new Error('Ismeretlen instrumentum');
      if (feeds.provider(inst.market).isConfigured()) await feeds.ensureSeries(id, tf);
      res.json({ instrumentId: id, tf, candles: candles.get(id, tf) });
    }),
  );
  app.get('/api/sources', (_req, res) =>
    res.json({
      feeds: feeds.statuses(),
      config: {
        forexProvider: config.forexProvider,
        cryptoProvider: config.cryptoProvider,
        otcProvider: config.otcProvider,
      },
      pocketOption: {
        officialApi: false,
        note:
          'A Pocket Option nem kínál nyilvános, hivatalos piaci adat- vagy kereskedési API-t. A kereskedési felület saját, ' +
          'munkamenet-alapú (bejelentkezéshez kötött) WebSocket kapcsolatot használ, amelynek automatizált használata nem engedélyezett ' +
          'és fiókkockázattal jár – ezért ez az alkalmazás nem kapcsolódik hozzá. A Forex és kripto árfolyamok külső, megbízható ' +
          'forrásból származnak, és eltérhetnek a Pocket Option által mutatott áraktól.',
        otc: OTC_NOT_AVAILABLE_MSG,
      },
    }),
  );

  // ------------------------------------------------------------ statikus kliens
  const staticDir = opts.staticDir ?? path.resolve(process.cwd(), 'dist/client');
  if (fs.existsSync(path.join(staticDir, 'index.html'))) {
    app.use(express.static(staticDir));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  } else {
    app.get('/', (_req, res) =>
      res.type('html').send('<h2>A kliens még nincs lefordítva.</h2><p>Futtasd: <code>npm run build</code>, majd indítsd újra a szervert.</p>'),
    );
  }

  async function start() {
    await feeds.start(settings.get().analysisTimeframes);
    await engine.init();
    await new Promise<void>((resolve) => server.listen(opts.port ?? config.port, opts.host ?? config.host, resolve));
    const addr = server.address();
    log.info(`Szerver fut: http://localhost:${typeof addr === 'object' && addr ? addr.port : config.port}  (adatbázis: ${store.kind})`);
  }

  async function stop() {
    timers.forEach(clearInterval);
    clearInterval(heartbeat);
    engine.shutdown();
    await feeds.stop();
    for (const ws of clients.keys()) ws.terminate();
    await new Promise<void>((r) => wss.close(() => r()));
    await new Promise<void>((r) => server.close(() => r()));
    await store.close();
  }

  return { app, server, start, stop, engine, feeds, candles, instruments, settings, store, systemStatus };
}
