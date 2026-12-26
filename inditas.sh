#!/bin/sh
# SMART PRECISION AI PRO – indító (Linux)
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "A futtatáshoz Node.js szükséges (20+). Letöltés: https://nodejs.org/hu/download"
  exit 1
fi
exec node launcher.js "$@"
