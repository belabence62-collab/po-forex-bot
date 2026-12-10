// Közös típusok a szerver és a kliens között.

export type Market = 'forex' | 'otc' | 'crypto';
export const MARKETS: Market[] = ['forex', 'otc', 'crypto'];

export const MARKET_LABEL: Record<Market, string> = {
  forex: 'FOREX',
  otc: 'OTC',
  crypto: 'CRYPTO',
};

/** Gyertya. A `time` a gyertya kezdete UNIX másodpercben (UTC). */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Instrument {
  /** Egyedi azonosító, pl. "forex:EUR/USD" */
  id: string;
  market: Market;
  /** Megjelenített szimbólum, pl. "EUR/USD" vagy "EUR/USD OTC" */
  symbol: string;
  enabled: boolean;
  /** Felhasználó által hozzáadott instrumentum */
  custom: boolean;
  sort: number;
}

export type FeedState = 'connecting' | 'connected' | 'degraded' | 'disconnected' | 'error' | 'not_configured';

export interface FeedStatus {
  providerId: string;
  providerName: string;
  market: Market;
  state: FeedState;
  message: string;
  /** Az utolsó beérkezett piaci adat ideje (ms) */
  lastDataAt: number | null;
  /** Élő adat módja */
  transport: 'websocket' | 'stream' | 'polling' | 'none';
  /** Megjegyzés az adatforrás pontosságáról */
  disclaimer: string;
  instrumentCount: number;
}

export interface PriceInfo {
  instrumentId: string;
  price: number;
  /** Az ár időpontja (ms) */
  time: number;
  /** Változás az utolsó 24 elérhető óra / nap nyitóárához képest, ha ismert */
  changePct: number | null;
  source: string;
}

export type Direction = 'CALL' | 'PUT';
export type SignalStatus = 'active' | 'win' | 'loss' | 'draw' | 'expired';
export type Trend = 'up' | 'down' | 'sideways';

export interface IndicatorVote {
  key: string;
  name: string;
  vote: Direction | 'NEUTRAL';
  weight: number;
  detail: string;
}

export interface Signal {
  id: string;
  instrumentId: string;
  symbol: string;
  market: Market;
  direction: Direction;
  /** Elemzési gyertya időtáv percben */
  timeframe: number;
  /** Lejárat percben (1, 2, 3) */
  expiryMin: number;
  entryPrice: number;
  /** Belépés ideje (ms) */
  entryTime: number;
  /** Lejárat ideje (ms) */
  expiryTime: number;
  /** A jelzést kiváltó lezárt gyertya kezdete (UNIX mp) – a grafikon jelölőhöz */
  candleTime: number;
  strength: number;
  confirmations: number;
  totalChecks: number;
  trend: Trend;
  indicators: IndicatorVote[];
  reasons: string[];
  status: SignalStatus;
  closePrice: number | null;
  closedAt: number | null;
  source: string;
  createdAt: number;
}

export interface AnalysisSnapshot {
  instrumentId: string;
  timeframe: number;
  time: number;
  state: 'ok' | 'no_entry' | 'insufficient_data' | 'stale_data' | 'filtered' | 'cooldown';
  direction: Direction | null;
  strength: number;
  callScore: number;
  putScore: number;
  confirmations: number;
  totalChecks: number;
  trend: Trend;
  message: string;
}

export interface StatBucket {
  total: number;
  wins: number;
  losses: number;
  draws: number;
  expired: number;
  active: number;
  /** Találati arány %-ban – csak ellenőrzött (win/loss) jelzésekből; null ha nincs ilyen */
  winRate: number | null;
}

export interface StatsReport {
  generatedAt: number;
  periods: Record<'today' | 'week' | 'month' | 'all', StatBucket>;
  byMarket: Record<Market, Record<'today' | 'week' | 'month' | 'all', StatBucket>>;
  byExpiry: Record<'1' | '2' | '3', Record<'today' | 'week' | 'month' | 'all', StatBucket>>;
}

export interface IndicatorToggles {
  rsi: boolean;
  macd: boolean;
  ema: boolean;
  bollinger: boolean;
  stochastic: boolean;
  atr: boolean;
  zigzag: boolean;
  fractal: boolean;
  vortex: boolean;
  patterns: boolean;
}

export interface AppSettings {
  /** Figyelt piaci kategóriák (START esetén) */
  markets: Record<Market, boolean>;
  /** Elemzési gyertya-időtávok percben */
  analysisTimeframes: number[];
  /** Lejárat: 'auto' = időtávval egyező (max 3), vagy fix 1/2/3 perc */
  expiryMode: 'auto' | 1 | 2 | 3;
  minStrength: number;
  minConfirmations: number;
  indicators: IndicatorToggles;
  rsiPeriod: number;
  rsiOverbought: number;
  rsiOversold: number;
  emaFast: number;
  emaSlow: number;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  bbPeriod: number;
  bbStdDev: number;
  stochK: number;
  stochD: number;
  stochSmooth: number;
  atrPeriod: number;
  vortexPeriod: number;
  zigzagAtrMult: number;
  /** Minimális volatilitás (ATR az ár %-ában) – alatta nincs jelzés */
  minAtrPct: number;
  /** Lejárat utáni várakozási idő a jelzés után ugyanazon az instrumentumon (gyertyában) */
  cooldownBars: number;
  /** A szerver indulásakor automatikusan induljon-e a piacfigyelés */
  autoStart: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  markets: { forex: true, otc: true, crypto: true },
  analysisTimeframes: [1],
  expiryMode: 'auto',
  minStrength: 65,
  minConfirmations: 4,
  indicators: {
    rsi: true,
    macd: true,
    ema: true,
    bollinger: true,
    stochastic: true,
    atr: true,
    zigzag: true,
    fractal: true,
    vortex: true,
    patterns: true,
  },
  rsiPeriod: 14,
  rsiOverbought: 70,
  rsiOversold: 30,
  emaFast: 9,
  emaSlow: 21,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  bbPeriod: 20,
  bbStdDev: 2,
  stochK: 14,
  stochD: 3,
  stochSmooth: 3,
  atrPeriod: 14,
  vortexPeriod: 14,
  zigzagAtrMult: 2,
  minAtrPct: 0.003,
  cooldownBars: 1,
  autoStart: false,
};

export const CHART_TIMEFRAMES = [1, 2, 3, 5, 15] as const;
export const EXPIRY_OPTIONS = [1, 2, 3] as const;

export interface EngineStatus {
  running: boolean;
  startedAt: number | null;
  markets: Record<Market, boolean>;
  analyzedInstruments: number;
  lastAnalysisAt: number | null;
  state: 'stopped' | 'analyzing' | 'waiting_data' | 'idle';
  message: string;
}

export interface SystemStatus {
  serverTime: number;
  engine: EngineStatus;
  feeds: FeedStatus[];
  activeSignals: number;
  instrumentsTotal: number;
  instrumentsEnabled: number;
  instrumentsLive: number;
  activeMarkets: number;
  lastUpdateAt: number | null;
  db: { kind: 'sqlite' | 'postgres'; ok: boolean };
  marketHours: Record<Market, { open: boolean; label: string }>;
}

/** Szerver → kliens WebSocket üzenetek */
export type ServerMessage =
  | { type: 'hello'; status: SystemStatus; settings: AppSettings }
  | { type: 'status'; status: SystemStatus }
  | { type: 'prices'; items: PriceInfo[] }
  | { type: 'candles'; instrumentId: string; tf: number; candles: Candle[]; source: string; error: string | null }
  | { type: 'candle'; instrumentId: string; tf: number; candle: Candle }
  | { type: 'signal'; signal: Signal }
  | { type: 'signalUpdate'; signal: Signal }
  | { type: 'analysis'; items: AnalysisSnapshot[] }
  | { type: 'stats'; stats: StatsReport }
  | { type: 'settings'; settings: AppSettings }
  | { type: 'instruments'; instruments: Instrument[] }
  | { type: 'error'; message: string };

/** Kliens → szerver WebSocket üzenetek */
export type ClientMessage =
  | { type: 'subscribe'; instrumentId: string; tf: number }
  | { type: 'unsubscribe' }
  | { type: 'ping' };
