// Jelzéskönyv: a jelzések rögzítése, lezárása és tárolása.
// Egy jelzés a létrehozáskor rögzített elemzési pillanatképpel együtt
// változatlan marad; lezáráskor CSAK az eredménymezők töltődnek ki, egyszer.

import { JsonFile } from './storage.js';

const MAX_SIGNALS = 5000;

export function outcome(direction, entry, exit) {
  if (!Number.isFinite(entry) || !Number.isFinite(exit)) return null;
  const eps = Math.abs(entry) * 1e-9;
  if (Math.abs(exit - entry) <= eps) return 'DRAW';
  if (direction === 'BUY') return exit > entry ? 'WIN' : 'LOSS';
  return exit < entry ? 'WIN' : 'LOSS';
}

/**
 * Jelzés-gyakoriság szabályozó (élőben és a backtestben azonos logika):
 * egy eszköz+idősíkon új jelzés csak az előző lejárta + `cooldownCandles` után.
 */
export class Cooldown {
  constructor(cooldownCandles = 2) {
    this.cooldownCandles = cooldownCandles;
    this.until = new Map();
  }

  allowed(key, closeTime) {
    const u = this.until.get(key);
    return !u || closeTime >= u;
  }

  register(key, closeTime, expiryMs, tfDur) {
    this.until.set(key, closeTime + expiryMs + this.cooldownCandles * tfDur);
  }
}

export class SignalBook {
  constructor(file) {
    this.store = new JsonFile(file, { signals: [] });
    const data = this.store.read();
    this.signals = Array.isArray(data.signals) ? data.signals : [];
    this.byId = new Map(this.signals.map((s) => [s.id, s]));
  }

  persist() {
    this.store.writeSoon(() => ({ signals: this.signals }));
  }

  flush() {
    this.store.flush(() => ({ signals: this.signals }));
  }

  has(id) { return this.byId.has(id); }

  add(sig) {
    if (this.byId.has(sig.id)) return null;
    const s = { ...sig, status: 'OPEN', result: null, exitPrice: null, evaluatedAt: null };
    this.signals.push(s);
    this.byId.set(s.id, s);
    if (this.signals.length > MAX_SIGNALS) {
      const removed = this.signals.splice(0, this.signals.length - MAX_SIGNALS);
      for (const r of removed) this.byId.delete(r.id);
    }
    this.persist();
    return s;
  }

  open() {
    return this.signals.filter((s) => s.status === 'OPEN');
  }

  /** Egyszeri lezárás. Már lezárt jelzés nem módosítható. */
  close(id, { result, exitPrice, note = null }) {
    const s = this.byId.get(id);
    if (!s || s.status !== 'OPEN') return null;
    s.status = result === 'VOID' ? 'VOID' : 'CLOSED';
    s.result = result;
    s.exitPrice = exitPrice ?? null;
    s.evaluatedAt = Date.now();
    s.evalNote = note;
    this.persist();
    return s;
  }

  query({ asset, tf, direction, result, limit = 200 } = {}) {
    let list = this.signals;
    if (asset) list = list.filter((s) => s.asset === asset);
    if (tf) list = list.filter((s) => s.tf === tf);
    if (direction) list = list.filter((s) => s.direction === direction);
    if (result) list = list.filter((s) => (result === 'OPEN' ? s.status === 'OPEN' : s.result === result));
    return list.slice(-limit).reverse();
  }
}
