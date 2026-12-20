// CSAK TESZTEKHEZ: determinisztikus, mesterséges gyertyasor (seedelt véletlenséta
// trend- és oldalazó szakaszokkal). Az alkalmazás SOHA nem használja élő adatként.
export function seeded(seed = 42) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export function syntheticCandles({ n = 1500, tfMs = 60_000, start = Date.UTC(2026, 0, 5, 0, 0), seed = 7, price = 1.1 } = {}) {
  const rnd = seeded(seed);
  const out = [];
  let p = price;
  let drift = 0;
  for (let i = 0; i < n; i++) {
    if (i % 150 === 0) drift = (rnd() - 0.5) * 0.0004;
    const vol = 0.0006 * (0.6 + rnd());
    const o = p;
    const c = o * (1 + drift + (rnd() - 0.5) * vol);
    const h = Math.max(o, c) * (1 + rnd() * vol * 0.4);
    const l = Math.min(o, c) * (1 - rnd() * vol * 0.4);
    out.push({ t: start + i * tfMs, o, h, l, c, v: Math.round(rnd() * 100) });
    p = c;
  }
  return out;
}

export function aggregate(candles, fromMs, toMs) {
  const out = [];
  for (const c of candles) {
    const t = Math.floor(c.t / toMs) * toMs;
    const last = out.at(-1);
    if (last && last.t === t) { last.h = Math.max(last.h, c.h); last.l = Math.min(last.l, c.l); last.c = c.c; last.v += c.v; }
    else out.push({ ...c, t });
  }
  return out;
}
