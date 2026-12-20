// Adatforrás-választó: piactípusonként külön szolgáltató.
//   forex  -> OANDA vagy Twelve Data (kulccsal)
//   otc    -> kizárólag a saját OTC betöltés (/api/ingest)
//   crypto -> Binance nyilvános piaci adat

import { BinanceProvider } from './binance.js';
import { OandaProvider } from './oanda.js';
import { TwelveDataProvider } from './twelvedata.js';
import { CustomFeedProvider } from './custom.js';

export function createProviders(cfg) {
  const binance = new BinanceProvider({ rest: cfg.binanceRest });
  const oanda = new OandaProvider({ token: cfg.oandaToken, env: cfg.oandaEnv });
  const twelve = new TwelveDataProvider({ key: cfg.twelveKey, rpm: cfg.twelveRpm });
  const custom = new CustomFeedProvider({ key: cfg.ingestKey, dataDir: cfg.dataDir });

  let forex;
  if (cfg.forexProvider === 'twelvedata' && twelve.configured()) forex = twelve;
  else if (oanda.configured()) forex = oanda;
  else if (twelve.configured()) forex = twelve;
  else forex = oanda; // nincs konfigurálva – a státusz ezt jelzi

  const byMarket = { forex, otc: custom, crypto: binance };
  return {
    byMarket,
    all: { binance, oanda, twelvedata: twelve, custom },
    custom,
    for(asset) { return byMarket[asset.market]; },
  };
}
