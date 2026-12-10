import { ChartPanel } from '../components/ChartPanel';
import { EngineControls } from '../components/Header';
import { SignalsPanel } from '../components/Signals';
import { StatCards } from '../components/StatCards';
import { AnalysisOverview, Watchlist } from '../components/Watchlist';
import { useStore } from '../lib/store';

export function Dashboard() {
  const status = useStore((s) => s.status);
  return (
    <div className="flex flex-col gap-4">
      <div className="glass flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <div className="text-[0.65rem] font-bold uppercase tracking-[0.12em] text-muted">Automatikus piacfigyelés</div>
          <div className="text-sm">{status?.engine.message ?? 'Kapcsolódás a szerverhez…'}</div>
        </div>
        <EngineControls />
      </div>
      <div className="order-3 md:order-none">
        <StatCards />
      </div>
      <div className="order-2 grid gap-4 md:order-none xl:grid-cols-[300px_minmax(0,1fr)_360px]">
        <div className="order-2 xl:order-1">
          <Watchlist />
        </div>
        <div className="order-1 min-w-0 xl:order-2">
          <ChartPanel />
        </div>
        <div className="order-3">
          <SignalsPanel />
        </div>
      </div>
      <div className="order-4">
        <AnalysisOverview />
      </div>
    </div>
  );
}
