# Telepítési útmutató – Windows 11

## 1. Előfeltételek

| Program | Verzió | Letöltés |
|---|---|---|
| **Node.js LTS** | 22.13 vagy újabb (ajánlott: 24 LTS) | https://nodejs.org |
| Git (opcionális) | bármely | https://git-scm.com |
| PostgreSQL (opcionális) | 14+ | https://www.postgresql.org/download/windows/ |

Adatbázis-szerver telepítése **nem kötelező**: alapértelmezésben a Node.js beépített SQLite motorját használja a program (`data\signals.db`), natív fordítás nélkül.

## 2. Telepítés és indítás (egy kattintással)

1. Töltsd le / klónozd a projektmappát, pl. `C:\PocketOptionAI`.
2. Kattints duplán a **`start_windows.bat`** fájlra. A szkript:
   - ellenőrzi a Node.js verzióját,
   - létrehozza a `.env` fájlt a `.env.example` alapján (ha még nincs),
   - első indításkor telepíti a függőségeket (`npm install`),
   - lefordítja a webes felületet (`npm run build`),
   - elindítja a szervert, és megnyitja a böngészőben: **http://localhost:3000**
3. Leállítás: zárd be a parancssori ablakot (vagy `Ctrl+C`).

## 3. Kézi indítás (parancssorból)

```bat
cd C:\PocketOptionAI
copy .env.example .env
npm install
npm run build
npm start
```

Fejlesztői mód (automatikus újratöltés): `npm run dev` → http://localhost:5173

Tesztek: `npm test` · Típusellenőrzés: `npm run typecheck`

## 4. Adatforrások beállítása (`.env`)

| Piac | Modul | Kulcs kell? | Megjegyzés |
|---|---|---|---|
| Crypto | `CRYPTO_PROVIDER=binance` | nem | Nyilvános Binance WebSocket + REST, valós idejű. USDT jegyzés USD-ként megjelenítve. |
| Forex | `FOREX_PROVIDER=yahoo` | nem | Alapértelmezett, azonnal működik. **Nem hivatalos** végpont, lekérdezéses (≈15 mp), késhet. |
| Forex | `FOREX_PROVIDER=oanda` | igen (ingyenes demo) | **Ajánlott.** Valós idejű árfolyam-stream. Regisztráció: oanda.com → demo fiók → *Manage API Access* → token. Add meg: `OANDA_API_KEY`, `OANDA_ACCOUNT_ID`. |
| Forex | `FOREX_PROVIDER=twelvedata` | igen | `TWELVEDATA_API_KEY`. WebSocket csak a megfelelő csomaggal; különben automatikusan REST lekérdezésre vált (kreditkorlátos). |
| OTC | `OTC_PROVIDER=none` | – | Alapértelmezés: **nincs OTC adat**, a felület ezt egyértelműen jelzi; OTC grafikon és jelzés nem készül. |
| OTC | `OTC_PROVIDER=custom-ws` | forrásfüggő | Saját, **engedélyezett** OTC adatfolyam bekötése (lásd lent). |

A `.env` módosítása után indítsd újra a szervert.

### Egyedi OTC adatforrás formátuma

`OTC_WS_URL` WebSocket, opcionális `OTC_WS_TOKEN` (Authorization: Bearer fejléc). Indításkor a szerver ezt küldi: `{"type":"subscribe","symbols":["EUR/USD OTC", ...]}`. Elvárt üzenetek:

```json
{"type":"tick","symbol":"EUR/USD OTC","price":1.08321,"time":1733822400123}
{"type":"candle","symbol":"EUR/USD OTC","candle":{"time":1733822400,"open":1.0831,"high":1.0834,"low":1.083,"close":1.0832,"volume":0}}
{"type":"instruments","symbols":["EUR/USD OTC","GBP/USD OTC"]}
```

Opcionális előzmény-végpont: `OTC_HISTORY_URL=https://.../history?symbol={symbol}&tf={tf}&limit={limit}` → 1 perces `Candle[]` JSON tömb (`time` UNIX másodperc).

## 5. PostgreSQL használata (opcionális)

1. Hozz létre adatbázist: `CREATE DATABASE po_signals;`
2. `.env`: `DATABASE_URL=postgres://postgres:jelszo@localhost:5432/po_signals`
3. Indítsd újra – a táblák automatikusan létrejönnek.

## 6. Elérés mobilról (azonos Wi-Fi hálózaton)

A szerver alapból minden hálózati interfészen figyel (`HOST=0.0.0.0`). Keresd meg a PC IP-címét (`ipconfig` → IPv4), és nyisd meg a telefonon: `http://192.168.x.x:3000`. Az első indításkor a Windows tűzfal rákérdezhet – engedélyezd a *Privát hálózat* hozzáférést.

## 7. Hibaelhárítás

| Jelenség | Megoldás |
|---|---|
| `node` nem található | Telepítsd a Node.js LTS-t, majd nyiss új ablakot. |
| A port foglalt | `.env` → `PORT=3001` |
| Forex „Hiba / Korlátozott” | A Yahoo végpont korlátozhat; válts OANDA-ra (`FOREX_PROVIDER=oanda`). |
| Binance „Megszakadt” | Ellenőrizd az internetkapcsolatot; a rendszer automatikusan újracsatlakozik. |
| Nincs jelzés | Ez normális: a rendszer csak akkor ad jelzést, ha elég feltétel teljesül. Hétvégén a Forex piac zárva van. |
