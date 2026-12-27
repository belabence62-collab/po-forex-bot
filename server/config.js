// Konfiguráció: .env fájl (ha van) + környezeti változók.
// Titkos kulcsok kizárólag itt, a szerveren élnek; a böngésző sosem kapja meg őket.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSETS } from './assets.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadDotEnv(file = path.join(ROOT, '.env')) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

export function loadConfig() {
  loadDotEnv();
  const e = process.env;
  return {
    host: e.HOST || '127.0.0.1',
    port: Number(e.PORT || 8080),
    accessToken: e.ACCESS_TOKEN || '',
    dataDir: e.DATA_DIR ? path.resolve(e.DATA_DIR) : path.join(ROOT, 'data'),
    publicDir: path.join(ROOT, 'public'),
    oandaToken: e.OANDA_TOKEN || '',
    oandaEnv: e.OANDA_ENV === 'live' ? 'live' : 'practice',
    twelveKey: e.TWELVEDATA_KEY || '',
    twelveRpm: Number(e.TWELVEDATA_RPM || 8),
    forexProvider: (e.FOREX_PROVIDER || 'oanda').toLowerCase(),
    binanceRest: e.BINANCE_REST || 'https://data-api.binance.vision',
    ingestKey: e.INGEST_KEY || '',
  };
}

export const DEFAULT_SETTINGS = {
  running: false,
  // Alapból MINDEN pár figyelve: normál forex, OTC és kripto
  assets: ASSETS.map((a) => a.id),
  assetsVersion: 2,
  timeframes: ['M1'],
  minScore: 80,
  cooldownCandles: 2,
  maxSignalsPerHour: 10,
  minPayout: 85,
  payouts: {},
};
