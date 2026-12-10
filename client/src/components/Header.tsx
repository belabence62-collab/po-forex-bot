import { useEffect, useState } from 'react';
import type { Market } from '@shared/types';
import { api } from '../lib/api';
import { goto, pushToast, serverNow, setPrefs, useStore, type Page } from '../lib/store';
import { unlockAudio } from '../lib/sound';
import { FeedDot } from './ui';

const NAV: { id: Page; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Vezérlőpult', icon: '◈' },
  { id: 'signals', label: 'Jelzések', icon: '⚡' },
  { id: 'stats', label: 'Statisztika', icon: '▤' },
  { id: 'markets', label: 'Piacok', icon: '◎' },
  { id: 'settings', label: 'Beállítások', icon: '⚙' },
  { id: 'sources', label: 'Adatforrások', icon: '⇅' },
];

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <img src="/logo.svg" alt="" className="h-10 w-10 drop-shadow-[0_0_12px_rgba(0,245,155,0.35)]" />
      <div className="leading-tight">
        <div className="text-[0.62rem] font-bold tracking-[0.28em] text-muted">POCKET OPTION</div>
        <div className="text-lg font-black tracking-wide">
          <span className="neon-text">AI SIGNAL</span> <span className="text-fg">PRO</span>
        </div>
        {!compact && <div className="hidden text-[0.6rem] tracking-[0.18em] text-muted sm:block">AI KERESKEDÉSI TERMINÁL</div>}
      </div>
    </div>
  );
}

function Clock() {
  const [, setT] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setT((x) => x + 1), 1000);
    return () => clearInterval(i);
  }, []);
  return <span className="num text-sm text-muted">{new Date(serverNow()).toLocaleTimeString('hu-HU')}</span>;
}

export function EngineControls() {
  const status = useStore((s) => s.status);
  const settings = useStore((s) => s.settings);
  const [busy, setBusy] = useState(false);
  const running = !!status?.engine.running;
  const [markets, setMarkets] = useState<Record<Market, boolean>>({ forex: true, otc: true, crypto: true });

  useEffect(() => {
    if (running && status) setMarkets(status.engine.markets);
    else if (settings) setMarkets(settings.markets);
  }, [running, settings, status?.engine.markets.forex, status?.engine.markets.otc, status?.engine.markets.crypto]);

  const all = markets.forex && markets.otc && markets.crypto;
  const toggle = (m: Market) => setMarkets((x) => ({ ...x, [m]: !x[m] }));

  async function startStop() {
    unlockAudio();
    setBusy(true);
    try {
      if (running) await api.stop();
      else {
        if (!Object.values(markets).some(Boolean)) throw new Error('Válassz legalább egy piacot');
        await api.start(markets);
      }
    } catch (e: any) {
      pushToast({ kind: 'error', title: 'Művelet sikertelen', body: e.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="seg" aria-label="Figyelt piacok">
        <button className={markets.forex && !all ? 'on' : ''} disabled={running} onClick={() => setMarkets({ forex: true, otc: false, crypto: false })}>
          Csak Forex
        </button>
        <button className={markets.otc && !all ? 'on' : ''} disabled={running} onClick={() => setMarkets({ forex: false, otc: true, crypto: false })}>
          Csak OTC
        </button>
        <button className={markets.crypto && !all ? 'on' : ''} disabled={running} onClick={() => setMarkets({ forex: false, otc: false, crypto: true })}>
          Csak Crypto
        </button>
        <button className={all ? 'on' : ''} disabled={running} onClick={() => setMarkets({ forex: true, otc: true, crypto: true })}>
          Mindhárom
        </button>
      </div>
      {!all && (
        <div className="flex gap-1 text-[0.7rem] text-muted">
          {(['forex', 'otc', 'crypto'] as Market[]).map((m) => (
            <label key={m} className="flex cursor-pointer items-center gap-1">
              <input type="checkbox" checked={markets[m]} disabled={running} onChange={() => toggle(m)} className="accent-[var(--call)]" />
              {m.toUpperCase()}
            </label>
          ))}
        </div>
      )}
      <button className={`btn ${running ? 'btn-stop' : 'btn-start'} min-w-[110px]`} disabled={busy || !status} onClick={startStop}>
        {running ? '■ STOP' : '▶ START'}
      </button>
    </div>
  );
}

export function Header() {
  const page = useStore((s) => s.page);
  const wsState = useStore((s) => s.wsState);
  const status = useStore((s) => s.status);
  const prefs = useStore((s) => s.prefs);

  const feedsLive = status?.feeds.filter((f) => f.state === 'connected').length ?? 0;
  const feedsTotal = status?.feeds.filter((f) => f.state !== 'not_configured').length ?? 0;
  const dataState = wsState !== 'open' ? 'disconnected' : feedsLive === 0 ? (feedsTotal ? 'connecting' : 'not_configured') : feedsLive < feedsTotal ? 'degraded' : 'connected';

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-[color-mix(in_srgb,var(--bg)_78%,transparent)] backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-3 px-3 py-2.5 sm:px-5">
        <button onClick={() => goto('dashboard')} className="cursor-pointer">
          <Logo />
        </button>
        <div className="order-3 flex w-full items-center justify-between gap-3 lg:order-2 lg:w-auto">
          <div className="flex items-center gap-3 text-xs">
            <span className="chip" title="Szerver kapcsolat">
              <FeedDot state={wsState === 'open' ? 'connected' : wsState === 'connecting' ? 'connecting' : 'disconnected'} />
              Szerver
            </span>
            <span className="chip" title="Piaci adatkapcsolatok">
              <FeedDot state={dataState as any} />
              Adat {feedsLive}/{feedsTotal || 0}
            </span>
            <span className="chip" title="AI elemzőmotor">
              <span className={`dot ${status?.engine.running ? 'dot-live' : ''}`} style={status?.engine.running ? undefined : { background: 'var(--idle)' }} />
              AI {status?.engine.running ? 'FUT' : 'ÁLL'}
            </span>
            <span className="hidden sm:inline">
              <Clock />
            </span>
          </div>
        </div>
        <div className="order-2 flex items-center gap-2 lg:order-3">
          <button
            className="btn btn-ghost btn-sm"
            title={prefs.sound ? 'Hang kikapcsolása' : 'Hang bekapcsolása'}
            onClick={() => {
              unlockAudio();
              setPrefs({ sound: !prefs.sound });
            }}
          >
            {prefs.sound ? '🔊' : '🔇'}
          </button>
          <button className="btn btn-ghost btn-sm" title="Világos / sötét mód" onClick={() => setPrefs({ theme: prefs.theme === 'dark' ? 'light' : 'dark' })}>
            {prefs.theme === 'dark' ? '☀' : '☾'}
          </button>
        </div>
      </div>
      <nav className="scroll-thin mx-auto flex max-w-[1800px] gap-1 overflow-x-auto px-3 pb-2 sm:px-5">
        {NAV.map((n) => (
          <button
            key={n.id}
            onClick={() => goto(n.id)}
            className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8rem] font-semibold transition ${
              page === n.id ? 'bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-fg shadow-[inset_0_-2px_0_var(--accent)]' : 'text-muted hover:text-fg'
            }`}
          >
            <span className="opacity-80">{n.icon}</span>
            {n.label}
          </button>
        ))}
      </nav>
    </header>
  );
}
