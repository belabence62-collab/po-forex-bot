# Falat

Mobilalkalmazás (iPhone, Android), amely abból ad receptet, ami otthon van. Expo / React Native, a recepteket a Claude AI írja.

- **Kamra:** alapanyagok a polcon, szakácsstílus, idő, adagok, étrend és allergia, majd három recept egy gombnyomásra
- **Receptek:** mentett receptek, internet nélkül is elérhetők
- **Napló:** napi kalória és tápanyagok, állítható cél
- **Lista:** a hiányzó hozzávalók bevásárlólistája; a megvett tételek egy koppintással a kamrába kerülnek

Minden adat a telefonon marad. Receptkéréskor az alapanyagok, az étrend, az allergiamező és a beállítások mennek el az AI-nak.

## Indítás

Node.js 22 kell hozzá, a telefonra pedig az Expo Go alkalmazás.

```bash
cd falat
npm install
cp .env.example .env    # Windowson: copy .env.example .env
npm start
```

Olvasd be a megjelenő QR-kódot a telefonoddal (legyen ugyanazon a wifin, mint a géped), vagy nyomd meg a `w` gombot a böngészős nézethez.

A `.env` fájlban:

- `ANTHROPIC_API_KEY`: a saját kulcsod a https://platform.claude.com oldalról. A használat fizetős.
- `FALAT_DEMO=1`: kipróbálás kulcs nélkül, három előre megírt mintarecepttel.

Módosítás után indítsd újra a programot.

## Hogyan működik

A telefon a `src/app/api/receptek+api.ts` szerveroldali végpontot hívja, az hívja a Claude-ot (`claude-opus-5-6`). Így a kulcs nem kerül bele az alkalmazásba. Ennél a modellnél az Anthropic 30 napig megőrzi a kéréseket. Ha a modell elutasít egy kérést, az API automatikusan egy másik Claude-modellel próbálja újra (`fallbacks`).

## Éles szerver (Railway)

1. A Railway-en hozz létre egy szolgáltatást ebből a repóból, **Root Directory**: `/falat`. A többit a `railway.json` beállítja.
2. Add meg a változókat (Variables):

| Változó | Mire való |
|---|---|
| `ANTHROPIC_API_KEY` | a Claude API-kulcs |
| `FALAT_ACCESS_CODE` | belépőkód; aki nem tudja, nem kérhet receptet. Az app az első kérésnél kéri be. |
| `FALAT_DAILY_PER_USER` | napi kérések egy internetcímről (alap: 10) |
| `FALAT_DAILY_TOTAL` | napi kérések összesen (alap: 50) |

3. Settings, Networking, **Generate Domain**: ez lesz az app címe. Böngészőből máris használható.
4. A Claude Console-ban állíts be havi költési korlátot is. Ez a végső fék, mert a napi számlálók újraindításkor nullázódnak.

Helyben ugyanez: `npm run build`, majd `npm run serve`.

## Telepíthető app

1. Írd be a szerver címét az `eas.json` fájlba: `"FALAT_ORIGIN": "https://..."`.
2. `npx eas-cli@latest login`, majd `npx eas-cli@latest init` (ingyenes Expo-fiók kell).
3. Androidos APK kipróbáláshoz: `npx eas-cli@latest build --profile preview --platform android`
4. Áruházba: `npx eas-cli@latest build --profile production`, majd `npx eas-cli@latest submit`. Ehhez fizetős Apple-, illetve Google-fejlesztői fiók és adatvédelmi tájékoztató kell.

Az app azonosítója `hu.falat.app`. Ha mást szeretnél, az első feltöltés előtt írd át az `app.json` fájlban, később már nem lehet.

Ha teljesen nyilvános alkalmazást szeretnél belépőkód nélkül, előbb felhasználói fiókok kellenek.

Ellenőrzés: `npm run typecheck`
