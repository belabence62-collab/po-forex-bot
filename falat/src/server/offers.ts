import { CHAINS, type ChainId, type Offer } from '@/lib/types';

import { budapestDay, db, transaction } from './db';

// Források: a GVH Árfigyelő nyilvános felülete (minden lánc napi ára) és a Lidl akciós oldalai (érvényességi idővel).
const GVH = 'https://arfigyelo.gvh.hu/api';
const LIDL = 'https://www.lidl.hu';
const FOOD = new Set([1001, 1015, 1028, 1046, 1050, 1068]);
const PAGE = 48;
const STALE_MS = 12 * 3600_000;

type Row = { id: string; chain: ChainId; name: string; category: string; pack: string; bulk: boolean; price: number; unitPrice: number | null; card: number | null; old: number | null; until: string | null; varies: boolean };

async function get(url: string) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return r;
    } catch (e) {
      if (i >= 2) throw e;
      await new Promise((done) => setTimeout(done, 1000 * (i + 1)));
    }
  }
}

async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>) {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) out.push(await fn(items[next++]));
  }));
  return out;
}

type GvhPrice = { type: string; amount: number; unitAmount: number; sameAmountEverywhere: boolean };
type GvhProduct = { id: string; name: string; unit: string; packaging: string; bulk: boolean; categoryPath: string; pricesOfChainStores: { name: string; prices: GvhPrice[] }[] };
type GvhCategory = { id: number; categoryNodes: { id: number }[] };

async function fromGvh(): Promise<Row[]> {
  const { categories } = (await (await get(`${GVH}/categories`)).json()) as { categories: GvhCategory[] };
  const subs = categories.filter((c) => FOOD.has(c.id)).flatMap((c) => c.categoryNodes.map((n) => n.id));
  const page = async (id: number, offset: number) =>
    (await (await get(`${GVH}/products-by-category/${id}?limit=${PAGE}&offset=${offset}`)).json()) as { products: GvhProduct[]; count: number };
  const first = await pool(subs, 3, async (id) => ({ id, ...(await page(id, 0)) }));
  const rest = first.flatMap(({ id, count }) => Array.from({ length: Math.max(0, Math.ceil(count / PAGE) - 1) }, (_, i) => ({ id, offset: (i + 1) * PAGE })));
  const pages = await pool(rest, 3, ({ id, offset }) => page(id, offset));
  return [...first, ...pages].flatMap((p) => p.products).flatMap((p) =>
    p.pricesOfChainStores.flatMap((c): Row[] => {
      const chain = CHAINS.find((x) => x.gvh === c.name);
      const normal = c.prices.find((x) => x.type === 'NORMAL');
      const sale = c.prices.find((x) => x.type === 'DISCOUNTED');
      const now = sale && (!normal || sale.amount < normal.amount) ? sale : normal;
      if (!chain || !now) return [];
      const card = c.prices.find((x) => x.type === 'LOYALTY' && x.amount < now.amount);
      return [{
        id: `${chain.id}:${p.id}`, chain: chain.id, name: p.name.replace(/\s+/g, ' ').trim(), category: p.categoryPath,
        pack: `${p.packaging} ${p.unit}`, bulk: p.bulk, price: Math.round(now.amount), unitPrice: now.unitAmount,
        card: card ? Math.round(card.amount) : null, old: now === sale && normal ? Math.round(normal.amount) : null,
        until: null, varies: !now.sameAmountEverywhere,
      }];
    }),
  );
}

type LidlItem = { itemId: number; fullTitle: string; category?: string; storeStartDate?: number; storeEndDate?: number; price?: { price?: number; oldPrice?: number; packaging?: { text?: string } } };
const unescapeHtml = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

async function fromLidl(): Promise<Row[]> {
  const home = await (await get(`${LIDL}/`)).text();
  const links = [...new Set(home.match(/\/c\/(?:store\/akcioink-[a-z-]+|store\/azonnali-[a-z-]+)\/a\d+/g) ?? [])].slice(0, 6);
  const rows = new Map<string, Row>();
  for (const link of links) {
    const html = await (await get(LIDL + link)).text();
    for (const [, raw] of html.matchAll(/data-grid-data="([^"]+)"/g)) {
      const x = JSON.parse(unescapeHtml(raw)) as LidlItem;
      const price = x.price?.price;
      const pack = x.price?.packaging?.text ?? '';
      if (!['Food', 'F+V'].includes(x.category ?? '') || !price || !x.price?.oldPrice || x.price.oldPrice <= price) continue;
      if (!x.storeEndDate || x.storeEndDate * 1000 < Date.now() || (x.storeStartDate ?? 0) * 1000 > Date.now()) continue;
      const id = `lidl:p${x.itemId}`;
      rows.set(id, {
        id, chain: 'lidl', name: x.fullTitle, category: 'lidl-akcio', pack: pack.replace(/^\//, '1 '), bulk: pack.startsWith('/'), price: Math.round(price),
        unitPrice: null, card: null, old: Math.round(x.price.oldPrice), varies: false,
        until: new Date(x.storeEndDate * 1000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Budapest' }),
      });
    }
  }
  return [...rows.values()];
}

const meta = (k: string) => db().prepare('SELECT v FROM meta WHERE k = ?').get(k)?.v as string | undefined;
const setMeta = (k: string, v: string) => db().prepare('INSERT INTO meta VALUES (?, ?) ON CONFLICT DO UPDATE SET v = excluded.v').run(k, v);

async function refresh() {
  const [gvh, lidl] = await Promise.allSettled([fromGvh(), fromLidl()]);
  for (const r of [gvh, lidl]) if (r.status === 'rejected') console.error('Akciófrissítés:', r.reason);
  const sources = [
    { rows: gvh.status === 'fulfilled' ? gvh.value : [], where: "id NOT LIKE 'lidl:p%'" },
    { rows: lidl.status === 'fulfilled' ? lidl.value : [], where: "id LIKE 'lidl:p%'" },
  ];
  const today = budapestDay();
  transaction(() => {
    const add = db().prepare('INSERT OR REPLACE INTO offers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const log = db().prepare('INSERT OR REPLACE INTO history VALUES (?, ?, ?)');
    for (const { rows, where } of sources) {
      // Ha egy forrás nem válaszol, a legutóbbi adatai maradnak.
      if (!rows.length) continue;
      db().exec(`DELETE FROM offers WHERE ${where}`);
      for (const r of rows) {
        add.run(r.id, r.chain, r.name, r.category, r.pack, +r.bulk, r.price, r.unitPrice, r.card, r.old, r.until, +r.varies);
        log.run(r.id, today, r.price);
      }
    }
    db().prepare('DELETE FROM history WHERE day < ?').run(budapestDay(-35));
    if (sources[0].rows.length) setMeta('frissitve', String(Date.now()));
  });
}

const g = globalThis as { falatRefresh?: Promise<void> | null; falatTried?: number };

/** Elindítja a frissítést, ha az adatok elavultak. Sikertelen próba után 10 percet vár. */
export function refreshIfStale() {
  const updated = Number(meta('frissitve') ?? 0);
  const today = new Date(updated).toLocaleDateString('sv-SE', { timeZone: 'Europe/Budapest' }) === budapestDay();
  const stale = Date.now() - updated > STALE_MS || !today;
  if (stale && !g.falatRefresh && Date.now() - (g.falatTried ?? 0) > 600_000) {
    g.falatTried = Date.now();
    g.falatRefresh = refresh().catch((e) => console.error('Akciófrissítés:', e)).finally(() => { g.falatRefresh = null; });
  }
  return { updated, refreshing: !!g.falatRefresh };
}
/** Megvárja az első letöltést, ha még egyáltalán nincs adat. */
export async function ensureOffers() {
  if (!refreshIfStale().updated) await g.falatRefresh;
}

type DbOffer = Omit<Row, 'unitPrice' | 'bulk' | 'varies'> & { unit_price: number | null; bulk: number; varies: number; peak: number | null };

/** A kiválasztott láncok kínálata. Az árcsökkenést a saját, legfeljebb 30 napos árnaplónkból számoljuk. */
export function listOffers(chains: string[], card: boolean): Offer[] {
  if (!chains.length) return [];
  const rows = db().prepare(
    `SELECT o.*, (SELECT MAX(price) FROM history h WHERE h.id = o.id AND h.day >= ?) AS peak FROM offers o
     WHERE chain IN (${chains.map(() => '?').join(',')}) AND (until IS NULL OR until >= ?)`,
  ).all(budapestDay(-30), ...chains, budapestDay()) as unknown as DbOffer[];
  return rows.map((r): Offer => {
    const base = { id: r.id, store: CHAINS.find((c) => c.id === r.chain)!.name, name: r.name, category: r.category, pack: r.pack, bulk: !!r.bulk, until: r.until, varies: !!r.varies, unitPrice: r.unit_price };
    if (card && r.card) return { ...base, kind: 'kartya', price: r.card, old: r.old ?? r.price };
    if (r.old) return { ...base, kind: 'akcio', price: r.price, old: r.old };
    if (r.peak && r.peak >= r.price * 1.05) return { ...base, kind: 'csokkent', price: r.price, old: r.peak };
    return { ...base, kind: 'normal', price: r.price, old: null };
  });
}

/** A felhasználó által lefotózott újságok tételei. */
export function listLeaflet(userId: number, stores?: string[]): Offer[] {
  const rows = db().prepare('SELECT * FROM leaflet WHERE user_id = ? AND until >= ? ORDER BY id').all(userId, budapestDay());
  return rows.filter((r) => !stores || stores.includes(r.store as string)).map((r) => ({
    id: `ujsag:${r.id}`, store: r.store as string, name: r.name as string, category: 'ujsag', pack: r.pack as string, bulk: false,
    price: r.price as number, old: r.old as number | null, unitPrice: null, kind: 'akcio', until: r.until as string, varies: false,
  }));
}

export const discount = (o: Offer) => (o.old ? 1 - o.price / o.old : 0);
