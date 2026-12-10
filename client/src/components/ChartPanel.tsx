// Élő gyertyagrafikon (TradingView Lightweight Charts v5): gyertyák, EMA, Bollinger, forgalom, RSI, MACD, jelzésnyilak.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { bucketStart, pricePrecision } from '@shared/candles';
import { bollinger, ema, macd, rsi } from '@shared/indicators';
import { CHART_TIMEFRAMES, type Candle, type Signal } from '@shared/types';
import { onCandle, selectChart, serverNow, setPrefs, setState, useStore } from '../lib/store';
import { fmtAgo, fmtCountdown, fmtPrice } from '../lib/format';
import { useTick } from './StatCards';
import { FeedDot, MarketBadge } from './ui';

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
const T = (t: number) => t as UTCTimestamp;
const pad = (n: number) => String(n).padStart(2, '0');

interface SeriesSet {
  candle: ISeriesApi<'Candlestick'>;
  volume: ISeriesApi<'Histogram'> | null;
  emaF: ISeriesApi<'Line'> | null;
  emaS: ISeriesApi<'Line'> | null;
  bbU: ISeriesApi<'Line'> | null;
  bbM: ISeriesApi<'Line'> | null;
  bbL: ISeriesApi<'Line'> | null;
  rsi: ISeriesApi<'Line'> | null;
  macdH: ISeriesApi<'Histogram'> | null;
  macdL: ISeriesApi<'Line'> | null;
  macdS: ISeriesApi<'Line'> | null;
  markers: ISeriesMarkersPluginApi<Time>;
}

export function ChartPanel() {
  const chartState = useStore((s) => s.chart);
  const instruments = useStore((s) => s.instruments);
  const settings = useStore((s) => s.settings);
  const prefs = useStore((s) => s.prefs);
  const signals = useStore((s) => s.signals);
  const price = useStore((s) => s.prices[s.chart.instrumentId]);
  const feeds = useStore((s) => s.status?.feeds);
  const inst = instruments.find((i) => i.id === chartState.instrumentId);
  const feed = feeds?.find((f) => f.market === inst?.market);
  const wrapRef = useRef<HTMLDivElement>(null);
  const elRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<SeriesSet | null>(null);
  const candlesRef = useRef<Candle[]>([]);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const [fullscreen, setFullscreen] = useState(false);
  const [hover, setHover] = useState<Candle | null>(null);
  useTick(1000);

  const ef = settings?.emaFast ?? 9;
  const es = settings?.emaSlow ?? 21;
  const instSignals = useMemo(() => signals.filter((s) => s.instrumentId === chartState.instrumentId), [signals, chartState.instrumentId]);
  const precision = inst ? pricePrecision(inst.market, inst.symbol, candlesRef.current.at(-1)?.close ?? price?.price) : 5;

  // ---------------------------------------------------------------- grafikon létrehozása
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const text = cssVar('--muted');
    const line = cssVar('--line');
    const call = cssVar('--call');
    const put = cssVar('--put');
    const accent = cssVar('--accent');
    const warn = cssVar('--warn');
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: text,
        fontFamily: 'JetBrains Mono, Consolas, monospace',
        fontSize: 11,
        panes: { separatorColor: line, separatorHoverColor: accent, enableResize: true },
        attributionLogo: false,
      },
      grid: { vertLines: { color: line }, horzLines: { color: line } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: line },
      timeScale: {
        borderColor: line,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        tickMarkFormatter: (t: Time, type: TickMarkType) => {
          const d = new Date((t as number) * 1000);
          if (type === TickMarkType.DayOfMonth || type === TickMarkType.Month || type === TickMarkType.Year) return `${pad(d.getMonth() + 1)}.${pad(d.getDate())}.`;
          return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        },
      },
      localization: {
        locale: 'hu-HU',
        timeFormatter: (t: Time) => new Date((t as number) * 1000).toLocaleString('hu-HU', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    });
    const candle = chart.addSeries(CandlestickSeries, {
      upColor: call,
      downColor: put,
      borderVisible: false,
      wickUpColor: call,
      wickDownColor: put,
      priceFormat: { type: 'price', precision, minMove: 1 / 10 ** precision },
    });
    const lineOpts = { lineWidth: 1 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
    const set: SeriesSet = {
      candle,
      volume: null,
      emaF: null,
      emaS: null,
      bbU: null,
      bbM: null,
      bbL: null,
      rsi: null,
      macdH: null,
      macdL: null,
      macdS: null,
      markers: createSeriesMarkers(candle, []),
    };
    if (prefs.chart.volume) {
      set.volume = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false });
      set.volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    }
    if (prefs.chart.ema) {
      set.emaF = chart.addSeries(LineSeries, { ...lineOpts, color: warn, title: `EMA ${ef}` });
      set.emaS = chart.addSeries(LineSeries, { ...lineOpts, color: '#b37bff', title: `EMA ${es}` });
    }
    if (prefs.chart.bb) {
      const bbc = `${accent}b3`;
      set.bbU = chart.addSeries(LineSeries, { ...lineOpts, color: accent, lineStyle: LineStyle.Dotted });
      set.bbM = chart.addSeries(LineSeries, { ...lineOpts, color: bbc, lineStyle: LineStyle.Dashed });
      set.bbL = chart.addSeries(LineSeries, { ...lineOpts, color: accent, lineStyle: LineStyle.Dotted });
    }
    let pane = 1;
    if (prefs.chart.rsi) {
      set.rsi = chart.addSeries(LineSeries, { lineWidth: 1, color: '#b37bff', priceLineVisible: false, title: 'RSI' }, pane);
      set.rsi.createPriceLine({ price: settings?.rsiOverbought ?? 70, color: put, lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
      set.rsi.createPriceLine({ price: settings?.rsiOversold ?? 30, color: call, lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
      pane++;
    }
    if (prefs.chart.macd) {
      set.macdH = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, title: 'MACD' }, pane);
      set.macdL = chart.addSeries(LineSeries, { ...lineOpts, color: accent }, pane);
      set.macdS = chart.addSeries(LineSeries, { ...lineOpts, color: warn }, pane);
    }
    const panes = chart.panes();
    panes[0]?.setStretchFactor(3.2);
    for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(1);

    chart.subscribeCrosshairMove((p) => {
      const d = p.seriesData.get(candle) as any;
      setHover(d && d.open != null ? { time: Number(p.time), open: d.open, high: d.high, low: d.low, close: d.close, volume: 0 } : null);
    });
    chart.subscribeClick((p) => {
      if (p.time == null) return;
      const t = Number(p.time);
      const sigs = signalsAt(t);
      if (sigs.length) setState({ selectedSignal: sigs[0] });
    });

    chartRef.current = chart;
    seriesRef.current = set;
    renderAll(true);
    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      priceLinesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.chart.volume, prefs.chart.ema, prefs.chart.bb, prefs.chart.rsi, prefs.chart.macd, prefs.theme, ef, es, settings?.rsiOverbought, settings?.rsiOversold]);

  // A kattintáskezelő a legfrissebb jelzéslistát olvassa
  const sigRef = useRef<Signal[]>([]);
  sigRef.current = instSignals;
  const tfRef = useRef(chartState.tf);
  tfRef.current = chartState.tf;
  function signalsAt(t: number) {
    return sigRef.current.filter((s) => bucketStart(Math.floor(s.entryTime / 1000), tfRef.current) === t);
  }

  // ---------------------------------------------------------------- adatok kirajzolása
  function indicatorData(cs: Candle[]) {
    const closes = cs.map((c) => c.close);
    return {
      emaF: prefs.chart.ema ? ema(closes, ef) : [],
      emaS: prefs.chart.ema ? ema(closes, es) : [],
      bb: prefs.chart.bb ? bollinger(closes, settings?.bbPeriod ?? 20, settings?.bbStdDev ?? 2) : null,
      rsi: prefs.chart.rsi ? rsi(closes, settings?.rsiPeriod ?? 14) : [],
      macd: prefs.chart.macd ? macd(closes, settings?.macdFast ?? 12, settings?.macdSlow ?? 26, settings?.macdSignal ?? 9) : null,
    };
  }

  function renderAll(fit = false) {
    const s = seriesRef.current;
    if (!s) return;
    const cs = candlesRef.current;
    const call = cssVar('--call');
    const put = cssVar('--put');
    const prec = inst ? pricePrecision(inst.market, inst.symbol, cs.at(-1)?.close) : 5;
    s.candle.applyOptions({ priceFormat: { type: 'price', precision: prec, minMove: 1 / 10 ** prec } });
    s.candle.setData(cs.map((c) => ({ time: T(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));
    const hasVol = cs.some((c) => c.volume > 0);
    s.volume?.setData(hasVol ? cs.map((c) => ({ time: T(c.time), value: c.volume, color: c.close >= c.open ? `${call}55` : `${put}55` })) : []);
    const ind = indicatorData(cs);
    const line = (arr: number[]) => cs.map((c, i) => (Number.isFinite(arr[i]) ? { time: T(c.time), value: arr[i] } : { time: T(c.time) }));
    s.emaF?.setData(line(ind.emaF));
    s.emaS?.setData(line(ind.emaS));
    if (ind.bb) {
      s.bbU?.setData(line(ind.bb.upper));
      s.bbM?.setData(line(ind.bb.middle));
      s.bbL?.setData(line(ind.bb.lower));
    }
    s.rsi?.setData(line(ind.rsi));
    if (ind.macd) {
      s.macdL?.setData(line(ind.macd.macd));
      s.macdS?.setData(line(ind.macd.signal));
      s.macdH?.setData(
        cs.map((c, i) => {
          const v = ind.macd!.histogram[i];
          return Number.isFinite(v) ? { time: T(c.time), value: v, color: v >= 0 ? `${call}99` : `${put}99` } : { time: T(c.time) };
        }),
      );
    }
    renderMarkers();
    if (fit && cs.length) chartRef.current?.timeScale().setVisibleLogicalRange({ from: Math.max(0, cs.length - 120), to: cs.length + 5 });
  }

  function updateLast(c: Candle) {
    const s = seriesRef.current;
    if (!s) return;
    const cs = candlesRef.current;
    const last = cs[cs.length - 1];
    if (last && c.time < last.time) return;
    if (last && c.time === last.time) cs[cs.length - 1] = c;
    else {
      cs.push(c);
      if (cs.length > 1500) cs.shift();
    }
    const call = cssVar('--call');
    const put = cssVar('--put');
    const t = T(c.time);
    s.candle.update({ time: t, open: c.open, high: c.high, low: c.low, close: c.close });
    if (s.volume && cs.some((x) => x.volume > 0)) s.volume.update({ time: t, value: c.volume, color: c.close >= c.open ? `${call}55` : `${put}55` });
    const ind = indicatorData(cs);
    const i = cs.length - 1;
    const up = (ser: ISeriesApi<'Line'> | null, arr: number[] | undefined) => {
      if (ser && arr && Number.isFinite(arr[i])) ser.update({ time: t, value: arr[i] });
    };
    up(s.emaF, ind.emaF);
    up(s.emaS, ind.emaS);
    up(s.bbU, ind.bb?.upper);
    up(s.bbM, ind.bb?.middle);
    up(s.bbL, ind.bb?.lower);
    up(s.rsi, ind.rsi);
    up(s.macdL, ind.macd?.macd);
    up(s.macdS, ind.macd?.signal);
    const h = ind.macd?.histogram[i];
    if (s.macdH && h != null && Number.isFinite(h)) s.macdH.update({ time: t, value: h, color: h >= 0 ? `${call}99` : `${put}99` });
  }

  function renderMarkers() {
    const s = seriesRef.current;
    if (!s) return;
    const call = cssVar('--call');
    const put = cssVar('--put');
    const tf = chartState.tf;
    const markers: SeriesMarker<Time>[] = prefs.chart.markers
      ? instSignals
          .map((sig) => {
            const res = sig.status === 'win' ? ' ✓' : sig.status === 'loss' ? ' ✗' : sig.status === 'draw' ? ' =' : sig.status === 'expired' ? ' ?' : '';
            return {
              time: T(bucketStart(Math.floor(sig.entryTime / 1000), tf)),
              position: sig.direction === 'CALL' ? ('belowBar' as const) : ('aboveBar' as const),
              shape: sig.direction === 'CALL' ? ('arrowUp' as const) : ('arrowDown' as const),
              color: sig.direction === 'CALL' ? call : put,
              text: `${sig.direction} ${sig.expiryMin}p${res}`,
              id: sig.id,
              size: 1.4,
            };
          })
          .sort((a, b) => (a.time as number) - (b.time as number))
      : [];
    s.markers.setMarkers(markers);
    // Aktív jelzések belépési árvonala
    priceLinesRef.current.forEach((pl) => s.candle.removePriceLine(pl));
    priceLinesRef.current = instSignals
      .filter((sig) => sig.status === 'active')
      .map((sig) =>
        s.candle.createPriceLine({
          price: sig.entryPrice,
          color: sig.direction === 'CALL' ? call : put,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `Belépő ${sig.direction}`,
        }),
      );
  }

  // Új pillanatkép (instrumentum / időtáv váltás)
  useEffect(() => {
    candlesRef.current = chartState.candles.map((c) => ({ ...c }));
    renderAll(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartState.version]);

  // Élő frissítések
  useEffect(
    () =>
      onCandle((id, tf, c) => {
        if (id === chartState.instrumentId && tf === chartState.tf) updateLast(c);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chartState.instrumentId, chartState.tf, prefs.chart, ef, es],
  );

  useEffect(() => {
    renderMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instSignals, prefs.chart.markers, chartState.tf]);

  // Teljes képernyő (natív, ha támogatott; egyébként CSS alapú)
  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement === wrapRef.current || (!!wrapRef.current?.classList.contains('chart-fs') && fullscreen));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, [fullscreen]);
  async function toggleFullscreen() {
    const w = wrapRef.current;
    if (!w) return;
    if (document.fullscreenElement) return void document.exitFullscreen();
    if (fullscreen) return setFullscreen(false);
    try {
      if (w.requestFullscreen) await w.requestFullscreen();
      else setFullscreen(true);
    } catch {
      setFullscreen(true);
    }
  }

  const lastC = hover ?? chartState.candles.at(-1) ?? null;
  const chg = lastC ? ((lastC.close - lastC.open) / lastC.open) * 100 : 0;
  const noData = !chartState.loading && !chartState.candles.length;

  return (
    <div ref={wrapRef} className={`glass flex flex-col overflow-hidden ${fullscreen && !document.fullscreenElement ? 'chart-fs' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select className="select max-w-[170px] font-bold" value={chartState.instrumentId} onChange={(e) => selectChart(e.target.value)}>
            {(['forex', 'otc', 'crypto'] as const).map((m) => (
              <optgroup key={m} label={m.toUpperCase()}>
                {instruments
                  .filter((i) => i.market === m && i.enabled)
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.symbol}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          {inst && <MarketBadge market={inst.market} />}
          <span className="num text-lg font-extrabold">{inst ? fmtPrice(inst.market, inst.symbol, price?.price) : '—'}</span>
          {price?.changePct != null && (
            <span className="num text-xs font-bold" style={{ color: price.changePct >= 0 ? 'var(--call)' : 'var(--put)' }}>
              {price.changePct >= 0 ? '+' : ''}
              {price.changePct.toFixed(2)}% (1ó)
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="seg">
            {CHART_TIMEFRAMES.map((tf) => (
              <button key={tf} className={chartState.tf === tf ? 'on' : ''} onClick={() => selectChart(chartState.instrumentId, tf)}>
                M{tf}
              </button>
            ))}
          </div>
          <button className="btn btn-sm" onClick={() => chartRef.current?.timeScale().setVisibleLogicalRange({ from: Math.max(0, candlesRef.current.length - 120), to: candlesRef.current.length + 5 })} title="Nézet visszaállítása">
            ⟲
          </button>
          <button className="btn btn-sm" onClick={toggleFullscreen} title="Teljes képernyő">
            {fullscreen ? '⤡' : '⤢'}
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 text-[0.7rem] text-muted">
        {lastC && inst && (
          <span className="num">
            O <b className="text-fg">{fmtPrice(inst.market, inst.symbol, lastC.open)}</b> H <b className="text-fg">{fmtPrice(inst.market, inst.symbol, lastC.high)}</b> L{' '}
            <b className="text-fg">{fmtPrice(inst.market, inst.symbol, lastC.low)}</b> C <b className="text-fg">{fmtPrice(inst.market, inst.symbol, lastC.close)}</b>{' '}
            <b style={{ color: chg >= 0 ? 'var(--call)' : 'var(--put)' }}>
              {chg >= 0 ? '+' : ''}
              {chg.toFixed(3)}%
            </b>
          </span>
        )}
        <div className="flex flex-wrap gap-1">
          {(
            [
              ['ema', `EMA ${ef}/${es}`],
              ['bb', 'Bollinger'],
              ['volume', 'Forgalom'],
              ['rsi', 'RSI'],
              ['macd', 'MACD'],
              ['markers', 'Jelzések'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              className={`chip cursor-pointer ${prefs.chart[k] ? 'text-fg' : 'opacity-50'}`}
              style={prefs.chart[k] ? { borderColor: 'color-mix(in srgb, var(--accent) 50%, transparent)' } : undefined}
              onClick={() => setPrefs({ chart: { ...prefs.chart, [k]: !prefs.chart[k] } })}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className={`relative ${fullscreen ? 'flex-1' : 'h-[440px] sm:h-[520px] xl:h-[600px]'}`}>
        <div ref={elRef} className="absolute inset-0" />
        {(chartState.loading || noData || chartState.error) && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[color-mix(in_srgb,var(--bg)_55%,transparent)] p-6 text-center">
            {chartState.loading ? (
              <div className="text-sm text-muted">
                <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
                Árfolyamadatok betöltése…
              </div>
            ) : (
              <div className="max-w-md text-sm">
                <div className="mb-2 text-2xl">⚠</div>
                <div className="font-bold text-warn">Nincs megjeleníthető árfolyamadat</div>
                <div className="mt-2 text-muted">{chartState.error ?? feed?.message ?? 'Várakozás élő adatra…'}</div>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-[0.7rem] text-muted">
        <span className="flex items-center gap-2">
          {feed && <FeedDot state={feed.state} />}
          Adatforrás: <b className="text-fg">{chartState.source || feed?.providerName || '—'}</b>
          {price && <>· utolsó ár: {fmtAgo(price.time)} ezelőtt</>}
        </span>
        <span className="flex items-center gap-2">
          Következő M{chartState.tf} gyertya:
          <NextCandleInline tf={chartState.tf} />
        </span>
      </div>
    </div>
  );
}

function NextCandleInline({ tf }: { tf: number }) {
  useTick(250);
  const len = tf * 60;
  const left = len - ((serverNow() / 1000) % len);
  return (
    <b className="num" style={{ color: left <= 5 ? 'var(--warn)' : 'var(--accent)' }}>
      {fmtCountdown(left)}
    </b>
  );
}
