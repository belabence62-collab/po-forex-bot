# FiveM ruhatervező

Böngészős szerkesztő GTA V / FiveM ruhatextúrákhoz. Nyisd meg a `ruhatervezo.html` fájlt Chrome-ban vagy Edge-ben, telepíteni nem kell.

- Megnyitja az eredeti `.ytd` fájlt (DXT1, DXT3, DXT5, BC7, tömörítetlen), vagy bármilyen képet.
- Rétegek: kép, felirat, forma, minta, ecset. Visszavonás, színváltozatok, projektmentés.
- Kész FiveM resource-t ad ZIP-ben: `fxmanifest.lua`, `client.lua`, `ruhak.lua`, `stream/*.ytd`.
- Játékbeli parancsok: `/ruhak`, `/ruha 1`, `/ruhainfo`.

A ruha textúráját cseréli, a 3D modelljét nem. Több textúrát tartalmazó YTD-ből csak a ruha fő textúráját exportálja.

Fejlesztés: a forrás a `src` mappában van, a `node build.js` rakja össze az egyfájlos programot.
