import { useState } from 'react';
import type { Market } from '@shared/types';
import { api } from '../lib/api';
import { fmtAgo, fmtPrice } from '../lib/format';
import { pushToast, selectChart, goto, useStore } from '../lib/store';
import { FEED_LABEL, FeedDot, Panel, Toggle } from '../components/ui';

const TITLES: Record<Market, string> = { forex: 'Valódi Forex', otc: 'OTC Forex', crypto: 'Kriptovaluták' };
const HINT: Record<Market, string> = { forex: 'pl. NZD/USD, EUR/CHF', otc: 'pl. NZD/USD OTC', crypto: 'pl. AVAX/USD, BNB/USD' };

function MarketBlock({ market }: { market: Market }) {
  const allInstruments = useStore((s) => s.instruments);
  const instruments = allInstruments.filter((i) => i.market === market);
  const prices = useStore((s) => s.prices);
  const feed = useStore((s) => s.status?.feeds.find((f) => f.market === market));
  const [sym, setSym] = useState('');
  const [busy, setBusy] = useState(false);

  async function add() {
    if (!sym.trim()) return;
    setBusy(true);
    try {
      const i = await api.addInstrument(market, sym);
      pushToast({ kind: 'info', title: 'Instrumentum hozzáadva', body: i.symbol });
      setSym('');
    } catch (e: any) {
      pushToast({ kind: 'error', title: 'Nem sikerült hozzáadni', body: e.message });
    } finally {
      setBusy(false);
    }
  }
  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e: any) {
      pushToast({ kind: 'error', title: 'Hiba', body: e.message });
    }
  }

  return (
    <Panel
      title={TITLES[market]}
      right={
        feed && (
          <span className="chip">
            <FeedDot state={feed.state} /> {feed.providerName} · {FEED_LABEL[feed.state]}
          </span>
        )
      }
      bodyClass="p-0"
    >
      {feed && <div className="border-b border-line px-4 py-2 text-[0.7rem] text-muted">{feed.disclaimer}</div>}
      <div className="divide-y divide-[var(--line)]">
        {instruments.map((i) => {
          const p = prices[i.id];
          return (
            <div key={i.id} className="flex items-center gap-3 px-4 py-2">
              <Toggle on={i.enabled} onChange={(v) => run(() => api.setInstrumentEnabled(i.id, v))} />
              <button
                className="min-w-0 flex-1 cursor-pointer text-left"
                onClick={() => {
                  selectChart(i.id);
                  goto('dashboard');
                }}
              >
                <div className="text-sm font-bold">
                  {i.symbol} {i.custom && <span className="chip ml-1 text-muted">egyéni</span>}
                </div>
                <div className="text-[0.68rem] text-muted">{p ? `${fmtPrice(i.market, i.symbol, p.price)} · ${p.source} · ${fmtAgo(p.time)} ezelőtt` : 'nincs adat'}</div>
              </button>
              {i.custom && (
                <button className="btn btn-sm" onClick={() => confirm(`Törlöd: ${i.symbol}?`) && run(() => api.removeInstrument(i.id))}>
                  Törlés
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex gap-2 border-t border-line p-3">
        <input className="input flex-1" placeholder={`Új instrumentum (${HINT[market]})`} value={sym} onChange={(e) => setSym(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="btn" disabled={busy || !sym.trim()} onClick={add}>
          + Hozzáadás
        </button>
      </div>
    </Panel>
  );
}

export function MarketsPage() {
  return (
    <div className="space-y-4">
      <div className="glass p-4 text-sm text-muted">
        Itt kezelheted a figyelt instrumentumokat. A kapcsolóval ki/be kapcsolhatod a figyelést; új instrumentum hozzáadásakor a rendszer ellenőrzi, hogy az adatforrás ismeri-e. Az
        <b className="text-fg"> OTC piac külön kezelt</b>: valódi Forex árfolyamot soha nem használ OTC-ként.
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <MarketBlock market="forex" />
        <MarketBlock market="otc" />
        <MarketBlock market="crypto" />
      </div>
    </div>
  );
}
