# SMART PRECISION AI PRO

Saját fejlesztésű piacelemző és jelzésrendszer a Pocket Option piacaihoz (normál devizapiac, OTC, kriptovaluta).
Több technikai indikátort egyetlen súlyozott algoritmusban kombinál, automatikusan figyeli a kiválasztott eszközöket,
és a saját weboldalán jeleníti meg a BUY / SELL jelzéseket.

**Automatikus kereskedés nincs.** A rendszer kizárólag elemez és jelez; megbízást nem ad le, brókerhez nem csatlakozik.

> A jelzések elemzési célúak, nem befektetési tanácsok. A bináris opció magas kockázatú termék. A múltbeli
> (backtest vagy élő) találati arány nem garantálja a jövőbeli eredményt.

---

## Telepítés és indítás (ikonnal)

Követelmény: **Node.js 20 vagy újabb** (ingyenes: https://nodejs.org/hu/download – az LTS verziót válaszd).
Más program vagy npm csomag nem kell.

1. Töltsd le és csomagold ki a `SmartPrecisionAIPro-v1.1.0.zip` fájlt egy tetszőleges mappába
   (vagy: `npm run build` → `dist/` mappa).
2. Indítás dupla kattintással:

| Rendszer | Indító fájl |
|---|---|
| Windows | `Inditas.bat` |
| macOS | `Inditas.command` (első alkalommal: jobb klikk → Megnyitás) |
| Linux | `inditas.sh` |

Az **első indításkor** a program automatikusan:
- létrehozza a `.env` beállítófájlt (ebbe írd az adatforrás kulcsait, lásd lent),
- létrehozza a **„SMART PRECISION AI PRO” indító ikont** a saját ikonjával:
  - Windows: Asztal + Start menü,
  - macOS: `~/Applications/SMART PRECISION AI PRO.app` + Asztal,
  - Linux: alkalmazásmenü + Asztal,
- és megnyitja a felületet **saját alkalmazásablakban** (Edge / Chrome / Brave / Chromium alkalmazás mód;
  ha egyik sincs, az alapértelmezett böngészőben).

Ezután elég az ikonra kattintani. Ha a rendszer már fut, az ikon csak az ablakot nyitja meg újra.
A háttérben egy (Windows-on kis méretre tett) konzolablak fut – ennek bezárása állítja le a figyelést.

Az ikon bármikor újra létrehozható: Windows-on `Ikon-letrehozasa.bat`, máshol `npm run shortcut`.

**Telepítés alkalmazásként a böngészőből (PWA):** a felület jobb felső sarkában megjelenő **⤓ Telepítés** gombbal
(vagy a böngésző címsorának telepítés ikonjával) a program saját ikonnal, külön ablakként is telepíthető –
ugyanígy telefonon is („Hozzáadás a kezdőképernyőhöz”), ha a szerver elérhető onnan (lásd: Biztonság).

Parancssorból:

```bash
npm start            # indító (szerver + ablak + első indításkor ikon)
npm run server       # csak a szerver, ablak nélkül → http://127.0.0.1:8080
npm run shortcut     # indító ikon létrehozása
npm run build        # kiadási ZIP csomag: dist/SmartPrecisionAIPro-v<verzió>.zip
npm test             # automata tesztek
```

Ezután a **Beállítások** fülön válaszd ki a figyelt eszközöket és idősíkokat, majd nyomd meg az
**▶ Elemzés indítása** gombot.

## Adatforrások

A rendszer **nem talál ki árfolyamot**. Ha egy piactípushoz nincs beállított, működő adatforrás, a felület ezt
egyértelműen kiírja („NINCS ADATKAPCSOLAT”), és arra az eszközre nem ad jelzést.

| Piactípus | Adatforrás | Beállítás (`.env`) | Megjegyzés |
|---|---|---|---|
| Normál devizapiac | **OANDA v20** (ajánlott) | `OANDA_TOKEN`, `OANDA_ENV=practice` | Ingyenes demó (practice) fiókkal is működik; S30–H4 idősíkok |
| Normál devizapiac | Twelve Data (alternatíva) | `TWELVEDATA_KEY`, `FOREX_PROVIDER=twelvedata` | S30 nincs; ingyenes csomag: 8 kérés/perc → csak 1–2 eszköz |
| Kriptovaluta | Binance nyilvános piaci adat | `BINANCE_REST` (alapért.: `https://data-api.binance.vision`) | Kulcs nem kell. BTC/USD = Binance BTC/USDT, a Pocket Option jegyzése kicsit eltérhet |
| OTC | **Saját adatbetöltés** (`/api/ingest`) | `INGEST_KEY` | Lásd lent |

### OTC piac

A Pocket Option OTC árfolyamai nem érhetők el nyilvános API-n. Ezért a rendszer az OTC eszközöket **csak** akkor
elemzi, ha a saját adatgyűjtőd valós OTC adatot küld a szervernek. Adat nélkül OTC-re nincs jelzés, és a rendszer
soha nem helyettesíti az OTC árat normál piaci árral (a két adatkör külön tárolódik, külön algoritmusprofillal).

Tick küldése (élő adat):

```bash
curl -X POST http://127.0.0.1:8080/api/ingest \
  -H "Content-Type: application/json" -H "X-Ingest-Key: $INGEST_KEY" \
  -d '{"asset":"EURUSD_OTC","ticks":[{"t":1797800000000,"p":1.08451}]}'
```

Gyertya-előzmény betöltése (a mozgóátlagokhoz legalább ~250 gyertya kell az adott idősíkon):

```bash
curl -X POST http://127.0.0.1:8080/api/ingest -H "Content-Type: application/json" -H "X-Ingest-Key: $INGEST_KEY" \
  -d '{"asset":"EURUSD_OTC","tf":"M1","candles":[{"t":1797800000000,"o":1.0845,"h":1.0849,"l":1.0843,"c":1.0847}]}'
# vagy CSV-ből:
INGEST_KEY=... node tools/import-otc-csv.js --asset EURUSD_OTC --tf M1 --file otc.csv
```

`t` = gyertya nyitási ideje / tick ideje, Unix ezredmásodperc, UTC. A gyertyákból a szerver automatikusan
felépíti a magasabb idősíkokat (csak teljes gyertyákból). Jövőbeli időbélyeget és már lezárt gyertyába érkező
késői ticket a szerver elutasít.

## Fájlszerkezet

```
po-forex-bot/
├── Inditas.bat                  Windows indító (dupla kattintás)
├── Ikon-letrehozasa.bat         Windows: indító ikon újra-létrehozása
├── Inditas.command              macOS indító
├── inditas.sh                   Linux indító
├── launcher.js                  közös indító: szerver + alkalmazásablak + első indításkor ikon
├── package.json                 npm start / server / shortcut / build / test
├── .env.example                 beállítási minta (első indításkor automatikusan .env lesz belőle)
├── server/
│   ├── index.js                 HTTP szerver, REST API, SSE eseményfolyam, biztonsági fejlécek
│   ├── config.js                .env betöltés, alapbeállítások
│   ├── timeframes.js            idősíkok (S30, M1, M5, M15 + H1, H4 megerősítéshez)
│   ├── assets.js                eszközlista (forex, OTC, kripto)
│   ├── monitor.js               automatikus piacfigyelő, jelzésképzés, kiértékelés, grafikon-adat, backtest-futtatás
│   ├── signals.js               jelzéskönyv (rögzítés, egyszeri lezárás), gyakoriság-szabályozó
│   ├── stats.js                 statisztika (csak ellenőrzött eredményekből)
│   ├── backtest.js              walk-forward visszatesztelés
│   ├── storage.js               atomikus JSON tárolás
│   ├── data/candleStore.js      gyertyatár + adatminőség-ellenőrzés
│   ├── providers/               adatforrások: binance.js, oanda.js, twelvedata.js, custom.js (OTC), http.js, index.js
│   └── engine/                  SMART PRECISION elemzőmotor
│       ├── indicators.js        RSI, MACD, EMA, SMA, Bollinger, ATR, ADX/DMI, Stochastic, ROC, Fractal, ZigZag
│       ├── patterns.js          gyertyaalakzatok + Price Action
│       ├── structure.js         támasz/ellenállás, swing-szerkezet, hamis kitörés, kitörés, divergencia, CHoCH
│       ├── features.js          jellemzők kinyerése egy lezárt gyertyánál; magasabb idősík trendje
│       ├── regime.js            piaci helyzet felismerése
│       ├── scoring.js           súlyozott pontozás + indikátor-egyetértés
│       ├── profiles.js          külön beállítás: normál forex / OTC / kripto
│       └── analyzer.js          döntés: BUY / SELL / nincs jelzés
├── public/                      webes felület (index.html, css/app.css, js/app.js, chart.js, api.js, notify.js)
│   ├── manifest.webmanifest     telepíthető alkalmazás (PWA) leírója
│   ├── sw.js                    service worker (csak a felület fájljai; árfolyam sosem jön gyorsítótárból)
│   └── icons/                   alkalmazásikon: icon.svg (forrás), PNG 16–512, maskable, apple-touch, icon.ico
├── tools/
│   ├── install-shortcut.js      indító ikon létrehozása (Windows .lnk, macOS .app + .icns, Linux .desktop)
│   ├── build.js                 kiadási ZIP csomag készítése
│   └── import-otc-csv.js        OTC előzmény betöltése CSV-ből
├── test/                        automata tesztek (node --test)
└── data/                        futásidejű adatok (jelzések, beállítások, backtestek, OTC gyertyák) – nincs a git-ben
```

## Az algoritmus

### 1. Jellemzők (minden lezárt gyertyánál)
EMA 9/21/50/200, RSI(14), MACD(12,26,9), Bollinger(20,2), ATR(14) és annak százalékrangja, ADX/+DI/−DI(14),
Stochastic(14,3,3), ROC(10), Bill Williams fraktálok, ATR-alapú ZigZag, gyertyaalakzatok (engulfing, pin bar,
doji, hajnal-/esticsillag, három katona/varjú, csipesz, marubozu, belső gyertya), záróár-pozíció, támasz/ellenállás
szintek (megerősített fraktál- és ZigZag-pontok klaszterezése), swing-szerkezet (HH/HL, LH/LL), hamis kitörés,
RSI-divergencia, szerkezettörés.

### 2. Piaci helyzet
`Erős emelkedő / csökkenő trend`, `Emelkedő / csökkenő trend`, `Oldalazó piac`, `Hirtelen árfolyammozgás`,
`Alacsony volatilitás`, `Szélsőséges volatilitás`, `Gyenge / kiszámíthatatlan piac`, plusz jelzők: túlvett,
túladott, hamis kitörés, trendforduló.
**Kiszámíthatatlan helyzetben (hirtelen mozgás, alacsony / szélsőséges volatilitás, gyenge piac) nincs jelzés.**

### 3. Mód és pontozás
A piaci helyzet dönti el, milyen belépést keres a motor:
- **trend** → csak trendirányú belépés visszahúzódás után (EMA 21/50 érintése, majd visszazárás);
- **oldalazás** → visszafordulás a támasz/ellenállás szintről, túlnyúlt oszcillátorokkal;
- **forduló** → trend elleni belépés csak megerősített szerkezettörés vagy divergencia esetén, nem erős trendben,
  és magasabb pontszámmal.

Hat csoport kap 0–1 közötti értéket, súlyozva (trend módban):
trend 22% · lendület 18% · szerkezet 20% · Price Action 15% · volatilitás 10% · több idősík 15%.

Minden indikátor „szavaz” (mellette / ellene / semleges). **Egyetértés** = mellette / (mellette + ellene).
Ha ez a profil küszöbe alatt van (forex/kripto 70%, OTC 75%), nincs jelzés („ellentmondó indikátorok”).
A pontszám: `100 × súlyozott összeg − (1 − egyetértés) × 30 − levonások`. Levonás jár pl. ellentétes
gyertyaalakzatért, dojiért, közeli ellentétes szintért, túlnyúlt árért, friss kiugró gyertyáért, magas volatilitásért.

| Pontszám | Minősítés |
|---|---|
| 90–100 | Nagyon erős megerősítés |
| 80–89 | Erős megerősítés |
| 70–79 | Gyenge lehetőség |
| < 70 | Nincs jelzés |

A minimális jelzési pontszám állítható (70–100, alapértelmezés 80).

### 4. Több idősík
| Belépés | Megerősítés |
|---|---|
| S30 | M1 + M5 |
| M1 | M5 + M15 |
| M5 | M15 + H1 |
| M15 | H1 + H4 |

Trend módban ellentétes magasabb idősíkú trend = vétó. Csak a jelzés pillanatáig **lezárt** magasabb idősíkú
gyertyák számítanak.

### 5. Jelzés, lejárat, kiértékelés
- A jelzés csak **lezárt gyertya** után jöhet létre (gyertyazárás + ~2,5 mp a szolgáltató véglegesítésére).
- **Belépési ár** = a jelzőgyertya záróára. **Ajánlott lejárat**: trend módban 3, egyébként 2 gyertya (S30-on 2 = 1 perc).
- Lejáratkor a rendszer automatikusan lekéri a lejárati gyertyát, és a **záróára** alapján rögzíti: Sikeres /
  Sikertelen / Döntetlen. Ha 15 percen belül sem érhető el, „Nem értékelhető” lesz, és nem számít a statisztikába.
- A létrehozott jelzés elemzési adatai (pontszám, indoklás, indikátorok) **sosem módosulnak utólag**, a később
  átrajzolódó ZigZag/Fractal pontok sem írják felül; lezáráskor csak az eredménymezők töltődnek ki, egyszer.
- Túl sok jelzés ellen: eszköz+idősíkonként új jelzés csak az előző lejárta + beállítható szünet után,
  nyitott jelzés mellett nincs újabb, és óránkénti összkorlát is van.
- Forex napi rollover (UTC 20:55–22:10), elavult adat (piac zárva) és hiányos adatsor esetén nincs jelzés.

### 6. Backtest
Walk-forward: ugyanaz a motor fut gyertyáról gyertyára, mint élőben. Az indikátorok okozatiak, a ZigZag és Fractal
pontok csak megerősítésük után számítanak, a magasabb idősíkból csak a lezárt gyertyák látszanak. Ezt egy teszt
ellenőrzi is: a teljes sorozaton és a jelzés pillanatáig levágott sorozaton futtatott elemzésnek azonosnak kell lennie.
Az eredmény: összes / sikeres / sikertelen / döntetlen, találati arány, eszközönként, idősíkonként, BUY és SELL
külön, pontszám-sávonként, napi / heti / havi bontásban, valamint a leggyakoribb „miért nem volt jelzés” okok.

**Találati arány = sikeres / (sikeres + sikertelen)** – csak ténylegesen ellenőrzött eredményekből.

## Értesítések
- weboldalon megjelenő értesítés (az erős jelzések kiemelve, a 90+ jelzések animált kerettel),
- hangjelzés (BUY emelkedő, SELL ereszkedő hangsor; erős jelzésnél hosszabb),
- böngésző push értesítés (Notification API; `localhost` vagy HTTPS kell),
- opcionálisan csak erős (80+) jelzéseknél,
- az **Előzmények** fülön minden korábbi jelzés visszanézhető, részletekkel.

## Biztonság
- A szerver alapból csak a helyi gépen érhető el (`HOST=127.0.0.1`). Hálózati eléréshez állíts be `ACCESS_TOKEN`-t.
- Az API kulcsok csak a szerver `.env` fájljában vannak, a böngészőbe sosem kerülnek ki.
- Az OTC betöltés külön kulccsal védett, időzítés-biztos összehasonlítással.
- Szigorú Content-Security-Policy, `nosniff`, `X-Frame-Options: DENY`, útvonal-bejárás elleni védelem, 2 MB kérésméret-korlát.

## REST API (röviden)
| Metódus | Útvonal | Leírás |
|---|---|---|
| GET | `/api/status` | rendszer- és adatkapcsolat-állapot |
| GET/PUT | `/api/settings` | beállítások |
| POST | `/api/monitor/start`, `/api/monitor/stop` | figyelés indítása / leállítása |
| GET | `/api/analyses` | figyelt párok utolsó elemzése |
| GET | `/api/chart?asset=EURUSD&tf=M1` | gyertyák, rétegek, élő elemzés, jelzések |
| GET | `/api/signals?asset=&tf=&direction=&result=` | jelzési előzmények |
| GET | `/api/stats` | élő statisztika |
| POST | `/api/backtest` | `{asset, tf, bars, minScore, cooldownCandles}` |
| GET | `/api/backtests`, `/api/backtests/:id` | korábbi backtestek |
| POST | `/api/ingest` | OTC adatbetöltés (`X-Ingest-Key` fejléc) |
| GET | `/api/events` | valós idejű eseményfolyam (SSE) |

## Tesztek
`npm test` – indikátorok helyessége, jövőbeli adat kizárása, ZigZag stabilitás, adatminőség, OTC betöltés,
szolgáltatói válaszok feldolgozása, jelzés-életciklus (gyertyazárás → jelzés → lejárat → kiértékelés), backtest
helyessége, statisztika, beállítás-validálás, HTTP-biztonság.
A tesztek mesterséges, determinisztikus gyertyasorokat használnak (`test/fixtures.js`); ezeket az alkalmazás soha
nem használja élő adatként.
