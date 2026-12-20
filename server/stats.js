// Statisztika kizárólag ténylegesen ellenőrzött (lezárt) jelzésekből.
// Találati arány = nyertes / (nyertes + vesztes); a döntetlen és az
// ellenőrizhetetlen (VOID) jelzés nem számít bele.

function bucket() {
  return { total: 0, wins: 0, losses: 0, draws: 0, winRate: null };
}

function add(b, r) {
  b.total++;
  if (r === 'WIN') b.wins++;
  else if (r === 'LOSS') b.losses++;
  else if (r === 'DRAW') b.draws++;
}

function finish(b) {
  const decided = b.wins + b.losses;
  b.winRate = decided ? Math.round((b.wins / decided) * 1000) / 10 : null;
  return b;
}

function isoWeek(ms) {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7;
  const th = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const firstTh = new Date(Date.UTC(th.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((th - firstTh) / 86400000 - 3 + ((firstTh.getUTCDay() + 6) % 7)) / 7);
  return `${th.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/**
 * @param {Array<{result, direction, asset, tf, closeTime, score}>} items
 */
export function computeStats(items) {
  const done = items.filter((s) => s.result === 'WIN' || s.result === 'LOSS' || s.result === 'DRAW');
  const total = bucket();
  const by = { asset: {}, tf: {}, direction: { BUY: bucket(), SELL: bucket() }, grade: {}, day: {}, week: {}, month: {}, market: {} };
  const grp = (map, key) => (map[key] ||= bucket());

  for (const s of done) {
    add(total, s.result);
    add(grp(by.asset, s.asset), s.result);
    add(grp(by.tf, s.tf), s.result);
    add(grp(by.direction, s.direction), s.result);
    add(grp(by.market, s.market || 'n/a'), s.result);
    const g = s.score >= 90 ? '90-100' : s.score >= 80 ? '80-89' : '70-79';
    add(grp(by.grade, g), s.result);
    const t = s.closeTime ?? s.signalTime;
    const iso = new Date(t).toISOString();
    add(grp(by.day, iso.slice(0, 10)), s.result);
    add(grp(by.week, isoWeek(t)), s.result);
    add(grp(by.month, iso.slice(0, 7)), s.result);
  }
  finish(total);
  for (const map of Object.values(by)) for (const b of Object.values(map)) finish(b);

  // Mozgó találati arány (utolsó 20 eldöntött jelzés)
  const decided = done.filter((s) => s.result !== 'DRAW');
  const rolling = [];
  let w = 0;
  for (let k = 0; k < decided.length; k++) {
    if (decided[k].result === 'WIN') w++;
    if (k >= 20 && decided[k - 20].result === 'WIN') w--;
    const n = Math.min(k + 1, 20);
    rolling.push({ t: decided[k].closeTime ?? decided[k].signalTime, rate: Math.round((w / n) * 1000) / 10 });
  }

  const sortKeys = (m) => Object.fromEntries(Object.entries(m).sort(([a], [b]) => (a < b ? 1 : -1)));
  return {
    ...total,
    open: items.filter((s) => s.status === 'OPEN').length,
    void: items.filter((s) => s.result === 'VOID').length,
    byAsset: by.asset,
    byTf: by.tf,
    byDirection: by.direction,
    byGrade: by.grade,
    byMarket: by.market,
    daily: sortKeys(by.day),
    weekly: sortKeys(by.week),
    monthly: sortKeys(by.month),
    rolling: rolling.slice(-200),
  };
}
