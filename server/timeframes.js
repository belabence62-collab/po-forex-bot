// Idősíkok definíciója és segédfüggvényei.
// Minden gyertya nyitási időpontja (t) ezredmásodpercben, UTC-ben.

export const TF = {
  S30: 30_000,
  M1: 60_000,
  M5: 300_000,
  M15: 900_000,
  H1: 3_600_000,
  H4: 14_400_000,
};

// A felhasználó által választható (belépési) idősíkok.
export const ENTRY_TIMEFRAMES = ['S30', 'M1', 'M5', 'M15'];

// Minden belépési idősíkhoz a megerősítő magasabb idősíkok.
// Az M1-es belépést M5 és M15 idősíkon ellenőrizzük (a specifikáció szerint).
export const HIGHER_TF = {
  S30: ['M1', 'M5'],
  M1: ['M5', 'M15'],
  M5: ['M15', 'H1'],
  M15: ['H1', 'H4'],
};

export function tfMs(tf) {
  const ms = TF[tf];
  if (!ms) throw new Error(`Ismeretlen idősík: ${tf}`);
  return ms;
}

export function isEntryTf(tf) {
  return ENTRY_TIMEFRAMES.includes(tf);
}

/** Az adott időpontot tartalmazó gyertya nyitási ideje. */
export function bucketStart(timeMs, tf) {
  const ms = tfMs(tf);
  return Math.floor(timeMs / ms) * ms;
}

/** A legutóbbi, `now` időpontig már LEZÁRT gyertya nyitási ideje. */
export function lastClosedStart(now, tf) {
  return bucketStart(now, tf) - tfMs(tf);
}

export function formatTfMinutes(ms) {
  if (ms < 60_000) return `${Math.round(ms / 1000)} mp`;
  const m = ms / 60_000;
  return Number.isInteger(m) ? `${m} perc` : `${m.toFixed(1)} perc`;
}
