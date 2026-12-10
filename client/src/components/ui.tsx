import type { ReactNode } from 'react';
import type { FeedState, Market } from '@shared/types';

export function Panel({ title, right, children, className = '', bodyClass = 'p-4' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={`glass ${className}`}>
      {(title || right) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-[0.8rem] font-bold uppercase tracking-[0.08em] text-muted">{title}</h2>
          {right}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 ${disabled ? 'opacity-50' : ''}`}>
      <button type="button" role="switch" aria-checked={on} disabled={disabled} className={`toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />
      {label && <span className="text-sm">{label}</span>}
    </label>
  );
}

export const FEED_COLOR: Record<FeedState, string> = {
  connected: 'var(--call)',
  degraded: 'var(--warn)',
  connecting: 'var(--warn)',
  disconnected: 'var(--put)',
  error: 'var(--put)',
  not_configured: 'var(--idle)',
};

export const FEED_LABEL: Record<FeedState, string> = {
  connected: 'Élő',
  degraded: 'Korlátozott',
  connecting: 'Kapcsolódás…',
  disconnected: 'Megszakadt',
  error: 'Hiba',
  not_configured: 'Nincs adatkapcsolat',
};

export function FeedDot({ state }: { state: FeedState }) {
  return <span className={`dot ${state === 'connected' ? 'dot-live' : ''}`} style={state === 'connected' ? undefined : { background: FEED_COLOR[state] }} />;
}

export const MARKET_COLORS: Record<Market, string> = { forex: 'var(--accent)', otc: 'var(--warn)', crypto: '#b37bff' };

export function MarketBadge({ market }: { market: Market }) {
  return (
    <span className="chip" style={{ color: MARKET_COLORS[market], borderColor: `color-mix(in srgb, ${MARKET_COLORS[market]} 40%, transparent)` }}>
      {market.toUpperCase()}
    </span>
  );
}

export function DirBadge({ dir, size = 'sm' }: { dir: 'CALL' | 'PUT'; size?: 'sm' | 'lg' }) {
  const c = dir === 'CALL' ? 'var(--call)' : 'var(--put)';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg font-extrabold tracking-wide ${size === 'lg' ? 'px-3 py-1 text-base' : 'px-2 py-0.5 text-xs'}`}
      style={{ color: c, background: `color-mix(in srgb, ${c} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${c} 45%, transparent)` }}
    >
      {dir === 'CALL' ? '▲' : '▼'} {dir}
    </span>
  );
}

export function StrengthBar({ value, dir }: { value: number; dir?: 'CALL' | 'PUT' | null }) {
  const c = dir === 'PUT' ? 'var(--put)' : dir === 'CALL' ? 'var(--call)' : 'var(--accent)';
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--fg)_8%,transparent)]">
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: c, boxShadow: `0 0 10px ${c}` }} />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center text-sm text-muted">{children}</div>;
}
