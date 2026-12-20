// Saját canvas gyertyagrafikon: EMA, Bollinger, támasz/ellenállás, megerősített
// ZigZag, jelzésjelölők, RSI alablak. Görgővel nagyítás, húzással mozgatás,
// érintőképernyőn egy ujjal mozgatás, két ujjal nagyítás.

const C = {
  bg: '#060a16', grid: 'rgba(148,163,214,0.07)', text: '#8a93b2', up: '#19d48a', down: '#ff4d6d',
  ema9: '#22d3ee', ema21: '#7c5cff', ema50: '#f5b942', ema200: '#ff7ac6', bb: 'rgba(47,140,255,0.55)', bbFill: 'rgba(47,140,255,0.05)',
  sr: 'rgba(255,255,255,0.35)', zz: '#c084fc', cross: 'rgba(200,210,255,0.35)', rsi: '#a78bfa',
};

export class PriceChart {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.data = null;
    this.opts = { ema: true, bb: true, sr: true, zz: true };
    this.visible = 110;
    this.offset = 0; // jobbról ennyi gyertyával eltolva
    this.mouse = null;
    this.bind();
    new ResizeObserver(() => this.draw()).observe(canvas.parentElement);
  }

  setOptions(o) { Object.assign(this.opts, o); this.draw(); }

  setData(d) {
    const sameAsset = this.data && this.data.key === d.key;
    if (!sameAsset) { this.offset = 0; this.visible = 110; }
    this.data = d;
    this.draw();
  }

  bind() {
    const cv = this.cv;
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const f = e.deltaY > 0 ? 1.12 : 0.89;
      this.visible = Math.max(25, Math.min(600, Math.round(this.visible * f)));
      this.clampOffset();
      this.draw();
    }, { passive: false });
    let drag = null;
    cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, off: this.offset }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => {
      const r = cv.getBoundingClientRect();
      this.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (drag && this.pinch == null) {
        const cw = this.plotW() / this.visible;
        this.offset = Math.round(drag.off + (e.clientX - drag.x) / cw);
        this.clampOffset();
      }
      this.draw();
    });
    cv.addEventListener('pointerup', () => { drag = null; });
    cv.addEventListener('pointerleave', () => { this.mouse = null; drag = null; this.draw(); });
    cv.addEventListener('touchstart', (e) => { if (e.touches.length === 2) this.pinch = { d: dist(e.touches), v: this.visible }; }, { passive: true });
    cv.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && this.pinch) {
        this.visible = Math.max(25, Math.min(600, Math.round(this.pinch.v * this.pinch.d / dist(e.touches))));
        this.clampOffset();
        this.draw();
      }
    }, { passive: true });
    cv.addEventListener('touchend', () => { this.pinch = null; }, { passive: true });
    cv.addEventListener('dblclick', () => { this.offset = 0; this.visible = 110; this.draw(); });
  }

  all() {
    if (!this.data) return [];
    const c = [...this.data.candles];
    if (this.data.forming) c.push({ ...this.data.forming, forming: true });
    return c;
  }

  clampOffset() {
    const n = this.all().length;
    this.offset = Math.max(0, Math.min(Math.max(0, n - 20), this.offset));
  }

  plotW() { return this.cv.clientWidth - 72; }

  draw() {
    const cv = this.cv;
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth;
    const H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = C.bg;
    g.fillRect(0, 0, W, H);
    const candles = this.all();
    if (!candles.length) return;

    const axisW = 72;
    const timeH = 20;
    const rsiH = Math.max(60, Math.round(H * 0.2));
    const mainH = H - timeH - rsiH - 6;
    const pw = W - axisW;
    const n = candles.length;
    const end = n - this.offset;
    const start = Math.max(0, end - this.visible);
    const vis = candles.slice(start, end);
    const cw = pw / this.visible;
    const xOf = (idx) => (idx - start) * cw + cw / 2 + (this.visible - vis.length) * cw;
    const ov = this.data.overlays || {};
    const ovAt = (arr, idx) => (arr && idx < arr.length ? arr[idx] : null);

    // Ártartomány
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = start; k < end; k++) {
      lo = Math.min(lo, candles[k].l); hi = Math.max(hi, candles[k].h);
      if (this.opts.bb) { const u = ovAt(ov.bbUpper, k); const l = ovAt(ov.bbLower, k); if (u) hi = Math.max(hi, u); if (l) lo = Math.min(lo, l); }
    }
    const pad = (hi - lo) * 0.08 || hi * 0.001;
    lo -= pad; hi += pad;
    const yOf = (p) => 8 + (1 - (p - lo) / (hi - lo)) * (mainH - 8);
    const digits = this.data.digits ?? 5;

    // Rács + ártengely
    g.font = '11px ui-monospace, Menlo, monospace';
    g.textBaseline = 'middle';
    const steps = 6;
    for (let s = 0; s <= steps; s++) {
      const p = lo + ((hi - lo) * s) / steps;
      const y = yOf(p);
      g.strokeStyle = C.grid; g.beginPath(); g.moveTo(0, y); g.lineTo(pw, y); g.stroke();
      g.fillStyle = C.text; g.fillText(p.toFixed(digits), pw + 6, y);
    }
    // Időtengely
    const tStep = Math.max(1, Math.round(90 / cw));
    g.textBaseline = 'top';
    for (let k = start; k < end; k += tStep) {
      const x = xOf(k);
      g.strokeStyle = C.grid; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, mainH); g.stroke();
      if (x > 18 && x < pw - 18) { g.fillStyle = C.text; g.fillText(fmtTime(candles[k].t), x - 16, H - timeH + 4); }
    }

    // A fő ablak rajzolása a saját területére vágva
    g.save();
    g.beginPath(); g.rect(0, 0, pw, mainH); g.clip();

    // Bollinger
    if (this.opts.bb && ov.bbUpper) {
      g.fillStyle = C.bbFill;
      g.beginPath();
      let first = true;
      for (let k = start; k < Math.min(end, ov.bbUpper.length); k++) { const v = ov.bbUpper[k]; if (v == null) continue; const x = xOf(k); if (first) { g.moveTo(x, yOf(v)); first = false; } else g.lineTo(x, yOf(v)); }
      for (let k = Math.min(end, ov.bbLower.length) - 1; k >= start; k--) { const v = ov.bbLower[k]; if (v == null) continue; g.lineTo(xOf(k), yOf(v)); }
      g.closePath(); g.fill();
      line(g, ov.bbUpper, start, end, xOf, yOf, C.bb, 1);
      line(g, ov.bbLower, start, end, xOf, yOf, C.bb, 1);
      line(g, ov.bbMid, start, end, xOf, yOf, 'rgba(47,140,255,0.3)', 1, [4, 4]);
    }

    // Támasz / ellenállás
    if (this.opts.sr && this.data.levels) {
      g.setLineDash([6, 5]);
      for (const lv of this.data.levels) {
        if (lv.price < lo || lv.price > hi) continue;
        const y = yOf(lv.price);
        g.strokeStyle = lv.kind === 'support' ? 'rgba(25,212,138,0.45)' : lv.kind === 'resistance' ? 'rgba(255,77,109,0.45)' : C.sr;
        g.lineWidth = Math.min(3, 0.8 + lv.touches * 0.3);
        g.beginPath(); g.moveTo(0, y); g.lineTo(pw, y); g.stroke();
      }
      g.setLineDash([]); g.lineWidth = 1;
    }

    // Gyertyák
    const bw = Math.max(1, cw * 0.68);
    for (let k = start; k < end; k++) {
      const c = candles[k];
      const x = xOf(k);
      const up = c.c >= c.o;
      const col = up ? C.up : C.down;
      g.strokeStyle = col;
      g.fillStyle = c.forming ? 'transparent' : col;
      g.globalAlpha = c.forming ? 0.85 : 1;
      g.beginPath(); g.moveTo(x, yOf(c.h)); g.lineTo(x, yOf(c.l)); g.stroke();
      const y1 = yOf(Math.max(c.o, c.c));
      const y2 = yOf(Math.min(c.o, c.c));
      const h = Math.max(1, y2 - y1);
      if (c.forming) { g.setLineDash([2, 2]); g.strokeRect(x - bw / 2, y1, bw, h); g.setLineDash([]); }
      else g.fillRect(x - bw / 2, y1, bw, h);
      g.globalAlpha = 1;
    }

    // EMA-k
    if (this.opts.ema) {
      line(g, ov.ema200, start, end, xOf, yOf, C.ema200, 1.4);
      line(g, ov.ema50, start, end, xOf, yOf, C.ema50, 1.3);
      line(g, ov.ema21, start, end, xOf, yOf, C.ema21, 1.3);
      line(g, ov.ema9, start, end, xOf, yOf, C.ema9, 1.1);
    }

    // ZigZag (csak megerősített pontok)
    if (this.opts.zz && this.data.zigzag?.length) {
      const idxOf = new Map(candles.map((c, k) => [c.t, k]));
      g.strokeStyle = C.zz; g.lineWidth = 1.5; g.beginPath();
      let started = false;
      for (const z of this.data.zigzag) {
        const k = idxOf.get(z.t);
        if (k == null) continue;
        const x = xOf(k); const y = yOf(z.price);
        if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
      }
      g.stroke(); g.lineWidth = 1;
      for (const z of this.data.zigzag) {
        const k = idxOf.get(z.t);
        if (k == null || k < start || k >= end) continue;
        g.fillStyle = C.zz; g.beginPath(); g.arc(xOf(k), yOf(z.price), 2.5, 0, Math.PI * 2); g.fill();
      }
    }

    // Jelzésjelölők
    if (this.data.signals?.length) {
      const idxOf = new Map(candles.map((c, k) => [c.t, k]));
      for (const s of this.data.signals) {
        const k = idxOf.get(s.candleTime);
        if (k == null || k < start || k >= end) continue;
        const x = xOf(k);
        const buy = s.direction === 'BUY';
        const c = candles[k];
        const y = buy ? yOf(c.l) + 14 : yOf(c.h) - 14;
        g.fillStyle = buy ? C.up : C.down;
        g.beginPath();
        if (buy) { g.moveTo(x, y - 9); g.lineTo(x - 7, y + 3); g.lineTo(x + 7, y + 3); }
        else { g.moveTo(x, y + 9); g.lineTo(x - 7, y - 3); g.lineTo(x + 7, y - 3); }
        g.closePath(); g.fill();
        // Belépő ár a lejáratig
        const ek = k + (s.expiryCandles || 2);
        g.strokeStyle = buy ? 'rgba(25,212,138,.7)' : 'rgba(255,77,109,.7)';
        g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(x, yOf(s.entryPrice)); g.lineTo(Math.min(pw, xOf(ek)), yOf(s.entryPrice)); g.stroke();
        g.setLineDash([]);
        if (s.result && s.result !== 'OPEN') {
          g.fillStyle = s.result === 'WIN' ? C.up : s.result === 'LOSS' ? C.down : '#f5b942';
          g.font = 'bold 10px ui-monospace, monospace';
          g.fillText(s.result === 'WIN' ? '✓' : s.result === 'LOSS' ? '✗' : '=', Math.min(pw - 8, xOf(ek)) + 2, yOf(s.entryPrice) - 6);
          g.font = '11px ui-monospace, Menlo, monospace';
        }
      }
    }

    g.restore();

    // Aktuális ár vonal
    const last = candles[n - 1];
    const yl = Math.max(9, Math.min(mainH - 9, yOf(last.c)));
    g.strokeStyle = last.c >= last.o ? C.up : C.down;
    g.setLineDash([2, 3]); g.beginPath(); g.moveTo(0, yl); g.lineTo(pw, yl); g.stroke(); g.setLineDash([]);
    g.fillStyle = last.c >= last.o ? C.up : C.down;
    g.fillRect(pw, yl - 9, axisW, 18);
    g.fillStyle = '#04120b'; g.textBaseline = 'middle'; g.font = 'bold 11px ui-monospace, monospace';
    g.fillText(last.c.toFixed(digits), pw + 5, yl);
    g.font = '11px ui-monospace, Menlo, monospace';

    // RSI alablak
    const ry0 = mainH + 6;
    const ryOf = (v) => ry0 + (1 - v / 100) * rsiH;
    g.fillStyle = 'rgba(255,255,255,0.02)'; g.fillRect(0, ry0, pw, rsiH);
    g.fillStyle = 'rgba(124,92,255,0.07)'; g.fillRect(0, ryOf(70), pw, ryOf(30) - ryOf(70));
    g.strokeStyle = C.grid;
    for (const v of [30, 50, 70]) { const y = ryOf(v); g.beginPath(); g.moveTo(0, y); g.lineTo(pw, y); g.stroke(); g.fillStyle = C.text; g.fillText(String(v), pw + 6, y); }
    line(g, ov.rsi, start, end, xOf, ryOf, C.rsi, 1.3);
    g.fillStyle = C.text; g.fillText('RSI 14', 6, ry0 + 9);

    // Szálkereszt
    if (this.mouse && this.mouse.x < pw) {
      const k = Math.round(start + (this.mouse.x - (this.visible - vis.length) * cw - cw / 2) / cw);
      if (k >= start && k < end) {
        const c = candles[k];
        const x = xOf(k);
        g.strokeStyle = C.cross; g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H - timeH); g.stroke();
        if (this.mouse.y < mainH) { g.beginPath(); g.moveTo(0, this.mouse.y); g.lineTo(pw, this.mouse.y); g.stroke(); }
        g.setLineDash([]);
        const txt = `${fmtDate(c.t)}  O ${c.o.toFixed(digits)}  H ${c.h.toFixed(digits)}  L ${c.l.toFixed(digits)}  C ${c.c.toFixed(digits)}${c.forming ? '  (alakuló)' : ''}${ovAt(ov.rsi, k) != null ? `  RSI ${ovAt(ov.rsi, k).toFixed(1)}` : ''}`;
        g.fillStyle = 'rgba(10,14,30,0.9)';
        const tw = g.measureText(txt).width + 12;
        g.fillRect(6, 6, tw, 20);
        g.fillStyle = '#dfe4ff'; g.textBaseline = 'middle'; g.fillText(txt, 12, 16);
        if (this.mouse.y < mainH) {
          const p = lo + (1 - (this.mouse.y - 8) / (mainH - 8)) * (hi - lo);
          g.fillStyle = '#2a3566'; g.fillRect(pw, this.mouse.y - 9, axisW, 18);
          g.fillStyle = '#fff'; g.fillText(p.toFixed(digits), pw + 5, this.mouse.y);
        }
      }
    }
  }
}

function line(g, arr, start, end, xOf, yOf, color, width = 1, dash) {
  if (!arr) return;
  g.strokeStyle = color; g.lineWidth = width;
  if (dash) g.setLineDash(dash);
  g.beginPath();
  let pen = false;
  for (let k = start; k < Math.min(end, arr.length); k++) {
    const v = arr[k];
    if (v == null) { pen = false; continue; }
    const x = xOf(k); const y = yOf(v);
    if (!pen) { g.moveTo(x, y); pen = true; } else g.lineTo(x, y);
  }
  g.stroke();
  g.setLineDash([]); g.lineWidth = 1;
}

function dist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1; }
const pad2 = (v) => String(v).padStart(2, '0');
function fmtTime(t) { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
function fmtDate(t) { const d = new Date(t); return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; }
