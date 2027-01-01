# Falat

Mobilalkalmazás (iPhone, Android, böngésző), amely a kiválasztott boltjaid akcióiból összeállítja a heti menüdet és a bevásárlólistádat. Expo / React Native, a menüt és a recepteket a Claude AI írja.

- **Hét:** boltok, étkezések, létszám, étrend; ebből hétnapos menü, boltonkénti bevásárlólista, várható költség és megtakarítás
- **Akciók:** a boltjaid mai akciói, kereséssel; amit megjelölsz, az biztosan bekerül a hétbe
- **Kamra:** recept abból, ami otthon van
- **Lista:** bevásárlólista; a megvett tételek egy koppintással a kamrába kerülnek
- **Én:** mentett receptek, kalórianapló, boltok, fiók és fiók törlése

## Honnan vannak az árak

| Bolt | Forrás |
|---|---|
| Tesco, ALDI, Auchan, Lidl, SPAR | a GVH Árfigyelő nyilvános felülete, naponta |
| Lidl | emellett a lidl.hu akciós oldalai, érvényességi idővel |
| Coop, kisbolt | nincs géppel olvasható ár: a felhasználó lefotózza az újságot, az AI leolvassa |

Az Árfigyelő alapvető élelmiszereket tartalmaz, nem a teljes újságot. A SPAR nem jelöli benne az akciót, ezért ott (és minden láncnál) a szerver saját árnaplója mutatja, mi lett legalább 5%-kal olcsóbb az utóbbi 30 napban; ehhez pár nap működés kell.

Az Árfigyelőnek nincs dokumentált API-ja, ezért a felület változása elronthatja a gyűjtést (`src/server/offers.ts`). Ilyenkor a legutóbbi adatok maradnak. Saját használaton túl, nyilvános kiadás előtt kérj hozzájárulást a GVH-tól (arfigyelo@gvh.hu) és a Lidltől.

## Indítás

Node.js 22.13 vagy újabb kell hozzá, a telefonra pedig az Expo Go alkalmazás.

```bash
cd falat
npm install
cp .env.example .env    # Windowson: copy .env.example .env
npm start
```

Olvasd be a megjelenő QR-kódot a telefonoddal (legyen ugyanazon a wifin, mint a géped), vagy nyomd meg a `w` gombot a böngészős nézethez.

A `.env` fájlban:

- `ANTHROPIC_API_KEY`: a saját kulcsod a https://platform.claude.com oldalról. A használat fizetős.
- `FALAT_DEMO=1`: kipróbálás kulcs nélkül, három előre megírt mintarecepttel (az akciók ilyenkor is valódiak).

Módosítás után indítsd újra a programot.

## Hogyan működik

A szerveroldal a `src/app/api` és a `src/server` mappában van, a telefonos csomagba nem kerül bele, így az API-kulcs sem. A modell `claude-opus-5-6`; az Anthropic a kéréseket 30 napig megőrzi. Ha a modell elutasít egy kérést, az API automatikusan egy másik Claude-modellel próbálja újra (`fallbacks`).

Az adatok egy SQLite-fájlban vannak (`data/falat.db`): a fiók e-mail-címe, a jelszó scrypt-lenyomata, a beállítások, a receptek és a napló. Az AI az alapanyagokat, az étrendet, az allergiamezőt, a beállításokat és a feltöltött fotót kapja meg, az e-mail-címet nem.

Elfelejtett jelszóhoz még nincs visszaállítás, mert ahhoz levélküldő szolgáltatás kell.

## Csak saját használatra

Nem kell áruház, Expo- vagy fejlesztői fiók. Tedd ki a szervert a lenti módon, állíts be `FALAT_ACCESS_CODE` meghívókódot, hogy más ne regisztrálhasson, majd a telefon böngészőjében nyisd meg a címet, és válaszd a „Főképernyőhöz adás” lehetőséget.

## Éles szerver (Railway)

1. A Railway-en hozz létre egy szolgáltatást ebből a repóból, **Root Directory**: `/falat`. A többit a `railway.json` beállítja.
2. Add meg a változókat (Variables):

| Változó | Mire való |
|---|---|
| `ANTHROPIC_API_KEY` | a Claude API-kulcs |
| `FALAT_ACCESS_CODE` | meghívókód; aki nem tudja, nem regisztrálhat |
| `FALAT_DATA_DIR` | `/data` (az adatbázis helye, lásd a 3. lépést) |
| `FALAT_DAILY_PLANS` | napi heti menük felhasználónként (alap: 3) |
| `FALAT_DAILY_PER_USER` | napi receptkérések felhasználónként (alap: 10) |
| `FALAT_DAILY_TOTAL` | napi AI-kérések összesen (alap: 50) |

3. Adj hozzá egy **Volume**-ot `/data` útvonallal. Enélkül minden frissítéskor elvesznek a fiókok.
4. Settings, Networking, **Generate Domain**: ez lesz az app címe. Böngészőből máris használható.
5. A Claude Console-ban állíts be havi költési korlátot is.

Helyben ugyanez: `npm run build`, majd `npm run serve`.

## Telepíthető app

1. Írd be a szerver címét az `eas.json` fájlba: `"FALAT_ORIGIN": "https://..."`.
2. `npx eas-cli@latest login`, majd `npx eas-cli@latest init` (ingyenes Expo-fiók kell).
3. Androidos APK kipróbáláshoz: `npx eas-cli@latest build --profile preview --platform android`
4. Áruházba: `npx eas-cli@latest build --profile production`, majd `npx eas-cli@latest submit`. Ehhez fizetős Apple-, illetve Google-fejlesztői fiók és adatvédelmi tájékoztató kell.

Az app azonosítója `hu.falat.app`. Ha mást szeretnél, az első feltöltés előtt írd át az `app.json` fájlban, később már nem lehet.

Ellenőrzés: `npm run typecheck`
