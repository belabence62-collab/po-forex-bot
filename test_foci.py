import datetime as dt
import http.client
import json
import random
import threading

import pytest

import foci
import foci_web

D = dt.date


def league(seed=1, years=(2023, 2024)):
    """Kitalált liga: az 'Eros' csapat sok gólt lő, a 'Gyenge' keveset."""
    rnd = random.Random(seed)
    att = {"Eros FC": 2.6, "Gyenge FC": 0.6, "A": 1.3, "B": 1.3, "C": 1.3, "E": 1.3}
    out = {}
    for y in years:
        day, ms = D(y, 8, 1), []
        for h in att:
            for a in att:
                if h != a:
                    for _ in range(2):
                        ms.append(foci.Match(day, h, a, sum(rnd.random() < att[h] / 9 for _ in range(9)),
                                             sum(rnd.random() < att[a] / 10 for _ in range(9))))
                        day += dt.timedelta(days=4)
        out[y] = ms
    return out


def test_csv_parsing():
    text = ("Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,AvgH,AvgD,AvgA\n"
            "E0,16/08/2025,20:00,Man City,Nott'm Forest,0,0,1.5,4.2,6.0\n"
            "E0,17/08/25,23:30,Leeds,Hull,,,,,\n"
            "E1,17/08/2025,15:00,Derby,Stoke,1,0,2,3,4\n")
    a, b = foci.parse_matches(text, "E0")
    assert a == foci.Match(D(2025, 8, 16), "Manchester City", "Nottingham Forest", 0, 0,
                           (1.5, 4.2, 6.0), "21:00")
    assert (b.hg, b.odds, b.date, b.time) == (None, None, D(2025, 8, 18), "00:30")


def test_schedule_names():
    teams = {"Inter", "AC Milan", "Espanyol", "Barcelona", "Paris FC", "Paris Saint-Germain"}
    for name, want in {"FC Internazionale Milano": "Inter", "AC Milan": "AC Milan",
                       "RCD Espanyol de Barcelona": "Espanyol", "FC Barcelona": "Barcelona",
                       "Paris FC": "Paris FC", "Paris Saint-Germain FC": "Paris Saint-Germain",
                       "Ismeretlen SC": None}.items():
        assert foci.schedule_name(name, teams) == want


def test_value_bets():
    rows = [((0.6, 0.2, 0.2), 0, (2.0, 3.0, 4.0)), ((0.6, 0.2, 0.2), 2, (2.0, 3.0, 4.0)),
            ((0.6, 0.2, 0.2), 0, None)]
    assert foci.value_bets(rows) == (2, 0.0)


def test_probabilities_are_consistent():
    p = foci.Model(foci.flatten(league()), D(2025, 6, 1)).predict("A", "B")
    assert sum(p["1x2"]) == pytest.approx(1)
    assert p["over"][1.5] > p["over"][2.5] > p["over"][3.5]


def test_strong_team_is_favourite():
    model = foci.Model(foci.flatten(league()), D(2025, 6, 1))
    assert model.predict("Eros FC", "Gyenge FC")["1x2"][0] > 0.7
    assert model.predict("Gyenge FC", "Eros FC")["1x2"][2] > 0.6


def test_model_never_sees_the_future():
    ms = foci.flatten(league())
    cut = D(2024, 10, 1)
    changed = [m._replace(hg=9, ag=0) if m.hg is not None and m.date >= cut else m for m in ms]
    assert foci.Model(ms, cut).predict("A", "B") == foci.Model(changed, cut).predict("A", "B")


def test_odds_analysis():
    o = foci.odds_analysis((0.5, 0.25, 0.25), (2.2, 3.5, 3.5))
    assert o["ev"][0] == pytest.approx(0.10)
    assert sum(o["market"]) == pytest.approx(1)
    assert o["margin"] == pytest.approx(1 / 2.2 + 2 / 3.5 - 1)
    for bad in ((1, 3, 3), (2, 3), (float("nan"), 3, 3)):
        with pytest.raises(foci.FociError):
            foci.odds_analysis((0.5, 0.25, 0.25), bad)


def test_team_search():
    teams = {"Manchester City", "Manchester United", "1. FC Köln", "Inter", "Barcelona",
             "Paris FC", "Paris Saint-Germain"}
    for query, want in {"man city": "Manchester City", "koln": "1. FC Köln",
                        "Köln": "1. FC Köln", "FC Barcelona": "Barcelona", "inter": "Inter",
                        "psg": "Paris Saint-Germain", "Paris FC": "Paris FC"}.items():
        assert foci.find_teams(query, teams) == [want]
    assert len(foci.find_teams("manchester", teams)) == 2
    assert foci.find_teams("...", teams) == []


def test_analyse_and_fixtures_text(monkeypatch):
    seasons = league()
    seasons[2024].append(foci.Match(D(2025, 6, 3), "Eros FC", "Gyenge FC", None, None))
    monkeypatch.setattr(foci, "load_league", lambda key, today=None: seasons)
    text = foci.analyse("eros", "gyenge", [1.5, 4.0, 7.0], "PL", D(2025, 6, 1))
    assert "Legvalószínűbb kimenetel: Hazai (Eros FC)" in text
    assert "várható érték" in text
    assert "⚠️" in text        # áprilisi utolsó eredmény: elavult adat
    assert "Eros FC - Gyenge FC" in foci.fixtures("PL", 7, D(2025, 6, 1))
    assert "nincs meccs" in foci.fixtures("PL", 7, D(2025, 6, 10))


def test_virtual():
    text = foci.virtual([1.9, 3.8, 3.8])
    assert "Hazai @1.90: 50%" in text and "átlagosan 50 Ft" in text


@pytest.fixture
def web(monkeypatch):
    seasons = league()
    seasons[2024].append(foci.Match(dt.date.today(), "Eros FC", "Gyenge FC", None, None,
                                    (1.2, 6.0, 12.0), "20:00"))
    monkeypatch.setattr(foci, "load_league", lambda key, today=None: seasons)
    server = foci_web.make_server(0)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def call(method, path, **headers):
        c = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=10)
        c.request(method, path, headers=headers)
        r = c.getresponse()
        body = r.read().decode()
        return r.status, json.loads(body) if "json" in r.headers["Content-Type"] else body
    yield call
    server.shutdown()
    server.server_close()


def test_web_pages(web):
    assert "<!DOCTYPE html>" in web("GET", "/")[1]
    assert web("GET", "/api/ping")[1] == {"app": foci_web.APP_ID}
    status, data = web("GET", "/api/meccsek?liga=PL&napok=7")
    assert status == 200 and data["matches"][0]["home"] == "Eros FC"
    status, data = web("GET", "/api/elemzes?liga=PL&hazai=Eros+FC&vendeg=Gyenge+FC")
    assert status == 200 and data["best"] == 0 and data["odds"]["source"] == "piaci átlagodds"
    status, data = web("GET", "/api/virtualis?o1=1,90&ox=3.80&o2=3.80")
    assert status == 200 and data["market"][0] == pytest.approx(0.5)


def test_web_rejects_bad_requests(web):
    assert web("GET", "/api/virtualis?o1=a&ox=2&o2=3")[0] == 400
    assert web("GET", "/api/elemzes?liga=PL&hazai=Eros&vendeg=Eros")[0] == 400
    assert web("GET", "/api/elemzes?liga=PL&hazai=Eros&vendeg=Gyenge&o1=1.5")[0] == 400
    assert web("GET", "/nincs")[0] == 404
    assert web("GET", "/", Host="gonosz.example")[0] == 403      # DNS-átirányítás ellen
    assert web("POST", "/api/leallit")[0] == 403                 # idegen oldal ne állítsa le
