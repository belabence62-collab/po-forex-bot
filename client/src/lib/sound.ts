// Hangjelzés Web Audio API-val (nincs külső hangfájl). CALL: emelkedő, PUT: ereszkedő hangsor.
let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  try {
    ctx ??= new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** A böngészők csak felhasználói interakció után engedik a hangot – az első kattintáskor feloldjuk. */
export function unlockAudio() {
  ac();
}

export function playSignalSound(direction: 'CALL' | 'PUT' | 'result', volume = 0.6) {
  const a = ac();
  if (!a) return;
  const notes = direction === 'CALL' ? [523.25, 659.25, 783.99, 1046.5] : direction === 'PUT' ? [1046.5, 783.99, 659.25, 523.25] : [880, 880];
  const t0 = a.currentTime + 0.02;
  notes.forEach((f, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    const st = t0 + i * 0.11;
    g.gain.setValueAtTime(0, st);
    g.gain.linearRampToValueAtTime(0.25 * volume, st + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, st + 0.2);
    o.connect(g).connect(a.destination);
    o.start(st);
    o.stop(st + 0.22);
  });
}
