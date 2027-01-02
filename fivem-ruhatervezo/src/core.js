// YTD (GTA V legacy textúratár) olvasó/író, DXT tömörítő és ZIP készítő.
// Nincs függősége; böngészőben és Node alatt is fut.
const Core = (() => {
  const FMT = { DXT1: 0x31545844, DXT3: 0x33545844, DXT5: 0x35545844, BC7: 0x20374342, ARGB: 21, XRGB: 22, ABGR: 32 };
  const SYS = 0x50000000, GFX = 0x60000000;

  function joaat(s) {
    let h = 0;
    for (const c of new TextEncoder().encode(s.toLowerCase())) { h = (h + c) >>> 0; h = (h + (h << 10)) >>> 0; h = (h ^ (h >>> 6)) >>> 0; }
    h = (h + (h << 3)) >>> 0; h = (h ^ (h >>> 11)) >>> 0; return (h + (h << 15)) >>> 0;
  }
  async function pipe(data, stream) {
    return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
  }
  const flagSize = f => (0x200 << (f & 15)) * (((f >>> 27) & 1) + (((f >>> 26) & 1) << 1) + (((f >>> 25) & 1) << 2) + (((f >>> 24) & 1) << 3) +
    (((f >>> 17) & 127) << 4) + (((f >>> 11) & 63) << 5) + (((f >>> 7) & 15) << 6) + (((f >>> 5) & 3) << 7) + (((f >>> 4) & 1) << 8));
  const levelSize = (fmt, w, h) => {
    w = Math.max(1, w); h = Math.max(1, h);
    const blocks = Math.ceil(w / 4) * Math.ceil(h / 4);
    return fmt === FMT.DXT1 ? blocks * 8 : fmt === FMT.DXT3 || fmt === FMT.DXT5 || fmt === FMT.BC7 ? blocks * 16 : w * h * 4;
  };

  async function parseYtd(file) {
    const head = new DataView(file.buffer, file.byteOffset, file.byteLength);
    if (file.length < 32 || head.getUint32(0, true) !== 0x37435352) throw Error('Ez nem YTD fájl (hiányzik az RSC7 fejléc). Az eredeti .ytd fájlt mentsd ki, ne openFormats (.otd) változatban.');
    const version = head.getUint32(4, true);
    if (version !== 13) throw Error(version === 5 ? 'Ez az Enhanced kiadás YTD-je. A FiveM a Legacy változatot használja, onnan mentsd ki.' : 'Ez nem textúratár (verzió: ' + version + ').');
    const sys = flagSize(head.getUint32(8, true));
    let d;
    try { d = await pipe(file.subarray(16), new DecompressionStream('deflate-raw')); } catch { throw Error('A YTD sérült vagy titkosított, nem bontható ki.'); }
    const v = new DataView(d.buffer);
    const at = lo => lo >= GFX ? lo - GFX + sys : lo - SYS;
    const list = at(v.getUint32(0x30, true)), n = v.getUint16(0x38, true), out = [];
    for (let i = 0; i < n; i++) {
      const p = at(v.getUint32(list + i * 8, true)), np = at(v.getUint32(p + 0x28, true));
      let e = np; while (d[e]) e++;
      const t = {
        name: new TextDecoder().decode(d.subarray(np, e)), unk32: v.getUint16(p + 0x32, true), usage: v.getUint32(p + 0x40, true), extra: v.getUint32(p + 0x48, true),
        w: v.getUint16(p + 0x50, true), h: v.getUint16(p + 0x52, true), stride: v.getUint16(p + 0x56, true), format: v.getUint32(p + 0x58, true), levels: v.getUint8(p + 0x5d),
      };
      const q = at(v.getUint32(p + 0x70, true));
      let len = 0;
      for (let l = 0; l < t.levels; l++) len += levelSize(t.format, t.w >> l, t.h >> l);
      t.data = d.slice(q, q + len);
      out.push(t);
    }
    if (!out.length) throw Error('Ebben a YTD-ben nincs textúra.');
    return out;
  }

  // Lapkiosztás a nagy adatblokkokhoz: öt laposztály, mindegyik kétszer akkora, mint az előző.
  function pages(sizes) {
    const caps = [127, 63, 15, 3, 1], max = Math.max(...sizes), min = Math.min(...sizes);
    for (let sh = 0; sh < 16; sh++) {
      const base = 0x2000 * 2 ** sh;
      if (base * 16 < max || (base < min && sh < 15)) continue;
      const cnt = [0, 0, 0, 0, 0], cls = sizes.map(s => { let c = 0; while (base * 2 ** c < s) c++; return [c, cnt[c]++]; });
      if (cnt.some((c, i) => c > caps[i])) continue;
      const start = []; let o = 0;
      for (let c = 4; c >= 0; c--) { start[c] = o; o += cnt[c] * base * 2 ** c; }
      return { flags: (sh | cnt[4] << 4 | cnt[3] << 5 | cnt[2] << 7 | cnt[1] << 11 | cnt[0] << 17) >>> 0, total: o, count: cnt.reduce((a, b) => a + b), pos: cls.map(([c, i]) => start[c] + i * base * 2 ** c) };
    }
    throw Error('Túl nagy textúra.');
  }

  async function buildYtd(textures) {
    const tx = textures.map(t => ({ ...t, hash: joaat(t.name), nb: new TextEncoder().encode(t.name) })).sort((a, b) => a.hash - b.hash);
    const g = pages(tx.map(t => t.data.length)), al = x => (x + 15) & ~15;
    let o = 64; const info = o; o = al(o + 16 + 8 * (1 + g.count));
    const hashes = o; o = al(o + 4 * tx.length);
    const ptrs = o; o = al(o + 8 * tx.length);
    for (const t of tx) { t.at = o; o += 144; }
    for (const t of tx) { t.np = o; o = al(o + t.nb.length + 1); }
    const s = pages([o]), d = new Uint8Array(s.total + g.total), v = new DataView(d.buffer), u32 = (p, x) => v.setUint32(p, x, true), u16 = (p, x) => v.setUint16(p, x, true);
    u32(4, 1); u32(8, SYS + info); u32(0x18, 1);
    u32(0x20, SYS + hashes); u16(0x28, tx.length); u16(0x2a, tx.length);
    u32(0x30, SYS + ptrs); u16(0x38, tx.length); u16(0x3a, tx.length);
    d[info + 8] = s.count; d[info + 9] = g.count;
    tx.forEach((t, i) => {
      u32(hashes + i * 4, t.hash); u32(ptrs + i * 8, SYS + t.at);
      const p = t.at;
      u32(p + 4, 1); u32(p + 0x28, SYS + t.np); u16(p + 0x30, 1); u16(p + 0x32, t.unk32 ?? 128);
      u32(p + 0x40, t.usage ?? 20); u32(p + 0x48, t.extra ?? 0);
      u16(p + 0x50, t.w); u16(p + 0x52, t.h); u16(p + 0x54, 1); u16(p + 0x56, t.stride); u32(p + 0x58, t.format); d[p + 0x5d] = t.levels;
      u32(p + 0x70, GFX + g.pos[i]);
      d.set(t.nb, t.np); d.set(t.data, s.total + g.pos[i]);
    });
    const c = await pipe(d, new CompressionStream('deflate-raw')), out = new Uint8Array(16 + c.length), hv = new DataView(out.buffer);
    hv.setUint32(0, 0x37435352, true); hv.setUint32(4, 13, true); hv.setUint32(8, s.flags, true); hv.setUint32(12, (g.flags | 13 << 28) >>> 0, true);
    out.set(c, 16);
    return out;
  }

  // --- DXT kitömörítés (csak a legnagyobb szint) ---
  function decode(t) {
    const { w, h, format: f, data: d } = t, out = new Uint8ClampedArray(w * h * 4);
    if (f === FMT.ARGB || f === FMT.XRGB || f === FMT.ABGR) {
      const r = f === FMT.ABGR ? 0 : 2;
      for (let i = 0; i < w * h * 4; i += 4) { out[i] = d[i + r]; out[i + 1] = d[i + 1]; out[i + 2] = d[i + 2 - r]; out[i + 3] = f === FMT.XRGB ? 255 : d[i + 3]; }
      return out;
    }
    if (f !== FMT.DXT1 && f !== FMT.DXT3 && f !== FMT.DXT5) return null;
    const c = new Uint8Array(16), a = new Uint8Array(16), al = new Uint8Array(8); let p = 0;
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      a.fill(255);
      if (f === FMT.DXT3) { for (let i = 0; i < 16; i++) a[i] = ((d[p + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17; p += 8; }
      if (f === FMT.DXT5) {
        const a0 = al[0] = d[p], a1 = al[1] = d[p + 1];
        for (let i = 1; i < 7; i++) al[i + 1] = a0 > a1 ? ((7 - i) * a0 + i * a1) / 7 : i < 5 ? ((5 - i) * a0 + i * a1) / 5 : i === 5 ? 0 : 255;
        for (let g = 0; g < 2; g++) { const q = p + 2 + g * 3, b = d[q] | d[q + 1] << 8 | d[q + 2] << 16; for (let i = 0; i < 8; i++) a[g * 8 + i] = al[(b >> (i * 3)) & 7]; }
        p += 8;
      }
      const c0 = d[p] | d[p + 1] << 8, c1 = d[p + 2] | d[p + 3] << 8;
      [c0, c1].forEach((k, i) => { const r = k >> 11, g = (k >> 5) & 63, b = k & 31; c[i * 4] = r << 3 | r >> 2; c[i * 4 + 1] = g << 2 | g >> 4; c[i * 4 + 2] = b << 3 | b >> 2; c[i * 4 + 3] = 255; });
      const four = c0 > c1 || f !== FMT.DXT1;
      for (let k = 0; k < 3; k++) { c[8 + k] = four ? (2 * c[k] + c[4 + k]) / 3 : (c[k] + c[4 + k]) / 2; c[12 + k] = four ? (c[k] + 2 * c[4 + k]) / 3 : 0; }
      c[11] = 255; c[15] = four ? 255 : 0;
      for (let i = 0; i < 16; i++) {
        const X = x + (i & 3), Y = y + (i >> 2); if (X >= w || Y >= h) continue;
        const k = ((d[p + 4 + (i >> 2)] >> ((i & 3) * 2)) & 3) * 4, o = (Y * w + X) * 4;
        out[o] = c[k]; out[o + 1] = c[k + 1]; out[o + 2] = c[k + 2]; out[o + 3] = f === FMT.DXT1 ? c[k + 3] : a[i];
      }
      p += 8;
    }
    return out;
  }

  // --- DXT1 / DXT5 tömörítés: főtengely + egy legkisebb négyzetes finomítás ---
  const clamp = (x, m) => x < 0 ? 0 : x > m ? m : x;
  function encodeLevel(px, w, h, alpha, out, p) {
    const B = new Float32Array(48), A = new Uint8Array(16), pal = new Float32Array(12), W0 = [1, 0, 2 / 3, 1 / 3];
    const q565 = (r, g, b) => clamp(Math.round(r * 31 / 255), 31) << 11 | clamp(Math.round(g * 63 / 255), 63) << 5 | clamp(Math.round(b * 31 / 255), 31);
    const un = (k, o) => { const r = k >> 11, g = (k >> 5) & 63, b = k & 31; pal[o] = r << 3 | r >> 2; pal[o + 1] = g << 2 | g >> 4; pal[o + 2] = b << 3 | b >> 2; };
    const fit = (c0, c1) => {
      if (c0 < c1) [c0, c1] = [c1, c0];
      un(c0, 0); un(c1, 3);
      for (let k = 0; k < 3; k++) { pal[6 + k] = (2 * pal[k] + pal[3 + k]) / 3; pal[9 + k] = (pal[k] + 2 * pal[3 + k]) / 3; }
      let err = 0, bits = 0;
      for (let i = 0; i < 16; i++) {
        let best = 1e9, bi = 0;
        for (let j = 0; j < (c0 === c1 ? 1 : 4); j++) { const r = B[i * 3] - pal[j * 3], g = B[i * 3 + 1] - pal[j * 3 + 1], b = B[i * 3 + 2] - pal[j * 3 + 2], e = r * r + g * g + b * b; if (e < best) { best = e; bi = j; } }
        err += best; bits |= bi << (i * 2);
      }
      return { c0, c1, err, bits: bits >>> 0 };
    };
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      let mr = 0, mg = 0, mb = 0;
      for (let i = 0; i < 16; i++) {
        const o = (Math.min(y + (i >> 2), h - 1) * w + Math.min(x + (i & 3), w - 1)) * 4;
        mr += B[i * 3] = px[o]; mg += B[i * 3 + 1] = px[o + 1]; mb += B[i * 3 + 2] = px[o + 2]; A[i] = px[o + 3];
      }
      if (alpha) {
        let hi = 0, lo = 255; for (const a of A) { if (a > hi) hi = a; if (a < lo) lo = a; }
        out[p] = hi; out[p + 1] = lo;
        for (let g = 0; g < 2; g++) {
          let b = 0;
          if (hi > lo) for (let i = 0; i < 8; i++) { const s = Math.round((hi - A[g * 8 + i]) * 7 / (hi - lo)); b |= (s === 0 ? 0 : s === 7 ? 1 : s + 1) << (i * 3); }
          out[p + 2 + g * 3] = b; out[p + 3 + g * 3] = b >> 8; out[p + 4 + g * 3] = b >> 16;
        }
        p += 8;
      }
      mr /= 16; mg /= 16; mb /= 16;
      let rr = 0, rg = 0, rb = 0, gg = 0, gb = 0, bb = 0;
      for (let i = 0; i < 16; i++) { const r = B[i * 3] - mr, g = B[i * 3 + 1] - mg, b = B[i * 3 + 2] - mb; rr += r * r; rg += r * g; rb += r * b; gg += g * g; gb += g * b; bb += b * b; }
      let vr = rr + 1e-3, vg = rg, vb = rb;
      if (gg > rr && gg >= bb) { vr = rg; vg = gg; vb = gb; } else if (bb > rr) { vr = rb; vg = gb; vb = bb; }
      for (let k = 0; k < 4; k++) { const a = rr * vr + rg * vg + rb * vb, b = rg * vr + gg * vg + gb * vb, c = rb * vr + gb * vg + bb * vb, m = Math.hypot(a, b, c) || 1; vr = a / m; vg = b / m; vb = c / m; }
      let lo = 1e9, hi = -1e9;
      for (let i = 0; i < 16; i++) { const t = (B[i * 3] - mr) * vr + (B[i * 3 + 1] - mg) * vg + (B[i * 3 + 2] - mb) * vb; if (t < lo) lo = t; if (t > hi) hi = t; }
      let r = fit(q565(mr + vr * hi, mg + vg * hi, mb + vb * hi), q565(mr + vr * lo, mg + vg * lo, mb + vb * lo));
      if (r.err > 16) {
        let aa = 0, ab = 0, b2 = 0; const P = [0, 0, 0], Q = [0, 0, 0];
        for (let i = 0; i < 16; i++) { const a = W0[(r.bits >>> (i * 2)) & 3], b = 1 - a; aa += a * a; ab += a * b; b2 += b * b; for (let k = 0; k < 3; k++) { P[k] += a * B[i * 3 + k]; Q[k] += b * B[i * 3 + k]; } }
        const det = aa * b2 - ab * ab;
        if (Math.abs(det) > 1e-6) {
          const e0 = P.map((x, k) => (x * b2 - Q[k] * ab) / det), e1 = Q.map((x, k) => (x * aa - P[k] * ab) / det), z = fit(q565(...e0), q565(...e1));
          if (z.err < r.err) r = z;
        }
      }
      out[p] = r.c0; out[p + 1] = r.c0 >> 8; out[p + 2] = r.c1; out[p + 3] = r.c1 >> 8;
      out[p + 4] = r.bits; out[p + 5] = r.bits >> 8; out[p + 6] = r.bits >> 16; out[p + 7] = r.bits >> 24;
      p += 8;
    }
    return p;
  }
  function half(px, w, h) {
    const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), o = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) {
      const x1 = Math.min(x * 2 + 1, w - 1), y1 = Math.min(y * 2 + 1, h - 1);
      o[(y * W + x) * 4 + k] = (px[(y * 2 * w + x * 2) * 4 + k] + px[(y * 2 * w + x1) * 4 + k] + px[(y1 * w + x * 2) * 4 + k] + px[(y1 * w + x1) * 4 + k]) / 4;
    }
    return o;
  }
  // RGBA képpontokból kész textúra, teljes mip-lánccal (4×4-ig).
  function encode(px, w, h, meta = {}) {
    let alpha = false;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { alpha = true; break; }
    const format = alpha ? FMT.DXT5 : FMT.DXT1;
    let levels = 0, len = 0;
    while (Math.min(w >> levels, h >> levels) >= 4) { len += levelSize(format, w >> levels, h >> levels); levels++; }
    const data = new Uint8Array(len); let p = 0, cur = px;
    for (let l = 0; l < levels; l++) { p = encodeLevel(cur, w >> l, h >> l, alpha, data, p); cur = half(cur, w >> l, h >> l); }
    return { ...meta, w, h, levels, format, stride: alpha ? w : w / 2, data };
  }

  let crcT;
  function crc(d) {
    crcT ||= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
    let c = -1; for (const b of d) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0;
  }
  // files: [[útvonal, szöveg | Uint8Array]]
  function zip(files, now = new Date()) {
    const parts = [], dir = []; let off = 0, dl = 0;
    const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
    for (const [name, body] of files) {
      const n = new TextEncoder().encode(name), d = typeof body === 'string' ? new TextEncoder().encode(body) : body;
      const mk = central => {
        const e = central ? 46 : 30, b = new Uint8Array(e + n.length), v = new DataView(b.buffer), s = central ? 2 : 0;
        v.setUint32(0, central ? 0x02014b50 : 0x04034b50, true); if (central) v.setUint16(4, 20, true);
        v.setUint16(4 + s, 20, true); v.setUint16(6 + s, 0x800, true); v.setUint16(10 + s, time, true); v.setUint16(12 + s, date, true);
        v.setUint32(14 + s, c, true); v.setUint32(18 + s, d.length, true); v.setUint32(22 + s, d.length, true); v.setUint16(26 + s, n.length, true);
        if (central) v.setUint32(42, off, true);
        b.set(n, e); return b;
      };
      const c = crc(d), l = mk(false), k = mk(true);
      parts.push(l, d); dir.push(k); off += l.length + d.length; dl += k.length;
    }
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dl, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...dir, e.buffer], { type: 'application/zip' });
  }

  // --- FiveM fájlnevek ---
  const KEYS = { jbib: 11, lowr: 4, feet: 6, accs: 8, uppr: 3, berd: 1, hand: 5, teef: 7, task: 9, decl: 10, p_head: 0, p_eyes: 1, p_ears: 2, p_lwrist: 6, p_rwrist: 7 };
  const isProp = k => k.startsWith('p_');
  function texName(i) { return `${i.type}_diff_${String(i.num).padStart(3, '0')}_${String.fromCharCode(97 + i.letter)}${isProp(i.type) ? '' : '_' + (i.suffix || 'uni')}`; }
  function fileName(i) { return `mp_${i.gender}_freemode_01${isProp(i.type) ? '_p' : ''}${i.coll ? '_' + i.coll : ''}^${texName(i)}.ytd`; }
  function parseName(s) {
    s = s.toLowerCase().replace(/\.ytd$/, '').replace(/[ _]?\(\d+\)$/, '');
    const [a, b] = s.includes('^') ? s.split('^') : ['', s], out = {};
    const m = b.match(/^(p_[a-z]+|[a-z]+)_diff_(\d{3})_([a-z])(?:_([a-z]+))?$/);
    if (m && m[1] in KEYS) Object.assign(out, { type: m[1], num: +m[2], letter: m[3].charCodeAt(0) - 97 }, m[4] && { suffix: m[4] });
    const g = a.match(/^mp_([mf])_freemode_01(?:_(.+))?$/);
    if (g) { let c = g[2] || ''; if (m && isProp(m[1])) c = c.replace(/^p(_|$)/, ''); out.gender = g[1]; out.coll = c; }
    return out;
  }
  return { FMT, joaat, parseYtd, buildYtd, decode, encode, zip, KEYS, isProp, texName, fileName, parseName };
})();
if (typeof module !== 'undefined') module.exports = Core;
