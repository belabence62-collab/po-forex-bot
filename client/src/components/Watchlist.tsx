// Figyelőlista piaconként + elemzési áttekintő.
import type { Market } from '@shared/types';
import { selectChart, serverNow, setPrefs, useStore } from '../lib/store';
import { fmtAgo, fmtPrice } from '../lib/format';
import { useTick } from './StatCards';
import { Empty, FEED_LABEL, FeedDot, Panel, StrengthBar } from './ui';

export function Watchlist() {
  useTick(1000);
  const tab = useStore((s) => s.prefs.watchTab);
  const instruments = useStore((s) => s.instruments);
  const prices = useStore((s) => s.prices);
  const analysis = useStore((s) => s.analysis);
  const status = useStore((s) => s.status);
  const chartId = useStore((s) => s.chart.instrumentId);
  const settings = useStore((s) => s.settings);
  const feed = status?.feeds.find((f) => f.market === tab);
  const list = instruments.filter((i) => i.market === tab && i.enabled);
  const tf = settings?.analysisTimeframes[0] ?? 1;

  return (
    <Panel
      title="Piacfigyelő"
      bodyClass="p-0"
      right={
        <div className="seg [&>button]:!px-2">
          {(['forex', 'otc', 'crypto'] as Market[]).map((m) => (
            <button key={m} className={tab === m ? 'on' : ''} onClick={() => setPrefs({ watchTab: m })}>
              {m.toUpperCase()}
            </button>
          ))}
        </div>
      }
    >
      {feed && (
        <div className="flex items-start gap-2 border-b border-line px-4 py-2 text-[0.7rem] text-muted">
          <span className="mt-1">
            <FeedDot state={feed.state} />
          </span>
          <div className="min-w-0">
            <b className="text-fg">{feed.providerName}</b> · {FEED_LABEL[feed.state]}
            <div className="line-clamp-2">{feed.message}</div>
          </div>
        </div>
      )}
      {tab === 'otc' && feed?.state === 'not_configured' && (
        <div className="m-3 rounded-xl border p-3 text-xs" style={{ borderColor: 'color-mix(in srgb, var(--warn) 45%, transparent)', background: 'color-mix(in srgb, var(--warn) 8%, transparent)' }}>
          <b style={{ color: 'var(--warn)' }}>Nincs valódi OTC adatkapcsolat.</b> Az OTC árak a bróker saját árai; a rendszer nem helyettesíti őket valódi Forex árfolyammal, ezért OTC grafikon és
          jelzés nem készül. Egyedi, engedélyezett OTC forrás az Adatforrások menüben leírtak szerint köthető be.
        </div>
      )}
      <div className="scroll-thin max-h-[560px] overflow-y-auto">
        {!list.length && <Empty>Nincs engedélyezett instrumentum ezen a piacon.</Empty>}
        {list.map((i) => {
          const p = prices[i.id];
          const a = analysis[`${i.id}|${tf}`];
          const fresh = p && p.source !== 'előzmény' && serverNow() - p.time < 90000;
          const aColor = !a ? 'var(--idle)' : a.state === 'ok' ? (a.direction === 'CALL' ? 'var(--call)' : 'var(--put)') : a.state === 'no_entry' ? 'var(--warn)' : 'var(--idle)';
          return (
            <button
              key={i.id}
              onClick={() => selectChart(i.id)}
              className={`flex w-full cursor-pointer items-center gap-3 border-b border-line px-4 py-2.5 text-left transition hover:bg-[color-mix(in_srgb,var(--fg)_4%,transparent)] ${
                chartId === i.id ? 'bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] shadow-[inset_3px_0_0_var(--accent)]' : ''
              }`}
            >
              <span className="dot" style={{ background: fresh ? 'var(--call)' : 'var(--idle)', boxShadow: fresh ? '0 0 8px var(--call)' : undefined }} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-bold">{i.symbol}</span>
                  <span className="num text-sm font-bold">{fmtPrice(i.market, i.symbol, p?.price)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[0.68rem] text-muted">
                  <span className="truncate">{p ? `${p.source} · ${fmtAgo(p.time, serverNow())}` : 'nincs adat'}</span>
                  {p?.changePct != null && (
                    <span className="num font-semibold" style={{ color: p.changePct >= 0 ? 'var(--call)' : 'var(--put)' }}>
                      {p.changePct >= 0 ? '+' : ''}
                      {p.changePct.toFixed(2)}%
                    </span>
                  )}
                </div>
                {a && (
                  <div className="mt-1 flex items-center gap-2 text-[0.65rem]">
                    <span className="w-10 font-bold" style={{ color: aColor }}>
                      {a.direction ?? '—'}
                    </span>
                    <StrengthBar value={a.strength} dir={a.direction} />
                    <span className="num w-8 text-right">{a.strength}%</span>
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

const STATE_LABEL: Record<string, string> = {
  ok: 'Jelzés',
  no_entry: 'Nincs belépő',
  insufficient_data: 'Kevés adat',
  stale_data: 'Nincs friss adat',
  filtered: 'Szűrve',
  cooldown: 'Várakozás',
};

export function AnalysisOverview() {
  useTick(2000);
  const analysis = useStore((s) => s.analysis);
  const instruments = useStore((s) => s.instruments);
  const running = useStore((s) => s.status?.engine.running);
  const rows = Object.values(analysis)
    .filter((a) => instruments.find((i) => i.id === a.instrumentId)?.enabled)
    .sort((a, b) => b.strength - a.strength);
  return (
    <Panel title="AI elemzési áttekintés" right={<span className="text-[0.7rem] text-muted">Utolsó lezárt gyertyák alapján</span>} bodyClass="p-0">
      {!rows.length ? (
        <Empty>{running ? 'Az első elemzés a következő gyertyazáráskor készül el…' : 'Indítsd el a piacfigyelést (START) az elemzéshez.'}</Empty>
      ) : (
        <div className="scroll-thin max-h-[360px] overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Instrumentum</th>
                <th>TF</th>
                <th>Állapot</th>
                <th>Irány</th>
                <th>Erősség</th>
                <th>CALL / PUT pont</th>
                <th>Megerősítés</th>
                <th>Megjegyzés</th>
                <th>Idő</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={`${a.instrumentId}|${a.timeframe}`} className="cursor-pointer" onClick={() => selectChart(a.instrumentId, a.timeframe)}>
                  <td className="font-bold">{a.instrumentId.split(':')[1]}</td>
                  <td>M{a.timeframe}</td>
                  <td style={{ color: a.state === 'ok' ? 'var(--call)' : a.state === 'no_entry' ? 'var(--warn)' : 'var(--muted)' }}>{STATE_LABEL[a.state]}</td>
                  <td className="font-bold" style={{ color: a.direction === 'CALL' ? 'var(--call)' : a.direction === 'PUT' ? 'var(--put)' : 'var(--muted)' }}>
                    {a.direction ?? '—'}
                  </td>
                  <td className="num">{a.strength}%</td>
                  <td className="num">
                    {a.callScore} / {a.putScore}
                  </td>
                  <td className="num">
                    {a.confirmations}/{a.totalChecks}
                  </td>
                  <td className="max-w-[280px] truncate text-muted" title={a.message}>
                    {a.message}
                  </td>
                  <td className="num text-muted">{new Date(a.time).toLocaleTimeString('hu-HU')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
