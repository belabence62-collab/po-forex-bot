// Eszközlista. A piactípus (market) határozza meg az adatforrást és az
// algoritmikus profilt; a normál, az OTC és a kripto adatok külön tárolódnak.

const FOREX = [
  'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD',
  'EURGBP', 'EURJPY', 'EURCHF', 'EURAUD', 'EURCAD', 'EURNZD',
  'GBPJPY', 'GBPCHF', 'GBPAUD', 'GBPCAD', 'GBPNZD',
  'AUDJPY', 'AUDCHF', 'AUDCAD', 'AUDNZD', 'CADJPY', 'CHFJPY', 'NZDJPY',
];

const OTC = [
  'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD',
  'EURGBP', 'EURJPY', 'GBPJPY', 'AUDCAD', 'AUDJPY', 'CADJPY', 'CHFJPY', 'EURCHF',
];

const CRYPTO = [
  ['BTCUSD', 'BTC/USD', 'BTCUSDT'],
  ['ETHUSD', 'ETH/USD', 'ETHUSDT'],
  ['SOLUSD', 'SOL/USD', 'SOLUSDT'],
  ['BNBUSD', 'BNB/USD', 'BNBUSDT'],
  ['XRPUSD', 'XRP/USD', 'XRPUSDT'],
  ['LTCUSD', 'LTC/USD', 'LTCUSDT'],
  ['ADAUSD', 'ADA/USD', 'ADAUSDT'],
  ['DOGEUSD', 'DOGE/USD', 'DOGEUSDT'],
  ['DOTUSD', 'DOT/USD', 'DOTUSDT'],
  ['LINKUSD', 'LINK/USD', 'LINKUSDT'],
];

const slash = (p) => `${p.slice(0, 3)}/${p.slice(3)}`;

export const ASSETS = [
  ...FOREX.map((p) => ({
    id: p,
    name: slash(p),
    market: 'forex',
    oanda: `${p.slice(0, 3)}_${p.slice(3)}`,
    twelve: slash(p),
    digits: p.includes('JPY') ? 3 : 5,
  })),
  ...OTC.map((p) => ({
    id: `${p}_OTC`,
    name: `${slash(p)} OTC`,
    market: 'otc',
    digits: p.includes('JPY') ? 3 : 5,
  })),
  ...CRYPTO.map(([id, name, binance]) => ({
    id,
    name,
    market: 'crypto',
    binance,
    note: `Adatforrás: Binance ${binance.replace('USDT', '/USDT')} – a Pocket Option jegyzése kis mértékben eltérhet.`,
    digits: 2,
  })),
];

const BY_ID = new Map(ASSETS.map((a) => [a.id, a]));

export function getAsset(id) {
  return BY_ID.get(id) || null;
}

export const MARKET_LABELS = {
  forex: 'Normál devizapiac',
  otc: 'OTC',
  crypto: 'Kriptovaluta',
};
