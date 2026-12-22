#!/usr/bin/env python3
"""Telegram bot a foci.py elemzőhöz. Indítás:

    TELEGRAM_BOT_TOKEN=... python3 foci_bot.py

A tokent csak környezeti változóban add meg, soha ne írd a kódba.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

import foci

HELP = """⚽ Foci elemző

/elemzes Arsenal - Chelsea
/elemzes Arsenal - Chelsea 1.95 3.60 4.00
   (a három szám az odds: hazai, döntetlen, vendég)
/meccsek PL - a következő 7 nap esélyei
/ligak - választható ligák
/virtualis 1.95 3.60 4.00 - virtuális foci esélyei az oddsból"""


def parse_match(text):
    """'Arsenal - Chelsea 1.95 3,60 4.00' -> ('Arsenal', 'Chelsea', [1.95, 3.6, 4.0])"""
    odds = None
    m = re.search(r"((?:\s+\d+[.,]\d+){3})\s*$", text)
    if m:
        odds = [float(x.replace(",", ".")) for x in m.group(1).split()]
        text = text[:m.start()]
    teams = re.split(r"\s+(?:-|–|vs\.?)\s+", text.strip(), flags=re.I)
    if len(teams) != 2 or not all(teams):
        raise foci.FociError("Így írd: /elemzes Arsenal - Chelsea 1.95 3.60 4.00 "
                             "(az odds elhagyható)")
    return teams[0], teams[1], odds


def handle(text):
    parts = text.strip().split(None, 1)
    if not parts:
        return HELP
    cmd = parts[0].split("@")[0].lower()
    arg = parts[1] if len(parts) > 1 else ""
    try:
        if cmd == "/elemzes":
            home, away, odds = parse_match(arg)
            return foci.analyse(home, away, odds)
        if cmd == "/meccsek":
            return foci.fixtures(arg.strip()) if arg.strip() else foci.league_list()
        if cmd == "/virtualis":
            try:
                return foci.virtual([float(x.replace(",", ".")) for x in arg.split()])
            except ValueError:
                return "❗ Így írd: /virtualis 1.95 3.60 4.00"
        if cmd == "/ligak":
            return foci.league_list()
    except foci.FociError as e:
        return f"❗ {e}"
    return HELP


def api(token, method, **params):
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/{method}",
                                 json.dumps(params).encode(),
                                 {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())["result"]


def main():
    token = os.getenv("TELEGRAM_BOT_TOKEN")
    if not token:
        sys.exit("Hiányzik a TELEGRAM_BOT_TOKEN környezeti változó.")
    offset = 0
    print("A foci bot fut.")
    while True:
        try:
            updates = api(token, "getUpdates", offset=offset, timeout=50)
        except urllib.error.HTTPError as e:
            if e.code in (401, 404):
                sys.exit("A Telegram elutasította a tokent.")
            print(f"Telegram hiba: {e}", file=sys.stderr)
            time.sleep(5)
            continue
        except (OSError, ValueError) as e:
            print(f"Hálózati hiba: {e}", file=sys.stderr)
            time.sleep(5)
            continue
        for u in updates:
            offset = u["update_id"] + 1
            msg = u.get("message") or {}
            if not msg.get("text"):
                continue
            try:
                # A Telegram 4096 karakternél hosszabb üzenetet nem fogad el.
                api(token, "sendMessage", chat_id=msg["chat"]["id"],
                    text=handle(msg["text"])[:4000])
            except Exception as e:  # egy hibás üzenet ne állítsa le a botot
                print(f"Nem sikerült válaszolni: {e!r}", file=sys.stderr)


if __name__ == "__main__":
    main()
