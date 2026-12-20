// Értesítések: weboldalon megjelenő toast, hangjelzés (Web Audio), böngésző push
// (Notification API, ha támogatott és engedélyezett).

const PREF_KEY = 'spa.notify';
const prefs = Object.assign({ sound: true, push: false, strongOnly: false }, JSON.parse(localStorage.getItem(PREF_KEY) || '{}'));

export function getPrefs() { return { ...prefs }; }
export function setPrefs(p) { Object.assign(prefs, p); localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); }

let ctx = null;
function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
// A böngészők csak felhasználói interakció után engedik a hangot
window.addEventListener('pointerdown', () => audio(), { once: true });

function tone(ac, freq, start, dur, type = 'sine', gain = 0.18) {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, ac.currentTime + start);
  g.gain.linearRampToValueAtTime(gain, ac.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + start + dur);
  o.connect(g).connect(ac.destination);
  o.start(ac.currentTime + start);
  o.stop(ac.currentTime + start + dur + 0.05);
}

/** BUY: emelkedő, SELL: ereszkedő hangsor; erős jelzésnél hosszabb, háromszoros. */
export function playSignalSound(direction, strong) {
  const ac = audio();
  if (!ac) return;
  const seq = direction === 'BUY' ? [660, 880, 1100] : [880, 660, 520];
  const n = strong ? 3 : 2;
  for (let k = 0; k < n; k++) tone(ac, seq[k], k * 0.16, strong ? 0.22 : 0.16, 'triangle');
  if (strong) for (let k = 0; k < 3; k++) tone(ac, seq[k] * 1.5, 0.6 + k * 0.12, 0.12, 'sine', 0.12);
}

export function playInfoSound() {
  const ac = audio();
  if (ac) tone(ac, 520, 0, 0.12, 'sine', 0.1);
}

export function pushSupported() {
  return 'Notification' in window && window.isSecureContext;
}

export async function requestPush() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export function pushState() {
  if (!pushSupported()) return 'unsupported';
  return Notification.permission;
}

const toastsEl = () => document.getElementById('toasts');

export function toast({ title, body, cls = 'info', timeout = 8000, onClick }) {
  const el = document.createElement('div');
  el.className = `toast ${cls}`;
  const b = document.createElement('b');
  b.textContent = title;
  const p = document.createElement('div');
  p.className = 'small';
  p.textContent = body || '';
  el.append(b, p);
  el.addEventListener('click', () => { onClick?.(); el.remove(); });
  toastsEl().prepend(el);
  while (toastsEl().children.length > 5) toastsEl().lastChild.remove();
  if (timeout) setTimeout(() => el.remove(), timeout);
  return el;
}

/** Új jelzés értesítése minden engedélyezett csatornán. */
export function notifySignal(sig, onClick) {
  const strong = sig.score >= 80;
  const veryStrong = sig.score >= 90;
  const title = `${veryStrong ? '★ ' : ''}${sig.direction} · ${sig.assetName} · ${sig.tf}`;
  const body = `Pont: ${sig.score.toFixed(1)} (${sig.gradeLabel}) · Belépő: ${sig.entryPrice} · Lejárat: ${Math.round(sig.expiryMs / 60000 * 10) / 10} perc`;
  toast({ title, body, cls: `${sig.direction === 'BUY' ? 'buy' : 'sell'} ${strong ? 'strong' : ''}`, timeout: veryStrong ? 30_000 : 15_000, onClick });
  const allowed = !prefs.strongOnly || strong;
  if (prefs.sound && allowed) playSignalSound(sig.direction, strong);
  if (prefs.push && allowed && pushState() === 'granted') {
    try {
      const n = new Notification(title, { body, tag: sig.id, renotify: false, requireInteraction: veryStrong, icon: '/favicon.svg' });
      n.onclick = () => { window.focus(); onClick?.(); n.close(); };
    } catch { /* egyes mobil böngészők csak service workerből engednek */ }
  }
}
