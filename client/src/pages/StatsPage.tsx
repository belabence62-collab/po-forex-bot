import type { StatBucket } from '@shared/types';
import { pct } from '../lib/format';
import { useStore } from '../lib/store';
import { Empty, Panel } from '../components/ui';

const PERIODS = [
  ['today', 'Napi'],
  ['week', 'Heti'],
  ['month', 'Havi'],
  ['all', 'Összes'],
] as const;

function Ring({ value }: { value: number | null }) {
  const v = value ?? 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  const color = value == null ? 'var(--idle)' : v >= 55 ? 'var(--call)' : v >= 45 ? 'var(--warn)' : 'var(--put)';
  return (
    <svg viewBox="0 0 80 80" className="h-20 w-20">
      <circle cx="40" cy="40" r={r} fill="none" stroke="var(--line)" strokeWidth="7" />
      <circle cx="40" cy="40" r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 40 40)" style={{ filter: `drop-shadow(0 0 6px ${color})`, transition: 'stroke-dasharray .6s' }} />
      <text x="40" y="45" textAnchor="middle" fontSize="15" fontWeight="800" fill="var(--fg)" className="num">
        {value == null ? '—' : `${Math.round(v)}%`}
      </text>
    </svg>
  );
}

function BucketCard({ title, b }: { title: string; b: StatBucket }) {
  return (
    <div className="glass flex items-center gap-4 p-4">
      <Ring value={b.winRate} />
      <div className="min-w-0 text-sm">
        <div className="text-[0.7rem] font-bold uppercase tracking-[0.1em] text-muted">{title}</div>
        <div className="num mt-1">
          <b className="text-call">{b.wins}</b> sikeres · <b className="text-put">{b.losses}</b> sikertelen
        </div>
        <div className="num text-xs text-muted">
          {b.draws} döntetlen · {b.expired} lejárt · {b.active} aktív · {b.total} összes
        </div>
      </div>
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: [string, Record<string, StatBucket>][] }) {
  return (
    <Panel title={title} bodyClass="p-0">
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th></th>
              {PERIODS.map(([, l]) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, b]) => (
              <tr key={label}>
                <td className="font-bold">{label}</td>
                {PERIODS.map(([k]) => (
                  <td key={k} className="num">
                    <b style={{ color: b[k].winRate == null ? 'var(--muted)' : b[k].winRate! >= 50 ? 'var(--call)' : 'var(--put)' }}>{pct(b[k].winRate)}</b>
                    <span className="text-muted">
                      {' '}
                      ({b[k].wins}/{b[k].wins + b[k].losses}) · össz. {b[k].total}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function StatsPage() {
  const stats = useStore((s) => s.stats);
  if (!stats) return <Empty>Statisztika betöltése…</Empty>;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {PERIODS.map(([k, l]) => (
          <BucketCard key={k} title={`${l} találati arány`} b={stats.periods[k]} />
        ))}
      </div>
      <Breakdown
        title="Piacok szerint"
        rows={[
          ['Forex', stats.byMarket.forex],
          ['OTC Forex', stats.byMarket.otc],
          ['Crypto', stats.byMarket.crypto],
        ]}
      />
      <Breakdown
        title="Lejárat szerint"
        rows={[
          ['M1 (1 perc)', stats.byExpiry['1']],
          ['M2 (2 perc)', stats.byExpiry['2']],
          ['M3 (3 perc)', stats.byExpiry['3']],
        ]}
      />
      <div className="glass p-4 text-xs text-muted">
        A találati arány <b className="text-fg">kizárólag ténylegesen ellenőrzött</b> (sikeres + sikertelen) jelzésekből számolódik. Az aktív, a döntetlen és a „Lejárt (nem
        ellenőrizhető)” jelzések nem számítanak bele. Egy jelzés akkor „Lejárt”, ha a lejárat pillanatában nem állt rendelkezésre megbízható árfolyamadat. A napi / heti / havi
        időszakok a szerver helyi ideje szerint számolódnak (a hét hétfőn kezdődik).
      </div>
    </div>
  );
}
