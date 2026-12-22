#!/usr/bin/env python3
"""Foci meccselemző: Dixon-Coles gólmodell valós eredményekből.

    python3 foci.py ligak
    python3 foci.py meccsek PL --napok 7
    python3 foci.py elemzes "Arsenal" "Chelsea" --odds 1.95 3.60 4.00
    python3 foci.py teszt PL

Csak a Python alapkönyvtárát használja. Adatforrás: football-data.co.uk
(eredmények, közelgő meccsek és fogadóirodai átlagoddsok), a távolabbi menetrend: openfootball.
"""
import argparse
import csv
import datetime as dt
import io
import json
import math
import os
import re
import ssl
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from collections import namedtuple

LEAGUES = {
    "PL": ("E0", "en.1", "Premier League (angol 1.)"),
    "CH": ("E1", "en.2", "Championship (angol 2.)"),
    "BL": ("D1", "de.1", "Bundesliga (német)"),
    "LL": ("SP1", "es.1", "La Liga (spanyol)"),
    "SA": ("I1", "it.1", "Serie A (olasz)"),
    "L1": ("F1", "fr.1", "Ligue 1 (francia)"),
    "ERE": ("N1", "nl.1", "Eredivisie (holland)"),
    "POR": ("P1", "pt.1", "Primeira Liga (portugál)"),
}
BASE_URL = "https://football-data.co.uk"
SCHEDULE_URL = "https://raw.githubusercontent.com/openfootball/football.json/master"
CACHE_DIR = os.getenv("FOCI_CACHE") or os.path.join(
    os.path.dirname(os.path.abspath(__file__)), ".foci_cache")
CACHE_HOURS = 3
SEASONS_BACK = 3        # az aktuális szezon előtt ennyit töltünk be
STALE_DAYS = 14         # ennél régebbi utolsó eredménynél figyelmeztetünk

# A modell beállításai (a 2024-25-ös szezonon hangolva, a 2025-26-oson ellenőrizve)
HALF_LIFE = 365         # nap; ennyi idő alatt feleződik egy meccs súlya
SHRINK = 6.0            # ennyi "várható gólnyi" húzás az átlag felé
NEW_ATT, NEW_DEF = 0.85, 1.15   # feljutó / adat nélküli csapat kiinduló értéke
MAX_GOALS = 10

# hg/ag None = még nincs eredmény; odds: (hazai, döntetlen, vendég) piaci átlag vagy None
Match = namedtuple("Match", "date home away hg ag odds time", defaults=(None, ""))


class FociError(Exception):
    """A felhasználónak megmutatható hiba."""


# ---------------------------------------------------------------- adatok

def season_name(year):
    return f"{year}-{(year + 1) % 100:02d}"


def season_start(day):
    return day.year if day.month >= 7 else day.year - 1


def parse_odds(row):
    try:
        odds = tuple(float(row[k]) for k in ("AvgH", "AvgD", "AvgA"))
    except (KeyError, TypeError, ValueError):
        return None
    return odds if all(math.isfinite(o) and o > 1 for o in odds) else None


def parse_matches(text, division):
    out = []
    for row in csv.DictReader(io.StringIO(text)):
        if row.get("Div") != division or not row.get("HomeTeam") or not row.get("Date"):
            continue
        day, month, year = map(int, row["Date"].split("/"))
        date = dt.date(year + 2000 if year < 100 else year, month, day)
        clock = row.get("Time") or ""
        if clock:       # a forrás brit időt ad, a magyar ehhez képest mindig +1 óra
            local = (dt.datetime.combine(date, dt.time(*map(int, clock.split(":"))))
                     + dt.timedelta(hours=1))
            date, clock = local.date(), local.strftime("%H:%M")
        hg, ag = row.get("FTHG"), row.get("FTAG")
        hg, ag = (int(hg), int(ag)) if hg and ag else (None, None)
        home, away = (FULL_NAMES.get(row[k].strip(), row[k].strip())
                      for k in ("HomeTeam", "AwayTeam"))
        out.append(Match(date, home, away, hg, ag, parse_odds(row), clock))
    return out


def ssl_context():
    """A rendszer tanúsítványai, plusz a telepítővel érkező certifi csomag, ha van.

    Friss Windowson a gyökértanúsítványok egy része még hiányozhat."""
    context = ssl.create_default_context()
    try:
        import certifi
        context.load_verify_locations(certifi.where())
    except ImportError:
        pass
    return context


def decode(raw):
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("latin-1")


def fetch(path, base=BASE_URL, marker=b"HomeTeam"):
    """Egy adatfájl szövege gyorsítótárból vagy hálózatról; None, ha nincs ilyen fájl."""
    cached = os.path.join(CACHE_DIR, path.replace("/", "_"))
    if os.path.exists(cached) and time.time() - os.path.getmtime(cached) < CACHE_HOURS * 3600:
        with open(cached, "rb") as f:
            return decode(f.read())
    try:
        with urllib.request.urlopen(f"{base}/{path}", timeout=20,
                                    context=ssl_context()) as r:
            raw = r.read()
        if marker not in raw[:500]:
            raise ValueError("váratlan válasz a szervertől")
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        error = e
    except (OSError, ValueError) as e:
        error = e
    else:
        os.makedirs(CACHE_DIR, exist_ok=True)
        tmp = f"{cached}.{os.getpid()}.tmp"
        with open(tmp, "wb") as f:
            f.write(raw)
        os.replace(tmp, cached)
        return decode(raw)
    if os.path.exists(cached):
        print(f"Figyelem: nem sikerült frissíteni ({error}), mentett adattal dolgozom.",
              file=sys.stderr)
        with open(cached, "rb") as f:
            return decode(f.read())
    raise FociError(f"Nem sikerült letölteni az adatokat: {error}")


def schedule_name(name, teams):
    """Az openfootball csapatnevének megfelelője a teams közül, vagy None."""
    if SCHEDULE_NAMES.get(name) in teams:
        return SCHEDULE_NAMES[name]
    words = norm(name).split()

    def fits(candidate):
        return all(any(w.startswith(c) for w in words) for c in norm(candidate).split())
    hits = [t for t in teams if fits(t) or fits(SHORT_NAMES.get(t, t))]
    return max(hits, key=len, default=None)


def load_schedule(code, year, today, teams):
    """A még hátralévő meccsek az openfootball menetrendjéből (odds nélkül)."""
    try:
        text = fetch(f"{year}-{(year + 1) % 100:02d}/{code}.json", SCHEDULE_URL, b"matches")
        rows = json.loads(text)["matches"] if text else []
    except (FociError, ValueError, KeyError) as e:
        print(f"Figyelem: a menetrend nem elérhető ({e}).", file=sys.stderr)
        return []
    out = []
    for m in rows:
        date = dt.date.fromisoformat(m["date"])
        home, away = (schedule_name(m[k], teams) for k in ("team1", "team2"))
        if date >= today and home and away and home != away:
            out.append(Match(date, home, away, None, None))
    return out


def load_league(league, today=None):
    """{szezon kezdőéve: [Match, ...]}; a legutolsó szezonban a közelgő meccsek is."""
    key = league.upper()
    if key not in LEAGUES:
        raise FociError(f"Ismeretlen liga: {league}. Választható: {', '.join(LEAGUES)}")
    today = today or dt.date.today()
    code, schedule_code, _ = LEAGUES[key]
    start = season_start(today)
    seasons = {}
    for year in range(start - SEASONS_BACK, start + 1):
        text = fetch(f"mmz4281/{year % 100:02d}{(year + 1) % 100:02d}/{code}.csv")
        matches = parse_matches(text, code) if text else []
        if matches:
            seasons[year] = matches
    if not seasons:
        raise FociError("Ehhez a ligához most nincs elérhető adat.")
    played = {(m.home, m.away) for m in seasons.get(start, [])}
    upcoming = [m for m in parse_matches(fetch("fixtures.csv") or "", code)
                if m.date >= today and (m.home, m.away) not in played]
    listed = played | {(m.home, m.away) for m in upcoming}
    teams = {t for m in seasons.get(start, []) for t in (m.home, m.away)}
    upcoming += [m for m in load_schedule(schedule_code, start, today, teams)
                 if (m.home, m.away) not in listed]
    if upcoming:
        seasons.setdefault(start, []).extend(upcoming)
    return seasons


def flatten(seasons):
    return [m for year in sorted(seasons) for m in seasons[year]]


# ---------------------------------------------------------------- modell

def poisson(lam):
    p = [math.exp(-lam)]
    for k in range(1, MAX_GOALS + 1):
        p.append(p[-1] * lam / k)
    return p


def tau(x, y, lam, mu, rho):
    """Dixon-Coles korrekció a 0-0, 1-0, 0-1, 1-1 eredményekre."""
    if x == 0 and y == 0:
        return 1 - lam * mu * rho
    if x == 0 and y == 1:
        return 1 + lam * rho
    if x == 1 and y == 0:
        return 1 + mu * rho
    if x == 1 and y == 1:
        return 1 - rho
    return 1.0


class Model:
    """Csapatonként támadó- és védőerő (1.0 = ligaátlag; a védőnél a kisebb a jobb)."""

    def __init__(self, matches, asof, half_life=HALF_LIFE, shrink=SHRINK):
        # Kizárólag az asof ELŐTTI eredményekből tanul.
        used = [m for m in matches if m.hg is not None and m.date < asof]
        if len(used) < 50:
            raise FociError("Túl kevés lejátszott meccs van az elemzéshez.")
        self.last_date = max(m.date for m in used)
        rows = [(m.home, m.away, m.hg, m.ag, 0.5 ** ((asof - m.date).days / half_life))
                for m in used]
        self.games = {}
        first_seen = {}
        for m in used:
            for t in (m.home, m.away):
                self.games[t] = self.games.get(t, 0) + 1
                first_seen[t] = min(first_seen.get(t, m.date), m.date)
        opening = min(m.date for m in used)
        # Aki nem a legelső betöltött szezonban tűnt fel, az később jutott fel.
        prior = {t: (NEW_ATT, NEW_DEF) if (d - opening).days > 60 else (1.0, 1.0)
                 for t, d in first_seen.items()}
        self.att = {t: p[0] for t, p in prior.items()}
        self.dfn = {t: p[1] for t, p in prior.items()}
        weight = sum(r[4] for r in rows)
        self.home = sum(r[2] * r[4] for r in rows) / weight
        self.away = sum(r[3] * r[4] for r in rows) / weight

        gf = dict.fromkeys(self.att, 0.0)
        ga = dict.fromkeys(self.att, 0.0)
        for h, a, x, y, w in rows:
            gf[h] += w * x
            ga[a] += w * x
            gf[a] += w * y
            ga[h] += w * y
        for _ in range(60):
            exp = dict.fromkeys(self.att, 0.0)
            for h, a, _x, _y, w in rows:
                exp[h] += w * self.home * self.dfn[a]
                exp[a] += w * self.away * self.dfn[h]
            new_att = {t: (gf[t] + shrink * prior[t][0]) / (exp[t] + shrink) for t in exp}
            delta = max(abs(new_att[t] - self.att[t]) for t in exp)
            self.att = new_att
            exp = dict.fromkeys(self.att, 0.0)
            for h, a, _x, _y, w in rows:
                exp[a] += w * self.home * self.att[h]
                exp[h] += w * self.away * self.att[a]
            self.dfn = {t: (ga[t] + shrink * prior[t][1]) / (exp[t] + shrink) for t in exp}
            eh = sum(w * self.att[h] * self.dfn[a] for h, a, _x, _y, w in rows)
            ea = sum(w * self.att[a] * self.dfn[h] for h, a, _x, _y, w in rows)
            self.home = sum(r[2] * r[4] for r in rows) / eh
            self.away = sum(r[3] * r[4] for r in rows) / ea
            if delta < 1e-5:
                break
        self.rho = self._fit_rho(rows)

    def _fit_rho(self, rows):
        low = [(x, y, *self.expected(h, a), w) for h, a, x, y, w in rows if x < 2 and y < 2]

        def loglik(rho):
            return sum(w * math.log(max(tau(x, y, l, m, rho), 1e-9)) for x, y, l, m, w in low)
        return max((i / 100 for i in range(-20, 11)), key=loglik)

    def expected(self, home, away):
        """Várható gólok (hazai, vendég)."""
        return (self.home * self.att.get(home, NEW_ATT) * self.dfn.get(away, NEW_DEF),
                self.away * self.att.get(away, NEW_ATT) * self.dfn.get(home, NEW_DEF))

    def predict(self, home, away):
        lam, mu = self.expected(home, away)
        ph, pa = poisson(lam), poisson(mu)
        grid = {(x, y): max(ph[x] * pa[y] * tau(x, y, lam, mu, self.rho), 0.0)
                for x in range(MAX_GOALS + 1) for y in range(MAX_GOALS + 1)}
        total = sum(grid.values())
        grid = {k: v / total for k, v in grid.items()}

        def prob(cond):
            return sum(v for (x, y), v in grid.items() if cond(x, y))
        return {
            "xg": (lam, mu),
            "1x2": (prob(lambda x, y: x > y), prob(lambda x, y: x == y),
                    prob(lambda x, y: x < y)),
            "over": {n: prob(lambda x, y: x + y > n) for n in (1.5, 2.5, 3.5)},
            "btts": prob(lambda x, y: x and y),
            "scores": sorted(grid.items(), key=lambda kv: -kv[1])[:5],
        }


# ---------------------------------------------------------------- csapatnevek

# A forrás rövidített nevei -> amit kiírunk. Keresni mindkettőre lehet.
FULL_NAMES = {
    "Man City": "Manchester City", "Man United": "Manchester United",
    "Nott'm Forest": "Nottingham Forest", "Wolves": "Wolverhampton",
    "Sheffield Weds": "Sheffield Wednesday", "QPR": "Queens Park Rangers",
    "West Brom": "West Bromwich", "Ein Frankfurt": "Eintracht Frankfurt",
    "M'gladbach": "Borussia Mönchengladbach", "FC Koln": "1. FC Köln",
    "Bayern Munich": "Bayern München", "Dortmund": "Borussia Dortmund",
    "Leverkusen": "Bayer Leverkusen", "Hamburg": "Hamburger SV",
    "Ath Bilbao": "Athletic Bilbao", "Ath Madrid": "Atlético Madrid",
    "Espanol": "Espanyol", "Sociedad": "Real Sociedad", "Betis": "Real Betis",
    "Vallecano": "Rayo Vallecano", "La Coruna": "Deportivo La Coruña",
    "Santander": "Racing Santander", "Milan": "AC Milan", "Verona": "Hellas Verona",
    "Paris SG": "Paris Saint-Germain", "St Etienne": "Saint-Étienne",
    "For Sittard": "Fortuna Sittard", "Nijmegen": "NEC Nijmegen",
    "Waalwijk": "RKC Waalwijk", "Den Haag": "ADO Den Haag",
    "Sp Lisbon": "Sporting Lisszabon", "Sp Braga": "Sporting Braga",
    "Guimaraes": "Vitória Guimarães", "Zwolle": "PEC Zwolle",
}
SHORT_NAMES = {full: short for short, full in FULL_NAMES.items()}
NICKNAMES = {
    "man utd": "Manchester United", "spurs": "Tottenham", "psg": "Paris Saint-Germain",
    "inter milan": "Inter", "bvb": "Borussia Dortmund", "gladbach": "Borussia Mönchengladbach",
    "sporting": "Sporting Lisszabon", "sporting cp": "Sporting Lisszabon",
    "atleti": "Atlético Madrid", "hsv": "Hamburger SV",
}
# Az openfootball nevei, amelyeket a szavak alapján nem lehet párosítani
SCHEDULE_NAMES = {
    "RCD Espanyol de Barcelona": "Espanyol", "Athletic Club": "Athletic Bilbao",
    "Sporting Clube de Portugal": "Sporting Lisszabon", "NEC": "NEC Nijmegen",
    "FC Internazionale Milano": "Inter", "PSV": "PSV Eindhoven", "AZ": "AZ Alkmaar", "Stade Rennais FC 1901": "Rennes",
}
FILLER = {"fc", "cf", "afc", "sc", "ac", "as"}


def norm(name):
    s = unicodedata.normalize("NFKD", name.casefold())
    s = "".join(c for c in s if not unicodedata.combining(c)).replace("'", "")
    return " ".join(re.findall(r"[a-z0-9]+", s))


def find_teams(query, teams):
    """A keresésre illő csapatok; pontos név vagy becenév elsőbbséget élvez."""
    q = norm(query)
    if not q:
        return []
    names = {t: (norm(t), norm(SHORT_NAMES.get(t, t))) for t in teams}
    exact = [t for t, ns in names.items() if q in ns or NICKNAMES.get(q) == t]
    if exact:
        return exact
    words = [w for w in q.split() if w not in FILLER] or q.split()
    return sorted(t for t, ns in names.items()
                  if all(any(w.startswith(p) for w in " ".join(ns).split()) for p in words))


def resolve_match(home_q, away_q, league=None, today=None):
    """(liga, szezonok, hazai, vendég) - liga nélkül végignézi az összeset."""
    hits, seen_home, seen_away = [], {}, {}
    for key in ([league] if league else LEAGUES):
        seasons = load_league(key, today)
        current = seasons[max(seasons)]
        teams = {t for m in current for t in (m.home, m.away)}
        homes, aways = find_teams(home_q, teams), find_teams(away_q, teams)
        seen_home.update((t, key.upper()) for t in homes)
        seen_away.update((t, key.upper()) for t in aways)
        hits += [(key.upper(), seasons, h, a) for h in homes for a in aways if h != a]
    if len(hits) == 1:
        return hits[0]
    if hits:
        options = "; ".join(f"{h} - {a} ({k})" for k, _, h, a in hits[:8])
        raise FociError(f"Több meccsre is illik, pontosítsd a neveket: {options}")
    for query, seen in ((home_q, seen_home), (away_q, seen_away)):
        if not seen:
            raise FociError(f"Nem találok ilyen csapatot az idei szezonban: {query}")
    raise FociError("A két csapat nem ugyanabban a bajnokságban játszik (vagy ugyanaz a "
                    "csapat), ezért az erejük nem összevethető ezzel a modellel.")


# ---------------------------------------------------------------- odds

def odds_analysis(probs, odds):
    """A fogadóiroda árrése, tisztított esélyei és a modell szerinti várható érték."""
    if len(odds) != 3 or any(not math.isfinite(o) or o <= 1 for o in odds):
        raise FociError("Három, 1-nél nagyobb tizedes odds kell: hazai döntetlen vendég.")
    inv = [1 / o for o in odds]
    total = sum(inv)
    return {"margin": total - 1, "market": [i / total for i in inv],
            "ev": [p * o - 1 for p, o in zip(probs, odds)]}


# ---------------------------------------------------------------- szöveges kimenet

VALUE_NOTE = ("A pozitív érték csak a modell véleménye: a visszateszten ezek a fogadások "
              "összesítve veszteségesek voltak. Ha a modell eltér a piactól, többnyire "
              "a piacnak van igaza (sérülések, felállás).")


def pct(p):
    return f"{100 * p:.0f}%"


def form(matches, team, asof, n=5):
    played = [m for m in matches if m.hg is not None and m.date < asof
              and team in (m.home, m.away)]
    played.sort(key=lambda m: m.date)
    out = ""
    for m in played[-n:]:
        diff = (m.hg - m.ag) * (1 if m.home == team else -1)
        out += "GY" if diff > 0 else "D" if diff == 0 else "V"
        out += " "
    return out.strip() or "nincs adat"


def warnings_for(model, asof, teams=()):
    out = []
    age = (asof - model.last_date).days
    if age > STALE_DAYS:
        out.append(f"⚠️ Az utolsó ismert eredmény {model.last_date} ({age} napja). "
                   "Az azóta játszott meccseket a modell nem látja.")
    for t in teams:
        if model.games.get(t, 0) < 10:
            out.append(f"⚠️ {t}: csak {model.games.get(t, 0)} meccs adata van, "
                       "a becslés bizonytalan.")
    return out


def analysis(home_q, away_q, odds=None, league=None, today=None):
    """Egy meccs elemzése adatként (ezt használja a parancssor és a weboldal is)."""
    today = today or dt.date.today()
    if odds:
        odds_analysis((0, 0, 0), odds)      # hibás odds derüljön ki letöltés előtt
    key, seasons, home, away = resolve_match(home_q, away_q, league, today)
    matches = flatten(seasons)
    model = Model(matches, today)
    p = model.predict(home, away)
    fixture = next((m for m in seasons[max(seasons)] if m.hg is None
                    and (m.home, m.away) == (home, away)), None)
    source = "a megadott odds"
    if not odds and fixture and fixture.odds:
        odds, source = fixture.odds, "piaci átlagodds"
    # A visszateszten az oddsokból számolt esély pontosabb volt a modellnél,
    # ezért ha van odds, a végső becslés abból készül.
    o = odds_analysis(p["1x2"], odds) if odds else None
    final = o["market"] if o else p["1x2"]
    ranked = sorted(final, reverse=True)
    return {
        "home": home, "away": away, "league": LEAGUES[key][2],
        "when": f"{fixture.date} {fixture.time}".strip() if fixture else "",
        "model": p["1x2"], "final": final, "best": final.index(ranked[0]),
        "close": ranked[0] - ranked[1] < 0.10, "xg": p["xg"],
        "over": p["over"], "btts": p["btts"],
        "scores": [(x, y, q) for (x, y), q in p["scores"]],
        "form": (form(matches, home, today), form(matches, away, today)),
        "odds": {"source": source, "values": odds, **o} if o else None,
        "warnings": warnings_for(model, today, (home, away)),
    }


def analyse(home_q, away_q, odds=None, league=None, today=None):
    a = analysis(home_q, away_q, odds, league, today)
    names = (f"Hazai ({a['home']})", "Döntetlen", f"Vendég ({a['away']})")
    o = a["odds"]
    note = " az oddsok alapján" if o else ""
    if a["close"]:
        note += " (szoros, nincs egyértelmű esélyes)"
    lines = [f"⚽ {a['home']} - {a['away']}",
             a["league"] + (f", {a['when']}" if a["when"] else ""), "", "A modell esélyei:"]
    lines += [f"{n}: {pct(q)}  (fair odds {1 / q:.2f})" for n, q in zip(names, a["model"])]
    lines += ["", f"Legvalószínűbb kimenetel: {names[a['best']]}, "
                  f"{pct(a['final'][a['best']])}{note}",
              f"Várható gólok: {a['xg'][0]:.2f} - {a['xg'][1]:.2f}",
              "Gólszám: " + ", ".join(f"{n} felett {pct(q)}" for n, q in a["over"].items()),
              f"Mindkét csapat szerez gólt: {pct(a['btts'])}",
              "Pontos eredmény: " + ", ".join(f"{x}-{y} ({pct(q)})" for x, y, q in a["scores"]),
              f"Forma (régi → új): {a['home']}: {a['form'][0]} | {a['away']}: {a['form'][1]}"]
    if o:
        lines += ["", f"Odds összevetés - {o['source']} (irodai árrés {100 * o['margin']:.1f}%):"]
        for n, od, mk, mod, ev in zip(names, o["values"], o["market"], a["model"], o["ev"]):
            lines.append(f"{n} @{od:.2f}: piac {pct(mk)}, modell {pct(mod)}, "
                         f"várható érték {100 * ev:+.0f}%")
        if max(o["ev"]) > 0:
            lines.append(VALUE_NOTE)
        else:
            lines.append("A modell szerint egyik kimenetelre sem éri meg fogadni ezen az áron.")
    lines += [""] + a["warnings"]
    lines.append("Statisztikai becslés, nem garancia. Csak annyit kockáztass, amennyit "
                 "nyugodtan elveszíthetsz. 18+")
    return "\n".join(lines)


def virtual(odds):
    """Virtuális foci: a sorsolt meccs esélyei kizárólag az oddsokból."""
    o = odds_analysis((0, 0, 0), odds)
    names = ("Hazai", "Döntetlen", "Vendég")
    lines = ["🎲 Virtuális foci - becsült valódi esélyek az oddsból", ""]
    lines += [f"{n} @{od:.2f}: {pct(p)}" for n, od, p in zip(names, odds, o["market"])]
    best = max(range(3), key=lambda i: o["market"][i])
    loss = 1000 * (1 - 1 / (1 + o["margin"]))
    lines += ["", f"Legesélyesebb: {names[best]} ({pct(o['market'][best])})",
              (f"1000 Ft tétből hosszú távon átlagosan {loss:.0f} Ft marad az irodánál, "
               "bármelyikre fogadsz." if loss > 0 else
               "Ezekben az oddsokban nincs irodai árrés, ellenőrizd, jól írtad-e be őket."),
              "", "A virtuális meccset véletlenszám-generátor sorsolja, a korábbi eredmények "
              "nem befolyásolják a következőt. Nincs olyan időpont vagy sorozat, "
              "ami után egy csapat esélyesebb lenne. 18+"]
    return "\n".join(lines)


def upcoming_matches(league, days=7, today=None):
    """Közelgő meccsek esélyekkel és a ligában szereplő csapatok, adatként."""
    today = today or dt.date.today()
    seasons = load_league(league, today)
    current = seasons[max(seasons)]
    end = today + dt.timedelta(days=days)
    found = sorted((m for m in current if m.hg is None and today <= m.date <= end),
                   key=lambda m: (m.date, m.time))
    model = Model(flatten(seasons), today)
    return {
        "league": LEAGUES[league.upper()][2],
        "teams": sorted({t for m in current for t in (m.home, m.away)}),
        "matches": [{"date": str(m.date), "time": m.time, "home": m.home, "away": m.away,
                     "odds": m.odds, "model": model.predict(m.home, m.away)["1x2"]}
                    for m in found],
        "warnings": warnings_for(model, today),
        "last_date": str(model.last_date),
    }


def fixtures(league, days=7, today=None):
    u = upcoming_matches(league, days, today)
    if not u["matches"]:
        return f"{u['league']}: nincs meccs a következő {days} napban."
    lines = [f"⚽ {u['league']}, következő {days} nap (hazai / döntetlen / vendég)"]
    day = None
    for m in u["matches"]:
        if m["date"] != day:
            day = m["date"]
            lines += ["", day]
        line = (f"{m['time']} {m['home']} - {m['away']}: ".lstrip()
                + " / ".join(pct(q) for q in m["model"]))
        if m["odds"]:
            line += "  [odds " + " / ".join(f"{o:.2f}" for o in m["odds"]) + "]"
        lines.append(line)
    return "\n".join(lines + ([""] + u["warnings"] if u["warnings"] else []))


def league_list():
    return "Ligák:\n" + "\n".join(f"{k} - {v[2]}" for k, v in LEAGUES.items())


# ---------------------------------------------------------------- visszateszt

def backtest(seasons, year, **params):
    """Minden meccset csak a napja előtti eredményekből jósol meg."""
    matches = flatten({y: s for y, s in seasons.items() if y <= year})
    before = [m for y, s in seasons.items() if y < year for m in s if m.hg is not None]
    test = [m for m in seasons.get(year, []) if m.hg is not None]
    if not before or not test:
        raise FociError(f"A {season_name(year)} szezon nem tesztelhető, nincs elég adat.")
    base = [sum(m.hg > m.ag for m in before), sum(m.hg == m.ag for m in before),
            sum(m.hg < m.ag for m in before)]
    base = [b / len(before) for b in base]
    models, rows = {}, []
    for m in test:
        if m.date not in models:
            models[m.date] = Model(matches, m.date, **params)
        p = models[m.date].predict(m.home, m.away)["1x2"]
        rows.append((p, 0 if m.hg > m.ag else 1 if m.hg == m.ag else 2, m.odds))
    return rows, base


def score(rows):
    n = len(rows)
    return {"n": n,
            "hit": sum(max(range(3), key=lambda i: p[i]) == r for p, r, *_ in rows) / n,
            "logloss": -sum(math.log(p[r]) for p, r, *_ in rows) / n,
            "brier": sum(sum((q - (i == r)) ** 2 for i, q in enumerate(p))
                         for p, r, *_ in rows) / n}


def calibration(rows):
    """[(átlagos jósolt esély, tényleges arány, darab)] az összes kimenetelre."""
    bins = {}
    for p, r, *_ in rows:
        for i, q in enumerate(p):
            bins.setdefault(min(int(q * 5), 4), []).append((q, i == r))
    return [(sum(q for q, _ in b) / len(b), sum(ok for _, ok in b) / len(b), len(b))
            for _, b in sorted(bins.items())]


def value_bets(rows, min_ev=0.05):
    """1 egység minden kimenetelre, ahol a modell szerint legalább min_ev az előny.

    Visszaadja a fogadások számát és az összes nyereséget egységben."""
    count, profit = 0, 0.0
    for p, r, odds in rows:
        for i in range(3):
            if odds and p[i] * odds[i] - 1 >= min_ev:
                count += 1
                profit += odds[i] - 1 if i == r else -1
    return count, profit


def backtest_report(league, year=None):
    seasons = load_league(league)
    year = year if year is not None else max(seasons) - 1
    rows, base = backtest(seasons, year)
    s, b = score(rows), score([(base, r) for _, r, _o in rows])
    lines = [f"Visszateszt: {LEAGUES[league.upper()][2]} {season_name(year)}, {s['n']} meccs",
             f"Eltalált kimenetel: {100 * s['hit']:.1f}%  (mindig a hazai: {100 * b['hit']:.1f}%)",
             f"Log-loss: {s['logloss']:.4f}  (ligaátlag tipp: {b['logloss']:.4f}, kisebb a jobb)",
             f"Brier:    {s['brier']:.4f}  (ligaátlag tipp: {b['brier']:.4f}, kisebb a jobb)",
             "Mennyire igazak az esélyek:"]
    lines += [f"  jósolt {pct(p):>4} -> valóban {pct(o):>4}  ({n} db)"
              for p, o, n in calibration(rows)]
    priced = [x for x in rows if x[2]]
    if priced:
        market = score([(odds_analysis(p, o)["market"], r) for p, r, o in priced])
        count, profit = value_bets(priced)
        lines.append(f"Fogadóirodák log-lossa ugyanezeken: {market['logloss']:.4f} "
                     f"(modell: {score(priced)['logloss']:.4f})")
        if count:
            lines.append(f"Fogadás a modell 5%+ előnyeire: {count} tét, "
                         f"hozam {100 * profit / count:+.1f}%")
    return "\n".join(lines)


# ---------------------------------------------------------------- parancssor

def main(argv=None):
    ap = argparse.ArgumentParser(description="Foci meccselemző")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("ligak", help="választható ligák")
    p = sub.add_parser("elemzes", help="egy meccs részletes elemzése")
    p.add_argument("hazai")
    p.add_argument("vendeg")
    p.add_argument("--odds", nargs=3, type=float, metavar=("1", "X", "2"))
    p.add_argument("--liga")
    p = sub.add_parser("virtualis", help="virtuális foci esélyei az oddsból")
    p.add_argument("odds", nargs=3, type=float, help="hazai döntetlen vendég")
    p = sub.add_parser("meccsek", help="közelgő meccsek esélyei")
    p.add_argument("liga")
    p.add_argument("--napok", type=int, default=7)
    p = sub.add_parser("teszt", help="mennyire volt pontos a modell")
    p.add_argument("liga")
    p.add_argument("--szezon", type=int, help="kezdőév, pl. 2025")
    a = ap.parse_args(argv)
    try:
        if a.cmd == "ligak":
            print(league_list())
        elif a.cmd == "elemzes":
            print(analyse(a.hazai, a.vendeg, a.odds, a.liga))
        elif a.cmd == "virtualis":
            print(virtual(a.odds))
        elif a.cmd == "meccsek":
            print(fixtures(a.liga, a.napok))
        else:
            print(backtest_report(a.liga, a.szezon))
    except FociError as e:
        print(f"Hiba: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
