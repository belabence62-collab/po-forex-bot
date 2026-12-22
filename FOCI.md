# ⚽ Foci meccselemző

Megbecsüli egy meccs kimenetelét (hazai / döntetlen / vendég), a gólszámot és a pontos
eredményt, és összeveti a fogadóirodák oddsaival. Csak Python 3 kell hozzá.

## Telepítés Windowsra

Indítsd el a `FociElemzo-telepito.exe` fájlt (64 bites Windows 10 vagy 11, rendszergazdai jog
nem kell). Mindent tartalmaz, az asztalra tett ikonnal a böngészőben nyílik meg.
Leállítás: a weboldal Kilépés gombja. Eltávolítás: Gépház > Alkalmazások.

Ha a Windows alkalmazásvezérlése letiltja a telepítőt: a `letoltes/FociElemzo.zip` csomag
csak aláírt programfájlokat tartalmaz. Csomagold ki, és indítsd a `python\pythonw.exe`
programot az `app\foci_web.py` fájllal.

A telepítő építése Linuxon: `telepito/epites.sh`, az eredmény a `dist` mappába kerül.

## Weboldal telepítő nélkül

```
python3 foci_web.py
```

## Parancssor

```
python3 foci.py meccsek PL --napok 7
python3 foci.py elemzes "Arsenal" "Chelsea"
python3 foci.py elemzes "Arsenal" "Chelsea" --odds 1.95 3.60 4.00
python3 foci.py teszt PL
python3 foci.py ligak
```

Ligák: PL, CH (angol 1-2.), BL (német), LL (spanyol), SA (olasz), L1 (francia),
ERE (holland), POR (portugál). Csak azonos ligában játszó csapatok hasonlíthatók össze.

## Virtuális foci

`python3 foci.py virtualis 1.95 3.60 4.00` az oddsból
kiszámolja a becsült valódi esélyeket és az iroda árrését. A virtuális meccseket
véletlenszám-generátor sorsolja, ezért a korábbi eredményekből nem jósolhatók meg.

### Virtuális figyelő

A weboldal Virtuális foci fülén bemásolhatók az eredmények (`Csapat A - Csapat B 2:1`, a
végén akár odds is). A program elmenti őket, és kiszámolja a csapatok, az egymás elleni
meccsek és a sorozatok statisztikáját. A fogadóoldalakat nem olvassa automatikusan, és
nem ad tippet. A mentés helye: `%LOCALAPPDATA%\FociElemzoAdatok`, ezt az eltávolító nem törli.

## Hogyan számol

Dixon-Coles gólmodell: minden csapatnak támadó- és védőereje van az idei és az előző
3 szezon eredményeiből, a friss meccsek többet érnek. Sérülésekről, eltiltásokról,
felállásról nem tud. Ha van odds, a végső becslés abból készül, mert az pontosabb.

## Mennyire pontos

2025-26-os szezon, 8 liga, 2916 meccs. Minden meccset csak a korábbi eredményekből
jósolt meg, és a beállítások egy másik szezonon (2024-25) készültek.

| | Eltalált kimenetel | Log-loss (kisebb a jobb) |
|---|---|---|
| Mindig a hazai | 43,3% | 1,076 |
| Ez a modell | 50,6% | 1,001 |
| Fogadóirodák oddsai | 52,5% | 0,983 |

**A modell nem veri meg a fogadóirodákat.** Aki minden, a modell szerint legalább 5%
előnyű fogadást megtett volna átlagos oddson, a tétjei kb. 20%-át elveszti (1953 fogadás).
Meccsek megértésére jó, pénzkeresetre nem.

## Adatok

Eredmények és oddsok: football-data.co.uk. Távolabbi menetrend: openfootball/football.json.
A letöltött adat 3 óráig a `.foci_cache` mappában marad.

Tesztek: `python3 -m pytest`
