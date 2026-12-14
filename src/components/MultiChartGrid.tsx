"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  POPULAR_CHART_COINS,
  type ChartLayoutPreset,
  type ChartSlotState,
  type ChartSyncOptions,
} from "@/lib/chartLayouts";
import {
  INTERVAL_SECONDS,
  KLINE_INTERVALS,
  calcEma,
  calcLinRegChannel,
  calcPricePrecision,
  coinFromSymbol,
  formatChartPrice,
  resolveLrcLength,
  toUsdtSymbol,
  type Candle,
  type KlineInterval,
  type LrcLengthSetting,
  type MarketType,
} from "@/lib/indicators";
import { useI18n } from "@/components/LanguageProvider";
import { FONT_SCALE_EVENT, readDocumentFontScale } from "@/lib/fontScale";
import { formatBkkCrosshair, formatBkkTick } from "@/lib/i18n";

type ThemeMode = "dark" | "light";

interface GridPalette {
  bg: string;
  grid: string;
  text: string;
  border: string;
  cross: string;
  crossBg: string;
  up: string;
  down: string;
  volUp: string;
  volDown: string;
  ema9: string;
  ema21: string;
  lrcUpper: string;
  lrcMid: string;
  lrcLower: string;
}

const GRID_PALETTE: Record<ThemeMode, GridPalette> = {
  dark: {
    bg: "#071122",
    grid: "rgba(38, 63, 107, 0.30)",
    text: "#9ab0d4",
    border: "#1d3258",
    cross: "rgba(247, 198, 49, 0.55)",
    crossBg: "#192742",
    up: "#26d687",
    down: "#f2556b",
    volUp: "rgba(38, 214, 135, 0.36)",
    volDown: "rgba(242, 85, 107, 0.36)",
    ema9: "#f7c631",
    ema21: "#38bdf8",
    lrcUpper: "#22d3ee",
    lrcMid: "rgba(148, 163, 184, 0.52)",
    lrcLower: "#2dd4bf",
  },
  light: {
    bg: "#fbfdff",
    grid: "rgba(159, 181, 214, 0.32)",
    text: "#2e456b",
    border: "#c5d3e8",
    cross: "rgba(0, 82, 180, 0.50)",
    crossBg: "#0047ab",
    up: "#07854c",
    down: "#cf263b",
    volUp: "rgba(7, 133, 76, 0.32)",
    volDown: "rgba(207, 38, 59, 0.32)",
    ema9: "#d48806",
    ema21: "#0066cc",
    lrcUpper: "#0284c7",
    lrcMid: "rgba(71, 85, 105, 0.48)",
    lrcLower: "#0d9488",
  },
};

const TF_SHORT_LABELS: Record<KlineInterval, string> = {
  "5m": "5m",
  "15m": "15m",
  "1h": "1H",
  "4h": "4H",
  "1d": "1D",
};

const KLINE_CELL_LIMIT = 360;
const KLINE_CACHE_TTL_MS = 60_000;
const KLINE_CACHE_MAX_ENTRIES = 64;
const MAX_CONCURRENT_KLINE_FETCHES = 4;

interface KlineCacheEntry {
  candles: Candle[];
  fetchedAt: number;
}

const klineLruCache = new Map<string, KlineCacheEntry>();

function getCachedKlines(key: string): Candle[] | null {
  const entry = klineLruCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > KLINE_CACHE_TTL_MS) {
    klineLruCache.delete(key);
    return null;
  }
  klineLruCache.delete(key);
  klineLruCache.set(key, entry);
  return entry.candles;
}

function setCachedKlines(key: string, candles: Candle[]): void {
  if (klineLruCache.has(key)) klineLruCache.delete(key);
  klineLruCache.set(key, { candles, fetchedAt: Date.now() });
  while (klineLruCache.size > KLINE_CACHE_MAX_ENTRIES) {
    const oldest = klineLruCache.keys().next().value;
    if (oldest === undefined) break;
    klineLruCache.delete(oldest);
  }
}

interface QueuedTask {
  run: () => void;
  signal: AbortSignal;
  reject: (err: unknown) => void;
}

let activeFetchCount = 0;
const pendingFetchQueue: QueuedTask[] = [];

function pumpFetchQueue(): void {
  while (activeFetchCount < MAX_CONCURRENT_KLINE_FETCHES && pendingFetchQueue.length > 0) {
    const next = pendingFetchQueue.shift()!;
    if (next.signal.aborted) {
      next.reject(new DOMException("Aborted", "AbortError"));
      continue;
    }
    activeFetchCount += 1;
    next.run();
  }
}

function enqueueSlotFetch<T>(
  signal: AbortSignal,
  task: () => Promise<T>,
): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      const idx = pendingFetchQueue.findIndex((q) => q.reject === reject);
      if (idx >= 0) {
        settled = true;
        pendingFetchQueue.splice(idx, 1);
        signal.removeEventListener("abort", onAbort);
        reject(new DOMException("Aborted", "AbortError"));
      }
    };
    signal.addEventListener("abort", onAbort, { once: true });

    const run = () => {
      if (signal.aborted) {
        signal.removeEventListener("abort", onAbort);
        activeFetchCount = Math.max(0, activeFetchCount - 1);
        if (!settled) {
          settled = true;
          reject(new DOMException("Aborted", "AbortError"));
        }
        pumpFetchQueue();
        return;
      }
      task()
        .then((val) => {
          if (!settled) {
            settled = true;
            resolve(val);
          }
        })
        .catch((err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        })
        .finally(() => {
          signal.removeEventListener("abort", onAbort);
          activeFetchCount = Math.max(0, activeFetchCount - 1);
          pumpFetchQueue();
        });
    };

    pendingFetchQueue.push({ run, signal, reject });
    pumpFetchQueue();
  });
}

async function loadCellKlines(
  market: MarketType,
  symbol: string,
  interval: KlineInterval,
  signal: AbortSignal,
): Promise<Candle[]> {
  const cacheKey = `${market}|${symbol}|${interval}`;
  const cached = getCachedKlines(cacheKey);
  if (cached) return cached;

  return enqueueSlotFetch(signal, async () => {
    const again = getCachedKlines(cacheKey);
    if (again) return again;
    const url = `/api/klines?symbol=${encodeURIComponent(symbol)}&market=${encodeURIComponent(market)}&interval=${encodeURIComponent(interval)}&limit=${KLINE_CELL_LIMIT}`;
    const res = await fetch(url, { cache: "no-store", signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { candles?: Candle[] };
    const candles = Array.isArray(json.candles) ? json.candles : [];
    if (candles.length === 0) throw new Error("empty");
    setCachedKlines(cacheKey, candles);
    return candles;
  });
}

function cellChartOptions(mode: ThemeMode, intlLocale: string) {
  const p = GRID_PALETTE[mode];
  return {
    layout: {
      background: { type: ColorType.Solid, color: p.bg },
      textColor: p.text,
      fontFamily: 'var(--mono), "JetBrains Mono", Consolas, monospace',
      fontSize: Math.round(10 * readDocumentFontScale()),
      attributionLogo: false,
    },
    grid: {
      vertLines: { color: p.grid },
      horzLines: { color: p.grid },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: p.cross, width: 1 as const, style: LineStyle.Dashed, labelBackgroundColor: p.crossBg },
      horzLine: { color: p.cross, width: 1 as const, style: LineStyle.Dashed, labelBackgroundColor: p.crossBg },
    },
    rightPriceScale: {
      borderColor: p.border,
      minimumWidth: 68,
    },
    timeScale: {
      borderColor: p.border,
      timeVisible: true,
      secondsVisible: false,
      rightOffset: 6,
      tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) => {
        if (typeof time !== "number") return "";
        return formatBkkTick(time, tickMarkType <= TickMarkType.DayOfMonth, intlLocale);
      },
    },
    localization: {
      timeFormatter: (time: Time) => (typeof time === "number" ? formatBkkCrosshair(time, intlLocale) : ""),
    },
    kineticScroll: { mouse: true, touch: true },
    handleScroll: {
      mouseWheel: true,
      pressedMouseMove: true,
      horzTouchDrag: true,
      vertTouchDrag: false,
    },
  };
}

/** Floor to the latest candle with `time <= targetTime` so cross-TF sync never snaps into the future. */
function findNearestCandleIndex(candles: readonly Candle[], targetTime: number): number {
  const n = candles.length;
  if (n === 0) return -1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (candles[mid].time <= targetTime) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function readLivePrice(
  livePrices: ReadonlyMap<string, number> | Readonly<Record<string, number>> | null,
  symbol: string,
): number | null {
  if (!livePrices) return null;
  let val: unknown;
  if (typeof (livePrices as ReadonlyMap<string, number>).get === "function") {
    val = (livePrices as ReadonlyMap<string, number>).get(symbol);
  } else {
    val = (livePrices as Readonly<Record<string, number>>)[symbol];
  }
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : null;
}

interface CellChartBundle {
  chart: IChartApi;
  candle: ISeriesApi<"Candlestick">;
  volume: ISeriesApi<"Histogram">;
  ema9: ISeriesApi<"Line">;
  ema21: ISeriesApi<"Line">;
  lrcUpper: ISeriesApi<"Line">;
  lrcMid: ISeriesApi<"Line">;
  lrcLower: ISeriesApi<"Line">;
  candles: Candle[];
  precision: number;
  symbol: string;
  market: MarketType;
  interval: KlineInterval;
}

interface CellQuote {
  price: number;
  pct: number;
  precision: number;
}

interface MultiChartCellProps {
  idx: number;
  slot: ChartSlotState;
  isActive: boolean;
  isExpanded: boolean;
  isHidden: boolean;
  gridStyle: React.CSSProperties;
  market: MarketType;
  theme: ThemeMode;
  showVolume: boolean;
  showEma921: boolean;
  showLrc: boolean;
  lrcSetting: LrcLengthSetting;
  datalistId: string;
  livePrice: number | null;
  onSelectSlot: (idx: number) => void;
  onSlotSymbolChange: (idx: number, symbol: string) => void;
  onSlotIntervalChange: (idx: number, interval: KlineInterval) => void;
  onToggleExpand: (idx: number) => void;
  /** Bundles/elements are keyed by slot.id so a swap never tears a chart down. */
  registerBundle: (slotId: number, bundle: CellChartBundle | null) => void;
  registerCellEl: (slotId: number, el: HTMLElement | null) => void;
  onCrosshairMove: (slotId: number, time: number | null) => void;
  onVisibleTimeRangeChange: (slotId: number, from: number | null, to: number | null) => void;
  onChartClick: (slotId: number, time: number | null) => void;
  canDrag: boolean;
  onHeadPointerDown: (e: React.PointerEvent<HTMLElement>, idx: number, slotId: number) => void;
}

function MultiChartCell({
  idx,
  slot,
  isActive,
  isExpanded,
  isHidden,
  gridStyle,
  market,
  theme,
  showVolume,
  showEma921,
  showLrc,
  lrcSetting,
  datalistId,
  livePrice,
  onSelectSlot,
  onSlotSymbolChange,
  onSlotIntervalChange,
  onToggleExpand,
  registerBundle,
  registerCellEl,
  onCrosshairMove,
  onVisibleTimeRangeChange,
  onChartClick,
  canDrag,
  onHeadPointerDown,
}: MultiChartCellProps) {
  const { t, intlLocale } = useI18n();
  const intlLocaleRef = useRef(intlLocale);
  intlLocaleRef.current = intlLocale;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const idxRef = useRef(idx);
  idxRef.current = idx;
  const slotId = slot.id;
  const setCellEl = useCallback((el: HTMLElement | null) => registerCellEl(slotId, el), [registerCellEl, slotId]);
  const bundleRef = useRef<CellChartBundle | null>(null);
  const themeRef = useRef(theme);
  const showVolumeRef = useRef(showVolume);
  const showEmaRef = useRef(showEma921);
  const showLrcRef = useRef(showLrc);
  const onCrosshairMoveRef = useRef(onCrosshairMove);
  const onVisibleTimeRangeChangeRef = useRef(onVisibleTimeRangeChange);
  const onChartClickRef = useRef(onChartClick);

  themeRef.current = theme;
  showVolumeRef.current = showVolume;
  showEmaRef.current = showEma921;
  showLrcRef.current = showLrc;
  onCrosshairMoveRef.current = onCrosshairMove;
  onVisibleTimeRangeChangeRef.current = onVisibleTimeRangeChange;
  onChartClickRef.current = onChartClick;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [quote, setQuote] = useState<CellQuote | null>(null);
  const [editingSym, setEditingSym] = useState(false);
  const [symDraft, setSymDraft] = useState("");

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const mode = themeRef.current;
    const p = GRID_PALETTE[mode];
    const w = Math.max(120, el.clientWidth || 320);
    const h = Math.max(90, el.clientHeight || 220);

    const chart = createChart(el, { ...cellChartOptions(mode, intlLocaleRef.current), width: w, height: h });
    chart.priceScale("right").applyOptions({
      minimumWidth: 68,
      borderColor: p.border,
      scaleMargins: { top: 0.08, bottom: showVolumeRef.current ? 0.22 : 0.06 },
    });

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: p.up,
      downColor: p.down,
      borderUpColor: p.up,
      borderDownColor: p.down,
      wickUpColor: p.up,
      wickDownColor: p.down,
      lastValueVisible: true,
      priceLineVisible: true,
    });

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "vol-overlay",
      lastValueVisible: false,
      priceLineVisible: false,
      visible: showVolumeRef.current,
    });
    chart.priceScale("vol-overlay").applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    const ema9 = chart.addSeries(LineSeries, {
      color: p.ema9,
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerRadius: 2,
      visible: showEmaRef.current,
    });
    const ema21 = chart.addSeries(LineSeries, {
      color: p.ema21,
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerRadius: 2,
      visible: showEmaRef.current,
    });

    const lrcUpper = chart.addSeries(LineSeries, {
      color: p.lrcUpper,
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerRadius: 2,
      visible: showLrcRef.current,
    });
    const lrcMid = chart.addSeries(LineSeries, {
      color: p.lrcMid,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: showLrcRef.current,
    });
    const lrcLower = chart.addSeries(LineSeries, {
      color: p.lrcLower,
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerRadius: 2,
      visible: showLrcRef.current,
    });

    const bundle: CellChartBundle = {
      chart,
      candle,
      volume,
      ema9,
      ema21,
      lrcUpper,
      lrcMid,
      lrcLower,
      candles: [],
      precision: 2,
      symbol: "",
      market,
      interval: slot.interval,
    };
    bundleRef.current = bundle;
    registerBundle(slotId, bundle);

    const handleCrosshair = (param: { time?: Time; point?: { x: number; y: number } }) => {
      if (!param.point || typeof param.time !== "number") {
        onCrosshairMoveRef.current(slotId, null);
        return;
      }
      onCrosshairMoveRef.current(slotId, param.time);
    };
    const handleTimeRange = (range: { from: Time; to: Time } | null) => {
      if (!range || typeof range.from !== "number" || typeof range.to !== "number") return;
      onVisibleTimeRangeChangeRef.current(slotId, range.from, range.to);
    };
    const handleClick = (param: { time?: Time }) => {
      onChartClickRef.current(slotId, typeof param.time === "number" ? param.time : null);
    };

    chart.subscribeCrosshairMove(handleCrosshair);
    chart.timeScale().subscribeVisibleTimeRangeChange(handleTimeRange);
    chart.subscribeClick(handleClick);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cw = Math.floor(entry.contentRect.width);
        const ch = Math.floor(entry.contentRect.height);
        if (cw > 20 && ch > 20) {
          chart.applyOptions({ width: cw, height: ch });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.unsubscribeCrosshairMove(handleCrosshair);
      chart.timeScale().unsubscribeVisibleTimeRangeChange(handleTimeRange);
      chart.unsubscribeClick(handleClick);
      registerBundle(slotId, null);
      bundleRef.current = null;
      chart.remove();
    };
    // Mount chart instance once per slot.id (position changes via drag-swap keep the canvas alive)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotId, registerBundle]);

  useEffect(() => {
    const b = bundleRef.current;
    if (!b) return;
    const p = GRID_PALETTE[theme];
    b.chart.applyOptions(cellChartOptions(theme, intlLocale));
    b.chart.priceScale("right").applyOptions({
      minimumWidth: 68,
      borderColor: p.border,
      scaleMargins: { top: 0.08, bottom: showVolume ? 0.22 : 0.06 },
    });
    b.candle.applyOptions({
      upColor: p.up,
      downColor: p.down,
      borderUpColor: p.up,
      borderDownColor: p.down,
      wickUpColor: p.up,
      wickDownColor: p.down,
    });
    b.ema9.applyOptions({ color: p.ema9, visible: showEma921 });
    b.ema21.applyOptions({ color: p.ema21, visible: showEma921 });
    b.lrcUpper.applyOptions({ color: p.lrcUpper, visible: showLrc });
    b.lrcMid.applyOptions({ color: p.lrcMid, visible: showLrc });
    b.lrcLower.applyOptions({ color: p.lrcLower, visible: showLrc });
    b.volume.applyOptions({ visible: showVolume });
    if (b.candles.length > 0) {
      b.volume.setData(
        b.candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? p.volUp : p.volDown,
        })),
      );
    }
  }, [theme, showVolume, showEma921, showLrc, intlLocale]);

  useEffect(() => {
    const ac = new AbortController();
    const curB = bundleRef.current;
    if (curB) {
      curB.candles = [];
      curB.symbol = "";
      curB.market = market;
      curB.interval = slot.interval;
    }
    setLoading(true);
    setError(null);

    loadCellKlines(market, slot.symbol, slot.interval, ac.signal)
      .then((candles) => {
        if (ac.signal.aborted) return;
        const b = bundleRef.current;
        if (!b) return;
        const p = GRID_PALETTE[themeRef.current];
        const cloned = candles.slice();
        b.candles = cloned;
        b.symbol = slot.symbol;
        b.market = market;
        b.interval = slot.interval;

        const closes = cloned.map((c) => c.close);
        const { precision, minMove } = calcPricePrecision(closes);
        b.precision = precision;
        const priceFormat = { type: "price" as const, precision, minMove };
        b.candle.applyOptions({ priceFormat });
        b.ema9.applyOptions({ priceFormat });
        b.ema21.applyOptions({ priceFormat });
        b.lrcUpper.applyOptions({ priceFormat });
        b.lrcMid.applyOptions({ priceFormat });
        b.lrcLower.applyOptions({ priceFormat });

        b.candle.setData(
          cloned.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          })),
        );
        b.volume.setData(
          cloned.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.volume,
            color: c.close >= c.open ? p.volUp : p.volDown,
          })),
        );

        const e9 = calcEma(closes, 9);
        const e21 = calcEma(closes, 21);
        const ema9Data: { time: UTCTimestamp; value: number }[] = [];
        const ema21Data: { time: UTCTimestamp; value: number }[] = [];
        for (let i = 0; i < cloned.length; i++) {
          const t = cloned[i].time as UTCTimestamp;
          if (e9[i] !== null) ema9Data.push({ time: t, value: e9[i]! });
          if (e21[i] !== null) ema21Data.push({ time: t, value: e21[i]! });
        }
        b.ema9.setData(ema9Data);
        b.ema21.setData(ema21Data);

        const lrcLen = resolveLrcLength(lrcSetting, slot.interval);
        const lrcInput = cloned.length > lrcLen ? cloned.slice(0, -1) : cloned;
        const lrc = calcLinRegChannel(lrcInput, lrcLen, 2.0, 2.0);
        const lrcU: { time: UTCTimestamp; value: number }[] = [];
        const lrcM: { time: UTCTimestamp; value: number }[] = [];
        const lrcL: { time: UTCTimestamp; value: number }[] = [];
        if (lrc) {
          for (let i = lrc.startIndex; i <= lrc.endIndex; i++) {
            const jBack = lrc.endIndex - i;
            const mid = lrc.endMid + lrc.slopeTv * jBack;
            const t = cloned[i].time as UTCTimestamp;
            lrcU.push({ time: t, value: mid + lrc.upperMult * lrc.stdDev });
            lrcM.push({ time: t, value: mid });
            lrcL.push({ time: t, value: mid - lrc.lowerMult * lrc.stdDev });
          }
          if (cloned.length > lrcLen && lrc.endIndex === cloned.length - 2) {
            const projMid = lrc.endMid - lrc.slopeTv;
            const lastT = cloned[cloned.length - 1].time as UTCTimestamp;
            lrcU.push({ time: lastT, value: projMid + lrc.upperMult * lrc.stdDev });
            lrcM.push({ time: lastT, value: projMid });
            lrcL.push({ time: lastT, value: projMid - lrc.lowerMult * lrc.stdDev });
          }
        }
        b.lrcUpper.setData(lrcU);
        b.lrcMid.setData(lrcM);
        b.lrcLower.setData(lrcL);

        if (cloned.length > 110) {
          b.chart.timeScale().setVisibleLogicalRange({
            from: cloned.length - 110,
            to: cloned.length + 4,
          });
        } else {
          b.chart.timeScale().fitContent();
        }

        const last = cloned[cloned.length - 1];
        const pct = last.open > 0 ? ((last.close - last.open) / last.open) * 100 : 0;
        setQuote({ price: last.close, pct, precision });
        setLoading(false);
      })
      .catch((err) => {
        if (ac.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(slot.symbol);
        setLoading(false);
      });

    return () => ac.abort();
  }, [market, slot.symbol, slot.interval, lrcSetting, reloadNonce]);

  useEffect(() => {
    if (market !== "um_futures" || livePrice === null) return;
    const b = bundleRef.current;
    if (!b || b.candles.length === 0 || b.symbol !== slot.symbol || b.interval !== slot.interval || b.market !== market) {
      return;
    }

    const bucketSec = INTERVAL_SECONDS[slot.interval];
    const nowSec = Math.floor(Date.now() / 1000);
    const liveBarTime = Math.floor(nowSec / bucketSec) * bucketSec;
    const last = b.candles[b.candles.length - 1];

    let updated: Candle | null = null;
    if (liveBarTime === last.time) {
      if (last.close === livePrice && livePrice <= last.high && livePrice >= last.low) return;
      updated = {
        ...last,
        close: livePrice,
        high: Math.max(last.high, livePrice),
        low: Math.min(last.low, livePrice),
      };
      b.candles[b.candles.length - 1] = updated;
    } else if (liveBarTime > last.time && liveBarTime - last.time <= bucketSec * 4) {
      const open = last.close;
      updated = {
        time: liveBarTime,
        open,
        high: Math.max(open, livePrice),
        low: Math.min(open, livePrice),
        close: livePrice,
        volume: 0,
      };
      b.candles.push(updated);
    }

    if (!updated) return;
    const isNewBar = liveBarTime > last.time;
    const closes = b.candles.map((c) => c.close);
    const e9Tail = calcEma(closes, 9)[closes.length - 1];
    const e21Tail = calcEma(closes, 21)[closes.length - 1];
    try {
      const tUp = updated.time as UTCTimestamp;
      const p = GRID_PALETTE[themeRef.current];
      b.candle.update({
        time: tUp,
        open: updated.open,
        high: updated.high,
        low: updated.low,
        close: updated.close,
      });
      if (isNewBar) {
        b.volume.update({
          time: tUp,
          value: updated.volume,
          color: updated.close >= updated.open ? p.volUp : p.volDown,
        });
      }
      if (e9Tail !== null) b.ema9.update({ time: tUp, value: e9Tail });
      if (e21Tail !== null) b.ema21.update({ time: tUp, value: e21Tail });
      if (isNewBar) {
        const lrcLen = resolveLrcLength(lrcSetting, slot.interval);
        const lrcInput = b.candles.length > lrcLen ? b.candles.slice(0, -1) : b.candles;
        const lrc = calcLinRegChannel(lrcInput, lrcLen, 2.0, 2.0);
        const lrcU: { time: UTCTimestamp; value: number }[] = [];
        const lrcM: { time: UTCTimestamp; value: number }[] = [];
        const lrcL: { time: UTCTimestamp; value: number }[] = [];
        if (lrc) {
          for (let i = lrc.startIndex; i <= lrc.endIndex; i++) {
            const jBack = lrc.endIndex - i;
            const mid = lrc.endMid + lrc.slopeTv * jBack;
            const t = b.candles[i].time as UTCTimestamp;
            lrcU.push({ time: t, value: mid + lrc.upperMult * lrc.stdDev });
            lrcM.push({ time: t, value: mid });
            lrcL.push({ time: t, value: mid - lrc.lowerMult * lrc.stdDev });
          }
          if (b.candles.length > lrcLen && lrc.endIndex === b.candles.length - 2) {
            const projMid = lrc.endMid - lrc.slopeTv;
            lrcU.push({ time: tUp, value: projMid + lrc.upperMult * lrc.stdDev });
            lrcM.push({ time: tUp, value: projMid });
            lrcL.push({ time: tUp, value: projMid - lrc.lowerMult * lrc.stdDev });
          }
        }
        b.lrcUpper.setData(lrcU);
        b.lrcMid.setData(lrcM);
        b.lrcLower.setData(lrcL);
      }
    } catch {
      /* ignore transient chart update error during teardown */
    }
    const pct = updated.open > 0 ? ((updated.close - updated.open) / updated.open) * 100 : 0;
    setQuote({ price: updated.close, pct, precision: b.precision });
  }, [livePrice, market, slot.symbol, slot.interval, lrcSetting]);

  const commitSymbolDraft = useCallback(
    (rawValue: string) => {
      const normalized = toUsdtSymbol(rawValue);
      setEditingSym(false);
      if (normalized && normalized !== slot.symbol) {
        onSlotSymbolChange(idx, normalized);
      }
    },
    [idx, onSlotSymbolChange, slot.symbol],
  );

  const coinName = coinFromSymbol(slot.symbol);
  const isUp = (quote?.pct ?? 0) >= 0;

  return (
    <section
      ref={setCellEl}
      className={`jc-mc-cell${isActive ? " is-active" : ""}${isExpanded ? " is-expanded" : ""}`}
      style={isHidden ? { display: "none" } : gridStyle}
      onMouseDown={() => onSelectSlot(idx)}
      aria-label={t("mc.slotAria", { idx: idx + 1, symbol: slot.symbol, tf: TF_SHORT_LABELS[slot.interval] })}
    >
      <header
        className={`jc-mc-head${canDrag ? " is-draggable" : ""}`}
        onPointerDown={canDrag ? (e) => onHeadPointerDown(e, idxRef.current, slotId) : undefined}
      >
        <div className="jc-mc-head-l">
          {canDrag && (
            <span className="jc-mc-grip" title={t("mc.dragTitle")} aria-hidden="true">
              <svg viewBox="0 0 8 12" width="8" height="12" focusable="false">
                <circle cx="2" cy="2" r="1" />
                <circle cx="6" cy="2" r="1" />
                <circle cx="2" cy="6" r="1" />
                <circle cx="6" cy="6" r="1" />
                <circle cx="2" cy="10" r="1" />
                <circle cx="6" cy="10" r="1" />
              </svg>
            </span>
          )}
          <span
            className={`jc-mc-dot${isActive ? " is-active" : ""}`}
            title={isActive ? t("mc.active") : t("mc.select")}
          />
          {editingSym ? (
            <input
              type="text"
              className="jc-mc-sym-input mono"
              list={datalistId}
              autoFocus
              value={symDraft}
              placeholder={t("mc.symbolPlaceholder")}
              aria-label={t("mc.changeSymbolAria", { idx: idx + 1 })}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                const v = e.target.value;
                setSymDraft(v);
                const exactMatch = toUsdtSymbol(v);
                if (exactMatch && v.trim().toUpperCase().endsWith("USDT") && exactMatch !== slot.symbol) {
                  commitSymbolDraft(v);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitSymbolDraft(symDraft);
                } else if (e.key === "Escape") {
                  setEditingSym(false);
                }
              }}
              onBlur={() => commitSymbolDraft(symDraft)}
            />
          ) : (
            <button
              type="button"
              className="jc-mc-sym-btn"
              onClick={(e) => {
                e.stopPropagation();
                onSelectSlot(idx);
                setSymDraft(coinName);
                setEditingSym(true);
              }}
              title={t("mc.changeSymbolTitle")}
            >
              <span className="jc-mc-coin">{coinName}</span>
              <span className="jc-mc-quote">/USDT</span>
            </button>
          )}

          <div className="jc-mc-tfs" role="group" aria-label={t("mc.tfGroup")}>
            {KLINE_INTERVALS.map((tf) => {
              const on = slot.interval === tf;
              return (
                <button
                  key={tf}
                  type="button"
                  className={`jc-mc-tf${on ? " is-on" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectSlot(idx);
                    if (!on) onSlotIntervalChange(idx, tf);
                  }}
                  aria-pressed={on}
                  title={t("mc.tfTitle", { tf: TF_SHORT_LABELS[tf] })}
                >
                  {TF_SHORT_LABELS[tf]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="jc-mc-head-r">
          {quote ? (
            <div className="jc-mc-metrics mono num">
              <span className="jc-mc-price">{formatChartPrice(quote.price, quote.precision)}</span>
              <span className={`jc-mc-pct ${isUp ? "pos" : "neg"}`}>
                {isUp ? "+" : ""}
                {quote.pct.toFixed(2)}%
              </span>
            </div>
          ) : (
            <span className="jc-mc-metrics dim mono">--</span>
          )}

          <button
            type="button"
            className={`jc-mc-expand${isExpanded ? " is-expanded" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelectSlot(idx);
              onToggleExpand(idx);
            }}
            aria-pressed={isExpanded}
            aria-label={isExpanded ? t("mc.collapse") : t("mc.expand")}
            title={isExpanded ? t("mc.collapse") : t("mc.expand")}
          >
            {isExpanded ? "❐" : "⛶"}
          </button>
        </div>
      </header>

      <div className="jc-mc-body">
        <div ref={hostRef} className="jc-mc-chart" />
        <span className="jc-mc-drop-badge" aria-hidden="true">
          {t("mc.dropHere")}
        </span>
        {loading && (
          <div className="jc-mc-overlay" aria-live="polite">
            <span className="jc-mc-pill">{t("mc.loading", { coin: coinName })}</span>
          </div>
        )}
        {error && !loading && (
          <div className="jc-mc-overlay is-err" role="alert">
            <span className="jc-mc-pill">{t("mc.loadFail", { symbol: error })}</span>
            <button
              type="button"
              className="btn btn-sm btn-gold"
              onClick={(e) => {
                e.stopPropagation();
                setReloadNonce((n) => n + 1);
              }}
            >
              {t("common.retry")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export interface MultiChartGridProps {
  preset: ChartLayoutPreset;
  slots: ChartSlotState[];
  activeSlotIndex: number;
  market: MarketType;
  theme: ThemeMode;
  sync: ChartSyncOptions;
  showVolume: boolean;
  showEma921: boolean;
  showLrc: boolean;
  lrcSetting?: LrcLengthSetting;
  symbolOptions?: readonly string[];
  livePrices: ReadonlyMap<string, number> | Readonly<Record<string, number>> | null;
  onSelectSlot: (idx: number) => void;
  onSlotSymbolChange: (idx: number, symbol: string) => void;
  onSlotIntervalChange: (idx: number, interval: KlineInterval) => void;
  /** Drag a cell header onto another cell to swap their positions (FLIP animated). */
  onSwapSlots?: (fromIdx: number, toIdx: number) => void;
}

const DRAG_THRESHOLD_PX = 6;
const DRAG_BACK_MS = 240;
const FLIP_MS = 360;
const JUST_SWAPPED_MS = 440;
const DRAG_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

interface DragCellSnap {
  rect: DOMRect;
  idx: number;
}

interface DragSession {
  pointerId: number;
  fromIdx: number;
  fromId: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  active: boolean;
  overId: number | null;
  cells: Map<number, DragCellSnap>;
  raf: number;
}

/** Skip drag/FLIP motion for reduced-motion users and the eco perf tier. */
function motionDisabled(): boolean {
  if (typeof window === "undefined") return true;
  return (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset.perf === "eco"
  );
}

/** Cell under the pointer (snapshotted rects); inside the grid's gaps → nearest cell center. */
function hitTestCell(cells: ReadonlyMap<number, DragCellSnap>, x: number, y: number): number | null {
  let nearest: number | null = null;
  let nearestDist = Infinity;
  let minL = Infinity;
  let minT = Infinity;
  let maxR = -Infinity;
  let maxB = -Infinity;
  for (const [id, { rect }] of cells) {
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return id;
    minL = Math.min(minL, rect.left);
    minT = Math.min(minT, rect.top);
    maxR = Math.max(maxR, rect.right);
    maxB = Math.max(maxB, rect.bottom);
    const d = Math.hypot(x - (rect.left + rect.width / 2), y - (rect.top + rect.height / 2));
    if (d < nearestDist) {
      nearestDist = d;
      nearest = id;
    }
  }
  const insideGrid = x >= minL && x <= maxR && y >= minT && y <= maxB;
  return insideGrid ? nearest : null;
}

/** Multi-chart synchronized grid supporting 1–16 tiled Lightweight Charts instances. */
export function MultiChartGrid({
  preset,
  slots,
  activeSlotIndex,
  market,
  theme,
  sync,
  showVolume,
  showEma921,
  showLrc,
  lrcSetting = "auto",
  symbolOptions,
  livePrices,
  onSelectSlot,
  onSlotSymbolChange,
  onSlotIntervalChange,
  onSwapSlots,
}: MultiChartGridProps) {
  const datalistId = useId();
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  /** Chart bundles + cell elements are keyed by slot.id (stable across drag-swap). */
  const bundlesRef = useRef<Map<number, CellChartBundle>>(new Map());
  const cellElsRef = useRef<Map<number, HTMLElement>>(new Map());
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const flipBeforeRef = useRef<Map<number, DOMRect> | null>(null);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const onSwapRef = useRef(onSwapSlots);
  onSwapRef.current = onSwapSlots;
  const isSyncingRef = useRef(false);
  const syncRef = useRef(sync);
  syncRef.current = sync;

  const effectiveExpanded =
    expandedIdx !== null && expandedIdx >= 0 && expandedIdx < preset.cells.length
      ? expandedIdx
      : null;
  const dragEnabled = effectiveExpanded === null && preset.cells.length > 1 && !!onSwapSlots;

  useEffect(() => {
    if (expandedIdx !== null && expandedIdx >= preset.cells.length) {
      setExpandedIdx(null);
    }
  }, [expandedIdx, preset.cells.length]);

  const registerBundle = useCallback((slotId: number, bundle: CellChartBundle | null) => {
    if (bundle) bundlesRef.current.set(slotId, bundle);
    else bundlesRef.current.delete(slotId);
  }, []);

  const registerCellEl = useCallback((slotId: number, el: HTMLElement | null) => {
    if (el) cellElsRef.current.set(slotId, el);
    else cellElsRef.current.delete(slotId);
  }, []);

  // Global A-/A+ font scale → resize axis text on every mounted cell chart immediately
  useEffect(() => {
    const onScale = (e: Event) => {
      const raw = Number((e as CustomEvent<number>).detail);
      const scale = Number.isFinite(raw) && raw > 0 ? raw : readDocumentFontScale();
      for (const b of bundlesRef.current.values()) {
        b.chart.applyOptions({ layout: { fontSize: Math.round(10 * scale) } });
      }
    };
    window.addEventListener(FONT_SCALE_EVENT, onScale);
    return () => window.removeEventListener(FONT_SCALE_EVENT, onScale);
  }, []);

  // FLIP: after a swap re-renders the grid, animate each moved cell from its old rect to the new one
  const slotOrderKey = slots
    .slice(0, preset.cells.length)
    .map((s) => s.id)
    .join(",");
  useLayoutEffect(() => {
    const before = flipBeforeRef.current;
    if (!before) return;
    flipBeforeRef.current = null;
    if (motionDisabled()) return;
    for (const [id, el] of cellElsRef.current) {
      const b = before.get(id);
      if (!b || typeof el.animate !== "function") continue;
      const a = el.getBoundingClientRect();
      if (a.width < 1 || a.height < 1) continue;
      const dx = b.left - a.left;
      const dy = b.top - a.top;
      const sx = b.width / a.width;
      const sy = b.height / a.height;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) continue;
      el.animate(
        [
          { transformOrigin: "0 0", transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
          { transformOrigin: "0 0", transform: "translate3d(0, 0, 0) scale(1, 1)" },
        ],
        { duration: FLIP_MS, easing: DRAG_EASE },
      );
      el.classList.add("is-just-swapped");
      window.setTimeout(() => el.classList.remove("is-just-swapped"), JUST_SWAPPED_MS);
    }
  }, [slotOrderKey]);

  // Tear down any in-flight drag on unmount
  useEffect(() => () => dragCleanupRef.current?.(), []);

  const handleHeadPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>, fromIdx: number, fromId: number) => {
      if (dragCleanupRef.current) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if ((e.target as HTMLElement).closest("button, input, select, textarea, a")) return;

      const session: DragSession = {
        pointerId: e.pointerId,
        fromIdx,
        fromId,
        startX: e.clientX,
        startY: e.clientY,
        dx: 0,
        dy: 0,
        active: false,
        overId: null,
        cells: new Map(),
        raf: 0,
      };

      const draggedEl = () => cellElsRef.current.get(session.fromId) ?? null;
      const clearTargets = () => {
        for (const el of cellElsRef.current.values()) el.classList.remove("is-drop-target");
      };
      const paint = () => {
        session.raf = 0;
        const el = draggedEl();
        if (el) el.style.transform = `translate3d(${session.dx}px, ${session.dy}px, 0) scale(1.02)`;
      };
      const detach = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKey);
        document.body.classList.remove("jc-mc-dragging");
        if (session.raf) cancelAnimationFrame(session.raf);
        session.raf = 0;
        dragCleanupRef.current = null;
      };
      /** Glide the dragged cell back to its slot, then drop the drag styling. */
      const settleBack = () => {
        const el = draggedEl();
        clearTargets();
        detach();
        if (!el) return;
        const reset = () => {
          el.style.transition = "";
          el.style.transform = "";
          el.classList.remove("is-dragging");
        };
        if (!session.active || motionDisabled()) {
          reset();
          return;
        }
        el.style.transition = `transform ${DRAG_BACK_MS}ms ${DRAG_EASE}`;
        el.style.transform = "translate3d(0, 0, 0) scale(1)";
        window.setTimeout(reset, DRAG_BACK_MS + 30);
      };
      const activate = () => {
        const el = draggedEl();
        if (!el) return false;
        for (const [id, cellEl] of cellElsRef.current) {
          const rect = cellEl.getBoundingClientRect();
          const idx = slotsRef.current.findIndex((s) => s.id === id);
          if (idx < 0 || rect.width < 1 || rect.height < 1) continue;
          session.cells.set(id, { rect, idx });
        }
        el.classList.add("is-dragging");
        document.body.classList.add("jc-mc-dragging");
        session.active = true;
        return true;
      };

      function onMove(ev: PointerEvent) {
        if (ev.pointerId !== session.pointerId) return;
        session.dx = ev.clientX - session.startX;
        session.dy = ev.clientY - session.startY;
        if (!session.active) {
          if (Math.hypot(session.dx, session.dy) < DRAG_THRESHOLD_PX) return;
          if (!activate()) {
            detach();
            return;
          }
        }
        const over = hitTestCell(session.cells, ev.clientX, ev.clientY);
        const target = over !== null && over !== session.fromId ? over : null;
        if (target !== session.overId) {
          clearTargets();
          if (target !== null) cellElsRef.current.get(target)?.classList.add("is-drop-target");
          session.overId = target;
        }
        if (!session.raf) session.raf = requestAnimationFrame(paint);
      }
      function onUp(ev: PointerEvent) {
        if (ev.pointerId !== session.pointerId) return;
        const swapTo = session.active && session.overId !== null ? session.cells.get(session.overId) : undefined;
        const swap = onSwapRef.current;
        if (!swapTo || !swap) {
          settleBack();
          return;
        }
        // FLIP "First": every cell's live rect (the dragged one at its visual drop position)
        const before = new Map<number, DOMRect>();
        for (const [id, el] of cellElsRef.current) before.set(id, el.getBoundingClientRect());
        const el = draggedEl();
        if (el) {
          el.style.transition = "";
          el.style.transform = "";
          el.classList.remove("is-dragging");
        }
        clearTargets();
        detach();
        flipBeforeRef.current = before;
        swap(session.fromIdx, swapTo.idx);
        window.setTimeout(() => {
          flipBeforeRef.current = null;
        }, 120);
      }
      function onCancel(ev: PointerEvent) {
        if (ev.pointerId !== session.pointerId) return;
        settleBack();
      }
      function onKey(ev: KeyboardEvent) {
        if (ev.key === "Escape") settleBack();
      }

      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKey);
      dragCleanupRef.current = () => {
        const el = draggedEl();
        clearTargets();
        detach();
        if (el) {
          el.style.transition = "";
          el.style.transform = "";
          el.classList.remove("is-dragging");
        }
      };
    },
    [],
  );

  const handleCrosshairMove = useCallback((sourceSlotId: number, time: number | null) => {
    if (isSyncingRef.current || !syncRef.current.crosshair) return;
    isSyncingRef.current = true;
    try {
      for (const [otherSlotId, other] of bundlesRef.current.entries()) {
        if (otherSlotId === sourceSlotId) continue;
        try {
          if (time === null || other.candles.length === 0) {
            other.chart.clearCrosshairPosition();
          } else {
            const barIdx = findNearestCandleIndex(other.candles, time);
            if (barIdx >= 0) {
              const bar = other.candles[barIdx];
              other.chart.setCrosshairPosition(bar.close, bar.time as UTCTimestamp, other.candle);
            } else {
              other.chart.clearCrosshairPosition();
            }
          }
        } catch {
          /* ignore transient crosshair sync error */
        }
      }
    } finally {
      isSyncingRef.current = false;
    }
  }, []);

  const handleVisibleTimeRangeChange = useCallback(
    (sourceSlotId: number, from: number | null, to: number | null) => {
      if (isSyncingRef.current || !syncRef.current.dateRange) return;
      if (from === null || to === null || from >= to) return;
      isSyncingRef.current = true;
      try {
        for (const [otherSlotId, other] of bundlesRef.current.entries()) {
          if (otherSlotId === sourceSlotId || other.candles.length < 2) continue;
          try {
            other.chart.timeScale().setVisibleRange({
              from: from as UTCTimestamp,
              to: to as UTCTimestamp,
            });
          } catch {
            /* ignore range out-of-bounds on sibling with non-overlapping dates */
          }
        }
      } finally {
        isSyncingRef.current = false;
      }
    },
    [],
  );

  const handleChartClick = useCallback((sourceSlotId: number, time: number | null) => {
    if (isSyncingRef.current || !syncRef.current.time || time === null) return;
    isSyncingRef.current = true;
    try {
      for (const [otherSlotId, other] of bundlesRef.current.entries()) {
        if (otherSlotId === sourceSlotId || other.candles.length < 2) continue;
        try {
          const nearestIdx = findNearestCandleIndex(other.candles, time);
          if (nearestIdx < 0) continue;
          const logical = other.chart.timeScale().getVisibleLogicalRange();
          const span = logical
            ? Math.max(16, Math.round(logical.to - logical.from))
            : Math.min(110, other.candles.length);
          const half = span / 2;
          other.chart.timeScale().setVisibleLogicalRange({
            from: nearestIdx - half,
            to: nearestIdx + half,
          });
        } catch {
          /* ignore transient click time sync error */
        }
      }
    } finally {
      isSyncingRef.current = false;
    }
  }, []);

  const handleToggleExpand = useCallback((idx: number) => {
    setExpandedIdx((prev) => (prev === idx ? null : idx));
  }, []);

  const datalistSymbols = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (raw: string) => {
      const s = raw.trim().toUpperCase();
      if (s && !seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    };
    if (symbolOptions) {
      for (const s of symbolOptions) add(s);
    }
    for (const s of POPULAR_CHART_COINS) add(s);
    return out;
  }, [symbolOptions]);

  return (
    <div
      className="jc-mc-grid"
      style={{
        gridTemplateColumns: `repeat(${preset.cols}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${preset.rows}, minmax(0, 1fr))`,
      }}
    >
      <style>{`
        .jc-mc-grid {
          display: grid;
          gap: 6px;
          width: 100%;
          height: 100%;
          min-height: 520px;
          padding: 4px;
          background: var(--inset);
          border-radius: 10px;
          border: 1px solid var(--line);
          overflow: hidden;
        }
        .jc-mc-cell {
          display: flex;
          flex-direction: column;
          min-width: 0;
          min-height: 0;
          border-radius: 8px;
          border: 1px solid var(--line);
          background: var(--card);
          overflow: hidden;
          box-shadow: var(--shadow);
          transition: border-color .16s var(--ease), box-shadow .18s var(--ease);
        }
        .jc-mc-cell.is-active {
          border-color: var(--gold);
          box-shadow: 0 0 0 1px color-mix(in srgb, var(--gold) 32%, transparent), var(--shadow);
        }
        .jc-mc-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          min-height: calc(28px * var(--jc-font-scale, 1));
          padding: 0 7px;
          border-bottom: 1px solid var(--line);
          background: linear-gradient(180deg, color-mix(in srgb, var(--btn) 65%, transparent), var(--inset));
          flex: none;
          min-width: 0;
        }
        .jc-mc-head-l,
        .jc-mc-head-r {
          display: flex;
          align-items: center;
          gap: 5px;
          min-width: 0;
        }
        .jc-mc-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex: none;
          background: var(--line-strong);
          transition: background-color .16s, box-shadow .16s;
        }
        .jc-mc-dot.is-active {
          background: var(--gold);
          box-shadow: 0 0 8px color-mix(in srgb, var(--gold) 75%, transparent);
        }
        .jc-mc-sym-btn {
          display: inline-flex;
          align-items: baseline;
          gap: 1px;
          min-height: calc(20px * var(--jc-font-scale, 1));
          padding: 0 5px;
          border-radius: 5px;
          border: 1px solid transparent;
          background: transparent;
          color: var(--text);
          font-size: 0.7188rem;
          font-weight: 700;
          cursor: pointer;
          white-space: nowrap;
          transition: border-color .14s, background-color .14s;
        }
        .jc-mc-sym-btn:hover {
          border-color: var(--gold-line);
          background: var(--row-hover);
        }
        .jc-mc-quote {
          font-size: 0.625rem;
          font-weight: 500;
          color: var(--dim);
        }
        .jc-mc-sym-input {
          width: calc(86px * var(--jc-font-scale, 1));
          min-height: calc(20px * var(--jc-font-scale, 1));
          padding: 0 5px;
          border-radius: 5px;
          border: 1px solid var(--gold);
          background: var(--card);
          color: var(--text);
          font-size: 0.6875rem;
          outline: none;
        }
        .jc-mc-tfs {
          display: inline-flex;
          align-items: center;
          gap: 2px;
        }
        .jc-mc-tf {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: calc(19px * var(--jc-font-scale, 1));
          padding: 0 4px;
          border-radius: 4px;
          border: 1px solid transparent;
          background: transparent;
          color: var(--dim);
          font-family: var(--mono);
          font-size: 0.625rem;
          font-weight: 600;
          line-height: 1;
          cursor: pointer;
          transition: color .14s, background-color .14s, border-color .14s;
        }
        .jc-mc-tf:hover {
          color: var(--text);
          background: var(--row-hover);
        }
        .jc-mc-tf.is-on {
          color: var(--gold-hi);
          border-color: var(--gold-line);
          background: color-mix(in srgb, var(--gold) 15%, var(--inset));
        }
        [data-theme="light"] .jc-mc-tf.is-on {
          color: var(--gold);
          background: color-mix(in srgb, var(--gold) 12%, var(--card));
        }
        .jc-mc-metrics {
          display: inline-flex;
          align-items: baseline;
          gap: 5px;
          font-size: 0.6563rem;
          white-space: nowrap;
        }
        .jc-mc-price {
          color: var(--text);
          font-weight: 700;
        }
        .jc-mc-pct {
          font-size: 0.625rem;
          font-weight: 600;
        }
        .jc-mc-expand {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: calc(20px * var(--jc-font-scale, 1));
          min-height: calc(20px * var(--jc-font-scale, 1));
          padding: 0;
          border-radius: 5px;
          border: 1px solid var(--btn-line);
          background: var(--btn);
          color: var(--dim);
          font-size: 0.6875rem;
          line-height: 1;
          cursor: pointer;
          flex: none;
          transition: color .14s, border-color .14s, background-color .14s;
        }
        .jc-mc-expand:hover,
        .jc-mc-expand.is-expanded {
          color: var(--gold-hi);
          border-color: var(--gold);
          background: var(--row-hover);
        }
        [data-theme="light"] .jc-mc-expand:hover,
        [data-theme="light"] .jc-mc-expand.is-expanded {
          color: var(--gold);
        }
        .jc-mc-body {
          position: relative;
          flex: 1 1 auto;
          min-height: 0;
          width: 100%;
        }
        .jc-mc-chart {
          width: 100%;
          height: 100%;
        }
        .jc-mc-overlay {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          background: color-mix(in srgb, var(--card) 58%, transparent);
          pointer-events: none;
        }
        .jc-mc-overlay.is-err {
          pointer-events: auto;
        }
        .jc-mc-pill {
          padding: 4px 10px;
          border-radius: 999px;
          border: 1px solid var(--line-strong);
          background: var(--card);
          color: var(--soft);
          font-size: 0.6875rem;
          font-weight: 600;
          box-shadow: var(--shadow);
        }
        @media (prefers-reduced-motion: reduce) {
          .jc-mc-cell,
          .jc-mc-dot,
          .jc-mc-sym-btn,
          .jc-mc-tf,
          .jc-mc-expand {
            transition: none !important;
          }
        }
      `}</style>

      <datalist id={datalistId}>
        {datalistSymbols.map((sym) => (
          <option key={sym} value={sym} />
        ))}
      </datalist>

      {preset.cells.map((cell, idx) => {
        const slot: ChartSlotState = slots[idx] ?? {
          id: -1 - idx,
          symbol: slots[0]?.symbol ?? "BTCUSDT",
          interval: slots[0]?.interval ?? ("1h" as KlineInterval),
        };
        const isExpanded = effectiveExpanded === idx;
        const isHidden = effectiveExpanded !== null && !isExpanded;
        const gridStyle: React.CSSProperties = isExpanded
          ? { gridColumn: "1 / -1", gridRow: "1 / -1" }
          : {
              gridColumn: `${cell.colStart} / span ${cell.colSpan}`,
              gridRow: `${cell.rowStart} / span ${cell.rowSpan}`,
            };

        return (
          <MultiChartCell
            key={slot.id}
            idx={idx}
            slot={slot}
            isActive={idx === activeSlotIndex}
            isExpanded={isExpanded}
            isHidden={isHidden}
            gridStyle={gridStyle}
            market={market}
            theme={theme}
            showVolume={showVolume}
            showEma921={showEma921}
            showLrc={showLrc}
            lrcSetting={lrcSetting}
            datalistId={datalistId}
            livePrice={readLivePrice(livePrices, slot.symbol)}
            onSelectSlot={onSelectSlot}
            onSlotSymbolChange={onSlotSymbolChange}
            onSlotIntervalChange={onSlotIntervalChange}
            onToggleExpand={handleToggleExpand}
            registerBundle={registerBundle}
            registerCellEl={registerCellEl}
            onCrosshairMove={handleCrosshairMove}
            onVisibleTimeRangeChange={handleVisibleTimeRangeChange}
            onChartClick={handleChartClick}
            canDrag={dragEnabled}
            onHeadPointerDown={handleHeadPointerDown}
          />
        );
      })}
    </div>
  );
}
