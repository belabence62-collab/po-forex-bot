# Falat, ingyenes változat

Egyszemélyes, privát oldal a claude.ai-on: heti menü a választott boltok akcióiból. Nem kell hozzá szerver, API-kulcs vagy külön regisztráció. A menüt Claude írja, a megnyitó Claude-előfizetésének keretéből.

- `index.html`: a teljes oldal. Az adatok az oldal saját adatbázisában vannak (`data/users/<id>/allapot` és `terv`).
- `frissit.mjs`: letölti az árakat (GVH Árfigyelő, lidl.hu). Egy ütemezett feladat futtatja, és az eredményt az `akciok` és `arnaplo` gyűjteménybe tölti.

Az önálló, szervert és API-kulcsot igénylő mobilalkalmazás a `../falat` mappában van.
