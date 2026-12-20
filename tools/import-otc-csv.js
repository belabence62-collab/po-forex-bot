#!/usr/bin/env node
// OTC előzményadat betöltése CSV fájlból a futó szerverbe (/api/ingest).
// Csak SAJÁT, valós forrásból származó adatot tölts be (pl. a saját adatgyűjtőd
// exportját). A rendszer ezekből számol OTC jelzést – kitalált adat hamis jelzést ad.
//
// Használat:
//   INGEST_KEY=... node tools/import-otc-csv.js --asset EURUSD_OTC --tf M1 --file otc.csv [--url http://127.0.0.1:8080]
//
// CSV oszlopok (fejléc opcionális): time,open,high,low,close[,volume]
//   time: ISO 8601 (pl. 2026-12-20T10:15:00Z) vagy Unix ms/s időbélyeg, a gyertya NYITÁSI ideje, UTC.

import fs from 'node:fs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]]] : acc), []));
const { asset, tf, file } = args;
const url = (args.url || 'http://127.0.0.1:8080').replace(/\/$/, '');
const key = process.env.INGEST_KEY;
if (!asset || !tf || !file || !key) {
  console.error('Használat: INGEST_KEY=... node tools/import-otc-csv.js --asset EURUSD_OTC --tf M1 --file otc.csv [--url http://127.0.0.1:8080]');
  process.exit(1);
}

function parseTime(v) {
  if (/^\d+(\.\d+)?$/.test(v)) { const n = Number(v); return n < 1e12 ? n * 1000 : n; }
  const t = Date.parse(v);
  if (Number.isNaN(t)) throw new Error(`Érvénytelen időbélyeg: ${v}`);
  return t;
}

const rows = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const candles = [];
for (const [n, line] of rows.entries()) {
  const parts = line.split(/[;,\t]/).map((x) => x.trim());
  if (n === 0 && Number.isNaN(Number(parts[1]))) continue; // fejléc
  const [t, o, h, l, c, v] = parts;
  candles.push({ t: parseTime(t), o: Number(o), h: Number(h), l: Number(l), c: Number(c), v: Number(v || 0) });
}
console.log(`${candles.length} gyertya beolvasva (${file})`);

let total = 0;
for (let i = 0; i < candles.length; i += 2000) {
  const batch = candles.slice(i, i + 2000);
  const res = await fetch(`${url}/api/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ingest-Key': key }, body: JSON.stringify({ asset, tf, candles: batch }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { console.error('Hiba:', res.status, body.error || ''); process.exit(2); }
  total += body.accepted;
}
console.log(`Kész: ${total} gyertya elfogadva (${asset}, ${tf}).`);
