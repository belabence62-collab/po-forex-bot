// Összegyűjti a mai árakat, és dokumentumokat ír a Falat oldal adatbázisához.
//   node frissit.mjs <ki-mappa> <mentés-fájl>...
// A mentés-fájl az adatbázis akciok, arnaplo és beallitas gyűjteményének kiírása: soronként egy {id, data, version}.
// A végén kiírja a feltöltendő fájlok listáját, a db_write_files `files` paraméterének formájában.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [kiDir = 'ki', ...mentesek] = process.argv.slice(2);
const naplok = {}, verziok = {};
// Ha az oldalon nincs más kiválasztva, ezek a budapesti üzletek. A SPAR csak országos árat ad meg.
const uzletek = { tesco: 'tesco-1640', lidl: 'lidl-333', aldi: 'aldi-J129', auchan: 'auchan-010' };
for (const f of mentesek) for (const sor of readFileSync(f, 'utf8').split('\n')) {
  if (!sor.trim().startsWith('{')) continue;
  const { id, data, version } = JSON.parse(sor);
  if (!id || !data) continue;
  if (id === 'uzletek') { for (const k of Object.keys(uzletek)) if (new RegExp(`^${k}-[A-Za-z0-9]+$`).test(data[k])) uzletek[k] = data[k]; }
  else if (data.arak) { naplok[id] = data; verziok[`arnaplo/${id}`] = version; }
  else if (data.akciok) verziok[`akciok/${id}`] = version;
}
if (Object.keys(verziok).length < 10) console.error(`FIGYELEM: csak ${Object.keys(verziok).length} meglévő dokumentumot találtam a 10-ből.`);
const fajlok = [];
const GVH = 'https://arfigyelo.gvh.hu/api';
const LIDL = 'https://www.lidl.hu';
const LANCOK = { Tesco: 'tesco', Spar: 'spar', Lidl: 'lidl', Aldi: 'aldi', Auchan: 'auchan' };
const ELELMISZER = new Set([1001, 1015, 1028, 1046, 1050, 1068]);
const OLDAL = 48;
const nap = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Budapest' });
const ma = nap(Date.now());
const hatar = nap(Date.now() - 30 * 86_400_000);

async function leker(url) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return r;
    } catch (e) {
      if (i >= 2) throw e;
      await new Promise((kesz) => setTimeout(kesz, 1000 * (i + 1)));
    }
  }
}
async function parhuzamos(lista, n, fn) {
  const ki = [];
  let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < lista.length) ki.push(await fn(lista[k++])); }));
  return ki;
}

// Kiszerelés grammban, milliliterben vagy darabban, hogy a szükséges mennyiséget csomagra lehessen váltani.
function meret(szam, egys) {
  const n = Number(String(szam).replace(',', '.')), m = { kg: ['g', 1000], g: ['g', 1], dkg: ['g', 10], l: ['ml', 1000], ml: ['ml', 1], dl: ['ml', 100], cl: ['ml', 10], db: ['db', 1] }[egys?.toLowerCase()];
  return n > 0 && m ? { m: Math.round(n * m[1] * 100) / 100, e: m[0] } : {};
}
// Az Árfigyelő nem jelöli a kimért árut. 1 kg-os tétel, amelynek a nevében nincs 1 kg-os csomag: kilónkénti ár.
const kimert = (p) => p.unit === 'kg' && Number(p.packaging) === 1 && /^(hus|zoldseg|tejtermek_sajt_tojas\/sajt)/.test(p.categoryPath) && !/(^|[^\d.,])1\s?kg|1000\s?g/i.test(p.name);

async function gvh() {
  const { categories } = await (await leker(`${GVH}/categories`)).json();
  const alkat = categories.filter((c) => ELELMISZER.has(c.id)).flatMap((c) => c.categoryNodes.map((n) => n.id));
  // Üzletenként külön kör: így a választott bolt saját ára jön, és csak az, ami ott kapható. Az üres kör az országos, a SPAR miatt.
  const korok = [...Object.entries(uzletek), ['spar', '']];
  const oldal = async ([lanc, bolt, id], offset) => ({ lanc, ...(await (await leker(`${GVH}/products-by-category/${id}?limit=${OLDAL}&offset=${offset}${bolt && `&shopIds=${bolt}`}`)).json()) });
  const elso = await parhuzamos(korok.flatMap(([l, b]) => alkat.map((id) => [l, b, id])), 5, async (k) => ({ k, ...(await oldal(k, 0)) }));
  const tobbi = elso.flatMap(({ k, count }) => Array.from({ length: Math.max(0, Math.ceil(count / OLDAL) - 1) }, (_, i) => [k, (i + 1) * OLDAL]));
  const mind = [...elso, ...(await parhuzamos(tobbi, 5, ([k, o]) => oldal(k, o)))].flatMap((p) => p.products.map((x) => ({ ...x, kor: p.lanc })));
  const sorok = new Map();
  for (const p of mind) for (const c of p.pricesOfChainStores) {
    const lanc = LANCOK[c.name];
    const normal = c.prices.find((x) => x.type === 'NORMAL');
    const akcios = c.prices.find((x) => x.type === 'DISCOUNTED');
    const most = akcios && (!normal || akcios.amount < normal.amount) ? akcios : normal;
    if (lanc !== p.kor || !most) continue;
    const hany = (x) => x.amount / most.amount;
    // A pontosan féláras kártyás ár az Auchannál több darab vételéhez kötött akció, egy darab ára nem ennyi.
    const kartya = c.prices.find((x) => x.type === 'LOYALTY' && hany(x) < 1 && !(lanc === 'auchan' && hany(x) < 0.51));
    const km = kimert(p);
    sorok.set(`${lanc}:${p.id}`, {
      id: `${lanc}:${p.id}`, lanc, nev: p.name.replace(/\s+/g, ' ').replace(/ ,/g, ',').trim(), kat: p.categoryPath,
      kisz: km ? 'kg' : `${String(p.packaging).replace('.', ',')} ${p.unit}`, kimert: km, ...meret(p.packaging, p.unit), ar: Math.round(most.amount), egysegar: most.unitAmount,
      kartya: kartya ? Math.round(kartya.amount) : null, regi: most === akcios && normal ? Math.round(normal.amount) : null, eddig: null, valtozo: !most.sameAmountEverywhere,
    });
  }
  return [...sorok.values()];
}

const html = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
async function lidl() {
  const fo = await (await leker(`${LIDL}/`)).text();
  const linkek = [...new Set(fo.match(/\/c\/(?:store\/akcioink-[a-z-]+|store\/azonnali-[a-z-]+)\/a\d+/g) ?? [])].slice(0, 6);
  const sorok = new Map();
  for (const link of linkek) for (const [, nyers] of (await (await leker(LIDL + link)).text()).matchAll(/data-grid-data="([^"]+)"/g)) {
    const x = JSON.parse(html(nyers));
    const ar = x.price?.price, regi = x.price?.oldPrice, kisz = x.price?.packaging?.text ?? '';
    if (!['Food', 'F+V'].includes(x.category) || !ar || !(regi > ar) || !(x.storeEndDate * 1000 > Date.now())) continue;
    const k = kisz.match(/([\d.,]+)?\s*\/?\s*(kg|dkg|g|l|ml|dl|cl|db)\b/i);
    const kulcs = `${x.fullTitle}|${ar}|${kisz}`; // ugyanaz az ár több ízváltozatban is szerepel
    sorok.set(kulcs, {
      id: `lidl:p${x.itemId}`, lanc: 'lidl', nev: x.fullTitle, kat: 'lidl-akcio', kisz: kisz.replace(/^\//, ''), kimert: kisz === '/kg', ...(k ? meret(k[1] ?? 1, k[2]) : {}),
      ar: Math.round(ar), egysegar: null, kartya: null, regi: Math.round(regi), eddig: nap(x.storeEndDate * 1000), valtozo: false,
      ...(x.storeStartDate * 1000 > Date.now() ? { ettol: nap(x.storeStartDate * 1000) } : {}),
    });
  }
  return [...sorok.values()];
}

const [g, l] = await Promise.allSettled([gvh(), lidl()]);
if (g.status === 'rejected') {
  // A fő forrás nélkül semmit sem írunk: a legutóbbi adatok maradnak az oldalon.
  console.error('HIBA: az Árfigyelő nem elérhető:', g.reason);
  process.exit(1);
}
if (l.status === 'rejected') console.error('FIGYELEM: a lidl.hu nem elérhető, csak az Árfigyelő Lidl-adatai kerülnek be:', l.reason);
const sorok = [...g.value, ...(l.status === 'fulfilled' ? l.value : [])];

mkdirSync(kiDir, { recursive: true });
for (const lanc of Object.values(LANCOK)) {
  const sajat = sorok.filter((s) => s.lanc === lanc);
  if (!sajat.length) { console.error(`FIGYELEM: ${lanc}: nincs adat, kihagyva`); continue; }

  // Árnapló: termékenként csak az árváltozásokat tároljuk, [nap, ár] párokban.
  const uzlet = uzletek[lanc] ?? null;
  const regiNaplo = (naplok[lanc]?.uzlet ?? null) === uzlet ? naplok[lanc]?.arak ?? {} : {}; // másik üzlet árait nem hasonlítjuk
  const arak = {};
  for (const s of sajat.filter((x) => x.kat !== 'lidl-akcio')) {
    const kulcs = s.id.split(':')[1];
    let n = regiNaplo[kulcs] ?? [];
    if (n.at(-1)?.[1] !== s.ar) n = [...n.filter((x) => x[0] !== ma), [ma, s.ar]];
    // A határ előtti utolsó ár még érvényben volt a határnapon, azt megtartjuk.
    const elso = n.findLastIndex((x) => x[0] <= hatar);
    arak[kulcs] = n.slice(Math.max(0, elso));
    s.csucs = Math.max(...arak[kulcs].map((x) => x[1]));
  }

  const akciok = [], olcso = new Map(), kicsi = new Map();
  for (const { csucs, egysegar, lanc: _, ...s } of sajat) {
    if (s.regi || s.kartya) akciok.push(s);
    else if (csucs >= s.ar * 1.05) akciok.push({ ...s, regi: csucs, csokkent: true });
    if (!(kicsi.get(s.kat)?.ar <= s.ar)) kicsi.set(s.kat, s); // a legkisebb kiadás is kell, ne csak a nagy kiszerelés
    if (egysegar && !(olcso.get(s.kat)?.e <= egysegar)) olcso.set(s.kat, { e: egysegar, s });
  }
  const van = new Set(akciok.map((a) => a.id));
  const alap = [...new Set([...[...olcso.values()].map((x) => x.s), ...kicsi.values()])].filter((s) => !van.has(s.id) && s.kat !== 'lidl-akcio');
  const ment = (gyujtemeny, adat) => {
    const nev = `${gyujtemeny}-${lanc}`, ut = `${gyujtemeny}/${lanc}`, fajl = resolve(kiDir, `${nev}.json`);
    const t = JSON.stringify(adat);
    if (Buffer.byteLength(t) > 250_000) throw new Error(`${nev} túl nagy: ${Buffer.byteLength(t)} bájt`);
    writeFileSync(fajl, t);
    fajlok.push({ op: 'set', path: ut, file_path: fajl, ...(verziok[ut] ? { ifVersion: verziok[ut] } : {}) });
  };
  ment('akciok', { frissitve: new Date().toISOString(), uzlet, akciok, alap });
  ment('arnaplo', { uzlet, arak });
  console.log(`${lanc}: ${akciok.length} akció, ${alap.length} olcsó alapcikk`);
}
console.log(`FÁJLOK ${JSON.stringify(fajlok)}`);
