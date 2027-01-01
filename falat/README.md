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

## Áruházi kiadás előtt

1. A szerveroldali részt ki kell tenni egy szerverre (`npx expo export --platform web`, majd például `npx eas-cli@latest deploy`), az API-kulccsal együtt.
2. A címét add meg az `app.json` fájlban: `"plugins": [["expo-router", { "origin": "https://..." }], "expo-font"]`.
3. A végpontnak most nincs bejelentkezése vagy használati korlátja. Nyilvános kiadás előtt ez szükséges, különben bárki a te kulcsod terhére kérhet receptet.
4. Apple- és Google-fejlesztői fiók kell hozzá, a build: `npx eas-cli@latest build`.

Ellenőrzés: `npm run typecheck`
