"""Virtuális foci figyelő: bemásolt eredmények felismerése, tárolása, statisztikája.

Nem jósol: a sorsolt meccsek függetlenek. Azt mutatja meg, mi történt eddig, és hogy
látszik-e a sorozatokban bármi, ami eltér a puszta véletlentől.
"""
import json
import math
import os
import random
import re
import threading

import foci

LOCK = threading.Lock()
MAX_MATCHES = 20000
SHUFFLES = 500
MIN_PAIRS = 30      # ennél kevesebb egymást követő meccspárból nem vonunk le semmit

DATE = r"(?:\d{4}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}\.?|\d{1,2}[./]\s?\d{1,2}[./](?:\s?\d{2,4})?\.?)"
TIME = r"(?<!\d)\d{1,2}:\d{2}(?::\d{2})?(?!\d)"      # kétjegyű a vége: idő, nem eredmény
SCORE = r"(?<![\d.,])(\d{1,2})\s?[:\-–]\s?(\d{1,2})(?![\d.,])"
ODDS = r"((?:[\s|/]+\d{1,3}[.,]\d{1,3}){3})\s*$"


def data_file():
    folder = os.getenv("FOCI_DATA") or os.path.join(
        os.getenv("LOCALAPPDATA") or os.path.expanduser("~"), "FociElemzoAdatok")
    return os.path.join(folder, "virtualis.json")


def load():
    try:
        with open(data_file(), encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return []
    except ValueError:
        raise foci.FociError(f"A mentett meccsek fájlja sérült: {data_file()}") from None


def save(matches):
    path = data_file()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(matches, f, ensure_ascii=False)
    os.replace(path + ".tmp", path)


# ---------------------------------------------------------------- felismerés

def clean_name(text):
    return re.sub(r"\s+", " ", text).strip(" \t-–|:;,")


def is_name(text):
    return 2 <= len(text) <= 40 and re.search(r"[^\W\d_]", text) is not None


def parse(text):
    """(felismert meccsek, értelmezhetetlen sorok, amelyekben eredmény volt)

    Ismeri: 'A - B 2:1', 'A 2:1 B', tabulátoros táblázat, és amikor a hazai, az
    eredmény és a vendég külön sorba kerül. Elöl dátum/idő, a végén 3 odds lehet."""
    lines = []
    for raw in text.splitlines():
        line = re.sub(r"\([^)]*\)", " ", raw)      # félidei eredmény zárójelben
        when = []
        odds = None
        m = re.search(ODDS, line)
        if m:
            odds = [float(x.replace(",", ".")) for x in re.findall(r"\d+[.,]\d+", m.group(1))]
            line = line[:m.start()]
            if any(o <= 1 for o in odds):
                odds = None
        for pattern in (DATE, TIME):
            m = re.search(pattern, line)
            if m:
                when.append(re.sub(r"\s", "", m.group()))
                line = line[:m.start()] + " " + line[m.end():]
        if line.strip() or when:
            lines.append((line, " ".join(when), odds, raw.strip()))

    found, failed, last_when = [], [], ""
    for i, (line, when, odds, raw) in enumerate(lines):
        if when:
            last_when = when
        scores = list(re.finditer(SCORE, line))
        if not scores:
            continue
        m = scores[-1] if clean_name(line[:scores[0].start()]) else scores[0]
        before, after = line[:m.start()], line[m.end():]
        home, away = clean_name(before), clean_name(after)
        if home and not away:           # A - B 2:1
            parts = [clean_name(p) for p in re.split(r"\s+(?:-|–|vs\.?)\s+|\t+", before.strip())]
            parts = [p for p in parts if p]
            home, away = parts if len(parts) == 2 else ("", "")
        elif not home and not away:     # külön sorokban
            home = clean_name(lines[i - 1][0]) if i else ""
            away = clean_name(lines[i + 1][0]) if i + 1 < len(lines) else ""
            if any(re.search(SCORE, x) for x in (home, away)):
                home = away = ""
        if is_name(home) and is_name(away) and home != away:
            found.append({"when": when or last_when, "home": home, "away": away,
                          "hg": int(m.group(1)), "ag": int(m.group(2)), "odds": odds})
        else:
            failed.append(raw[:80])
    return found, failed


def key(m):
    return (m["when"], m["home"], m["away"], m["hg"], m["ag"])


def add(text, keep_repeats=False):
    found, failed = parse(text)
    if not found:
        raise foci.FociError("Nem találtam benne meccset. Soronként így írd: "
                             "Csapat A - Csapat B 2:1")
    with LOCK:
        stored = load()
        known = {key(m) for m in stored}
        new = found if keep_repeats else [m for m in found if key(m) not in known]
        if len(stored) + len(new) > MAX_MATCHES:
            raise foci.FociError(f"Legfeljebb {MAX_MATCHES} meccs tárolható.")
        save(stored + new)
    return {"added": len(new), "skipped": len(found) - len(new), "failed": failed[:10]}


def remove(index=None):
    """Egy meccs törlése sorszám szerint, vagy index nélkül mindé."""
    with LOCK:
        stored = load()
        if index is None:
            stored = []
        elif 0 <= index < len(stored):
            del stored[index]
        else:
            raise foci.FociError("Nincs ilyen meccs.")
        save(stored)


# ---------------------------------------------------------------- statisztika

def wilson(k, n):
    """95%-os bizonytalansági sáv egy arányra."""
    if not n:
        return 0.0, 1.0
    z, p = 1.96, k / n
    mid = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return max(0.0, mid - half), min(1.0, mid + half)


def result(m):
    return 0 if m["hg"] > m["ag"] else 1 if m["hg"] == m["ag"] else 2


def summary(matches):
    n = len(matches)
    if not n:
        return None
    count = [sum(result(m) == i for m in matches) for i in range(3)]
    return {"n": n, "count": count, "goals": sum(m["hg"] + m["ag"] for m in matches) / n,
            "over25": sum(m["hg"] + m["ag"] > 2 for m in matches) / n,
            "btts": sum(m["hg"] > 0 and m["ag"] > 0 for m in matches) / n}


def team_table(matches):
    rows = {}
    for m in matches:
        for team, gf, ga in ((m["home"], m["hg"], m["ag"]), (m["away"], m["ag"], m["hg"])):
            r = rows.setdefault(team, {"team": team, "n": 0, "w": 0, "d": 0, "l": 0,
                                       "gf": 0, "ga": 0})
            r["n"] += 1
            r["w" if gf > ga else "d" if gf == ga else "l"] += 1
            r["gf"] += gf
            r["ga"] += ga
    for r in rows.values():
        r["low"], r["high"] = wilson(r["w"], r["n"])
    return sorted(rows.values(), key=lambda r: (-r["w"] / r["n"], -r["n"], r["team"]))


def streak_test(matches):
    """Gyakrabban nyer-e egy csapat közvetlenül győzelem vagy nem-győzelem után?

    A viszonyítás ugyanazoknak az eredményeknek a csapaton belüli véletlen sorrendje,
    így az erős és gyenge csapatok közti különbség nem látszik mintának."""
    series = {}
    for m in matches:
        r = result(m)
        series.setdefault(m["home"], []).append(r == 0)
        series.setdefault(m["away"], []).append(r == 2)
    runs = [s for s in series.values() if len(s) > 1]
    pairs = [(a, b) for s in runs for a, b in zip(s, s[1:])]
    if len(pairs) < MIN_PAIRS:
        return {"pairs": len(pairs), "needed": MIN_PAIRS}

    def repeats(ss):
        return sum(a and b for s in ss for a, b in zip(s, s[1:]))
    rnd = random.Random(1)
    sims = [repeats([rnd.sample(s, len(s)) for s in runs]) for _ in range(SHUFFLES)]
    mean, real = sum(sims) / len(sims), repeats(runs)
    extreme = sum(abs(x - mean) >= abs(real - mean) - 1e-9 for x in sims)

    def rate(prev):
        after = [b for a, b in pairs if a == prev]
        return {"n": len(after), "rate": sum(after) / len(after) if after else None}
    return {"pairs": len(pairs), "after_win": rate(True), "after_other": rate(False),
            "p": (extreme + 1) / (SHUFFLES + 1)}


def odds_check(matches):
    """Az oddsból várt és a tényleges kimenetelek, és mit hozott volna az esélyes."""
    priced = [m for m in matches if m["odds"]]
    if not priced:
        return None
    expected, profit = [0.0] * 3, 0.0
    for m in priced:
        market = foci.odds_analysis((0, 0, 0), m["odds"])["market"]
        expected = [e + q for e, q in zip(expected, market)]
        best = market.index(max(market))
        profit += m["odds"][best] - 1 if result(m) == best else -1
    return {"n": len(priced), "expected": expected,
            "count": summary(priced)["count"], "favourite_roi": profit / len(priced)}


def report(home="", away=""):
    with LOCK:
        matches = load()
    pair = [m for m in matches if {m["home"], m["away"]} == {home, away}] if home and away else []
    h2h = None
    if home and away:
        wins = [sum((m["hg"] > m["ag"]) if m["home"] == t else (m["ag"] > m["hg"])
                    for m in pair) for t in (home, away)]
        h2h = {"n": len(pair), "home": wins[0], "away": wins[1],
               "draw": len(pair) - sum(wins), "summary": summary(pair)}
    return {"summary": summary(matches), "teams": team_table(matches), "h2h": h2h,
            "streak": streak_test(matches), "odds": odds_check(matches),
            "recent": [{"index": i, **m} for i, m in list(enumerate(matches))[-50:]][::-1]}
