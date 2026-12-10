import { useEffect, useState } from 'react';
import type { Market, Signal, SignalStatus } from '@shared/types';
import { api } from '../lib/api';
import { STATUS_LABEL, fmtDateTime, fmtPrice } from '../lib/format';
import { setState, useStore } from '../lib/store';
import { StatusBadge } from '../components/Signals';
import { DirBadge, Empty, MarketBadge, Panel } from '../components/ui';

const PAGE = 50;

export function SignalsPage() {
  const live = useStore((s) => s.signals);
  const [market, setMarket] = useState<Market | ''>('');
  const [status, setStatus] = useState<SignalStatus | ''>('');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ items: Signal[]; total: number }>({ items: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .signals({ limit: PAGE, offset: page * PAGE, market: market || undefined, status: status || undefined })
      .then((r) => {
        setData(r);
        setError(null);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [market, status, page, live.length, live.filter((s) => s.status !== 'active').length]);

  const pages = Math.max(1, Math.ceil(data.total / PAGE));
  return (
    <Panel
      title={`Jelzésnapló (${data.total})`}
      bodyClass="p-0"
      right={
        <div className="flex flex-wrap gap-2">
          <select className="select" value={market} onChange={(e) => (setPage(0), setMarket(e.target.value as Market | ''))}>
            <option value="">Minden piac</option>
            <option value="forex">Forex</option>
            <option value="otc">OTC</option>
            <option value="crypto">Crypto</option>
          </select>
          <select className="select" value={status} onChange={(e) => (setPage(0), setStatus(e.target.value as SignalStatus | ''))}>
            <option value="">Minden állapot</option>
            {(Object.keys(STATUS_LABEL) as SignalStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
      }
    >
      {error && <div className="p-4 text-sm text-put">{error}</div>}
      {!data.items.length && !loading ? (
        <Empty>Nincs a szűrésnek megfelelő jelzés.</Empty>
      ) : (
        <div className="scroll-thin overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Időpont</th>
                <th>Instrumentum</th>
                <th>Piac</th>
                <th>Irány</th>
                <th>TF</th>
                <th>Lejárat</th>
                <th>Belépő</th>
                <th>Lejárati ár</th>
                <th>Erősség</th>
                <th>Megerősítés</th>
                <th>Állapot</th>
                <th>Forrás</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id} className="cursor-pointer" onClick={() => setState({ selectedSignal: s })}>
                  <td className="num">{fmtDateTime(s.entryTime)}</td>
                  <td className="font-bold">{s.symbol}</td>
                  <td>
                    <MarketBadge market={s.market} />
                  </td>
                  <td>
                    <DirBadge dir={s.direction} />
                  </td>
                  <td>M{s.timeframe}</td>
                  <td>{s.expiryMin} perc</td>
                  <td className="num">{fmtPrice(s.market, s.symbol, s.entryPrice)}</td>
                  <td className="num">{fmtPrice(s.market, s.symbol, s.closePrice)}</td>
                  <td className="num">{s.strength}%</td>
                  <td className="num">
                    {s.confirmations}/{s.totalChecks}
                  </td>
                  <td>
                    <StatusBadge status={s.status} />
                  </td>
                  <td className="text-muted">{s.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs text-muted">
        <span>
          {page + 1}. oldal / {pages}
        </span>
        <div className="flex gap-2">
          <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            ‹ Előző
          </button>
          <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
            Következő ›
          </button>
        </div>
      </div>
    </Panel>
  );
}
