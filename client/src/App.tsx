import { useEffect } from 'react';
import { Header } from './components/Header';
import { SignalModal, Toasts } from './components/Signals';
import { Dashboard } from './pages/Dashboard';
import { MarketsPage } from './pages/MarketsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SignalsPage } from './pages/SignalsPage';
import { SourcesPage } from './pages/SourcesPage';
import { StatsPage } from './pages/StatsPage';
import { unlockAudio } from './lib/sound';
import { useStore } from './lib/store';

export function App() {
  const page = useStore((s) => s.page);
  const wsState = useStore((s) => s.wsState);
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);
  return (
    <div className="min-h-screen">
      <Header />
      {wsState === 'closed' && (
        <div className="mx-auto mt-3 max-w-[1800px] px-3 sm:px-5">
          <div className="glass border-put px-4 py-2 text-sm" style={{ borderColor: 'color-mix(in srgb, var(--put) 50%, transparent)' }}>
            ⚠ A kapcsolat a szerverrel megszakadt – automatikus újracsatlakozás folyamatban…
          </div>
        </div>
      )}
      <main className="mx-auto max-w-[1800px] px-3 py-4 sm:px-5">
        {page === 'dashboard' && <Dashboard />}
        {page === 'signals' && <SignalsPage />}
        {page === 'stats' && <StatsPage />}
        {page === 'markets' && <MarketsPage />}
        {page === 'settings' && <SettingsPage />}
        {page === 'sources' && <SourcesPage />}
      </main>
      <footer className="mx-auto max-w-[1800px] px-3 pb-6 text-center text-[0.68rem] leading-relaxed text-muted sm:px-5">
        POCKET OPTION AI SIGNAL PRO · Független technikai elemző eszköz, nem áll kapcsolatban a Pocket Option üzemeltetőjével. A jelzések nem befektetési tanácsok; a bináris opciós
        kereskedés magas kockázattal jár, a befektetett összeg teljes elvesztése is lehetséges. A múltbeli találati arány nem garantálja a jövőbeli eredményt.
      </footer>
      <SignalModal />
      <Toasts />
    </div>
  );
}
