// Jelzéspanel, jelzéskártya, részletes jelzés-ablak és felugró értesítések.
import type { Signal } from '@shared/types';
import { dismissToast, selectChart, serverNow, setState, useStore } from '../lib/store';
import { STATUS_LABEL, TREND_LABEL, fmtCountdown, fmtDateTime, fmtPrice, fmtTime } from '../lib/format';
import { useTick } from './StatCards';
import { DirBadge, Empty, MarketBadge, Panel, StrengthBar } from './ui';

const STATUS_COLOR: Record<Signal['status'], string> = {
  active: 'var(--warn)',
  win: 'var(--call)',
  loss: 'var(--put)',
  draw: 'var(--accent)',
  expired: 'var(--idle)',
};

export function StatusBadge({ status }: { status: Signal['status'] }) {
  const c = STATUS_COLOR[status];
  return (
    <span className="chip" style={{ color: c, borderColor: `color-mix(in srgb, ${c} 45%, transparent)` }}>
      {status === 'active' && <span className="dot dot-live" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />}
      {STATUS_LABEL[status]}
    </span>
  );
}

export function SignalCard({ s, compact = false }: { s: Signal; compact?: boolean }) {
  const price = useStore((st) => st.prices[s.instrumentId]);
  const now = serverNow();
  const left = (s.expiryTime - now) / 1000;
  const c = s.direction === 'CALL' ? 'var(--call)' : 'var(--put)';
  const winning = price && s.status === 'active' ? (s.direction === 'CALL' ? price.price > s.entryPrice : price.price < s.entryPrice) : null;
  return (
    <button
      onClick={() => setState({ selectedSignal: s })}
      className={`anim-in w-full cursor-pointer rounded-xl border p-3 text-left transition hover:brightness-110 ${s.status === 'active' ? (s.direction === 'CALL' ? 'glow-call' : 'glow-put') : ''}`}
      style={{ borderColor: `color-mix(in srgb, ${c} ${s.status === 'active' ? 55 : 25}%, transparent)`, background: `color-mix(in srgb, ${c} ${s.status === 'active' ? 9 : 4}%, transparent)` }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <DirBadge dir={s.direction} />
          <span className="truncate font-bold">{s.symbol}</span>
          {!compact && <MarketBadge market={s.market} />}
        </div>
        <StatusBadge status={s.status} />
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-[0.7rem]">
        <div>
          <div className="text-muted">Belépő</div>
          <div className="num font-bold">{fmtPrice(s.market, s.symbol, s.entryPrice)}</div>
        </div>
        <div>
          <div className="text-muted">{s.status === 'active' ? 'Lejárat' : 'Lejárati ár'}</div>
          <div className="num font-bold">
            {s.status === 'active' ? <span style={{ color: 'var(--warn)' }}>{fmtCountdown(left)}</span> : fmtPrice(s.market, s.symbol, s.closePrice)}
          </div>
        </div>
        <div>
          <div className="text-muted">Idő · M{s.timeframe}</div>
          <div className="num font-bold">
            {fmtTime(s.entryTime)} · {s.expiryMin}p
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 text-[0.7rem]">
        <span className="text-muted">Erősség</span>
        <StrengthBar value={s.strength} dir={s.direction} />
        <span className="num font-bold">{s.strength}%</span>
      </div>
      {winning != null && (
        <div className="mt-1.5 text-[0.7rem] font-semibold" style={{ color: winning ? 'var(--call)' : 'var(--put)' }}>
          Jelenlegi állás: {winning ? 'nyerő oldalon' : 'vesztő oldalon'} ({fmtPrice(s.market, s.symbol, price!.price)})
        </div>
      )}
    </button>
  );
}

export function SignalsPanel() {
  useTick(500);
  const signals = useStore((s) => s.signals);
  const status = useStore((s) => s.status);
  const analysis = useStore((s) => s.analysis);
  const active = signals.filter((s) => s.status === 'active');
  const recent = signals.filter((s) => s.status !== 'active').slice(0, 8);
  const running = !!status?.engine.running;
  const best = Object.values(analysis)
    .filter((a) => serverNow() - a.time < 5 * 60000 && a.direction)
    .sort((a, b) => b.strength - a.strength)[0];

  let stateColor = 'var(--idle)';
  let stateText = 'A piacfigyelés áll – nyomd meg a START gombot.';
  if (running && status?.engine.state === 'analyzing') {
    stateColor = 'var(--warn)';
    stateText = 'Elemzés folyamatban…';
  } else if (running) {
    stateColor = 'var(--idle)';
    stateText = status?.engine.message ?? 'Várakozás…';
  }

  return (
    <Panel
      title="AI jelzések"
      right={
        <span className="chip" style={{ color: active.length ? 'var(--warn)' : 'var(--muted)' }}>
          {active.length} aktív
        </span>
      }
      bodyClass="p-3 space-y-3"
    >
      {active.length ? (
        <div className="scroll-thin max-h-[640px] space-y-2 overflow-y-auto pr-1">
          {active.map((s) => (
            <SignalCard key={s.id} s={s} />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-line p-4 text-center" style={{ background: `color-mix(in srgb, ${stateColor} 8%, transparent)` }}>
          <div className={`mx-auto mb-2 h-3 w-3 rounded-full ${running ? 'animate-pulse' : ''}`} style={{ background: stateColor, boxShadow: `0 0 12px ${stateColor}` }} />
          <div className="font-bold" style={{ color: 'var(--fg)' }}>
            Jelenleg nincs megfelelő belépési lehetőség.
          </div>
          <div className="mt-1 text-xs" style={{ color: stateColor }}>
            {stateText}
          </div>
          {best && running && (
            <div className="mt-2 text-[0.7rem] text-muted">
              Legerősebb jelölt: {best.instrumentId.split(':')[1]} {best.direction} {best.strength}% – {best.message}
            </div>
          )}
        </div>
      )}
      <div>
        <div className="mb-2 text-[0.65rem] font-bold uppercase tracking-[0.1em] text-muted">Legutóbbi jelzések</div>
        {recent.length ? (
          <div className="scroll-thin max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {recent.map((s) => (
              <SignalCard key={s.id} s={s} />
            ))}
          </div>
        ) : (
          <Empty>Még nincs lezárt jelzés.</Empty>
        )}
      </div>
    </Panel>
  );
}

export function SignalModal() {
  const s = useStore((st) => st.selectedSignal);
  useTick(500);
  if (!s) return null;
  const close = () => setState({ selectedSignal: null });
  const left = (s.expiryTime - serverNow()) / 1000;
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={close}>
      <div className="glass anim-in max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-b-none sm:rounded-2xl" style={{ background: 'var(--panel-solid)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b border-line p-4">
          <div className="flex flex-wrap items-center gap-2">
            <DirBadge dir={s.direction} size="lg" />
            <span className="text-xl font-extrabold">{s.symbol}</span>
            <MarketBadge market={s.market} />
            <StatusBadge status={s.status} />
          </div>
          <button className="btn btn-sm" onClick={close}>
            ✕
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 p-4 text-sm sm:grid-cols-4">
          {[
            ['Belépési árfolyam', fmtPrice(s.market, s.symbol, s.entryPrice)],
            ['Jelzés időpontja', fmtDateTime(s.entryTime)],
            ['Lejárati idő', `${s.expiryMin} perc (${fmtTime(s.expiryTime)})`],
            [s.status === 'active' ? 'Hátralévő idő' : 'Lejárati ár', s.status === 'active' ? fmtCountdown(left) : fmtPrice(s.market, s.symbol, s.closePrice)],
            ['Elemzés erőssége', `${s.strength}%`],
            ['Megerősítések', `${s.confirmations} / ${s.totalChecks}`],
            ['Trendirány', TREND_LABEL[s.trend]],
            ['Időtáv · Forrás', `M${s.timeframe} · ${s.source}`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-line p-2.5">
              <div className="text-[0.65rem] uppercase tracking-wider text-muted">{k}</div>
              <div className="num mt-0.5 font-bold">{v}</div>
            </div>
          ))}
        </div>
        <div className="px-4">
          <div className="mb-2 text-[0.7rem] font-bold uppercase tracking-[0.1em] text-muted">Indoklás</div>
          <ul className="space-y-1 text-sm">
            {s.reasons.map((r, i) => (
              <li key={i} className="flex gap-2">
                <span style={{ color: s.direction === 'CALL' ? 'var(--call)' : 'var(--put)' }}>›</span>
                {r}
              </li>
            ))}
          </ul>
        </div>
        <div className="p-4">
          <div className="mb-2 text-[0.7rem] font-bold uppercase tracking-[0.1em] text-muted">Indikátorok megerősítése</div>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Indikátor</th>
                  <th>Szavazat</th>
                  <th>Súly</th>
                  <th>Részletek</th>
                </tr>
              </thead>
              <tbody>
                {s.indicators.map((v) => (
                  <tr key={v.key}>
                    <td className="font-semibold">{v.name}</td>
                    <td style={{ color: v.vote === 'CALL' ? 'var(--call)' : v.vote === 'PUT' ? 'var(--put)' : 'var(--muted)' }} className="font-bold">
                      {v.vote === 'NEUTRAL' ? 'Semleges' : v.vote}
                    </td>
                    <td className="num">{v.weight || '—'}</td>
                    <td className="whitespace-normal text-muted">{v.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              className="btn btn-sm"
              onClick={() => {
                selectChart(s.instrumentId, s.timeframe);
                close();
                location.hash = 'dashboard';
              }}
            >
              Megnyitás a grafikonon
            </button>
          </div>
          <p className="mt-3 text-[0.7rem] text-muted">
            A jelzés technikai elemzésen alapuló lehetőség, nem befektetési tanács. Az eredmény a lejárat pillanatában érvényes, az adatforrásból származó árfolyam alapján kerül
            ellenőrzésre; ez eltérhet a Pocket Option által mutatott ártól.
          </p>
        </div>
      </div>
    </div>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed right-3 top-3 z-[80] flex w-[min(380px,calc(100vw-24px))] flex-col gap-2">
      {toasts.map((t) => {
        const c =
          t.kind === 'CALL' || t.kind === 'win' ? 'var(--call)' : t.kind === 'PUT' || t.kind === 'loss' || t.kind === 'error' ? 'var(--put)' : 'var(--accent)';
        const big = t.kind === 'CALL' || t.kind === 'PUT';
        return (
          <div
            key={t.id}
            className={`glass anim-in pointer-events-auto cursor-pointer overflow-hidden ${big ? (t.kind === 'CALL' ? 'glow-call' : 'glow-put') : ''}`}
            style={{ borderColor: `color-mix(in srgb, ${c} 60%, transparent)`, background: 'var(--panel-solid)' }}
            onClick={() => {
              if (t.signal) setState({ selectedSignal: t.signal });
              dismissToast(t.id);
            }}
          >
            <div className="h-1" style={{ background: c, boxShadow: `0 0 12px ${c}` }} />
            <div className="flex items-start gap-3 p-3">
              {big && <div className="text-3xl font-black" style={{ color: c }}>{t.kind === 'CALL' ? '▲' : '▼'}</div>}
              <div className="min-w-0">
                <div className="font-extrabold" style={{ color: big ? c : 'var(--fg)' }}>
                  {t.title}
                </div>
                <div className="text-xs text-muted">{t.body}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
