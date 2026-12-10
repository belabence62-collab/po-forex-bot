import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { fmtAgo } from '../lib/format';
import { useStore } from '../lib/store';
import { FEED_LABEL, FeedDot, MarketBadge, Panel } from '../components/ui';

export function SourcesPage() {
  const status = useStore((s) => s.status);
  const [info, setInfo] = useState<any>(null);
  useEffect(() => {
    api.sources().then(setInfo).catch(() => undefined);
  }, []);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        {status?.feeds.map((f) => (
          <Panel key={f.providerId} title={<span className="flex items-center gap-2"><MarketBadge market={f.market} /> {f.providerName}</span>} right={<span className="chip"><FeedDot state={f.state} /> {FEED_LABEL[f.state]}</span>}>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-2"><dt className="text-muted">Kapcsolat</dt><dd className="text-right">{f.transport === 'websocket' ? 'WebSocket' : f.transport === 'stream' ? 'HTTP stream' : f.transport === 'polling' ? 'REST lekérdezés' : 'nincs'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Utolsó adat</dt><dd>{f.lastDataAt ? `${fmtAgo(f.lastDataAt)} ezelőtt` : '—'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Instrumentumok</dt><dd>{f.instrumentCount}</dd></div>
            </dl>
            <p className="mt-3 text-xs">{f.message}</p>
            <p className="mt-2 text-xs text-muted">{f.disclaimer}</p>
          </Panel>
        ))}
      </div>
      <Panel title="Pocket Option adatkapcsolat – vizsgálat eredménye">
        <div className="space-y-3 text-sm">
          <p>{info?.pocketOption?.note ?? 'Betöltés…'}</p>
          <p className="rounded-xl border p-3" style={{ borderColor: 'color-mix(in srgb, var(--warn) 45%, transparent)', background: 'color-mix(in srgb, var(--warn) 7%, transparent)' }}>
            <b style={{ color: 'var(--warn)' }}>OTC: </b>
            {info?.pocketOption?.otc}
          </p>
        </div>
      </Panel>
      <Panel title="Adatforrás cseréje (.env)">
        <div className="space-y-2 text-sm">
          <p>Az adatforrások cserélhető modulok; a kiválasztás a szerver <code>.env</code> fájljában történik, az API kulcsok kizárólag a szerveren tárolódnak.</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li><b className="text-fg">FOREX_PROVIDER=yahoo</b> – kulcs nélküli, nem hivatalos végpont, lekérdezéses (késhet).</li>
            <li><b className="text-fg">FOREX_PROVIDER=oanda</b> – ajánlott: valós idejű stream ingyenes demo fiókkal (OANDA_API_KEY, OANDA_ACCOUNT_ID).</li>
            <li><b className="text-fg">FOREX_PROVIDER=twelvedata</b> – API kulccsal (TWELVEDATA_API_KEY); WebSocket a csomagtól függően.</li>
            <li><b className="text-fg">CRYPTO_PROVIDER=binance</b> – nyilvános Binance WebSocket + REST, kulcs nélkül.</li>
            <li><b className="text-fg">OTC_PROVIDER=custom-ws</b> – saját, engedélyezett OTC adatfolyam (OTC_WS_URL); formátum a TELEPITES.md-ben.</li>
          </ul>
          <p className="text-muted">
            Aktuális beállítás: Forex = <b className="text-fg">{info?.config?.forexProvider ?? '—'}</b>, Crypto = <b className="text-fg">{info?.config?.cryptoProvider ?? '—'}</b>, OTC ={' '}
            <b className="text-fg">{info?.config?.otcProvider ?? '—'}</b> · Adatbázis: <b className="text-fg">{status?.db.kind ?? '—'}</b> {status?.db.ok ? '✓' : '✗'}
          </p>
        </div>
      </Panel>
    </div>
  );
}
