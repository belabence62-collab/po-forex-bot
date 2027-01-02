{
const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const uid = () => Math.random().toString(36).slice(2, 9), clone = o => JSON.parse(JSON.stringify(o)), R = Math.PI / 180;
const TYPES = { jbib: 'Felső, kabát', accs: 'Póló (alsó réteg)', lowr: 'Nadrág, szoknya', feet: 'Cipő', uppr: 'Karok, kesztyű', berd: 'Maszk', hand: 'Táska, ejtőernyő', teef: 'Lánc, nyakkendő', task: 'Mellény', decl: 'Felvarró', p_head: 'Sapka, sisak', p_eyes: 'Szemüveg', p_ears: 'Fülbevaló', p_lwrist: 'Óra', p_rwrist: 'Karkötő' };
const FONTS = { Anton: 'Anton', 'Bebas Neue': 'Bebas', Oswald: 'Oswald', 'Russo One': 'Russo', Pacifico: 'Pacifico (írott)', 'Press Start 2P': 'Pixel', Archivo: 'Archivo', Georgia: 'Georgia' };
const FILLS = { solid: 'Egyszínű', stripes: 'Csíkos', checker: 'Kockás', dots: 'Pöttyös', camo: 'Terepminta', grad: 'Színátmenet' };
const SHAPES = { rect: 'Téglalap', round: 'Lekerekített', ellipse: 'Ellipszis', star: 'Csillag', tri: 'Háromszög' };
const BLEND = { 'source-over': 'Normál', multiply: 'Szorzás (anyagba olvad)', screen: 'Világosítás', overlay: 'Átfedés' };

const newItem = o => ({ id: uid(), name: 'Új ruha', gender: 'm', type: 'jbib', num: 0, letter: 0, coll: '', suffix: 'uni', w: 1024, h: 1024, color: '#e9e9ec', tint: '#2447d8', tintAmt: 0, bright: 0, asset: '', alpha: '', cover: false, layers: [], ...o });
const L = (kind, o) => ({ id: uid(), kind, name: '', x: .5, y: .5, w: .3, h: .3, rot: 0, op: 1, blend: 'source-over', flip: false, hide: false, ...o });
function sample() {
  return { pack: 'sajat_ruhak', assets: {}, items: [newItem({ name: 'Éjszakai műszak póló', color: '#1b1d26', sample: true, layers: [
    L('shape', { name: 'Csíkos vállsáv', shape: 'rect', fill: 'stripes', c1: '#ff5a36', c2: '#1b1d26', scale: .05, x: .5, y: .1, w: 1, h: .08 }),
    L('shape', { name: 'Hold', shape: 'ellipse', fill: 'grad', c1: '#ffd9cc', c2: '#ff5a36', scale: .1, x: .26, y: .36, w: .22, h: .22 }),
    L('text', { name: '', text: 'ÉJSZAKAI', font: 'Anton', color: '#ffffff', size: .085, out: '#14151c', outW: .1, arc: 0, x: .26, y: .47 }),
    L('text', { name: '', text: 'MŰSZAK', font: 'Anton', color: '#ffffff', size: .15, out: '#14151c', outW: 0, arc: 0, x: .74, y: .36 }),
  ] })] };
}

let P = sample(), cur = P.items[0].id, sel = '', tool = 'move', guide = true, view = { z: 1, x: 0, y: 0 };
let brush = { c: '#ff5a36', w: .02 }, hist = [], hi = -1, img = {}, dirty = true, saveT;
const item = () => P.items.find(i => i.id === cur) || P.items[0], layer = () => item().layers.find(l => l.id === sel);
const label = l => l.name || (l.kind === 'text' ? l.text : { image: 'Kép', shape: 'Forma', draw: 'Rajz' }[l.kind]);

// ---- képek, mentés, visszavonás ----
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(Error('Ez a kép nem nyitható meg.')); i.src = src; });
const mk = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
function keyed(im) {
  const c = mk(im.naturalWidth, im.naturalHeight), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) { const m = Math.min(p[i], p[i + 1], p[i + 2]); if (m > 225) p[i + 3] = Math.min(p[i + 3], (255 - m) * 8.5); }
  x.putImageData(d, 0, 0); return c;
}
async function ready(project) {
  const need = new Set(project.items.flatMap(i => [i.asset, i.alpha, ...i.layers.map(l => l.asset)]).filter(Boolean));
  await Promise.all([...need].map(async a => { if (!img[a] && project.assets[a]) { const i = await loadImg(project.assets[a]); img[a] = { i, k: null }; } }));
}
const pic = (a, key) => { const r = img[a]; if (!r) return null; return key ? (r.k ||= keyed(r.i)) : r.i; };
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('fivem-ruhatervezo', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = async (mode, f) => { const d = await idb(); return new Promise((ok, no) => { const r = f(d.transaction('p', mode).objectStore('p')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
function save() { clearTimeout(saveT); saveT = setTimeout(() => store('readwrite', s => s.put({ ...P, cur }, 'proj')).catch(() => {}), 400); }
function commit() { const s = JSON.stringify({ items: P.items, cur, sel }); if (s === hist[hi]) return; hist = hist.slice(0, hi + 1).slice(-60); hist.push(s); hi = hist.length - 1; save(); btns(); }
function go(d) { if (!hist[hi + d]) return; hi += d; const s = JSON.parse(hist[hi]); P.items = s.items; cur = s.cur; sel = s.sel; save(); ui(); }
function btns() { $('undo').disabled = hi < 1; $('redo').disabled = hi >= hist.length - 1; }
let toastT; function toast(s) { $('toast').textContent = s; clearTimeout(toastT); toastT = setTimeout(() => $('toast').textContent = '', 5000); }

// ---- rajzolás ----
const noise = (() => { const r = []; let s = 7; for (let i = 0; i < 46; i++) { const n = () => (s = s * 16807 % 2147483647) / 2147483647; r.push([n(), n(), .07 + n() * .13, n() * 3, n()]); } return r; })();
function paint(g, l, S) {
  const w = l.w * S, h = l.h * S, k = Math.max(2, l.scale * S);
  g.beginPath();
  if (l.shape === 'ellipse') g.ellipse(0, 0, w / 2, h / 2, 0, 0, 7);
  else if (l.shape === 'star') for (let i = 0; i < 10; i++) { const r = i % 2 ? .4 : 1, a = (i * 36 - 90) * R; g.lineTo(Math.cos(a) * r * w / 2, Math.sin(a) * r * h / 2); }
  else if (l.shape === 'tri') { g.moveTo(0, -h / 2); g.lineTo(w / 2, h / 2); g.lineTo(-w / 2, h / 2); }
  else if (l.shape === 'round') { const r = Math.min(w, h) * .22, a = w / 2, b = h / 2; g.moveTo(-a + r, -b); g.arcTo(a, -b, a, b, r); g.arcTo(a, b, -a, b, r); g.arcTo(-a, b, -a, -b, r); g.arcTo(-a, -b, a, -b, r); }
  else g.rect(-w / 2, -h / 2, w, h);
  g.closePath();
  if (l.fill === 'grad') { const q = g.createLinearGradient(0, -h / 2, 0, h / 2); q.addColorStop(0, l.c1); q.addColorStop(1, l.c2); g.fillStyle = q; g.fill(); return; }
  g.fillStyle = l.fill === 'solid' ? l.c1 : l.c2; g.fill(); if (l.fill === 'solid') return;
  g.save(); g.clip(); g.fillStyle = l.c1;
  const x0 = -w / 2, y0 = -h / 2;
  if (l.fill === 'stripes') for (let x = x0; x < w / 2; x += k * 2) g.fillRect(x, y0, k, h);
  if (l.fill === 'checker') for (let j = 0, y = y0; y < h / 2; y += k, j++) for (let i = j % 2, x = x0 + i * k; x < w / 2; x += k * 2) g.fillRect(x, y, k, k);
  if (l.fill === 'dots') for (let j = 0, y = y0 + k / 2; y < h / 2 + k; y += k, j++) for (let x = x0 + (j % 2) * k / 2 + k / 4; x < w / 2 + k; x += k) { g.beginPath(); g.arc(x, y, k * .27, 0, 7); g.fill(); }
  if (l.fill === 'camo') { const T = k * 8; for (let ty = y0; ty < h / 2; ty += T) for (let tx = x0; tx < w / 2; tx += T) for (const [a, b, r, t, e] of noise) for (const ox of [-T, 0, T]) for (const oy of [-T, 0, T]) { const X = tx + a * T + ox, Y = ty + b * T + oy; if (X < tx - r * T * 1.5 || Y < ty - r * T * 1.5 || X > tx + T * (1 + r * 1.5) || Y > ty + T * (1 + r * 1.5)) continue; g.fillStyle = e > .55 ? l.c1 : e > .25 ? l.c2 : l.c3 || '#14151c'; g.beginPath(); g.ellipse(X, Y, r * T, r * T * .5, t, 0, 7); g.fill(); } }
  g.restore();
}
const mctx = mk(1, 1).getContext('2d');
const fontOf = (l, px) => `${l.font === 'Oswald' ? 700 : l.font === 'Archivo' ? 800 : 400} ${px}px "${l.font}", sans-serif`;
function box(l) {
  if (l.kind === 'text') { mctx.font = fontOf(l, 100); const w = Math.max(...l.text.split('\n').map(t => mctx.measureText(t).width)) / 100 * l.size; return [Math.max(w, .02), l.size * 1.15 * (1 + Math.abs(l.arc) / 200)]; }
  if (l.kind === 'draw') return [1, item().h / item().w];
  return [l.w, l.h];
}
function drawLayer(g, l, S, H) {
  g.save();
  if (l.kind === 'draw') {
    const c = mk(S, H), x = c.getContext('2d'); x.lineCap = x.lineJoin = 'round';
    for (const s of l.strokes) { x.globalCompositeOperation = s.e ? 'destination-out' : 'source-over'; x.strokeStyle = s.c; x.lineWidth = s.w * S; x.beginPath(); s.p.forEach((v, i) => i % 2 || x.lineTo(v * S, s.p[i + 1] * S)); if (s.p.length === 2) x.lineTo(s.p[0] * S + .01, s.p[1] * S); x.stroke(); }
    g.globalAlpha = l.op; g.globalCompositeOperation = l.blend; g.drawImage(c, 0, 0); g.restore(); return;
  }
  g.globalAlpha = l.op; g.globalCompositeOperation = l.blend;
  g.translate(l.x * S, l.y * S); g.rotate(l.rot * R); if (l.flip) g.scale(-1, 1);
  if (l.kind === 'shape') paint(g, l, S);
  if (l.kind === 'image') { const p = pic(l.asset, l.key); if (p) g.drawImage(p, -l.w * S / 2, -l.h * S / 2, l.w * S, l.h * S); }
  if (l.kind === 'text') {
    const px = l.size * S; g.font = fontOf(l, px); g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = l.outW * px * 2; g.strokeStyle = l.out; g.fillStyle = l.color;
    const put = (t, x, y) => { if (l.outW) g.strokeText(t, x, y); g.fillText(t, x, y); };
    if (!l.arc) { g.textAlign = 'center'; put(l.text, 0, 0); }
    else {
      const ch = [...l.text], ws = ch.map(c => g.measureText(c).width), tot = ws.reduce((a, b) => a + b, 0) || 1, ang = l.arc / 100 * Math.PI, rad = tot / ang; let a = -ang / 2;
      g.textAlign = 'center';
      ch.forEach((c, i) => { const m = a + ws[i] / tot * ang / 2; g.save(); g.translate(Math.sin(m) * rad, rad - Math.cos(m) * rad); g.rotate(m); put(c, 0, 0); g.restore(); a += ws[i] / tot * ang; });
    }
  }
  g.restore();
}
function compose(it, S) {
  const H = Math.round(S * it.h / it.w), c = mk(S, H), g = c.getContext('2d', { willReadFrequently: true }), base = it.asset && pic(it.asset);
  g.imageSmoothingQuality = 'high';
  g.fillStyle = it.color; g.fillRect(0, 0, S, H);
  if (base) {
    g.drawImage(base, 0, 0, S, H);
    if (it.bright) { g.globalCompositeOperation = it.bright > 0 ? 'screen' : 'multiply'; const v = Math.round(it.bright > 0 ? it.bright * 2.55 : 255 + it.bright * 2.55); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, 0, S, H); }
    if (it.tintAmt) { g.globalCompositeOperation = 'color'; g.globalAlpha = it.tintAmt / 100; g.fillStyle = it.tint; g.fillRect(0, 0, S, H); }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  for (const l of it.layers) if (!l.hide) drawLayer(g, l, S, H);
  return c;
}
function pixels(it) {
  const c = compose(it, it.w), d = c.getContext('2d').getImageData(0, 0, it.w, it.h).data, a = it.alpha && pic(it.alpha);
  if (a) {
    const m = mk(it.w, it.h), x = m.getContext('2d'); x.drawImage(a, 0, 0, it.w, it.h); const q = x.getImageData(0, 0, it.w, it.h).data;
    let o = null;
    if (it.cover) { const k = mk(it.w, it.h), y = k.getContext('2d'); for (const l of it.layers) if (!l.hide) drawLayer(y, { ...l, blend: 'source-over' }, it.w, it.h); o = y.getImageData(0, 0, it.w, it.h).data; }
    for (let i = 0; i < d.length; i += 4) d[i + 3] = o ? Math.max(q[i], o[i + 3]) : q[i];
  }
  return d;
}

const cv = $('cv'), cx = cv.getContext('2d'); let comp = null, geo = {};
function fitGeo() {
  const it = item(), W = cv.clientWidth, H = cv.clientHeight, pad = W < 600 ? [14, 34, 58] : [40, 44, 74], s = Math.min((W - pad[0] * 2) / it.w, (H - pad[1] - pad[2]) / it.h) * view.z;
  const w = it.w * s, h = it.h * s; geo = { w, h, x: (W - w) / 2 + view.x, y: pad[1] + (H - pad[1] - pad[2] - h) / 2 + view.y };
}
function draw() {
  requestAnimationFrame(draw); if (!dirty) return; dirty = false;
  const dpr = Math.min(devicePixelRatio || 1, 2), W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  fitGeo(); const it = item(), g = cx; comp = compose(it, Math.min(1024, it.w));
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  g.strokeStyle = '#ffffff22'; g.lineWidth = 1; g.beginPath(); for (let x = W / 2 % 32; x < W; x += 32) { g.moveTo(x, 0); g.lineTo(x, H); } for (let y = H / 2 % 32; y < H; y += 32) { g.moveTo(0, y); g.lineTo(W, y); } g.stroke();
  g.fillStyle = '#0003'; g.fillRect(geo.x + 6, geo.y + 8, geo.w, geo.h); g.drawImage(comp, geo.x, geo.y, geo.w, geo.h);
  if (guide) {
    g.save(); g.translate(geo.x, geo.y); g.setLineDash([7, 6]); g.lineWidth = 1.25; const u = geo.w, v = geo.h;
    const both = f => { g.strokeStyle = '#0009'; f(); g.lineDashOffset = 6; g.strokeStyle = '#fffc'; f(); g.lineDashOffset = 0; };
    both(() => { g.beginPath(); g.moveTo(u / 2, 0); g.lineTo(u / 2, v); g.moveTo(0, v / 2); g.lineTo(u, v / 2); g.stroke(); });
    g.restore();
  }
  const l = layer();
  if (l && l.kind !== 'draw' && tool === 'move') {
    const [w, h] = box(l).map(n => n * geo.w); g.save(); g.translate(geo.x + l.x * geo.w, geo.y + l.y * geo.w); g.rotate(l.rot * R);
    g.lineWidth = 4; g.strokeStyle = '#14151c'; g.strokeRect(-w / 2, -h / 2, w, h); g.lineWidth = 2; g.strokeStyle = '#ff5a36'; g.strokeRect(-w / 2, -h / 2, w, h);
    g.beginPath(); g.moveTo(0, -h / 2); g.lineTo(0, -h / 2 - 26); g.stroke();
    for (const [x, y, r] of [[w / 2, h / 2, 8], [0, -h / 2 - 26, 8]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = '#ff5a36'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); } g.restore();
  }
}

// ---- egér és érintés ----
const pts = new Map(); let act = null;
const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, tex = ([x, y]) => [(x - geo.x) / geo.w, (y - geo.y) / geo.w];
const local = (l, [x, y]) => { const dx = x - l.x, dy = y - l.y, a = -l.rot * R; return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]; };
cv.onpointerdown = e => {
  cv.focus({ preventScroll: true }); cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, pos(e)); const p = pos(e), t = tex(p);
  if (pts.size === 2) { if (act?.stroke) act.stroke.p.length = 2; const [a, b] = [...pts.values()]; act = { k: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], v: { ...view } }; return; }
  if (tool !== 'move') {
    let l = layer(); if (!l || l.kind !== 'draw') { l = item().layers.findLast?.(x => x.kind === 'draw' && !x.hide); if (!l) { if (tool === 'erase') return toast('A radír az ecsettel rajzolt vonalakat törli.'); l = L('draw', { strokes: [] }); item().layers.push(l); } sel = l.id; }
    const s = { c: brush.c, w: brush.w, e: tool === 'erase' ? 1 : 0, p: t.map(n => +n.toFixed(4)) }; l.strokes.push(s); act = { k: 'stroke', stroke: s }; dirty = true; return;
  }
  const l = layer(), near = (x, y) => Math.hypot(x, y) < 22;
  if (l && l.kind !== 'draw') {
    const [w, h] = box(l), q = local(l, t), g = geo.w;
    if (near((q[0] - w / 2) * g, (q[1] - h / 2) * g)) return void (act = { k: 'size', l, o: clone(l), d: Math.hypot(...q) });
    if (near(q[0] * g, (q[1] + h / 2) * g + 26)) return void (act = { k: 'rot', l });
  }
  const hit = [...item().layers].reverse().find(l => { if (l.hide || l.kind === 'draw') return false; const [w, h] = box(l), q = local(l, t), m = 8 / geo.w; return Math.abs(q[0]) < w / 2 + m && Math.abs(q[1]) < h / 2 + m; });
  const keep = l && l.kind !== 'draw' && hit && (() => { const [w, h] = box(l), q = local(l, t); return Math.abs(q[0]) < w / 2 && Math.abs(q[1]) < h / 2; })();
  const use = keep ? l : hit;
  if (use) { if (use.id !== sel) { sel = use.id; ui(); } act = { k: 'move', l: use, t, x: use.x, y: use.y }; }
  else { if (sel) { sel = ''; ui(); } act = { k: 'pan', p, v: { ...view } }; }
};
cv.onpointermove = e => {
  if (!pts.has(e.pointerId)) return; const p = pos(e), t = tex(p); pts.set(e.pointerId, p); if (!act) return; const l = act.l;
  if (act.k === 'pinch' && pts.size === 2) { const [a, b] = [...pts.values()]; zoom(act.v.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / act.d, act.m, act.v, [(a[0] + b[0]) / 2 - act.m[0], (a[1] + b[1]) / 2 - act.m[1]]); }
  if (act.k === 'stroke') act.stroke.p.push(...t.map(n => +n.toFixed(4)));
  if (act.k === 'move') { l.x = act.x + t[0] - act.t[0]; l.y = act.y + t[1] - act.t[1]; for (const c of [.25, .5, .75]) if (Math.abs(l.x - c) * geo.w < 5) l.x = c; }
  if (act.k === 'pan') { view.x = act.v.x + p[0] - act.p[0]; view.y = act.v.y + p[1] - act.p[1]; }
  if (act.k === 'size') { const k = Math.max(.02, Math.hypot(...local(l, t)) / act.d); for (const n of l.kind === 'text' ? ['size'] : ['w', 'h']) l[n] = Math.min(4, Math.max(.01, act.o[n] * k)); }
  if (act.k === 'rot') { let a = Math.atan2(t[1] - l.y, t[0] - l.x) / R + 90; if (a > 180) a -= 360; for (const s of [-180, -90, 0, 90, 180]) if (Math.abs(a - s) < 4) a = s; l.rot = Math.round(a); }
  dirty = true;
};
cv.onpointerup = cv.onpointercancel = e => { pts.delete(e.pointerId); if (act && !pts.size) { if (act.k !== 'pan' && act.k !== 'pinch') { commit(); ui(); } act = null; } };
function zoom(z, [mx, my], from = view, d = [0, 0]) { z = Math.min(12, Math.max(.5, z)); const W = cv.clientWidth, H = cv.clientHeight, small = W < 600, cX = W / 2, cY = (small ? 34 : 44) + (H - (small ? 92 : 118)) / 2, k = z / from.z; view = { z, x: mx - cX - (mx - cX - from.x) * k + d[0], y: my - cY - (my - cY - from.y) * k + d[1] }; dirty = true; }
cv.addEventListener('wheel', e => { e.preventDefault(); zoom(view.z * Math.exp(-e.deltaY * .0015), pos(e), { ...view }); }, { passive: false });
addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  const l = layer(), c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (c && k === 'z') { e.preventDefault(); go(e.shiftKey ? 1 : -1); } else if (c && k === 'y') { e.preventDefault(); go(1); }
  else if (l && c && k === 'd') { e.preventDefault(); dup(false); } else if (l && (k === 'delete' || k === 'backspace')) { e.preventDefault(); del(); }
  else if (l && l.kind !== 'draw' && k.startsWith('arrow') && e.target === cv) { e.preventDefault(); const s = e.shiftKey ? .02 : .002; if (k === 'arrowleft') l.x -= s; if (k === 'arrowright') l.x += s; if (k === 'arrowup') l.y -= s; if (k === 'arrowdown') l.y += s; dirty = true; commit(); }
});

// ---- panelek ----
const opts = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${esc(k)}"${k === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('');
const F = {
  text: (t, k, v) => `<label class="f">${t}<input type="text" id="f-${k}" data-k="${k}" value="${esc(v)}"></label>`,
  num: (t, k, v, a, b) => `<label class="f">${t}<input type="number" id="f-${k}" data-k="${k}" min="${a}" max="${b}" value="${v}"></label>`,
  range: (t, k, v, a, b, s) => `<label class="f">${t}<input type="range" id="f-${k}" data-k="${k}" min="${a}" max="${b}" step="${s}" value="${v}"></label>`,
  color: (t, k, v) => `<label class="f">${t}<input type="color" id="f-${k}" data-k="${k}" value="${esc(v)}"></label>`,
  pick: (t, k, v, o) => `<label class="f">${t}<select id="f-${k}" data-k="${k}">${opts(o, v)}</select></label>`,
  check: (t, k, v) => `<label class="c"><input type="checkbox" id="f-${k}" data-k="${k}"${v ? ' checked' : ''}>${t}</label>`,
};
let target = null;
function props() {
  const it = item(), l = layer(); let h = '';
  if (tool !== 'move') { target = brush; h = `<h2>${tool === 'draw' ? 'Ecset' : 'Radír'}</h2>` + (tool === 'draw' ? F.color('Szín', 'c', brush.c) : '') + F.range('Vastagság', 'w', brush.w, .002, .15, .002) + '<p class="hint">Rajzolj közvetlenül a ruhára. A Mozgat gombbal lépsz ki.</p>'; }
  else if (l) {
    target = l; h = `<h2>${esc(label(l))}</h2>`;
    if (l.kind === 'text') h += F.text('Felirat', 'text', l.text) + F.pick('Betűtípus', 'font', l.font, FONTS) + F.color('Szín', 'color', l.color) + F.range('Méret', 'size', l.size, .01, .6, .002) + F.range('Körvonal', 'outW', l.outW, 0, .25, .01) + F.color('Körvonal színe', 'out', l.out) + F.range('Ívesség', 'arc', l.arc, -150, 150, 5);
    if (l.kind === 'shape') h += F.pick('Forma', 'shape', l.shape, SHAPES) + F.pick('Kitöltés', 'fill', l.fill, FILLS) + F.color('1. szín', 'c1', l.c1) + (l.fill !== 'solid' ? F.color('2. szín', 'c2', l.c2) : '') + (l.fill === 'camo' ? F.color('3. szín', 'c3', l.c3 || '#14151c') : '') + (/solid|grad/.test(l.fill) ? '' : F.range('Minta mérete', 'scale', l.scale, .008, .25, .002));
    if (l.kind === 'image') h += F.check('Fehér háttér eltüntetése', 'key', l.key);
    if (l.kind === 'image' || l.kind === 'shape') h += F.range('Szélesség', 'w', l.w, .01, 2, .005) + F.range('Magasság', 'h', l.h, .01, 2, .005);
    if (l.kind !== 'draw') h += F.range('Forgatás', 'rot', l.rot, -180, 180, 1);
    h += F.range('Fedettség', 'op', l.op, 0, 1, .01) + F.pick('Keverés', 'blend', l.blend, BLEND);
    h += '<div class="btns">' + (l.kind !== 'draw' ? '<button data-a="flip">Tükrözés</button><button data-a="mirror">Tükörmásolat</button><button data-a="dup">Másolat</button><button data-a="full">Teljes felület</button>' : '') + '<button data-a="del">Törlés</button></div>';
  } else {
    target = it; h = '<h2>A ruha adatai</h2>' + F.text('Név', 'name', it.name) + F.pick('Karakter', 'gender', it.gender, { m: 'Férfi', f: 'Női' }) + F.pick('Ruhadarab', 'type', it.type, TYPES) + F.num('Sorszám', 'num', it.num, 0, 999) + F.pick('Színváltozat', 'letter', it.letter, Object.fromEntries([...Array(26)].map((_, i) => [i, String.fromCharCode(97 + i)]))) + (Core.isProp(it.type) ? '' : F.pick('Bőrszín-jel', 'suffix', it.suffix, { uni: 'uni (mindenkinek)', whi: 'whi', bla: 'bla', chi: 'chi', lat: 'lat', ara: 'ara', bal: 'bal', jam: 'jam', kor: 'kor', ita: 'ita', pak: 'pak' })) + F.text('Gyűjtemény', 'coll', it.coll) + `<div class="file"><code id="fn">${esc(Core.fileName(it))}</code></div><p class="hint">Alapjátékos ruhánál a gyűjtemény üres. DLC-nél például mp_m_beach. A /ruhainfo parancs pontosan kiírja.</p><h2>Anyag</h2>`;
    h += it.asset ? F.color('Átszínezés', 'tint', it.tint) + F.range('Erőssége', 'tintAmt', it.tintAmt, 0, 100, 1) + F.range('Fényerő', 'bright', it.bright, -90, 90, 1) : F.color('Szín', 'color', it.color);
    if (it.alpha) h += F.check('A minta az átlátszó részeken is látsszon', 'cover', it.cover);
    h += F.pick('Méret', 'size', it.w + 'x' + it.h, { [it.w + 'x' + it.h]: `${it.w} × ${it.h}`, '512x512': '512 × 512', '1024x1024': '1024 × 1024', '2048x2048': '2048 × 2048' }) + '<div class="btns"><button data-a="base">Alap cseréje (YTD, kép)</button><button data-a="delitem">Ruha törlése</button></div>';
  }
  $('props').innerHTML = h;
}
function ui() {
  const it = item(); cur = it.id;
  $('items').innerHTML = P.items.map(i => `<div class="row${i.id === cur ? ' sel' : ''}"><button class="nm" data-i="${i.id}">${esc(i.name)}<small>${esc(Core.texName(i))}</small></button></div>`).join('');
  $('layers').innerHTML = [...it.layers].reverse().map(l => `<div class="row${l.id === sel ? ' sel' : ''}"><button class="nm" data-l="${l.id}">${esc(label(l))}</button><button data-up="${l.id}" aria-label="Feljebb">↑</button><button data-dn="${l.id}" aria-label="Lejjebb">↓</button><button data-hide="${l.id}">${l.hide ? 'Mutat' : 'Rejt'}</button></div>`).join('') || '<p class="hint">Még nincs réteg. Adj hozzá képet, feliratot vagy mintát.</p>';
  $('note').textContent = it.sample ? 'Mintaterv, a Ruhák alatt nyisd meg a sajátod.' : it.asset ? '' : 'Üres alap, a szabás az eredeti YTD-vel látszik.';
  for (const t of ['move', 'draw', 'erase']) $('t-' + t).classList.toggle('on', tool === t); $('t-guide').classList.toggle('on', guide);
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === document.body.dataset.tab));
  props(); btns(); dirty = true;
}
const tab = t => { document.body.dataset.tab = t; ui(); };
$('props').oninput = e => {
  const el = e.target, k = el.dataset.k; if (!k) return; let v = el.type === 'checkbox' ? el.checked : el.type === 'range' || k === 'letter' ? +el.value : el.value;
  if (k === 'num') v = Math.min(999, Math.max(0, parseInt(v) || 0));
  if (k === 'coll') v = v.toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (target === item() && k === 'size') { const [w, h] = v.split('x').map(Number); target.w = w; target.h = h; } else target[k] = v;
  if (target === item() && $('fn')) $('fn').textContent = Core.fileName(target);
  if (k === 'font') document.fonts.load(fontOf(target, 40), 'ÁŰőa').then(() => dirty = true); dirty = true;
};
$('props').onchange = () => { if (target !== brush) commit(); ui(); };
function dup(mirror) { const l = layer(), n = clone(l); n.id = uid(); if (mirror) { n.x = 1 - l.x; n.flip = !l.flip; n.rot = -l.rot; } else { n.x += .04; n.y += .04; } item().layers.push(n); sel = n.id; commit(); ui(); }
function del() { item().layers = item().layers.filter(l => l.id !== sel); sel = ''; commit(); ui(); }
$('props').onclick = e => {
  const a = e.target.dataset.a, l = layer(), it = item(); if (!a) return;
  if (a === 'flip') l.flip = !l.flip; if (a === 'dup') return dup(false); if (a === 'mirror') return dup(true); if (a === 'del') return del();
  if (a === 'full') { const r = it.h / it.w; l.x = .5; l.y = r / 2; l.rot = 0; if (l.kind === 'text') l.size *= .95 / box(l)[0]; else if (l.kind === 'image') { const q = l.h / l.w, k = Math.max(1, r / q); l.w = k; l.h = k * q; } else { l.w = 1; l.h = r; } }
  if (a === 'base') return choose(false, f => openBase(f, it));
  if (a === 'delitem') { P.items = P.items.filter(i => i !== it); if (!P.items.length) P.items.push(newItem()); cur = P.items[0].id; toast('Ruha törölve. A Vissza gombbal visszahozhatod.'); }
  commit(); ui();
};
$('items').onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; cur = b.dataset.i; sel = ''; view = { z: 1, x: 0, y: 0 }; save(); ui(); };
$('layers').onclick = e => {
  const d = e.target.closest('button')?.dataset, a = item().layers; if (!d) return;
  if (d.l) { sel = sel === d.l ? '' : d.l; if (sel && innerWidth <= 940) return tab('props'); return ui(); }
  const i = a.findIndex(l => l.id === (d.up || d.dn || d.hide)); if (d.hide) a[i].hide = !a[i].hide;
  const j = d.up ? i + 1 : d.dn ? i - 1 : i; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; commit(); ui();
};
document.querySelector('nav').onclick = e => e.target.dataset.tab && tab(e.target.dataset.tab);
const setTool = t => { tool = t; if (t !== 'move' && innerWidth <= 940) document.body.dataset.tab = 'props'; ui(); };
$('t-move').onclick = () => setTool('move'); $('t-draw').onclick = () => setTool('draw'); $('t-erase').onclick = () => setTool('erase');
$('t-guide').onclick = () => { guide = !guide; ui(); }; $('t-fit').onclick = () => { view = { z: 1, x: 0, y: 0 }; dirty = true; };
$('undo').onclick = () => go(-1); $('redo').onclick = () => go(1);
const add = l => { tool = 'move'; item().layers.push(l); sel = l.id; if (innerWidth <= 940) document.body.dataset.tab = 'props'; commit(); ui(); };
const mid = () => ({ x: Math.min(1, Math.max(0, (cv.clientWidth / 2 - geo.x) / geo.w)), y: Math.min(item().h / item().w, Math.max(0, (cv.clientHeight / 2 - geo.y) / geo.w)) });
$('a-text').onclick = () => add(L('text', { text: 'FELIRAT', font: 'Anton', color: '#ffffff', size: .1, out: '#14151c', outW: .06, arc: 0, ...mid() }));
$('a-shape').onclick = () => add(L('shape', { shape: 'star', fill: 'solid', c1: '#ff5a36', c2: '#ffffff', scale: .04, w: .2, h: .2, ...mid() }));
$('a-pat').onclick = () => { const r = item().h / item().w; add(L('shape', { name: 'Minta', shape: 'rect', fill: 'camo', c1: '#4a5240', c2: '#7c8064', c3: '#23261f', scale: .05, w: 1, h: r, x: .5, y: r / 2, blend: item().asset ? 'multiply' : 'source-over' })); };

// ---- fájlok ----
let onFile; function choose(multi, f, accept = '') { const i = $('file'); i.multiple = multi; i.accept = accept; i.value = ''; onFile = f; i.click(); }
$('file').onchange = async e => { for (const f of [...e.target.files]) try { await onFile(f); } catch (x) { toast(f.name + ': ' + x.message); } };
const dataURL = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(Error('A fájl nem olvasható.')); r.readAsDataURL(f); });
async function asset(src) { const id = uid(), i = await loadImg(src); P.assets[id] = src; img[id] = { i, k: null }; return id; }
function bc7(t) {
  const c = mk(t.w, t.h), g = c.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false }), x = g?.getExtension('EXT_texture_compression_bptc');
  if (!x) throw Error('Ez a textúra BC7 tömörítésű, amit ez az eszköz nem tud kibontani. Nyisd meg számítógépen Chrome-ban vagy Edge-ben.');
  const sh = (k, s) => { const o = g.createShader(k); g.shaderSource(o, s); g.compileShader(o); return o; }, pr = g.createProgram();
  g.attachShader(pr, sh(g.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0,1);}')); g.attachShader(pr, sh(g.FRAGMENT_SHADER, 'precision highp float;varying vec2 v;uniform sampler2D t;void main(){gl_FragColor=texture2D(t,v);}')); g.linkProgram(pr); g.useProgram(pr);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.bindAttribLocation(pr, 0, 'p'); g.linkProgram(pr); g.useProgram(pr); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  g.bindTexture(g.TEXTURE_2D, g.createTexture()); g.compressedTexImage2D(g.TEXTURE_2D, 0, x.COMPRESSED_RGBA_BPTC_UNORM_EXT, t.w, t.h, 0, t.data.subarray(0, Math.ceil(t.w / 4) * Math.ceil(t.h / 4) * 16));
  for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.NEAREST); for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
  g.viewport(0, 0, t.w, t.h); g.drawArrays(g.TRIANGLES, 0, 3); const o = new Uint8Array(t.w * t.h * 4); g.readPixels(0, 0, t.w, t.h, g.RGBA, g.UNSIGNED_BYTE, o); return new Uint8ClampedArray(o.buffer);
}
// Az alap színe és átlátszósága külön képben marad, így az eredeti alfa pontosan megmarad.
async function setBase(it, px, w, h) {
  let has = false; const rgb = new ImageData(w, h), al = new ImageData(w, h);
  for (let i = 0; i < px.length; i += 4) { rgb.data[i] = px[i]; rgb.data[i + 1] = px[i + 1]; rgb.data[i + 2] = px[i + 2]; rgb.data[i + 3] = 255; al.data[i] = al.data[i + 1] = al.data[i + 2] = px[i + 3]; al.data[i + 3] = 255; if (px[i + 3] < 255) has = true; }
  const url = d => { const c = mk(w, h); c.getContext('2d').putImageData(d, 0, 0); return c.toDataURL('image/png'); };
  it.asset = await asset(url(rgb)); it.alpha = has ? await asset(url(al)) : ''; it.w = w; it.h = h; delete it.sample;
}
const pow = n => Math.min(2048, Math.max(64, 2 ** Math.round(Math.log2(n))));
async function openBase(f, into) {
  const it = into ? clone(into) : newItem({ name: f.name.replace(/\.[^.]+$/, '').replace(/^.*\^/, '') });
  if (/\.ytd$/i.test(f.name) || !/^image\//.test(f.type)) {
    const all = await Core.parseYtd(new Uint8Array(await f.arrayBuffer())), t = all.find(t => /_diff_/i.test(t.name)) || all[0], px = Core.decode(t) || (t.format === Core.FMT.BC7 ? bc7(t) : null);
    if (!px) throw Error('Ezt a textúraformátumot a program nem ismeri.');
    await setBase(it, px, t.w, t.h); const n = Core.parseName(f.name); Object.assign(it, n.type ? n : { ...Core.parseName(t.name), ...n }); it.orig = { name: t.name, rest: Core.texName(it), usage: t.usage, unk32: t.unk32, extra: t.extra };
    if (!n.gender) toast('Megnyitva. A fájlnévben nincs benne a karakter neme és a gyűjtemény, ezeket állítsd be.');
  } else {
    const i = await loadImg(await dataURL(f)), w = pow(i.naturalWidth), h = pow(i.naturalHeight), c = mk(w, h), g = c.getContext('2d'); g.drawImage(i, 0, 0, w, h);
    await setBase(it, g.getImageData(0, 0, w, h).data, w, h); Object.assign(it, Core.parseName(f.name));
  }
  if (into) P.items[P.items.findIndex(i => i.id === into.id)] = it; else { if (P.items.length === 1 && P.items[0].sample && hi < 1) P.items = []; P.items.push(it); cur = it.id; }
  sel = ''; view = { z: 1, x: 0, y: 0 }; commit(); if (innerWidth <= 940) document.body.dataset.tab = 'props'; ui();
}
async function addImage(f) {
  const i0 = await loadImg(await dataURL(f)), k = Math.min(1, 2048 / Math.max(i0.naturalWidth || 512, i0.naturalHeight || 512)), c = mk(Math.max(1, Math.round((i0.naturalWidth || 512) * k)), Math.max(1, Math.round((i0.naturalHeight || 512) * k)));
  c.getContext('2d').drawImage(i0, 0, 0, c.width, c.height); const id = await asset(c.toDataURL('image/png'));
  add(L('image', { asset: id, name: f.name.replace(/\.[^.]+$/, ''), key: false, w: .3, h: .3 * c.height / c.width, ...mid() }));
}
$('i-open').onclick = () => choose(true, f => openBase(f)); $('a-img').onclick = () => choose(true, addImage, 'image/*');
$('i-new').onclick = () => { const i = newItem(); P.items.push(i); cur = i.id; sel = ''; commit(); if (innerWidth <= 940) document.body.dataset.tab = 'props'; ui(); };
$('i-var').onclick = () => { const o = item(), n = clone(o), used = P.items.filter(i => i.gender === o.gender && i.type === o.type && i.num === o.num && i.coll === o.coll).map(i => i.letter); n.id = uid(); n.letter = [...Array(26).keys()].find(l => l > o.letter && !used.includes(l)) ?? o.letter; n.name = `${o.name.replace(/ \([a-z]\)$/, '')} (${String.fromCharCode(97 + n.letter)})`; n.layers.forEach(l => l.id = uid()); delete n.sample; P.items.push(n); cur = n.id; sel = ''; commit(); ui(); toast('Színváltozat kész. Az Anyagnál színezd át.'); };
$('stage').ondragover = e => e.preventDefault(); $('stage').ondrop = async e => { e.preventDefault(); for (const f of [...e.dataTransfer.files]) try { await (/\.ytd$/i.test(f.name) ? openBase(f) : addImage(f)); } catch (x) { toast(x.message); } };

let dl = null; globalThis.claude?.use?.('downloads').then(d => dl = d).catch(() => {});
async function give(name, blob) {
  if (globalThis.claude?.use) {
    dl ||= await globalThis.claude.use('downloads'); if (!dl) throw Error('Itt nem engedélyezett a letöltés. Nyisd meg az oldalt a claude.ai-on böngészőben.');
    try { await dl.save({ filename: name, data: blob }); } catch (e) { throw Error(e.code === 'declined' ? 'A letöltést elutasítottad.' : e.code === 'rate_limited' ? 'Várj egy kicsit, majd próbáld újra.' : 'A letöltés itt nem sikerült. Nyisd meg az oldalt számítógépen, böngészőben.'); } return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const used = () => { const s = new Set(P.items.flatMap(i => [i.asset, i.alpha, ...i.layers.map(l => l.asset)])); return Object.fromEntries(Object.entries(P.assets).filter(([k]) => s.has(k))); };
$('p-save').onclick = () => give(packName() + '-projekt.json', new Blob([JSON.stringify({ v: 1, pack: P.pack, items: P.items, assets: used() })])).catch(e => toast(e.message));
$('p-load').onclick = () => choose(false, async f => {
  let d; try { d = JSON.parse(await f.text()); } catch { throw Error('Ez nem projektfájl.'); } if (d.v !== 1 || !Array.isArray(d.items) || !d.items.length) throw Error('Ez nem ruhatervező-projekt.');
  const n = { pack: String(d.pack || 'sajat_ruhak'), items: d.items, assets: d.assets || {} }; await ready(n); P = n; cur = P.items[0].id; sel = ''; hist = []; hi = -1; commit(); ui(); toast('Projekt betöltve.');
}, '.json,application/json');

// ---- exportálás ----
const packName = () => (P.pack || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'sajat_ruhak';
const lq = s => '"' + String(s).replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ') + '"';
const MAN = `fx_version 'cerulean'\ngame 'gta5'\n\nname 'Saját ruhák'\ndescription 'A FiveM ruhatervezővel készült'\nversion '1.0.0'\n\nclient_scripts {\n    'ruhak.lua',\n    'client.lua'\n}\n`;
const luaList = a => 'RUHAK = {\n' + a.map(i => `    { nev = ${lq(i.name)}, nem = "${i.gender}", hely = ${Core.KEYS[i.type]}, kieg = ${Core.isProp(i.type)}, gyujtemeny = ${lq(i.coll)}, szam = ${i.num}, textura = ${i.letter} },\n`).join('') + '}\n';
const readme = (n, a) => `TELEPÍTÉS\r\n1. Másold a(z) "${n}" mappát a szerver resources mappájába.\r\n2. Írd a server.cfg-be: ensure ${n}\r\n3. Indítsd újra a szervert.\r\n\r\nPARANCSOK A JÁTÉKBAN\r\n/ruhak     a csomag ruhái\r\n/ruha 1    az első felvétele (próba)\r\n/ruhainfo  a viselt ruhák fájlnevei\r\nKikapcsolás: client.lua elején PARANCSOK = false\r\n\r\nFÁJLOK\r\n${a.map(i => i.name + ' -> ' + Core.fileName(i)).join('\r\n')}\r\n`;
const say = (s, bad) => { $('msg').textContent = s; $('msg').className = bad ? 'bad' : ''; };
function check() { const seen = {}, bad = []; for (const i of P.items) { const f = Core.fileName(i); if (seen[f]) bad.push(`„${i.name}” és „${seen[f]}” ugyanazt a fájlt cserélné. Adj nekik más sorszámot vagy színváltozatot.`); seen[f] = i.name; } return bad; }
function xlist() { $('list').innerHTML = P.items.map(i => `<div class="file"><b>${esc(i.name)}</b><br><code>${esc(Core.fileName(i))}</code></div>`).join(''); $('ens').textContent = packName(); const b = check(); say(b[0] || '', true); $('x-go').disabled = !!b.length; }
$('export').onclick = () => { $('pack').value = P.pack; xlist(); $('d-export').showModal(); }; $('help').onclick = () => $('d-help').showModal();
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('pack').oninput = e => { P.pack = e.target.value; $('ens').textContent = packName(); save(); };
async function busy(f) { const b = document.querySelectorAll('#d-export .btns button'); b.forEach(x => x.disabled = true); try { await f(); } catch (e) { say(e.message, true); } b.forEach(x => x.disabled = false); $('x-go').disabled = !!check().length; }
async function pack(items) {
  const n = items.length ? packName() : 'ruhainfo', files = [[n + '/fxmanifest.lua', MAN], [n + '/ruhak.lua', luaList(items)], [n + '/client.lua', $('lua').textContent.trim() + '\n'], [n + '/OLVASSEL.txt', '\ufeff' + readme(n, items)]];
  for (const [k, i] of items.entries()) {
    say(`Készül: ${i.name} (${k + 1}/${items.length})`); await new Promise(r => setTimeout(r, 30));
    await Promise.all(i.layers.filter(l => l.kind === 'text').map(l => document.fonts.load(fontOf(l, 40), l.text).catch(() => {})));
    const o = i.orig || {}, rest = Core.texName(i), t = Core.encode(pixels(i), i.w, i.h, { name: o.rest === rest ? o.name : rest, usage: o.usage, unk32: o.unk32, extra: o.extra });
    files.push([`${n}/stream/${Core.fileName(i)}`, await Core.buildYtd([t])]);
  }
  return [n + '.zip', Core.zip(files)];
}
$('x-go').onclick = () => busy(async () => { const r = await pack(P.items); await give(...r); say('Kész, a ZIP letöltve.'); });
$('x-info').onclick = () => busy(async () => { await give(...await pack([])); say('Kész. Indítsd el a szerveren, és írd be a játékban: /ruhainfo'); });
$('x-png').onclick = () => busy(async () => { const i = item(), c = compose(i, i.w); await give(Core.texName(i) + '.png', await new Promise(r => c.toBlob(r, 'image/png'))); say('Kész, a PNG letöltve.'); });

// ---- PC-s változat: közvetlen kapcsolat a FiveM szerver mappájával ----
if (window.PC) {
  const call = async (u, body = '') => { let r; try { r = await fetch(u, { method: 'POST', headers: { 'X-Kulcs': window.PC }, body }); } catch { throw Error('A program leállt. Indítsd el újra.'); } if (!r.ok) throw Error(await r.text() || 'Hiba történt.'); return r; };
  const txt = async (u, b) => (await call(u, b)).text(), setDir = d => { $('s-path').value = d; };
  document.querySelectorAll('.pc').forEach(b => b.hidden = false); $('srv').hidden = false; $('x-go').classList.remove('hot');
  txt('/allapot').then(setDir).catch(() => {});
  $('s-pick').onclick = () => busy(async () => { setDir(await txt('/tallozas')); });
  $('s-path').onchange = e => busy(async () => { const v = e.target.value; setDir(await txt('/mappa', v)); say('Mappa beállítva.'); });
  const inst = async items => { const [n, b] = await pack(items); say('Telepítés…'); say(await txt('/telepites?' + n.replace(/\.zip$/, ''), b)); };
  $('x-inst').onclick = () => busy(() => inst(P.items));
  $('x-info').textContent = 'Csak a /ruhainfo telepítése'; $('x-info').onclick = () => busy(() => inst([]));
  let all = []; const show = () => { const q = $('s-q').value.toLowerCase(), m = all.map((f, i) => [f, i]).filter(([f]) => f.toLowerCase().includes(q)); $('s-list').innerHTML = m.slice(0, 200).map(([f, i]) => `<div class="row"><button class="nm" data-n="${i}">${esc(f.split('/').pop())}<small>${esc(f.split('/').slice(0, -1).join('/'))}</small></button></div>`).join('') || '<p class="hint">Nincs találat. Az alapjáték ruhái nincsenek a szerver mappájában, azokat OpenIV-vel mentsd ki.</p>'; if (m.length > 200) $('s-list').insertAdjacentHTML('beforeend', `<p class="hint">Még ${m.length - 200} ruha. Szűkíts a keresővel.</p>`); };
  $('s-q').oninput = show;
  $('i-srv').onclick = async () => { try { all = (await txt('/ruhak')).split('\n').filter(Boolean); show(); $('d-srv').showModal(); } catch (e) { toast(e.message + ' (Exportálás ablak)'); } };
  $('s-list').onclick = async e => { const b = e.target.closest('[data-n]'); if (!b) return; $('d-srv').close(); try { const n = all[b.dataset.n].split('/').pop(); await openBase(new File([await (await call('/ruha?' + b.dataset.n)).arrayBuffer()], n)); } catch (x) { toast(x.message); } };
}

new ResizeObserver(() => dirty = true).observe($('stage'));
const fonts = () => Promise.all(Object.keys(FONTS).map(f => document.fonts.load(fontOf({ font: f }, 40), 'ÁŰőa').catch(() => {}))).then(() => dirty = true);
(async () => {
  try { const s = await store('readonly', o => o.get('proj')); if (s?.items?.length) { await ready(s); P = { pack: s.pack, items: s.items, assets: s.assets }; cur = s.cur; } } catch {}
  commit(); ui(); draw(); fonts(); document.documentElement.dataset.ready = 1;
})();
}
