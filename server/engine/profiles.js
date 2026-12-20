// Piactípusonként eltérő algoritmikus beállítások.
// A normál devizapiac, az OTC és a kripto KÜLÖN profilt kap, és az adataik
// sosem keverednek (lásd data/candleStore.js – a kulcs tartalmazza a piactípust).

const BASE_WEIGHTS = {
  trend: { trend: 0.22, momentum: 0.18, structure: 0.20, priceAction: 0.15, volatility: 0.10, mtf: 0.15 },
  range: { trend: 0.10, momentum: 0.20, structure: 0.27, priceAction: 0.18, volatility: 0.10, mtf: 0.15 },
  reversal: { trend: 0.12, momentum: 0.20, structure: 0.25, priceAction: 0.20, volatility: 0.08, mtf: 0.15 },
};

export const PROFILES = {
  forex: {
    id: 'forex',
    label: 'Normál devizapiac',
    spikeMult: 2.6,          // ennyi ATR-nél nagyobb gyertya = hirtelen mozgás
    lowVolRank: 0.10,        // ATR százalékrang alatta = alacsony volatilitás
    highVolRank: 0.97,       // felette = szélsőséges volatilitás
    minAgreement: 0.70,      // indikátor-egyetértés minimuma
    reversalExtra: 5,        // trendforduló jelzéshez ennyivel magasabb pont kell
    maxGapRatio: 0.06,       // hiányzó gyertyák max. aránya
    sessionFilter: true,     // napi rollover (21:00 UTC körül) kizárása
    weights: BASE_WEIGHTS,
  },
  otc: {
    id: 'otc',
    label: 'OTC piac',
    spikeMult: 2.3,
    lowVolRank: 0.12,
    highVolRank: 0.95,
    minAgreement: 0.75,      // OTC-n szigorúbb egyetértés kell
    reversalExtra: 8,
    maxGapRatio: 0.02,       // OTC-n folyamatos adatsor kell
    sessionFilter: false,
    weights: {
      ...BASE_WEIGHTS,
      trend: { trend: 0.18, momentum: 0.18, structure: 0.24, priceAction: 0.17, volatility: 0.10, mtf: 0.13 },
    },
  },
  crypto: {
    id: 'crypto',
    label: 'Kriptovaluta',
    spikeMult: 3.0,
    lowVolRank: 0.08,
    highVolRank: 0.98,
    minAgreement: 0.70,
    reversalExtra: 5,
    maxGapRatio: 0.03,
    sessionFilter: false,
    weights: BASE_WEIGHTS,
  },
};

export function profileFor(market) {
  const p = PROFILES[market];
  if (!p) throw new Error(`Ismeretlen piactípus: ${market}`);
  return p;
}
