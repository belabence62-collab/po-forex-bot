// Környezeti változók beolvasása. API kulcsok KIZÁRÓLAG itt, a szerveren élnek.
import 'dotenv/config';
import path from 'node:path';

const str = (k: string, d = '') => (process.env[k] ?? d).trim();
const num = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return Number.isFinite(v) && process.env[k] !== '' && process.env[k] != null ? v : d;
};

export type ForexProviderId = 'yahoo' | 'oanda' | 'twelvedata' | 'none';
export type CryptoProviderId = 'binance' | 'none';
export type OtcProviderId = 'none' | 'custom-ws';

export const config = {
  port: num('PORT', 3000),
  host: str('HOST', '0.0.0.0'),
  dataDir: path.resolve(str('DATA_DIR', './data')),
  databaseUrl: str('DATABASE_URL'),
  sqliteFile: str('SQLITE_FILE', 'signals.db'),
  logLevel: str('LOG_LEVEL', 'info'),

  forexProvider: (str('FOREX_PROVIDER', 'yahoo') as ForexProviderId) || 'yahoo',
  cryptoProvider: (str('CRYPTO_PROVIDER', 'binance') as CryptoProviderId) || 'binance',
  otcProvider: (str('OTC_PROVIDER', 'none') as OtcProviderId) || 'none',

  binance: {
    restUrl: str('BINANCE_REST_URL', 'https://data-api.binance.vision'),
    wsUrl: str('BINANCE_WS_URL', 'wss://data-stream.binance.vision'),
    quote: str('BINANCE_QUOTE', 'USDT'),
  },
  yahoo: {
    baseUrl: str('YAHOO_BASE_URL', 'https://query1.finance.yahoo.com'),
    pollMs: num('YAHOO_POLL_MS', 15000),
  },
  oanda: {
    apiKey: str('OANDA_API_KEY'),
    accountId: str('OANDA_ACCOUNT_ID'),
    env: str('OANDA_ENV', 'practice'),
  },
  twelvedata: {
    apiKey: str('TWELVEDATA_API_KEY'),
    restUrl: str('TWELVEDATA_REST_URL', 'https://api.twelvedata.com'),
    wsUrl: str('TWELVEDATA_WS_URL', 'wss://ws.twelvedata.com/v1/quotes/price'),
    pollMs: num('TWELVEDATA_POLL_MS', 60000),
  },
  otc: {
    wsUrl: str('OTC_WS_URL'),
    token: str('OTC_WS_TOKEN'),
    historyUrl: str('OTC_HISTORY_URL'),
    sourceName: str('OTC_SOURCE_NAME', 'Egyedi OTC adatforrás'),
  },
  /** Ennyi idő adathiány után számít az adat elavultnak (ms) – a jelzésgenerálás ilyenkor tilt */
  staleAfterMs: num('STALE_AFTER_MS', 90000),
};

export type AppConfig = typeof config;
