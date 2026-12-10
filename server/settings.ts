// Beállítások betöltése, validálása és mentése.
import { CHART_TIMEFRAMES, DEFAULT_SETTINGS, type AppSettings } from '../shared/types';
import type { Store } from './db/store';

const clamp = (v: unknown, min: number, max: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};
const int = (v: unknown, min: number, max: number, d: number) => Math.round(clamp(v, min, max, d));

export function sanitizeSettings(input: Partial<AppSettings>, base: AppSettings = DEFAULT_SETTINGS): AppSettings {
  const s = { ...base, ...input } as AppSettings;
  const d = DEFAULT_SETTINGS;
  const tfs = Array.isArray(s.analysisTimeframes)
    ? [...new Set(s.analysisTimeframes.map(Number))].filter((t) => (CHART_TIMEFRAMES as readonly number[]).includes(t)).sort((a, b) => a - b)
    : base.analysisTimeframes;
  const exp = s.expiryMode === 'auto' ? 'auto' : ([1, 2, 3].includes(Number(s.expiryMode)) ? (Number(s.expiryMode) as 1 | 2 | 3) : 'auto');
  const out: AppSettings = {
    markets: {
      forex: !!(s.markets?.forex ?? base.markets.forex),
      otc: !!(s.markets?.otc ?? base.markets.otc),
      crypto: !!(s.markets?.crypto ?? base.markets.crypto),
    },
    analysisTimeframes: tfs.length ? tfs : [1],
    expiryMode: exp,
    minStrength: int(s.minStrength, 30, 100, d.minStrength),
    minConfirmations: int(s.minConfirmations, 1, 10, d.minConfirmations),
    indicators: Object.fromEntries(
      Object.keys(d.indicators).map((k) => [k, !!((s.indicators as any)?.[k] ?? (base.indicators as any)[k])]),
    ) as unknown as AppSettings['indicators'],
    rsiPeriod: int(s.rsiPeriod, 2, 100, d.rsiPeriod),
    rsiOverbought: int(s.rsiOverbought, 50, 95, d.rsiOverbought),
    rsiOversold: int(s.rsiOversold, 5, 50, d.rsiOversold),
    emaFast: int(s.emaFast, 2, 100, d.emaFast),
    emaSlow: int(s.emaSlow, 3, 200, d.emaSlow),
    macdFast: int(s.macdFast, 2, 50, d.macdFast),
    macdSlow: int(s.macdSlow, 3, 100, d.macdSlow),
    macdSignal: int(s.macdSignal, 2, 50, d.macdSignal),
    bbPeriod: int(s.bbPeriod, 5, 100, d.bbPeriod),
    bbStdDev: clamp(s.bbStdDev, 0.5, 4, d.bbStdDev),
    stochK: int(s.stochK, 3, 50, d.stochK),
    stochD: int(s.stochD, 1, 20, d.stochD),
    stochSmooth: int(s.stochSmooth, 1, 20, d.stochSmooth),
    atrPeriod: int(s.atrPeriod, 2, 100, d.atrPeriod),
    vortexPeriod: int(s.vortexPeriod, 2, 100, d.vortexPeriod),
    zigzagAtrMult: clamp(s.zigzagAtrMult, 0.5, 10, d.zigzagAtrMult),
    minAtrPct: clamp(s.minAtrPct, 0, 5, d.minAtrPct),
    cooldownBars: int(s.cooldownBars, 0, 20, d.cooldownBars),
    autoStart: !!s.autoStart,
  };
  if (out.emaFast >= out.emaSlow) out.emaSlow = out.emaFast + 1;
  if (out.macdFast >= out.macdSlow) out.macdSlow = out.macdFast + 1;
  if (out.rsiOversold >= out.rsiOverbought) out.rsiOversold = Math.max(5, out.rsiOverbought - 10);
  return out;
}

export class SettingsService {
  private current: AppSettings = DEFAULT_SETTINGS;
  constructor(private store: Store) {}
  async init() {
    const saved = await this.store.getSetting<Partial<AppSettings>>('app');
    this.current = sanitizeSettings(saved ?? {}, DEFAULT_SETTINGS);
  }
  get(): AppSettings {
    return this.current;
  }
  async update(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.current = sanitizeSettings(patch, this.current);
    await this.store.setSetting('app', this.current);
    return this.current;
  }
}
