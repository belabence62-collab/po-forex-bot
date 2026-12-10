// Statisztika kizárólag ténylegesen ellenőrzött eredményekből.
import type { Market, Signal, StatBucket, StatsReport } from '../../shared/types';

export function emptyBucket(): StatBucket {
  return { total: 0, wins: 0, losses: 0, draws: 0, expired: 0, active: 0, winRate: null };
}

function addTo(b: StatBucket, s: Signal) {
  b.total++;
  if (s.status === 'win') b.wins++;
  else if (s.status === 'loss') b.losses++;
  else if (s.status === 'draw') b.draws++;
  else if (s.status === 'expired') b.expired++;
  else b.active++;
}

function finalize(b: StatBucket) {
  const decided = b.wins + b.losses;
  b.winRate = decided > 0 ? Math.round((b.wins / decided) * 1000) / 10 : null;
}

export function periodStarts(nowMs: number) {
  const d = new Date(nowMs);
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dow = (d.getDay() + 6) % 7; // hétfő = 0
  const week = today - dow * 86400000;
  const month = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return { today, week: new Date(week).setHours(0, 0, 0, 0), month };
}

type P = 'today' | 'week' | 'month' | 'all';
const PERIODS: P[] = ['today', 'week', 'month', 'all'];
const mk = () => ({ today: emptyBucket(), week: emptyBucket(), month: emptyBucket(), all: emptyBucket() });

export function computeStats(signals: Signal[], nowMs = Date.now()): StatsReport {
  const starts = periodStarts(nowMs);
  const report: StatsReport = {
    generatedAt: nowMs,
    periods: mk(),
    byMarket: { forex: mk(), otc: mk(), crypto: mk() },
    byExpiry: { '1': mk(), '2': mk(), '3': mk() },
  };
  for (const s of signals) {
    const inPeriod: Record<P, boolean> = {
      today: s.entryTime >= starts.today,
      week: s.entryTime >= starts.week,
      month: s.entryTime >= starts.month,
      all: true,
    };
    for (const p of PERIODS) {
      if (!inPeriod[p]) continue;
      addTo(report.periods[p], s);
      addTo(report.byMarket[s.market as Market][p], s);
      const ek = String(s.expiryMin) as '1' | '2' | '3';
      if (report.byExpiry[ek]) addTo(report.byExpiry[ek][p], s);
    }
  }
  for (const p of PERIODS) {
    finalize(report.periods[p]);
    for (const m of Object.values(report.byMarket)) finalize(m[p]);
    for (const e of Object.values(report.byExpiry)) finalize(e[p]);
  }
  return report;
}
