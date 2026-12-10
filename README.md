# POCKET OPTION AI SIGNAL PRO

Önálló, magyar nyelvű webalkalmazás (nem Telegram bot), amely valós piaci adatokból, több indikátor együttes pontozásával keres **1, 2 és 3 perces** CALL / PUT belépési lehetőségeket Forex, OTC Forex és kriptovaluta piacokon, majd **automatikusan ellenőrzi** a jelzések eredményét és statisztikát készít.

> ⚠️ Független technikai elemző eszköz, **nem áll kapcsolatban a Pocket Option üzemeltetőjével**. A jelzések nem befektetési tanácsok; a bináris opciós kereskedés magas kockázattal jár. Teszteld demó számlán.

**Telepítés Windows 11-en:** lásd [TELEPITES.md](TELEPITES.md) – röviden: Node.js LTS telepítése, majd dupla kattintás a `start_windows.bat` fájlra.

## Funkciók

- **Vezérlőpult**: élő piaci állapot, adatkapcsolat, aktív piacok, figyelt instrumentumok, aktív jelzések, napi sikeres/sikertelen, heti/havi találati arány, következő gyertya visszaszámláló, AI motor állapota, utolsó frissítés.
- **Három külön piac**: Forex (10 pár), OTC (10 pár, külön kezelve), Crypto (7 coin) – bővíthető, a hozzáadott szimbólumot az adatforrás ellenőrzi.
- **Élő gyertyagrafikon** (TradingView Lightweight Charts): EMA 9/21, Bollinger, forgalom, RSI és MACD panel, CALL/PUT nyilak (kattintható), belépési árvonal, M1/M2/M3/M5/M15, nagyítás, húzás, teljes képernyő, mobilbarát.
- **AI elemzőmotor**: RSI, MACD, EMA, Bollinger, Stochastic, ATR, ZigZag, Fractal, Vortex + gyertyaalakzatok, trend, támasz/ellenállás, kitörés, volatilitásszűrő. Súlyozott pontozás, minimális erősség és megerősítésszám; **nincs kényszerített jelzés**.
- **Jelzések**: instrumentum, piac, irány, belépési ár és idő, lejárat, erősség %, indikátorok szavazatai, trend, állapot, indoklás.
- **Automatikus ellenőrzés**: a lejárat pillanatában érvényes valós árfolyam alapján (sikeres / sikertelen / döntetlen); ha nincs megbízható adat → „Lejárt (nem ellenőrizhető)”, ami **nem** számít bele a találati arányba.
- **Statisztika**: napi / heti / havi / összes; Forex / OTC / Crypto; M1 / M2 / M3 lejárat.
- **Értesítések**: hangjelzés (kikapcsolható), felugró ablak, böngésző-értesítés.
- **Beállítások**: piacok, időtávok, lejárat, indikátorok ki/be, paraméterek, min. erősség, hang, grafikon, világos/sötét mód.

## Adatforrások – őszintén

- **Crypto**: Binance nyilvános WebSocket (valós idejű) + REST előzmények.
- **Forex**: alapból Yahoo Finance (kulcs nélkül, nem hivatalos, lekérdezéses); ajánlott az **OANDA** stream ingyenes demo kulccsal, vagy Twelve Data.
- **OTC**: a Pocket Option **nem kínál nyilvános, hivatalos API-t**; a platform belső, bejelentkezéshez kötött WebSocketjének automatizált használata nem engedélyezett, ezért az alkalmazás nem kapcsolódik hozzá. Az OTC árak a bróker saját árai, ezért a rendszer **nem** használ helyettük valódi Forex árfolyamot: OTC adat nélkül az OTC piac „Nincs adatkapcsolat” állapotú, grafikon és jelzés nélkül. Saját, engedélyezett OTC forrás a `custom-ws` modullal köthető be.
- Minden árnál látszik az adatforrás és a frissítés ideje. A külső árfolyam eltérhet a Pocket Option által mutatott ártól.

## Architektúra

```
shared/            közös típusok, indikátorok, gyertya-segédfüggvények
server/
  index.ts         belépési pont
  app.ts           REST API + WebSocket (/ws) + statikus kliens
  config.ts        .env beolvasás (API kulcsok csak itt)
  settings.ts      beállítások validálása, mentése
  db/store.ts      SQLite (alapértelmezett) / PostgreSQL tároló
  market/
    providers/     cserélhető adatforrás-modulok: binance, yahoo, oanda, twelvedata, otc
    candleStore.ts gyertyák, időtáv-aggregálás, tick-előzmény az ellenőrzéshez
    feedManager.ts adatforrások, előzmény-letöltés, újracsatlakozás
    instruments.ts instrumentumlisták
  engine/
    analyzer.ts    többindikátoros pontozó elemző
    patterns.ts    gyertyaalakzatok
    signalEngine.ts START/STOP, elemzés gyertyazáráskor, jelzés + eredmény-ellenőrzés
    stats.ts       statisztika
client/            React + TypeScript + Tailwind + Lightweight Charts
tests/             vitest egység- és integrációs tesztek; mock/ = csak teszteléshez
```

### REST API

| Módszer | Útvonal | Leírás |
|---|---|---|
| GET | `/api/status` | rendszerállapot |
| GET/PUT | `/api/settings` | beállítások |
| POST | `/api/engine/start` `{markets}` / `/api/engine/stop` | piacfigyelés |
| GET/POST | `/api/instruments` | lista / hozzáadás `{market, symbol}` |
| PATCH/DELETE | `/api/instruments/:id` | ki/be kapcsolás / törlés |
| GET | `/api/signals?market=&status=&limit=&offset=` | jelzésnapló |
| GET | `/api/stats` | statisztika |
| GET | `/api/candles/:id?tf=` | gyertyák |
| GET | `/api/sources` | adatforrás-információ |

## Fejlesztés

```bash
npm install
npm run dev        # szerver + Vite (http://localhost:5173)
npm test           # tesztek
npm run typecheck
```

Internet nélküli teszteléshez: `npx tsx tests/mock/mockMarket.ts 4010`, majd a szerver indítása `BINANCE_REST_URL=http://localhost:4010 BINANCE_WS_URL=ws://localhost:4010 YAHOO_BASE_URL=http://localhost:4010` változókkal. A mock **kizárólag teszteléshez** van, szintetikus adatot ad.
