#!/bin/sh
# SMART PRECISION AI PRO – indító (macOS: dupla kattintás)
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  for p in /opt/homebrew/bin /usr/local/bin; do [ -x "$p/node" ] && PATH="$p:$PATH"; done
fi
if ! command -v node >/dev/null 2>&1; then
  echo "A futtatáshoz Node.js szükséges (20+). Letöltés: https://nodejs.org/hu/download"
  open "https://nodejs.org/hu/download"
  read -r _
  exit 1
fi
exec node launcher.js "$@"
