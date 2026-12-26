// SMART PRECISION AI PRO – felület logika.
import { api, connectEvents, setToken, setUnauthorizedHandler } from './api.js';
import { PriceChart } from './chart.js';
import { notifySignal, toast, getPrefs, setPrefs, requestPush, pushState, pushSupported, playSignalSound } from './notify.js';

// ---------- Segédek ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = (v) => String(v).padStart(2, '0');
const fmtDT = (t) => { if (!t) return '—'; const d = new Date(t); return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
const fmtT = (t) => { if (!t) return '—'; const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
const fmtExp = (ms) => (ms < 60000 ? `${Math.round(ms / 1000)} mp` : `${+(ms / 60000).toFixed(1)} perc`);
const scoreCls = (s) => (s >= 80 ? 'hi' : s >= 70 ? 'mid' : 'lo');
const rate = (b) => (b && b.winRate != null ? `${b.winRate.toFixed(1)}%` : '—');
const RES_LABEL = { WIN: 'Sikeres', LOSS: 'Sikertelen', DRAW: 'Döntetlen', OPEN: 'Nyitott', VOID: 'Nem értékelhető' };
const MODE_LABEL = { trend: 'trendkövető', range: 'oldalazó', reversal: 'fordulós', blocked: 'tiltva' };

const state = {
  meta: null,
  settings: null,
  status: null,
  analyses: new Map(),
  signals: [],
  chartAsset: localStorage.getItem('spa.chartAsset') || 'BTCUSD',
  chartTf: localStorage.getItem('spa.chartTf') || 'M1',
  chartData: null,
  chartBusy: false,
  view: 'dashboard',
  lastBacktest: null,
};

const digitsOf = (assetId) => state.meta?.assets.find((a) => a.id === assetId)?.digits ?? 5;
const fmtP = (v, assetId) => (v == null || !Number.isFinite(v) ? '—' : Number(v).toFixed(digitsOf(assetId)));
const assetName = (id) => state.meta?.assets.find((a) => a.id === id)?.name ?? id;

// ---------- Indítás ----------
const chart = new PriceChart($('#chart'));

setUnauthorizedHandler(() => {
  const dlg = $('#tokenDlg');
  if (!dlg.open) dlg.showModal();
});
$('#tokenForm').addEventListener('submit', () => { setToken($('#tokenInput').value.trim()); location.reload(); });

async function init() {
  try {
    state.meta = await api('/api/meta');
    [state.settings, state.status, state.signals] = await Promise.all([api('/api/settings'), api('/api/status'), api('/api/signals?limit=300')]);
    (await api('/api/analyses')).forEach((a) => state.analyses.set(`${a.asset}:${a.tf}`, a));
  } catch (err) {
    toast({ title: 'Hiba a betöltéskor', body: err.message, cls: 'sell', timeout: 0 });
    setConn(false, err.message);
    setTimeout(init, 4000);
    return;
  }
  buildSelectors();
  renderSettings();
  renderRun();
  renderAll();
  loadStats();
  loadBacktests();
  refreshChart();
  setInterval(refreshChart, 2000);
  setInterval(tickTimers, 1000);
  setInterval(loadStats, 30_000);
  connectEvents({
    hello: (d) => { state.status = d.status; state.settings = d.settings; renderRun(); renderSys(); },
    status: (d) => { state.status = d; renderSys(); renderAnalyses(); },
    settings: (d) => { state.settings = d; renderRun(); },
    analysis: (a) => { state.analyses.set(`${a.asset}:${a.tf}`, a); renderAnalyses(); },
    signal: (s) => onSignal(s),
    'signal-closed': (s) => onSignalClosed(s),
    'backtest-progress': (p) => onBacktestProgress(p),
  }, (st) => setConn(st === 'open'));
}

function setConn(ok, msg) {
  const p = $('#connPill');
  p.className = `pill ${ok ? 'pill-ok' : 'pill-bad'}`;
  $('span', p).textContent = ok ? 'Élő kapcsolat' : msg || 'Nincs kapcsolat a szerverrel';
}

// ---------- Navigáció ----------
function showView(v) {
  state.view = v;
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === v));
  $$('.view').forEach((s) => s.classList.toggle('active', s.id === `view-${v}`));
  if (v === 'history') loadHistory();
  if (v === 'stats') loadStats();
  if (v === 'dashboard') setTimeout(() => chart.draw(), 30);
}
$$('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) { e.preventDefault(); showView(g.dataset.goto); } });

// ---------- Óra ----------
function tickClock() {
  const d = new Date();
  $('#clock').textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
setInterval(tickClock, 1000); tickClock();

// ---------- Indítás / leállítás ----------
function renderRun() {
  const b = $('#runBtn');
  const on = state.settings?.running;
  b.textContent = on ? '■ Elemzés leállítása' : '▶ Elemzés indítása';
  b.classList.toggle('running', Boolean(on));
}
$('#runBtn').addEventListener('click', async () => {
  try {
    state.settings = await api(state.settings?.running ? '/api/monitor/stop' : '/api/monitor/start', { method: 'POST' });
    renderRun();
    toast({ title: state.settings.running ? 'Piacfigyelés elindítva' : 'Piacfigyelés leállítva', body: state.settings.running ? 'Az elemzés minden gyertyazárás után lefut a figyelt eszközökön.' : 'Új jelzés nem keletkezik; a nyitott jelzések kiértékelése folytatódik.' });
  } catch (err) { toast({ title: 'Hiba', body: err.message, cls: 'sell' }); }
});

// ---------- Választók ----------
function buildSelectors() {
  const byMarket = (m) => state.meta.assets.filter((a) => a.market === m);
  const opts = Object.entries(state.meta.markets).map(([m, label]) => `<optgroup label="${esc(label)}">${byMarket(m).map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</optgroup>`).join('');
  for (const sel of ['#chartAsset', '#btAsset']) $(sel).innerHTML = opts;
  $('#hAsset').innerHTML = `<option value="">Minden eszköz</option>${opts}`;
  if (!state.meta.assets.some((a) => a.id === state.chartAsset)) state.chartAsset = 'BTCUSD';
  $('#chartAsset').value = state.chartAsset;
  $('#btAsset').value = state.chartAsset;
  $('#chartTf').innerHTML = state.meta.timeframes.map((tf) => `<button type="button" data-tf="${tf}" class="${tf === state.chartTf ? 'active' : ''}">${tf}</button>`).join('');
  const tfOpts = state.meta.timeframes.map((tf) => `<option>${tf}</option>`).join('');
  $('#btTf').innerHTML = tfOpts;
  $('#btTf').value = 'M1';
  $('#hTf').innerHTML = `<option value="">Minden idősík</option>${tfOpts}`;
}
$('#chartAsset').addEventListener('change', (e) => { state.chartAsset = e.target.value; localStorage.setItem('spa.chartAsset', state.chartAsset); state.chartData = null; refreshChart(true); });
$('#chartTf').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tf]'); if (!b) return;
  state.chartTf = b.dataset.tf; localStorage.setItem('spa.chartTf', state.chartTf);
  $$('#chartTf button').forEach((x) => x.classList.toggle('active', x === b));
  state.chartData = null; refreshChart(true);
});
for (const [id, key] of [['#ovEma', 'ema'], ['#ovBb', 'bb'], ['#ovSr', 'sr'], ['#ovZz', 'zz']]) $(id).addEventListener('change', (e) => chart.setOptions({ [key]: e.target.checked }));

// ---------- Grafikon ----------
async function refreshChart(force = false) {
  if (state.chartBusy || (!force && (document.hidden || state.view !== 'dashboard'))) return;
  state.chartBusy = true;
  const asset = state.chartAsset;
  const tf = state.chartTf;
  try {
    const d = await api(`/api/chart?asset=${encodeURIComponent(asset)}&tf=${tf}&limit=300`);
    if (asset !== state.chartAsset || tf !== state.chartTf) return;
    state.chartData = d;
    const a = d.analysis;
    chart.setData({
      key: `${asset}:${tf}`, candles: d.candles, forming: d.forming, overlays: d.overlays, digits: d.asset.digits,
      levels: a?.levels || [], zigzag: a?.zigzag || [], signals: d.signals,
    });
    const live = d.forming?.c ?? d.candles.at(-1)?.c;
    $('#chartPrice').textContent = live != null ? live.toFixed(d.asset.digits) : '—';
    const srcOk = d.providerStatus?.ok;
    $('#chartSource').textContent = `${d.source}${d.asset.note ? ' · ' + d.asset.note : ''}${d.candles.length ? ' · utolsó lezárt: ' + fmtT(d.candles.at(-1).t + tfMs(tf)) : ''}`;
    const ov = $('#chartOverlay');
    ov.style.cssText = '';
    if (!d.candles.length) {
      ov.innerHTML = `<div class="ov-box"><div>NINCS ADATKAPCSOLAT</div><div class="small muted mt6">${esc(d.error || d.quality?.reason || 'Nincs elérhető adat')}</div><div class="small muted mt6">A rendszer nem talál ki árfolyamot – adat nélkül nincs grafikon és nincs jelzés.</div></div>`;
      ov.classList.remove('hidden');
    } else if (!d.quality?.ok || srcOk === false) {
      ov.innerHTML = `<div class="ov-box"><div>${esc(d.quality?.reason || d.error || 'Adatkapcsolati hiba')}</div><div class="small muted mt6">A grafikon az utolsó ismert adatokat mutatja. Jelzés ilyenkor nem keletkezik.</div></div>`;
      ov.classList.remove('hidden');
      ov.style.pointerEvents = 'none';
      ov.style.background = 'transparent';
      ov.style.alignItems = 'flex-start';
    } else {
      ov.classList.add('hidden');
    }
    renderScore(a, d);
    renderTrend(a, d);
  } catch (err) {
    $('#chartOverlay').innerHTML = `<div class="ov-box">${esc(err.message)}</div>`;
    $('#chartOverlay').classList.remove('hidden');
  } finally {
    state.chartBusy = false;
  }
}
const TFMS = { S30: 30000, M1: 60000, M5: 300000, M15: 900000 };
const tfMs = (tf) => TFMS[tf];

function renderScore(a, d) {
  $('#scoreAsset').textContent = `${d.asset.name} · ${d.tf}`;
  const arc = $('#gArc');
  if (!a || !a.ready) {
    $('#gVal').textContent = '—';
    $('#gLbl').textContent = a ? 'Kevés adat' : 'Nincs elemzés';
    arc.style.strokeDashoffset = 157;
    $('#sBuy').textContent = '—'; $('#sSell').textContent = '—';
    $('#sBuyMode').textContent = ''; $('#sSellMode').textContent = '';
    $('#scoreWhy').innerHTML = a ? a.decision.why.map((w) => `<div class="no">• ${esc(w)}</div>`).join('') : '';
    return;
  }
  const dec = a.decision;
  const s = dec.score;
  $('#gVal').textContent = s.toFixed(0);
  $('#gLbl').textContent = dec.signal ? `${dec.direction} · ${dec.gradeLabel}` : (s >= 70 ? 'Feltétel nem teljesül' : 'Nincs jelzés');
  arc.style.strokeDashoffset = 157 - (157 * Math.min(100, s)) / 100;
  arc.style.stroke = s >= 90 ? '#2f8cff' : s >= 80 ? '#7c5cff' : s >= 70 ? '#8cc2ff' : '#4a5275';
  $('#sBuy').textContent = a.buy.score.toFixed(1);
  $('#sSell').textContent = a.sell.score.toFixed(1);
  $('#sBuyMode').textContent = MODE_LABEL[a.buy.mode] || a.buy.mode;
  $('#sSellMode').textContent = MODE_LABEL[a.sell.mode] || a.sell.mode;
  const lines = [];
  if (dec.signal) {
    lines.push(...dec.reasons.map((r) => `<div class="ok">✓ ${esc(r)}</div>`));
  } else {
    lines.push(...(dec.why || []).map((w) => `<div class="no">✗ ${esc(w)}</div>`));
  }
  const best = a.buy.score >= a.sell.score ? a.buy : a.sell;
  if (best.confirmations?.length) lines.push(`<div class="ok small">Megerősítők: ${esc(best.confirmations.join(', '))}</div>`);
  if (best.against?.length) lines.push(`<div class="no small">Ellene szól: ${esc(best.against.join(', '))}</div>`);
  $('#scoreWhy').innerHTML = lines.join('') + (a.preview ? '<div class="small muted">Élő nézet elemzése (jelzést csak a futó piacfigyelő rögzít)</div>' : '');
}

function regimeCls(r) {
  if (!r) return 'rg-bad';
  if (r.includes('UP')) return 'rg-up';
  if (r.includes('DOWN')) return 'rg-down';
  if (r === 'RANGE') return 'rg-range';
  return 'rg-bad';
}

function renderTrend(a) {
  const box = $('#trendBox');
  if (!a || !a.ready) { box.innerHTML = '<span class="muted">Nincs elég adat a piaci helyzet felismeréséhez.</span>'; return; }
  const i = a.indicators;
  const htf = (a.htf || []).map((h) => `<span class="flag">${esc(h.tf)}: ${h.dir == null ? 'n/a' : h.dir > 0 ? '▲ emelkedő' : h.dir < 0 ? '▼ csökkenő' : '◆ semleges'}</span>`).join('');
  box.innerHTML = `
    <div class="regime-badge ${regimeCls(a.regime)}">${esc(a.regimeLabel)}</div>
    <div class="trend-row"><span class="muted">Trend iránya</span><b>${esc(a.trendLabel)} (${a.trendScore})</b></div>
    <div class="trend-row"><span class="muted">Szerkezet</span><b>${esc(a.swing)}</b></div>
    <div class="trend-row"><span class="muted">ADX / +DI / −DI</span><b>${i.adx} / ${i.pdi} / ${i.mdi}</b></div>
    <div class="trend-row"><span class="muted">RSI · Stoch K/D</span><b>${i.rsi} · ${i.stochK}/${i.stochD}</b></div>
    <div class="trend-row"><span class="muted">MACD hiszt.</span><b>${i.macdHist}</b></div>
    <div class="trend-row"><span class="muted">ATR (százalékrang)</span><b>${i.atr} (${i.atrRank != null ? Math.round(i.atrRank * 100) + '%' : '—'})</b></div>
    <div class="trend-row"><span class="muted">Támasz / ellenállás</span><b>${a.support ? a.support.price : '—'} / ${a.resistance ? a.resistance.price : '—'}</b></div>
    <div>${htf}</div>
    <div>${(a.flags || []).map((f) => `<span class="flag">${esc(f.label)}</span>`).join('')}${(a.patterns || []).map((p) => `<span class="flag">${esc(p)}</span>`).join('')}</div>`;
}

// ---------- Jelzések ----------
function onSignal(s) {
  state.signals.unshift(s);
  renderSignals();
  renderRecent();
  notifySignal(s, () => { showView('dashboard'); state.chartAsset = s.asset; $('#chartAsset').value = s.asset; state.chartTf = s.tf; $$('#chartTf button').forEach((x) => x.classList.toggle('active', x.dataset.tf === s.tf)); refreshChart(true); });
  if (s.asset === state.chartAsset) refreshChart(true);
}

function onSignalClosed(s) {
  const k = state.signals.findIndex((x) => x.id === s.id);
  if (k >= 0) state.signals[k] = s; else state.signals.unshift(s);
  renderSignals();
  renderRecent();
  loadStats();
  toast({ title: `${s.assetName} ${s.direction} lezárva: ${RES_LABEL[s.result]}`, body: `Belépő ${s.entryPrice} → záró ${s.exitPrice ?? '—'}`, cls: s.result === 'WIN' ? 'buy' : s.result === 'LOSS' ? 'sell' : 'info' });
}

function signalCard(s) {
  const strong = s.score >= 80;
  const very = s.score >= 90;
  const open = s.status === 'OPEN';
  const htf = (s.htf || []).map((h) => `${h.tf} ${h.dir > 0 ? '▲' : h.dir < 0 ? '▼' : '◆'}`).join(' · ');
  return `
  <div class="sig ${s.direction === 'BUY' ? 'buy' : 'sell'} ${very ? 'very-strong' : strong ? 'strong' : ''} ${open ? '' : 'closed'}" data-id="${esc(s.id)}">
    <div class="sig-top">
      <div><div class="sig-dir">${s.direction === 'BUY' ? '▲ BUY' : '▼ SELL'}</div><div class="sig-asset">${esc(s.assetName)} <span class="muted small">${esc(s.tf)}</span></div></div>
      <div class="sig-score"><b>${s.score.toFixed(1)}</b><div class="sig-grade">${esc(s.gradeLabel)}</div></div>
    </div>
    <div class="sig-grid">
      <div><span>Belépési ár</span><b>${fmtP(s.entryPrice, s.asset)}</b></div>
      <div><span>Aktuális ár</span><b data-live="${esc(s.asset)}">${fmtP(s.currentPrice, s.asset)}</b></div>
      <div><span>Lejárat</span><b>${fmtExp(s.expiryMs)}</b></div>
      <div><span>Trend</span><b>${esc(s.trendLabel)}</b></div>
      <div><span>Jelzés ideje</span><b>${fmtT(s.signalTime)}</b></div>
      <div><span>${open ? 'Hátralévő' : 'Eredmény'}</span><b>${open ? `<span class="countdown" data-exp="${s.expiresAt}">—</span>` : `<span class="res ${s.result}">${RES_LABEL[s.result]}</span>`}</b></div>
    </div>
    <div class="small muted">${esc(s.setup)} · ${esc(s.regimeLabel)}${htf ? ' · ' + esc(htf) : ''}</div>
    <ul class="sig-reasons">${(s.reasons || []).slice(0, 4).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    <div class="sig-conf">${(s.confirmations || []).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
  </div>`;
}

function renderSignals() {
  const open = state.signals.filter((s) => s.status === 'OPEN');
  const recentClosed = state.signals.filter((s) => s.status !== 'OPEN').slice(0, Math.max(0, 6 - open.length));
  const list = [...open, ...recentClosed];
  $('#activeSignals').innerHTML = list.length ? list.map(signalCard).join('') : '<div class="empty">Még nincs jelzés. A rendszer csak akkor jelez, ha minden feltétel teljesül – a minőség fontosabb, mint a mennyiség.</div>';
  tickTimers();
}
$('#activeSignals').addEventListener('click', (e) => { const c = e.target.closest('.sig'); if (c) showDetail(c.dataset.id); });

function tickTimers() {
  const now = Date.now();
  $$('.countdown').forEach((el) => {
    const left = Number(el.dataset.exp) - now;
    el.textContent = left > 0 ? `${Math.floor(left / 60000)}:${pad2(Math.floor((left % 60000) / 1000))}` : 'kiértékelés…';
  });
  if (state.chartData) {
    const live = state.chartData.forming?.c;
    if (live != null) $$(`[data-live="${CSS.escape(state.chartAsset)}"]`).forEach((el) => { el.textContent = fmtP(live, state.chartAsset); });
  }
}

function historyRow(s, full) {
  const cells = [
    `<td class="num">${fmtDT(s.signalTime)}</td>`,
    `<td><b>${esc(s.assetName)}</b></td>`,
    full ? `<td class="muted">${esc(state.meta.markets[s.market] || s.market)}</td>` : '',
    `<td>${esc(s.tf)}</td>`,
    `<td class="dir-${s.direction}">${s.direction}</td>`,
    `<td class="sc ${scoreCls(s.score)}">${s.score.toFixed(1)}</td>`,
    full ? `<td class="muted">${esc(s.gradeLabel)}</td>` : '',
    full ? `<td>${esc(s.trendLabel)}</td>` : '',
    `<td class="num">${fmtP(s.entryPrice, s.asset)}</td>`,
    `<td>${fmtExp(s.expiryMs)}</td>`,
    `<td class="num">${s.exitPrice != null ? fmtP(s.exitPrice, s.asset) : '—'}</td>`,
    `<td><span class="res ${s.status === 'OPEN' ? 'OPEN' : s.result}">${RES_LABEL[s.status === 'OPEN' ? 'OPEN' : s.result]}</span></td>`,
    full ? '<td><span class="link small">részletek</span></td>' : '',
  ];
  return `<tr class="clickable" data-id="${esc(s.id)}">${cells.join('')}</tr>`;
}

function renderRecent() {
  $('#recentTbl tbody').innerHTML = state.signals.slice(0, 12).map((s) => historyRow(s, false)).join('') || '<tr><td colspan="9" class="muted">Nincs még jelzés</td></tr>';
}
for (const id of ['#recentTbl', '#historyTbl']) $(id).addEventListener('click', (e) => { const r = e.target.closest('tr[data-id]'); if (r) showDetail(r.dataset.id); });

let historyCache = [];
async function loadHistory() {
  const q = new URLSearchParams({ limit: '1000' });
  for (const [id, key] of [['#hAsset', 'asset'], ['#hTf', 'tf'], ['#hDir', 'direction'], ['#hRes', 'result']]) if ($(id).value) q.set(key, $(id).value);
  try {
    historyCache = await api(`/api/signals?${q}`);
    $('#historyTbl tbody').innerHTML = historyCache.map((s) => historyRow(s, true)).join('') || '<tr><td colspan="13" class="muted">Nincs a szűrésnek megfelelő jelzés</td></tr>';
  } catch (err) { toast({ title: 'Előzmények', body: err.message, cls: 'sell' }); }
}
['#hAsset', '#hTf', '#hDir', '#hRes'].forEach((id) => $(id).addEventListener('change', loadHistory));
$('#hReload').addEventListener('click', loadHistory);

function showDetail(id) {
  const s = state.signals.find((x) => x.id === id) || historyCache.find((x) => x.id === id) || state.lastBacktest?.trades.find((x) => x.id === id);
  if (!s) return;
  const i = s.indicators || {};
  $('#detailBody').innerHTML = `
    <div class="card-title"><span class="dir-${s.direction}">${s.direction}</span> ${esc(s.assetName || assetName(s.asset))} · ${esc(s.tf)} · <span class="sc ${scoreCls(s.score)}">${s.score.toFixed(1)} pont</span></div>
    <div class="detail-grid">
      <div><span>Erősség</span>${esc(s.gradeLabel || s.grade)}</div>
      <div><span>Setup</span>${esc(s.setup)}</div>
      <div><span>Piaci helyzet</span>${esc(s.regimeLabel || s.regime)}</div>
      <div><span>Trend</span>${esc(s.trendLabel || '—')}</div>
      <div><span>Jelzés ideje (gyertyazárás)</span>${fmtDT(s.signalTime)}</div>
      <div><span>Lejárat</span>${fmtDT(s.expiresAt || s.closeTime)} (${fmtExp(s.expiryMs || s.expiryCandles * tfMs(s.tf))})</div>
      <div><span>Belépési ár</span>${fmtP(s.entryPrice, s.asset)}</div>
      <div><span>Záró ár</span>${s.exitPrice != null ? fmtP(s.exitPrice, s.asset) : '—'}</div>
      <div><span>Eredmény</span><span class="res ${s.status === 'OPEN' ? 'OPEN' : s.result}">${RES_LABEL[s.status === 'OPEN' ? 'OPEN' : s.result]}</span></div>
      ${s.agreement != null ? `<div><span>Indikátor-egyetértés</span>${Math.round(s.agreement * 100)}%</div>` : ''}
      ${s.source ? `<div><span>Adatforrás</span>${esc(s.source)}</div>` : ''}
      ${s.engine ? `<div><span>Motor</span>${esc(s.engine)}</div>` : ''}
    </div>
    ${s.reasons ? `<div class="card-title">Elemzés indoklása</div><ul class="sig-reasons">${s.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    ${s.confirmations ? `<div class="card-title mt">Megerősítő indikátorok</div><div class="sig-conf">${s.confirmations.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}${(s.against || []).map((c) => `<span class="chip neg">${esc(c)}</span>`).join('')}</div>` : ''}
    ${s.penalties?.length ? `<div class="card-title mt">Levonások</div><ul class="sig-reasons">${s.penalties.map((p) => `<li>−${p.pts}: ${esc(p.why)}</li>`).join('')}</ul>` : ''}
    ${s.indicators ? `<div class="card-title mt">Indikátorok a jelzés pillanatában (rögzített, nem módosul)</div><div class="detail-grid">${Object.entries(i).map(([k, v]) => `<div><span>${esc(k)}</span>${v ?? '—'}</div>`).join('')}</div>` : ''}
    ${s.evalNote ? `<p class="muted small">${esc(s.evalNote)}</p>` : ''}`;
  $('#detailDlg').showModal();
}

// ---------- Aktív elemzések ----------
function renderAnalyses() {
  const pairs = state.status?.pairs || [];
  const rows = pairs.map((p) => {
    const a = state.analyses.get(`${p.asset}:${p.tf}`);
    const htf = a?.htf?.map((h) => `${h.tf}${h.dir == null ? '?' : h.dir > 0 ? '▲' : h.dir < 0 ? '▼' : '◆'}`).join(' ') || '—';
    let st;
    if (a?.decision?.signal) st = `<span class="dir-${a.decision.direction}">${a.decision.direction} jelzés</span>`;
    else if (p.ok === false) st = `<span class="st-bad" title="${esc(p.message)}">${esc(p.message)}</span>`;
    else if (a?.decision?.why?.length) st = `<span class="st-wait" title="${esc(a.decision.why.join(' · '))}">${esc(a.decision.why[0])}</span>`;
    else st = `<span class="st-wait">${esc(p.message)}</span>`;
    return `<tr class="clickable" data-asset="${esc(p.asset)}" data-tf="${esc(p.tf)}">
      <td><b>${esc(p.name)}</b></td><td>${esc(p.tf)}</td><td class="num">${fmtP(p.price, p.asset)}</td>
      <td>${a?.ready ? `<span class="regime-badge rb-sm ${regimeCls(a.regime)}">${esc(a.regimeLabel)}</span>` : '<span class="muted">—</span>'}</td>
      <td class="num">${esc(htf)}</td>
      <td class="sc ${scoreCls(a?.buy?.score ?? 0)}">${a?.buy ? a.buy.score.toFixed(0) : '—'}</td>
      <td class="sc ${scoreCls(a?.sell?.score ?? 0)}">${a?.sell ? a.sell.score.toFixed(0) : '—'}</td>
      <td class="reason-cell">${st}</td></tr>`;
  });
  $('#analysesTbl tbody').innerHTML = rows.join('') || '<tr><td colspan="8" class="muted">Nincs kiválasztott eszköz (Beállítások)</td></tr>';
}
$('#analysesTbl').addEventListener('click', (e) => {
  const r = e.target.closest('tr[data-asset]'); if (!r) return;
  state.chartAsset = r.dataset.asset; state.chartTf = r.dataset.tf;
  $('#chartAsset').value = state.chartAsset;
  $$('#chartTf button').forEach((x) => x.classList.toggle('active', x.dataset.tf === state.chartTf));
  state.chartData = null; refreshChart(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ---------- Rendszerállapot ----------
function renderSys() {
  const st = state.status;
  if (!st) return;
  const row = (label, ok, msg) => `<div class="sys-row"><span class="pill ${ok === true ? 'pill-ok' : ok === false ? 'pill-bad' : 'pill-warn'}"><i></i>${esc(label)}</span><span class="msg" title="${esc(msg)}">${esc(msg)}</span></div>`;
  const lag = Date.now() - st.lastTick;
  const html = [
    row('Szerver', lag < 5000, `motor ${st.engine} · futásidő ${Math.round(st.uptimeSec / 60)} perc`),
    row('Piacfigyelés', st.running ? true : null, st.running ? `fut · ${st.pairs.length} pár · sor: ${st.queue}` : 'leállítva'),
    ...Object.entries(st.markets).map(([m, p]) => row(state.meta.markets[m], !p.configured ? false : p.ok, `${p.name}: ${p.message}${p.at ? ' (' + fmtT(p.at) + ')' : ''}`)),
    row('Nyitott jelzések', null, String(st.openSignals)),
    row('Időbélyeg', null, `szerver: ${fmtDT(st.serverTime)} · eltérés: ${Math.round((Date.now() - st.serverTime) / 1000)} mp`),
  ];
  $('#sysStatus').innerHTML = html.join('');
  $('#providerList').innerHTML = Object.entries(st.providers).map(([, p]) => row(p.name, !p.configured ? false : p.ok, p.message)).join('');
}

// ---------- Statisztika ----------
let statsCache = null;
async function loadStats() {
  try { statsCache = await api('/api/stats'); } catch { return; }
  renderMiniStats();
  if (state.view === 'stats') $('#statsView').innerHTML = statsBlock(statsCache, 'Élő jelzések statisztikája', true);
  drawSparklines();
}

function renderMiniStats() {
  const s = statsCache;
  if (!s) return;
  $('#miniStats').innerHTML = `
    <div class="kpi"><span>Összes lezárt</span><b>${s.total}</b></div>
    <div class="kpi rate"><span>Találati arány</span><b>${rate(s)}</b></div>
    <div class="kpi win"><span>Sikeres</span><b>${s.wins}</b></div>
    <div class="kpi loss"><span>Sikertelen</span><b>${s.losses}</b></div>
    <div class="kpi"><span>BUY arány</span><b>${rate(s.byDirection.BUY)}</b></div>
    <div class="kpi"><span>SELL arány</span><b>${rate(s.byDirection.SELL)}</b></div>
    <div class="kpi"><span>Nyitott</span><b>${s.open}</b></div>
    <div class="kpi"><span>Döntetlen / érvénytelen</span><b>${s.draws} / ${s.void}</b></div>`;
}

function breakdown(title, map, labelFn = (k) => k) {
  const entries = Object.entries(map || {});
  if (!entries.length) return `<div class="card"><div class="card-title">${esc(title)}</div><div class="muted small">Nincs adat</div></div>`;
  return `<div class="card"><div class="card-title">${esc(title)}</div><div class="table-wrap"><table class="tbl"><thead><tr><th></th><th>Összes</th><th>Sikeres</th><th>Sikertelen</th><th>Dönt.</th><th>Találati arány</th><th></th></tr></thead><tbody>
    ${entries.map(([k, b]) => `<tr><td><b>${esc(labelFn(k))}</b></td><td>${b.total}</td><td class="st-ok">${b.wins}</td><td class="st-bad">${b.losses}</td><td>${b.draws}</td><td class="num">${rate(b)}</td><td><div class="bar"><i data-w="${b.winRate ?? 0}"></i></div></td></tr>`).join('')}
  </tbody></table></div></div>`;
}

function statsBlock(s, title, live) {
  const kpis = `<div class="card"><div class="card-title">${esc(title)}</div><div class="kpi-row">
    <div class="kpi"><span>Összes jelzés</span><b>${s.total}</b></div>
    <div class="kpi win"><span>Sikeres</span><b>${s.wins}</b></div>
    <div class="kpi loss"><span>Sikertelen</span><b>${s.losses}</b></div>
    <div class="kpi"><span>Döntetlen</span><b>${s.draws}</b></div>
    <div class="kpi rate"><span>Találati arány</span><b>${rate(s)}</b></div>
    ${live ? `<div class="kpi"><span>Nyitott</span><b>${s.open}</b></div><div class="kpi"><span>Nem értékelhető</span><b>${s.void}</b></div>` : ''}
    </div>
    <p class="muted small">Találati arány = sikeres / (sikeres + sikertelen). Csak ténylegesen ellenőrzött, lezárt jelzések számítanak; a döntetlen és a nem értékelhető jelzés nem számít bele.</p>
    <div class="card-title mt">Mozgó találati arány (utolsó 20 jelzés)</div><canvas class="sparkline" data-spark="${live ? 'live' : 'bt'}"></canvas></div>`;
  return `${kpis}
    <div class="grid-2">${breakdown('BUY és SELL külön', s.byDirection)}${breakdown('Pontszám-sávonként', s.byGrade)}</div>
    <div class="grid-2">${breakdown('Eszközönként', s.byAsset, assetName)}${breakdown('Idősíkonként', s.byTf)}</div>
    ${live ? `<div class="grid-2">${breakdown('Piactípusonként', s.byMarket, (k) => state.meta.markets[k] || k)}${breakdown('Napi', s.daily)}</div>` : `<div class="grid-2">${breakdown('Napi', s.daily)}${breakdown('Heti', s.weekly)}</div>`}
    <div class="grid-2">${live ? breakdown('Heti', s.weekly) : ''}${breakdown('Havi', s.monthly)}</div>`;
}

function applyBars() {
  $$('.bar i[data-w]').forEach((el) => { el.style.width = `${Math.max(0, Math.min(100, Number(el.dataset.w)))}%`; });
}

function drawSparklines() {
  applyBars();
  for (const cv of $$('canvas[data-spark]')) {
    const data = cv.dataset.spark === 'live' ? statsCache?.rolling : state.lastBacktest?.stats.rolling;
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth; const H = cv.clientHeight;
    if (!W) continue;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.strokeStyle = 'rgba(148,163,214,.15)';
    g.font = '10px ui-monospace, monospace'; g.fillStyle = '#8a93b2';
    for (const v of [0, 50, 100]) { const y = H - 4 - (v / 100) * (H - 8); g.beginPath(); g.moveTo(28, y); g.lineTo(W, y); g.stroke(); g.fillText(`${v}%`, 0, y + 3); }
    if (!data || data.length < 2) { g.fillText('Kevés adat', W / 2 - 25, H / 2); continue; }
    const grad = g.createLinearGradient(0, 0, W, 0); grad.addColorStop(0, '#7c5cff'); grad.addColorStop(1, '#2f8cff');
    g.strokeStyle = grad; g.lineWidth = 2; g.beginPath();
    data.forEach((p, k) => { const x = 28 + (k / (data.length - 1)) * (W - 30); const y = H - 4 - (p.rate / 100) * (H - 8); if (k) g.lineTo(x, y); else g.moveTo(x, y); });
    g.stroke();
  }
}
window.addEventListener('resize', drawSparklines);

// ---------- Backtest ----------
$('#btForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#btError').classList.add('hidden');
  $('#btRun').disabled = true;
  $('#btProgress').classList.remove('hidden');
  $('#btProgress div').style.width = '3%';
  try {
    const run = await api('/api/backtest', { method: 'POST', timeoutMs: 300_000, body: { asset: $('#btAsset').value, tf: $('#btTf').value, bars: Number($('#btBars').value), minScore: Number($('#btMin').value), cooldownCandles: Number($('#btCd').value) } });
    showBacktest(run);
    loadBacktests();
  } catch (err) {
    $('#btError').textContent = `Backtest hiba: ${err.message}`;
    $('#btError').classList.remove('hidden');
  } finally {
    $('#btRun').disabled = false;
    $('#btProgress').classList.add('hidden');
  }
});

function onBacktestProgress(p) {
  if (p?.progress != null) $('#btProgress div').style.width = `${Math.max(3, Math.round(p.progress * 100))}%`;
}

function showBacktest(run) {
  state.lastBacktest = run;
  const reasons = Object.entries(run.noSignalReasons || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('');
  const regimes = Object.entries(run.regimes || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span class="flag">${esc(k)}: ${v}</span>`).join('');
  $('#btResult').innerHTML = `
    <div class="card"><div class="card-title">Eredmény: ${esc(run.assetName)} · ${esc(run.tf)} · ${esc(run.source)}</div>
      <p class="muted small">Időszak: ${fmtDT(run.from)} – ${fmtDT(run.to)} · ${run.analyzedBars} elemzett gyertya · min. pont ${run.minScore} · szünet ${run.cooldownCandles} gyertya · motor ${esc(run.engine)}</p>
      <div>${regimes}</div></div>
    ${statsBlock(run.stats, 'Backtest statisztika', false)}
    <div class="grid-2">
      <div class="card"><div class="card-title">Miért nem volt jelzés (leggyakoribb okok)</div><div class="table-wrap"><table class="tbl"><tbody>${reasons || '<tr><td class="muted">—</td></tr>'}</tbody></table></div></div>
      <div class="card"><div class="card-title">Jelzések (${run.trades.length})</div><div class="table-wrap"><table class="tbl" id="btTrades"><thead><tr><th>Idő</th><th>Irány</th><th>Pont</th><th>Setup</th><th>Belépő</th><th>Záró</th><th>Eredmény</th></tr></thead><tbody>
        ${run.trades.slice().reverse().map((t) => `<tr class="clickable" data-id="${esc(t.id)}"><td class="num">${fmtDT(t.signalTime)}</td><td class="dir-${t.direction}">${t.direction}</td><td class="sc ${scoreCls(t.score)}">${t.score.toFixed(1)}</td><td class="muted">${esc(t.setup)}</td><td class="num">${fmtP(t.entryPrice, t.asset)}</td><td class="num">${fmtP(t.exitPrice, t.asset)}</td><td><span class="res ${t.result}">${RES_LABEL[t.result]}</span></td></tr>`).join('')}
      </tbody></table></div></div>
    </div>`;
  $('#btTrades').addEventListener('click', (e) => { const r = e.target.closest('tr[data-id]'); if (r) showDetail(r.dataset.id); });
  drawSparklines();
}

async function loadBacktests() {
  try {
    const runs = await api('/api/backtests');
    $('#btRuns tbody').innerHTML = runs.map((r) => `<tr class="clickable" data-id="${esc(r.id)}"><td class="num">${fmtDT(r.createdAt)}</td><td><b>${esc(r.assetName)}</b></td><td>${esc(r.tf)}</td><td class="num small">${fmtDT(r.from)} – ${fmtDT(r.to)}</td><td>${r.minScore}</td><td>${r.total}</td><td class="num">${r.winRate != null ? r.winRate.toFixed(1) + '%' : '—'}</td><td class="link small">megnyitás</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Még nem futott backtest</td></tr>';
  } catch { /* csendben */ }
}
$('#btRuns').addEventListener('click', async (e) => {
  const r = e.target.closest('tr[data-id]'); if (!r) return;
  try { showBacktest(await api(`/api/backtests/${encodeURIComponent(r.dataset.id)}`)); window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (err) { toast({ title: 'Backtest', body: err.message, cls: 'sell' }); }
});

// ---------- Beállítások ----------
function renderSettings() {
  const s = state.settings;
  const groups = Object.entries(state.meta.markets).map(([m, label]) => {
    const list = state.meta.assets.filter((a) => a.market === m);
    return `<div class="asset-group"><h4>${esc(label)} <span><a href="#" class="link small" data-all="${m}">mind</a> · <a href="#" class="link small" data-none="${m}">egyik sem</a></span></h4>
      <div class="checks">${list.map((a) => `<label title="${esc(a.note || '')}"><input type="checkbox" name="asset" value="${esc(a.id)}" ${s.assets.includes(a.id) ? 'checked' : ''}> ${esc(a.name)}</label>`).join('')}</div></div>`;
  });
  $('#assetGroups').innerHTML = groups.join('') + '<p class="muted small">OTC eszközre csak akkor lesz jelzés, ha a saját adatgyűjtőd folyamatosan küld adatot a /api/ingest végpontra. Az OTC és a normál piac adatai sosem keverednek.</p>';
  $('#setTf').innerHTML = state.meta.timeframes.map((tf) => `<label><input type="checkbox" name="tf" value="${tf}" ${s.timeframes.includes(tf) ? 'checked' : ''}> ${tf}</label>`).join('');
  $('#setMin').value = s.minScore; $('#minScoreVal').textContent = s.minScore;
  $('#setCd').value = s.cooldownCandles;
  $('#setMax').value = s.maxSignalsPerHour;
  const p = getPrefs();
  $('#nSound').checked = p.sound; $('#nPush').checked = p.push; $('#nStrongOnly').checked = p.strongOnly;
  renderPushState();
}
$('#assetGroups').addEventListener('click', (e) => {
  const a = e.target.closest('[data-all],[data-none]'); if (!a) return;
  e.preventDefault();
  const m = a.dataset.all || a.dataset.none;
  const ids = new Set(state.meta.assets.filter((x) => x.market === m).map((x) => x.id));
  $$('input[name=asset]').forEach((c) => { if (ids.has(c.value)) c.checked = Boolean(a.dataset.all); });
});
$('#setMin').addEventListener('input', (e) => { $('#minScoreVal').textContent = e.target.value; });
$('#saveSettings').addEventListener('click', async () => {
  const body = {
    assets: $$('input[name=asset]:checked').map((c) => c.value),
    timeframes: $$('input[name=tf]:checked').map((c) => c.value),
    minScore: Number($('#setMin').value),
    cooldownCandles: Number($('#setCd').value),
    maxSignalsPerHour: Number($('#setMax').value),
  };
  try {
    state.settings = await api('/api/settings', { method: 'PUT', body });
    renderSettings();
    $('#saveMsg').textContent = `Mentve ${fmtT(Date.now())} · ${state.settings.assets.length} eszköz × ${state.settings.timeframes.length} idősík`;
    state.status = await api('/api/status');
    renderAnalyses(); renderSys();
  } catch (err) { $('#saveMsg').textContent = `Hiba: ${err.message}`; }
});

function renderPushState() {
  const st = pushState();
  $('#pushState').textContent = st === 'unsupported' ? 'Push értesítés nem támogatott (HTTPS vagy localhost szükséges)' : st === 'granted' ? 'Push engedélyezve' : st === 'denied' ? 'Push letiltva a böngészőben' : 'Push engedélyre vár';
}
$('#nSound').addEventListener('change', (e) => setPrefs({ sound: e.target.checked }));
$('#nStrongOnly').addEventListener('change', (e) => setPrefs({ strongOnly: e.target.checked }));
$('#nPush').addEventListener('change', async (e) => {
  if (e.target.checked) {
    const r = await requestPush();
    if (r !== 'granted') { e.target.checked = false; toast({ title: 'Push értesítés', body: pushSupported() ? 'Az engedélyt a böngésző megtagadta.' : 'Ez a böngésző / kapcsolat nem támogatja.', cls: 'info' }); }
  }
  setPrefs({ push: e.target.checked });
  renderPushState();
});
$('#nTest').addEventListener('click', () => {
  playSignalSound('BUY', true);
  toast({ title: 'Teszt értesítés', body: 'Így jelenik meg egy jelzés értesítése. (Ez nem valódi jelzés.)', cls: 'info strong' });
  if (getPrefs().push && pushState() === 'granted') new Notification('SMART PRECISION AI PRO – teszt', { body: 'A push értesítés működik. (Ez nem valódi jelzés.)', icon: '/favicon.svg' });
});

// ---------- Összes ----------
function renderAll() {
  renderSignals();
  renderRecent();
  renderAnalyses();
  renderSys();
}

// ---------- Telepíthető alkalmazás (PWA) ----------
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker:', err.message));
}
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('#installBtn').classList.remove('hidden');
});
$('#installBtn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $('#installBtn').classList.add('hidden');
});
window.addEventListener('appinstalled', () => toast({ title: 'Telepítve', body: 'A SMART PRECISION AI PRO saját ikonnal elindítható.' }));

init();
