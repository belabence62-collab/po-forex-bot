// KIZÁRÓLAG TESZTELÉSHEZ: helyi mock szerver, amely a Binance (REST + WebSocket) és a Yahoo chart
// végpont adatformátumát utánozza, hogy az alkalmazás internet nélkül is végig tesztelhető legyen.
// Éles használatban SOHA nem fut – az alkalmazás a valódi adatforrásokhoz kapcsolódik.
//   Futtatás: npx tsx tests/mock/mockMarket.ts [port]
import http from 'node:http';
import { WebSocketServer } from 'ws';

const port = Number(process.argv[2] ?? 4010);
const BASE: Record<string, number> = { BTCUSDT: 97000, ETHUSDT: 3600, LTCUSDT: 105, XRPUSDT: 2.2, SOLUSDT: 210, DOGEUSDT: 0.38, ADAUSDT: 1.02 };
const FX: Record<string, number> = { 'EURUSD=X': 1.0532, 'GBPUSD=X': 1.2741, 'USDJPY=X': 151.82, 'AUDUSD=X': 0.6421, 'USDCAD=X': 1.4123, 'EURJPY=X': 159.9, 'GBPJPY=X': 193.4, 'USDCHF=X': 0.8812, 'EURGBP=X': 0.8266, 'AUDJPY=X': 97.48 };

let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

type K = { t: number; o: number; h: number; l: number; c: number; v: number };
const series = new Map<string, K[]>();
function hist(sym: string, base: number): K[] {
  let s = series.get(sym);
  if (s) return s;
  s = [];
  const now = Math.floor(Date.now() / 60000) * 60000;
  let p = base;
  const vol = base * 0.0006;
  for (let i = 1000; i >= 0; i--) {
    const o = p;
    const drift = Math.sin(i / 40) * vol * 0.3;
    const c = Math.max(base * 0.5, o + drift + (rnd() - 0.5) * vol * 2);
    const h = Math.max(o, c) + rnd() * vol;
    const l = Math.min(o, c) - rnd() * vol;
    s.push({ t: now - i * 60000, o, h, l, c, v: rnd() * 100 });
    p = c;
  }
  series.set(sym, s);
  return s;
}
function step(sym: string, base: number): K {
  const s = hist(sym, base);
  const now = Date.now();
  const mt = Math.floor(now / 60000) * 60000;
  let k = s[s.length - 1];
  if (k.t < mt) {
    k = { t: mt, o: k.c, h: k.c, l: k.c, c: k.c, v: 0 };
    s.push(k);
    if (s.length > 1500) s.shift();
  }
  const vol = base * 0.00025;
  k.c = Math.max(base * 0.5, k.c + (rnd() - 0.5) * vol);
  k.h = Math.max(k.h, k.c);
  k.l = Math.min(k.l, k.c);
  k.v += rnd() * 5;
  return k;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  if (url.pathname === '/api/v3/klines') {
    const sym = url.searchParams.get('symbol') ?? '';
    if (!BASE[sym]) return res.writeHead(400).end(JSON.stringify({ code: -1121, msg: 'Invalid symbol.' }));
    const interval = url.searchParams.get('interval') ?? '1m';
    const limit = Number(url.searchParams.get('limit') ?? 500);
    const mins = { '1m': 1, '3m': 3, '5m': 5, '15m': 15 }[interval] ?? 1;
    const s = hist(sym, BASE[sym]);
    const agg: K[] = [];
    for (const k of s) {
      const b = Math.floor(k.t / (mins * 60000)) * mins * 60000;
      const last = agg[agg.length - 1];
      if (last && last.t === b) {
        last.h = Math.max(last.h, k.h);
        last.l = Math.min(last.l, k.l);
        last.c = k.c;
        last.v += k.v;
      } else agg.push({ ...k, t: b });
    }
    const out = agg.slice(-limit).map((k) => [k.t, String(k.o), String(k.h), String(k.l), String(k.c), String(k.v), k.t + mins * 60000 - 1]);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out));
    return;
  }
  const m = url.pathname.match(/^\/v8\/finance\/chart\/(.+)$/);
  if (m) {
    const sym = decodeURIComponent(m[1]);
    if (!FX[sym]) return res.writeHead(404).end(JSON.stringify({ chart: { result: null, error: { description: 'No data found' } } }));
    step(sym, FX[sym]);
    const s = hist(sym, FX[sym]);
    const p1 = Number(url.searchParams.get('period1') ?? 0) * 1000;
    const rows = s.filter((k) => k.t >= p1);
    const body = {
      chart: {
        result: [
          {
            meta: { regularMarketTime: Math.floor(Date.now() / 1000), regularMarketPrice: rows.at(-1)?.c },
            timestamp: rows.map((k) => k.t / 1000),
            indicators: { quote: [{ open: rows.map((k) => k.o), high: rows.map((k) => k.h), low: rows.map((k) => k.l), close: rows.map((k) => k.c), volume: rows.map(() => 0) }] },
          },
        ],
        error: null,
      },
    };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    return;
  }
  res.writeHead(404).end('not found');
});

const wss = new WebSocketServer({ server, path: '/stream' });
wss.on('connection', (ws, req) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  const streams = (url.searchParams.get('streams') ?? '').split('/').map((s) => s.split('@')[0].toUpperCase());
  const t = setInterval(() => {
    for (const sym of streams) {
      if (!BASE[sym]) continue;
      const k = step(sym, BASE[sym]);
      ws.send(JSON.stringify({ stream: `${sym.toLowerCase()}@kline_1m`, data: { e: 'kline', E: Date.now(), s: sym, k: { t: k.t, T: k.t + 59999, o: String(k.o), h: String(k.h), l: String(k.l), c: String(k.c), v: String(k.v), x: false } } }));
    }
  }, 1000);
  ws.on('close', () => clearInterval(t));
});

server.listen(port, () => console.log(`[mock] Binance/Yahoo mock fut: http://localhost:${port}`));
