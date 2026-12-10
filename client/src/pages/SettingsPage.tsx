import { useEffect, useState } from 'react';
import { CHART_TIMEFRAMES, DEFAULT_SETTINGS, type AppSettings, type IndicatorToggles, type Market } from '@shared/types';
import { api } from '../lib/api';
import { playSignalSound, unlockAudio } from '../lib/sound';
import { goto, pushToast, setPrefs, useStore } from '../lib/store';
import { Panel, Toggle } from '../components/ui';

const IND_LABEL: Record<keyof IndicatorToggles, string> = {
  rsi: 'RSI',
  macd: 'MACD',
  ema: 'EMA (gyors / lassú)',
  bollinger: 'Bollinger Bands',
  stochastic: 'Stochastic',
  atr: 'ATR volatilitásszűrő',
  zigzag: 'ZigZag (piaci szerkezet)',
  fractal: 'Fractal (támasz / ellenállás)',
  vortex: 'Vortex',
  patterns: 'Gyertyaalakzatok',
};

function Num({ label, value, onChange, step = 1, min, max, hint }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="text-muted">{label}</span>
      <input type="number" className="input num mt-1 w-full" value={value} step={step} min={min} max={max} onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <span className="text-[0.68rem] text-muted">{hint}</span>}
    </label>
  );
}

export function SettingsPage() {
  const settings = useStore((s) => s.settings);
  const prefs = useStore((s) => s.prefs);
  const [draft, setDraft] = useState<AppSettings | null>(settings);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (settings && !draft) setDraft(settings);
  }, [settings, draft]);
  if (!draft) return null;
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => setDraft({ ...draft, [k]: v });
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  async function save() {
    setSaving(true);
    try {
      const s = await api.saveSettings(draft!);
      setDraft(s);
      pushToast({ kind: 'info', title: 'Beállítások mentve', body: 'Az új értékek a következő elemzéstől érvényesek.' });
    } catch (e: any) {
      pushToast({ kind: 'error', title: 'Mentés sikertelen', body: e.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4 pb-20">
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Piaci kategóriák és figyelt instrumentumok">
          <div className="space-y-3">
            {(['forex', 'otc', 'crypto'] as Market[]).map((m) => (
              <Toggle key={m} on={draft.markets[m]} onChange={(v) => set('markets', { ...draft.markets, [m]: v })} label={`${m.toUpperCase()} figyelése (START esetén)`} />
            ))}
            <button className="btn btn-sm" onClick={() => goto('markets')}>
              Instrumentumok kezelése →
            </button>
            <Toggle on={draft.autoStart} onChange={(v) => set('autoStart', v)} label="Automatikus elemzés: a szerver újraindulásakor folytassa a figyelést" />
          </div>
        </Panel>

        <Panel title="Időtávok és lejárati idők">
          <div className="space-y-4">
            <div>
              <div className="mb-2 text-sm text-muted">Elemzési gyertya-időtávok</div>
              <div className="flex flex-wrap gap-2">
                {CHART_TIMEFRAMES.map((tf) => {
                  const on = draft.analysisTimeframes.includes(tf);
                  return (
                    <button
                      key={tf}
                      className={`btn btn-sm ${on ? '' : 'opacity-50'}`}
                      style={on ? { borderColor: 'var(--accent)', boxShadow: 'var(--glow-accent)' } : undefined}
                      onClick={() => {
                        const next = on ? draft.analysisTimeframes.filter((x) => x !== tf) : [...draft.analysisTimeframes, tf].sort((a, b) => a - b);
                        if (next.length) set('analysisTimeframes', next);
                      }}
                    >
                      M{tf}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="mb-2 text-sm text-muted">Jelzések lejárati ideje</div>
              <div className="seg">
                {(['auto', 1, 2, 3] as const).map((e) => (
                  <button key={e} className={draft.expiryMode === e ? 'on' : ''} onClick={() => set('expiryMode', e)}>
                    {e === 'auto' ? 'Auto (= időtáv)' : `${e} perc`}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[0.68rem] text-muted">Auto: M1 → 1 perc, M2 → 2 perc, M3 és nagyobb → 3 perc. Az adatfrissítés gyakorisága független a gyertya-időtávtól.</p>
            </div>
          </div>
        </Panel>

        <Panel title="Jelzési feltételek">
          <div className="grid grid-cols-2 gap-3">
            <Num label="Minimális erősség (%)" value={draft.minStrength} min={30} max={100} onChange={(v) => set('minStrength', v)} />
            <Num label="Minimális megerősítés (db)" value={draft.minConfirmations} min={1} max={10} onChange={(v) => set('minConfirmations', v)} />
            <Num label="Türelmi idő jelzés után (gyertya)" value={draft.cooldownBars} min={0} max={20} onChange={(v) => set('cooldownBars', v)} />
            <Num label="Min. volatilitás (ATR %)" value={draft.minAtrPct} step={0.001} min={0} max={5} onChange={(v) => set('minAtrPct', v)} />
          </div>
        </Panel>

        <Panel title="Indikátorok">
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(IND_LABEL) as (keyof IndicatorToggles)[]).map((k) => (
              <Toggle key={k} on={draft.indicators[k]} onChange={(v) => set('indicators', { ...draft.indicators, [k]: v })} label={IND_LABEL[k]} />
            ))}
          </div>
        </Panel>

        <Panel title="Indikátor paraméterek" className="xl:col-span-2">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            <Num label="RSI periódus" value={draft.rsiPeriod} onChange={(v) => set('rsiPeriod', v)} />
            <Num label="RSI túlvett" value={draft.rsiOverbought} onChange={(v) => set('rsiOverbought', v)} />
            <Num label="RSI túladott" value={draft.rsiOversold} onChange={(v) => set('rsiOversold', v)} />
            <Num label="EMA gyors" value={draft.emaFast} onChange={(v) => set('emaFast', v)} />
            <Num label="EMA lassú" value={draft.emaSlow} onChange={(v) => set('emaSlow', v)} />
            <Num label="MACD gyors" value={draft.macdFast} onChange={(v) => set('macdFast', v)} />
            <Num label="MACD lassú" value={draft.macdSlow} onChange={(v) => set('macdSlow', v)} />
            <Num label="MACD jel" value={draft.macdSignal} onChange={(v) => set('macdSignal', v)} />
            <Num label="Bollinger periódus" value={draft.bbPeriod} onChange={(v) => set('bbPeriod', v)} />
            <Num label="Bollinger szórás" value={draft.bbStdDev} step={0.1} onChange={(v) => set('bbStdDev', v)} />
            <Num label="Stoch %K" value={draft.stochK} onChange={(v) => set('stochK', v)} />
            <Num label="Stoch %D" value={draft.stochD} onChange={(v) => set('stochD', v)} />
            <Num label="Stoch simítás" value={draft.stochSmooth} onChange={(v) => set('stochSmooth', v)} />
            <Num label="ATR periódus" value={draft.atrPeriod} onChange={(v) => set('atrPeriod', v)} />
            <Num label="Vortex periódus" value={draft.vortexPeriod} onChange={(v) => set('vortexPeriod', v)} />
            <Num label="ZigZag (×ATR)" value={draft.zigzagAtrMult} step={0.1} onChange={(v) => set('zigzagAtrMult', v)} />
          </div>
        </Panel>

        <Panel title="Hangjelzés és értesítések">
          <div className="space-y-3">
            <Toggle on={prefs.sound} onChange={(v) => (unlockAudio(), setPrefs({ sound: v }))} label="Hangjelzés új jelzésnél" />
            <label className="flex items-center gap-3 text-sm">
              <span className="text-muted">Hangerő</span>
              <input type="range" min={0} max={1} step={0.05} value={prefs.volume} onChange={(e) => setPrefs({ volume: Number(e.target.value) })} className="flex-1 accent-[var(--call)]" />
              <button className="btn btn-sm" onClick={() => (unlockAudio(), playSignalSound('CALL', prefs.volume))}>
                Teszt
              </button>
            </label>
            <Toggle on={prefs.popup} onChange={(v) => setPrefs({ popup: v })} label="Felugró értesítés a weboldalon" />
            <Toggle
              on={prefs.browserNotify}
              onChange={async (v) => {
                if (v && 'Notification' in window && Notification.permission !== 'granted') {
                  const p = await Notification.requestPermission();
                  if (p !== 'granted') return pushToast({ kind: 'error', title: 'Engedély megtagadva', body: 'A böngésző nem engedélyezte az értesítéseket.' });
                }
                setPrefs({ browserNotify: v });
              }}
              label="Rendszerértesítés (böngésző)"
            />
          </div>
        </Panel>

        <Panel title="Grafikon megjelenése és téma">
          <div className="space-y-3">
            <div className="seg">
              <button className={prefs.theme === 'dark' ? 'on' : ''} onClick={() => setPrefs({ theme: 'dark' })}>
                ☾ Sötét mód
              </button>
              <button className={prefs.theme === 'light' ? 'on' : ''} onClick={() => setPrefs({ theme: 'light' })}>
                ☀ Világos mód
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ['ema', 'EMA vonalak'],
                  ['bb', 'Bollinger Bands'],
                  ['volume', 'Forgalom'],
                  ['rsi', 'RSI panel'],
                  ['macd', 'MACD panel'],
                  ['markers', 'Jelzésnyilak'],
                ] as const
              ).map(([k, l]) => (
                <Toggle key={k} on={prefs.chart[k]} onChange={(v) => setPrefs({ chart: { ...prefs.chart, [k]: v } })} label={l} />
              ))}
            </div>
          </div>
        </Panel>
      </div>

      <div className="glass fixed inset-x-3 bottom-3 z-30 mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
        <span className="text-sm text-muted">{dirty ? 'Nem mentett módosítások' : 'Minden beállítás mentve'}</span>
        <div className="flex gap-2">
          <button className="btn btn-sm" onClick={() => setDraft({ ...DEFAULT_SETTINGS, markets: draft.markets })}>
            Alapértékek
          </button>
          <button className="btn btn-sm" disabled={!dirty} onClick={() => setDraft(settings)}>
            Elvetés
          </button>
          <button className="btn btn-start btn-sm" disabled={!dirty || saving} onClick={save}>
            Mentés
          </button>
        </div>
      </div>
    </div>
  );
}
