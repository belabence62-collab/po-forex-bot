import { useEffect, useState } from 'react';
import { serverNow, useStore } from '../lib/store';
import { fmtAgo, fmtCountdown, fmtTime, pct } from '../lib/format';

function Card({ label, value, sub, color, pulse }: { label: string; value: React.ReactNode; sub?: React.ReactNode; color?: string; pulse?: boolean }) {
  return (
    <div className={`glass relative overflow-hidden px-4 py-3 ${pulse ? 'scanline' : ''}`}>
      <div className="text-[0.65rem] font-bold uppercase tracking-[0.1em] text-muted">{label}</div>
      <div className="num mt-1 text-2xl font-extrabold" style={{ color: color ?? 'var(--fg)' }}>
        {value}
      </div>
      {sub && <div className="mt-0.5 truncate text-[0.7rem] text-muted">{sub}</div>}
      <div className="pointer-events-none absolute -right-6 -top-6 h-16 w-16 rounded-full opacity-20 blur-2xl" style={{ background: color ?? 'var(--accent)' }} />
    </div>
  );
}

export function useTick(ms = 250) {
  const [, setT] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setT((x) => x + 1), ms);
    return () => clearInterval(i);
  }, [ms]);
}

export function NextCandle({ tf }: { tf: number }) {
  useTick(250);
  const now = serverNow() / 1000;
  const len = tf * 60;
  const left = len - (now % len);
  const pctLeft = (left / len) * 100;
  return (
    <div>
      <div className="num text-2xl font-extrabold" style={{ color: left <= 5 ? 'var(--warn)' : 'var(--accent)' }}>
        {fmtCountdown(left)}
      </div>
      <div className="mt-1 h-1 w-full overflow-hidden rounded bg-[color-mix(in_srgb,var(--fg)_8%,transparent)]">
        <div className="h-full bg-accent transition-[width] duration-200" style={{ width: `${100 - pctLeft}%` }} />
      </div>
    </div>
  );
}

export function StatCards() {
  const status = useStore((s) => s.status);
  const stats = useStore((s) => s.stats);
  const tf = useStore((s) => s.chart.tf);
  useTick(1000);
  const st = stats?.periods;
  const engine = status?.engine;
  const engineColor = !engine?.running ? 'var(--idle)' : engine.state === 'analyzing' ? 'var(--call)' : 'var(--warn)';
  const engineLabel = !engine?.running ? 'ÁLL' : engine.state === 'analyzing' ? 'ELEMEZ' : engine.state === 'waiting_data' ? 'VÁR ADATRA' : 'TÉTLEN';
  const live = status?.feeds.filter((f) => f.state === 'connected' || f.state === 'degraded').length ?? 0;

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
      <Card
        label="Élő piaci állapot"
        value={<span className="text-base">{status ? `Forex: ${status.marketHours.forex.open ? 'Nyitva' : 'Zárva'}` : '—'}</span>}
        sub={status ? `Crypto: 24/7 · OTC: ${status.feeds.find((f) => f.market === 'otc')?.state === 'connected' ? 'Élő' : 'Nincs adat'}` : ''}
        color={status?.marketHours.forex.open ? 'var(--call)' : 'var(--warn)'}
      />
      <Card
        label="Adatkapcsolat"
        value={`${live}/${status?.feeds.length ?? 3}`}
        sub={status?.feeds.map((f) => `${f.market.toUpperCase()}: ${f.state === 'connected' ? '✓' : f.state === 'not_configured' ? '–' : '!'}`).join(' · ')}
        color={live ? 'var(--call)' : 'var(--put)'}
      />
      <Card label="Aktív piacok" value={status?.activeMarkets ?? 0} sub="Friss élő adattal" color="var(--accent)" />
      <Card label="Figyelt instrumentumok" value={status?.instrumentsEnabled ?? 0} sub={`${status?.instrumentsLive ?? 0} élő adattal · ${status?.instrumentsTotal ?? 0} összesen`} />
      <Card label="Aktív jelzések" value={status?.activeSignals ?? 0} color={status?.activeSignals ? 'var(--warn)' : undefined} sub="Lejáratra váró" />
      <Card label="AI elemzőmotor" value={<span className="text-lg">{engineLabel}</span>} sub={engine?.message} color={engineColor} pulse={engine?.state === 'analyzing'} />
      <Card label="Napi sikeres" value={st?.today.wins ?? 0} color="var(--call)" sub={`Döntetlen: ${st?.today.draws ?? 0}`} />
      <Card label="Napi sikertelen" value={st?.today.losses ?? 0} color="var(--put)" sub={`Lejárt (nem ellenőrizhető): ${st?.today.expired ?? 0}`} />
      <Card label="Heti találati arány" value={pct(st?.week.winRate)} sub={`${st?.week.wins ?? 0} / ${(st?.week.wins ?? 0) + (st?.week.losses ?? 0)} ellenőrzött`} color="var(--accent)" />
      <Card label="Havi találati arány" value={pct(st?.month.winRate)} sub={`${st?.month.wins ?? 0} / ${(st?.month.wins ?? 0) + (st?.month.losses ?? 0)} ellenőrzött`} color="var(--accent)" />
      <div className="glass px-4 py-3">
        <div className="text-[0.65rem] font-bold uppercase tracking-[0.1em] text-muted">Következő gyertya (M{tf})</div>
        <div className="mt-1">
          <NextCandle tf={tf} />
        </div>
      </div>
      <Card label="Utolsó frissítés" value={<span className="text-lg">{fmtTime(status?.lastUpdateAt ?? null)}</span>} sub={status?.lastUpdateAt ? `${fmtAgo(status.lastUpdateAt, serverNow())} ezelőtt` : 'Még nem érkezett adat'} />
    </div>
  );
}
