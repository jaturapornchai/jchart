"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  createTextWatermark,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type ITextWatermarkPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  buildForecastResult,
  FORECAST_HORIZONS,
  type BacktestMetrics,
  type ForecastHorizon,
  type ForecastPoint,
  type ForecastResult,
} from "@/lib/forecast";
import {
  bkkCrosshairTime,
  bkkTickLabel,
  calcEma,
  calcLinRegChannel,
  calcPricePrecision,
  calcRsi,
  calcSma,
  coinFromSymbol,
  detectBreakouts,
  detectRsiDivergences,
  formatChartPrice,
  formatVolume,
  KLINE_INTERVALS,
  LRC_LENGTH_OPTIONS,
  resolveLrcLength,
  type BreakoutSignal,
  type Candle,
  type KlineInterval,
  type LinRegChannel,
  type LrcLengthSetting,
  type RsiDivergence,
  type RsiDivKind,
} from "@/lib/indicators";
import { ForecastBody, MarketScannerBody, type SymbolTickerItem } from "./ForecastPanel";
import { DockPanelFrame } from "./DockPanelFrame";
import { AnimatedPrice, BrandEmblem, LiveTelemetry, RadarSweep, type MotionTone } from "./MotionWidgets";
import { ThemeToggle } from "./ThemeToggle";
import { PERF_PROFILES, startAdaptivePerfMonitor, type PerfTier } from "@/lib/perfTier";
import {
  clampDockSize,
  clearWorkspaceState,
  createDefaultWorkspaceState,
  DEFAULT_FAVORITES,
  DEFAULT_PANE_ORDER,
  formatRelativeTimeTh,
  loadWorkspaceState,
  movePaneInOrder,
  normalizeSymbol,
  parseWorkspaceState,
  recordRecentCoin,
  saveWorkspaceState,
  toggleFavoriteSymbol,
  WORKSPACE_STORAGE_KEY,
  type ChartPaneId,
  type ChartPaneWeights,
  type DockPanelLayout,
  type DockPosition,
  type FloatRect,
  type PanelId,
  type QuickCoinMode,
  type RecentCoinEntry,
  type SavedChartView,
  type ScannerFilter,
  type ScannerSortKey,
  type SideGroupMode,
  type SortDir,
} from "@/lib/workspaceState";

const TF_LABELS: Record<KlineInterval, string> = { "15m": "15m", "1h": "1H", "4h": "4H", "1d": "1D" };
const REFRESH_MS = 10_000;
const SYMBOLS_REFRESH_MS = 15_000;
const SYMBOLS_CACHE_KEY = "jc_symbols_cache_v2";
const SYMBOLS_CLIENT_MAX_AGE_MS = 1_800_000;
const SYMBOLS_CLIENT_MIN_GAP_MS = 5_000;
const SCANNER_COL_STORAGE_KEY = "jc_col_pct_v1_market_scanner_8col";
const MAX_CLIENT_KLINE_CACHE = 32;
const CLIENT_KLINE_FRESH_MS: Record<KlineInterval, number> = {
  "15m": 8_000,
  "1h": 12_000,
  "4h": 20_000,
  "1d": 30_000,
};
const BKK_HMS_FMT = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
function formatBkkHms(ms = Date.now()): string {
  return BKK_HMS_FMT.format(new Date(ms));
}
const KLINE_HISTORY_LIMIT = 1500;
const HISTORY_PAGE_LIMIT = 1500;
const MAX_LOADED_CANDLES = 50_000;
const LOAD_MORE_EDGE_BARS = 80;
const KLINE_TICK_LIMIT = 60;
const INITIAL_VISIBLE_BARS = 180;
const MAX_DIV_LINES = 45;
const MAX_BO_MARKERS = 80;

type ThemeMode = "dark" | "light";

interface Palette {
  bg: string;
  grid: string;
  text: string;
  border: string;
  sep: string;
  sepHover: string;
  cross: string;
  crossBg: string;
  up: string;
  down: string;
  volUp: string;
  volDown: string;
  volOverlayUp: string;
  volOverlayDown: string;
  ema9: string;
  ema21: string;
  ema20: string;
  sma50: string;
  lrcUpper: string;
  lrcMid: string;
  lrcLower: string;
  rsi: string;
  rsiMid: string;
  divHBull: string;
  divHBear: string;
  boUpper: string;
  boLower: string;
  fcMedian: string;
  fcBandOuter: string;
  fcBandInner: string;
  fcLrc: string;
  fcHolt: string;
  fcAnalog: string;
  fcRegime: string;
  watermark: string;
}

const PALETTE: Record<ThemeMode, Palette> = {
  dark: {
    bg: "#071122",
    grid: "rgba(38, 63, 107, 0.34)",
    text: "#9ab0d4",
    border: "#1d3258",
    sep: "#1e355c",
    sepHover: "rgba(247, 198, 49, 0.78)",
    cross: "rgba(247, 198, 49, 0.55)",
    crossBg: "#192742",
    up: "#26d687",
    down: "#f2556b",
    volUp: "rgba(38, 214, 135, 0.72)",
    volDown: "rgba(242, 85, 107, 0.72)",
    volOverlayUp: "rgba(38, 214, 135, 0.36)",
    volOverlayDown: "rgba(242, 85, 107, 0.36)",
    ema9: "#f7c631",
    ema21: "#38bdf8",
    ema20: "#c084fc",
    sma50: "#fb923c",
    lrcUpper: "#22d3ee",
    lrcMid: "rgba(148, 163, 184, 0.55)",
    lrcLower: "#2dd4bf",
    rsi: "#a78bfa",
    rsiMid: "rgba(147, 166, 198, 0.35)",
    divHBull: "#2dd4bf",
    divHBear: "#fbbf24",
    boUpper: "rgba(38, 214, 135, 0.55)",
    boLower: "rgba(242, 85, 107, 0.55)",
    fcMedian: "#ffd666",
    fcBandOuter: "rgba(56, 189, 248, 0.58)",
    fcBandInner: "rgba(247, 198, 49, 0.48)",
    fcLrc: "#22d3ee",
    fcHolt: "#c084fc",
    fcAnalog: "#3ddc8c",
    fcRegime: "#fb923c",
    watermark: "rgba(247, 198, 49, 0.06)",
  },
  light: {
    bg: "#fbfdff",
    grid: "rgba(159, 181, 214, 0.34)",
    text: "#2e456b",
    border: "#c5d3e8",
    sep: "#c5d3e8",
    sepHover: "rgba(0, 71, 171, 0.60)",
    cross: "rgba(0, 82, 180, 0.50)",
    crossBg: "#0047ab",
    up: "#07854c",
    down: "#cf263b",
    volUp: "rgba(7, 133, 76, 0.62)",
    volDown: "rgba(207, 38, 59, 0.62)",
    volOverlayUp: "rgba(7, 133, 76, 0.32)",
    volOverlayDown: "rgba(207, 38, 59, 0.32)",
    ema9: "#d48806",
    ema21: "#0066cc",
    ema20: "#7c3aed",
    sma50: "#c2410c",
    lrcUpper: "#0284c7",
    lrcMid: "rgba(71, 85, 105, 0.50)",
    lrcLower: "#0d9488",
    rsi: "#6d28d9",
    rsiMid: "rgba(63, 85, 120, 0.30)",
    divHBull: "#0d9488",
    divHBear: "#d97706",
    boUpper: "rgba(7, 133, 76, 0.50)",
    boLower: "rgba(207, 38, 59, 0.50)",
    fcMedian: "#0047ab",
    fcBandOuter: "rgba(2, 132, 199, 0.58)",
    fcBandInner: "rgba(0, 82, 180, 0.42)",
    fcLrc: "#0284c7",
    fcHolt: "#7c3aed",
    fcAnalog: "#07854c",
    fcRegime: "#c2410c",
    watermark: "rgba(0, 71, 171, 0.055)",
  },
};

function divColor(kind: RsiDivKind, p: Palette): string {
  if (kind === "bull") return p.up;
  if (kind === "bear") return p.down;
  return kind === "h_bull" ? p.divHBull : p.divHBear;
}

function readDomTheme(): ThemeMode {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

interface HudBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  pct: number;
  ema9: number | null;
  ema21: number | null;
  ema20: number | null;
  sma50: number | null;
  lrcUpper: number | null;
  lrcMid: number | null;
  lrcLower: number | null;
  rsi14: number | null;
  boUpper: number | null;
  boLower: number | null;
  breakout: BreakoutSignal | null;
}

interface ComputedData {
  candles: Candle[];
  precision: number;
  minMove: number;
  ema9: { time: UTCTimestamp; value: number }[];
  ema21: { time: UTCTimestamp; value: number }[];
  ema20: { time: UTCTimestamp; value: number }[];
  sma50: { time: UTCTimestamp; value: number }[];
  lrc: LinRegChannel | null;
  lrcUpper: { time: UTCTimestamp; value: number }[];
  lrcMid: { time: UTCTimestamp; value: number }[];
  lrcLower: { time: UTCTimestamp; value: number }[];
  boUpper: { time: UTCTimestamp; value: number }[];
  boLower: { time: UTCTimestamp; value: number }[];
  breakouts: BreakoutSignal[];
  breakoutByTime: Map<number, BreakoutSignal>;
  latestBreakout: BreakoutSignal | null;
  rsi14: { time: UTCTimestamp; value: number }[];
  divs: RsiDivergence[];
  divByEndTime: Map<number, RsiDivergence>;
  byTime: Map<number, HudBar>;
  latest: HudBar | null;
}

function buildComputed(candles: Candle[], lrcLength = 150): ComputedData {
  const closes = candles.map((c) => c.close);
  const { precision, minMove } = calcPricePrecision(closes);
  const e9 = calcEma(closes, 9);
  const e21 = calcEma(closes, 21);
  const e20 = calcEma(closes, 20);
  const s50 = calcSma(closes, 50);
  const lrcCandles = candles.length > lrcLength ? candles.slice(0, -1) : candles;
  const lrc = calcLinRegChannel(lrcCandles, lrcLength, 2.0, 2.0);
  const bo = detectBreakouts(candles, { lookback: 20, minGap: 6, strongVolRatio: 1.5 });
  const breakoutByTime = new Map<number, BreakoutSignal>();
  for (const sig of bo.signals) breakoutByTime.set(sig.time, sig);
  const latestBreakout = bo.signals[bo.signals.length - 1] ?? null;

  const r14 = calcRsi(closes, 14);
  const divs = detectRsiDivergences(candles, r14, { includeHidden: false });
  const divByEndTime = new Map<number, RsiDivergence>();
  for (const d of divs) divByEndTime.set(d.endTime, d);

  const ema9: { time: UTCTimestamp; value: number }[] = [];
  const ema21: { time: UTCTimestamp; value: number }[] = [];
  const ema20: { time: UTCTimestamp; value: number }[] = [];
  const sma50: { time: UTCTimestamp; value: number }[] = [];
  const lrcUpper: { time: UTCTimestamp; value: number }[] = [];
  const lrcMid: { time: UTCTimestamp; value: number }[] = [];
  const lrcLower: { time: UTCTimestamp; value: number }[] = [];
  const boUpper: { time: UTCTimestamp; value: number }[] = [];
  const boLower: { time: UTCTimestamp; value: number }[] = [];
  const rsi14: { time: UTCTimestamp; value: number }[] = [];
  const byTime = new Map<number, HudBar>();
  let latest: HudBar | null = null;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const t = c.time as UTCTimestamp;
    if (e9[i] !== null) ema9.push({ time: t, value: e9[i]! });
    if (e21[i] !== null) ema21.push({ time: t, value: e21[i]! });
    if (e20[i] !== null) ema20.push({ time: t, value: e20[i]! });
    if (s50[i] !== null) sma50.push({ time: t, value: s50[i]! });
    if (bo.upper[i] !== null) boUpper.push({ time: t, value: bo.upper[i]! });
    if (bo.lower[i] !== null) boLower.push({ time: t, value: bo.lower[i]! });
    if (r14[i] !== null) rsi14.push({ time: t, value: r14[i]! });

    let lu: number | null = null;
    let lm: number | null = null;
    let ll: number | null = null;
    if (lrc && i >= lrc.startIndex && i <= lrc.endIndex) {
      const jBack = lrc.endIndex - i;
      lm = lrc.endMid + lrc.slopeTv * jBack;
      lu = lm + lrc.upperMult * lrc.stdDev;
      ll = lm - lrc.lowerMult * lrc.stdDev;
      lrcUpper.push({ time: t, value: lu });
      lrcMid.push({ time: t, value: lm });
      lrcLower.push({ time: t, value: ll });
    } else if (lrc && candles.length > lrcLength && i === candles.length - 1 && lrc.endIndex === candles.length - 2) {
      lu = lrc.endUpper;
      lm = lrc.endMid;
      ll = lrc.endLower;
    }

    const bar: HudBar = {
      time: c.time,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
      pct: c.open > 0 ? ((c.close - c.open) / c.open) * 100 : 0,
      ema9: e9[i],
      ema21: e21[i],
      ema20: e20[i],
      sma50: s50[i],
      lrcUpper: lu,
      lrcMid: lm,
      lrcLower: ll,
      rsi14: r14[i],
      boUpper: bo.upper[i],
      boLower: bo.lower[i],
      breakout: breakoutByTime.get(c.time) ?? null,
    };
    byTime.set(c.time, bar);
    latest = bar;
  }

  return {
    candles,
    precision,
    minMove,
    ema9,
    ema21,
    ema20,
    sma50,
    lrc,
    lrcUpper,
    lrcMid,
    lrcLower,
    boUpper,
    boLower,
    breakouts: bo.signals,
    breakoutByTime,
    latestBreakout,
    rsi14,
    divs,
    divByEndTime,
    byTime,
    latest,
  };
}

function chartThemeOptions(mode: ThemeMode) {
  const p = PALETTE[mode];
  return {
    layout: {
      background: { type: ColorType.Solid, color: p.bg },
      textColor: p.text,
      fontFamily: 'var(--mono), "JetBrains Mono", Consolas, monospace',
      fontSize: 11,
      attributionLogo: false,
      panes: {
        separatorColor: p.sep,
        separatorHoverColor: p.sepHover,
        enableResize: true,
      },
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
    rightPriceScale: { borderColor: p.border },
    timeScale: {
      borderColor: p.border,
      timeVisible: true,
      secondsVisible: false,
      rightOffset: 10,
      tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) => {
        if (typeof time !== "number") return "";
        return bkkTickLabel(time, tickMarkType <= TickMarkType.DayOfMonth);
      },
    },
    localization: {
      timeFormatter: (time: Time) => (typeof time === "number" ? bkkCrosshairTime(time) : ""),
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

interface ChartRefs {
  chart: IChartApi;
  candle: ISeriesApi<"Candlestick">;
  candleMarkers: ISeriesMarkersPluginApi<Time>;
  volume: ISeriesApi<"Histogram"> | null;
  volumeIsOverlay: boolean;
  ema9: ISeriesApi<"Line">;
  ema21: ISeriesApi<"Line">;
  ema20: ISeriesApi<"Line">;
  sma50: ISeriesApi<"Line">;
  lrcUpper: ISeriesApi<"Line">;
  lrcMid: ISeriesApi<"Line">;
  lrcLower: ISeriesApi<"Line">;
  boUpper: ISeriesApi<"Line">;
  boLower: ISeriesApi<"Line">;
  fcMedian: ISeriesApi<"Line">;
  fcP90: ISeriesApi<"Line">;
  fcP10: ISeriesApi<"Line">;
  fcP75: ISeriesApi<"Line">;
  fcP25: ISeriesApi<"Line">;
  fcLrc: ISeriesApi<"Line">;
  fcHolt: ISeriesApi<"Line">;
  fcAnalog: ISeriesApi<"Line">;
  fcRegime: ISeriesApi<"Line">;
  fcLines: IPriceLine[];
  rsi: ISeriesApi<"Line"> | null;
  rsiIsOverlay: boolean;
  rsiMarkers: ISeriesMarkersPluginApi<Time> | null;
  rsiLines: IPriceLine[];
  divPriceSeries: ISeriesApi<"Line">[];
  divRsiSeries: ISeriesApi<"Line">[];
  watermark: ITextWatermarkPluginApi<Time>;
}

interface ClientKlineEntry {
  candles: Candle[];
  hasMore: boolean;
  fetchedAt: number;
}

interface ChartHudProps {
  latest: HudBar | null;
  latestDiv: RsiDivergence | null;
  latestBo: BreakoutSignal | null;
  precision: number;
  forecastAnchorPrice: number | null;
  showLrc: boolean;
  showEma921: boolean;
  showEma2050: boolean;
  showRsi: boolean;
  showRsiDiv: boolean;
  showBreakout: boolean;
  hudUpdaterRef: RefObject<((bar: HudBar | null, fc: ForecastPoint | null) => void) | null>;
}

const ChartHud = memo(function ChartHud({
  latest,
  latestDiv,
  latestBo,
  precision,
  forecastAnchorPrice,
  showLrc,
  showEma921,
  showEma2050,
  showRsi,
  showRsiDiv,
  showBreakout,
  hudUpdaterRef,
}: ChartHudProps) {
  const [hoverBar, setHoverBar] = useState<HudBar | null>(null);
  const [hoverForecast, setHoverForecast] = useState<ForecastPoint | null>(null);

  useEffect(() => {
    hudUpdaterRef.current = (bar, fc) => {
      setHoverBar(bar);
      setHoverForecast(fc);
    };
    return () => {
      hudUpdaterRef.current = null;
    };
  }, [hudUpdaterRef]);

  const activeBar = hoverBar ?? latest;
  // Pin latest Divergence & Breakout/Breakdown signals so moving the crosshair never hides/changes them
  const activeDiv = latestDiv;
  const activeBo = latestBo;
  const pctStr = activeBar ? `${activeBar.pct >= 0 ? "+" : ""}${activeBar.pct.toFixed(2)}%` : "";
  const rsiCls =
    activeBar?.rsi14 !== null && activeBar?.rsi14 !== undefined
      ? activeBar.rsi14 >= 70
        ? "neg"
        : activeBar.rsi14 <= 30
          ? "pos"
          : ""
      : "";
  const fcHoverPct =
    hoverForecast && forecastAnchorPrice && forecastAnchorPrice > 0
      ? ((hoverForecast.median - forecastAnchorPrice) / forecastAnchorPrice) * 100
      : 0;

  if (hoverForecast) {
    return (
      <div className="chart-hud" aria-live="off">
        <div className="hud-row">
          <span className="hud-fc-tag">พยากรณ์ +{hoverForecast.step} แท่ง</span>
          <span className="hud-t">{bkkCrosshairTime(hoverForecast.time)}</span>
          <span>เป้ากลาง <b className="gold mono">{formatChartPrice(hoverForecast.median, precision)}</b></span>
          <span className={`mono ${fcHoverPct >= 0 ? "pos" : "neg"}`}>
            {fcHoverPct >= 0 ? "+" : ""}{fcHoverPct.toFixed(2)}%
          </span>
        </div>
        <div className="hud-row hud-inds">
          <span>P25–P75: <b>{formatChartPrice(hoverForecast.p25, precision)} – {formatChartPrice(hoverForecast.p75, precision)}</b></span>
          <span>P10–P90: <b>{formatChartPrice(hoverForecast.p10, precision)} – {formatChartPrice(hoverForecast.p90, precision)}</b></span>
        </div>
      </div>
    );
  }

  if (!activeBar) return null;

  return (
    <div className="chart-hud" aria-live="off">
      <div className="hud-row">
        <span className="hud-t">{bkkCrosshairTime(activeBar.time)}</span>
        <span>เปิด <b className="mono">{formatChartPrice(activeBar.open, precision)}</b></span>
        <span>สูง <b className="mono">{formatChartPrice(activeBar.high, precision)}</b></span>
        <span>ต่ำ <b className="mono">{formatChartPrice(activeBar.low, precision)}</b></span>
        <span>
          ปิด{" "}
          {!hoverBar ? (
            <AnimatedPrice
              value={activeBar.close}
              format={(v) => formatChartPrice(v, precision)}
              className={`mono ${activeBar.pct >= 0 ? "pos" : "neg"}`}
              flashClassName="is-small"
              duration={300}
            />
          ) : (
            <b className={`mono ${activeBar.pct >= 0 ? "pos" : "neg"}`}>
              {formatChartPrice(activeBar.close, precision)}
            </b>
          )}
        </span>
        {!hoverBar ? (
          <AnimatedPrice
            value={activeBar.pct}
            format={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`}
            className={`mono ${activeBar.pct >= 0 ? "pos" : "neg"}`}
            flashClassName="is-small"
            duration={300}
          />
        ) : (
          <span className={`mono ${activeBar.pct >= 0 ? "pos" : "neg"}`}>{pctStr}</span>
        )}
        <span>วอลุ่ม <b className="mono">{formatVolume(activeBar.volume)}</b></span>
      </div>
      <div className="hud-row hud-inds">
        {showLrc && activeBar.lrcMid !== null && (
          <>
            <span className="hud-lrc-up">LRCบน <b>{formatChartPrice(activeBar.lrcUpper, precision)}</b></span>
            <span className="hud-lrc-mid">LRCกลาง <b>{formatChartPrice(activeBar.lrcMid, precision)}</b></span>
            <span className="hud-lrc-lo">LRCล่าง <b>{formatChartPrice(activeBar.lrcLower, precision)}</b></span>
          </>
        )}
        {showEma921 && (
          <>
            <span className="hud-ema9">EMA9 <b>{formatChartPrice(activeBar.ema9, precision)}</b></span>
            <span className="hud-ema21">EMA21 <b>{formatChartPrice(activeBar.ema21, precision)}</b></span>
          </>
        )}
        {showEma2050 && (
          <>
            <span className="hud-ema20">EMA20 <b>{formatChartPrice(activeBar.ema20, precision)}</b></span>
            <span className="hud-sma50">SMA50 <b>{formatChartPrice(activeBar.sma50, precision)}</b></span>
          </>
        )}
        {showRsi && (
          <span className={`hud-rsi ${rsiCls}`}>
            RSI(14) <b>{activeBar.rsi14 !== null ? activeBar.rsi14.toFixed(1) : "-"}</b>
          </span>
        )}
        {showRsiDiv && activeDiv && (
          <span className="gold" title={`สัญญาณล่าสุดเมื่อ ${bkkCrosshairTime(activeDiv.endTime)}`}>
            ล่าสุด: {activeDiv.labelTh}
          </span>
        )}
        {showBreakout && activeBo && (
          <span
            className={`hud-bo ${activeBo.kind === "breakout" ? "is-bo" : "is-bd"}`}
            title={`สัญญาณล่าสุดเมื่อ ${bkkCrosshairTime(activeBo.time)}`}
          >
            {activeBo.kind === "breakout" ? "▲" : "▼"} ล่าสุด: {activeBo.labelTh} (วอลุ่ม {activeBo.volRatio.toFixed(1)} เท่า)
          </span>
        )}
      </div>
    </div>
  );
});

export function TradingForecastApp() {
  const initialDefaults = useMemo(() => createDefaultWorkspaceState(), []);
  const [hydrated, setHydrated] = useState(false);
  const [symbol, setSymbol] = useState(initialDefaults.symbol);
  const [interval, setIntervalTf] = useState<KlineInterval>(initialDefaults.interval);
  const [horizon, setHorizon] = useState<ForecastHorizon>(initialDefaults.horizon);
  const [lrcSetting, setLrcSetting] = useState<LrcLengthSetting>(initialDefaults.lrcSetting);
  const [theme, setTheme] = useState<ThemeMode>(readDomTheme);
  const resolvedLrcLen = resolveLrcLength(lrcSetting, interval);

  const [showVolume, setShowVolume] = useState(initialDefaults.showVolume);
  const [showForecast, setShowForecast] = useState(initialDefaults.showForecast);
  const [showModels, setShowModels] = useState(initialDefaults.showModels);
  const [showLrc, setShowLrc] = useState(initialDefaults.showLrc);
  const [showBreakout, setShowBreakout] = useState(initialDefaults.showBreakout);
  const [showEma921, setShowEma921] = useState(initialDefaults.showEma921);
  const [showEma2050, setShowEma2050] = useState(initialDefaults.showEma2050);
  const [showRsi, setShowRsi] = useState(initialDefaults.showRsi);
  const [showRsiDiv, setShowRsiDiv] = useState(initialDefaults.showRsiDiv);
  const [volumeMerged, setVolumeMerged] = useState(initialDefaults.volumeMerged);
  const [rsiMerged, setRsiMerged] = useState(initialDefaults.rsiMerged);
  const [paneOrder, setPaneOrder] = useState<ChartPaneId[]>(initialDefaults.paneOrder);
  const [paneWeights, setPaneWeights] = useState<ChartPaneWeights>(initialDefaults.paneWeights);
  const [paneMetrics, setPaneMetrics] = useState<{ id: ChartPaneId; top: number; height: number }[]>([]);

  const [panels, setPanels] = useState<Record<PanelId, DockPanelLayout>>(initialDefaults.panels);
  const [sideGroupMode, setSideGroupMode] = useState<SideGroupMode>(initialDefaults.sideGroupMode);
  const [activeSideTab, setActiveSideTab] = useState<PanelId>(initialDefaults.activeSideTab);
  const [sideSplitRatio, setSideSplitRatio] = useState<number>(initialDefaults.sideSplitRatio);
  const [scannerFilter, setScannerFilter] = useState<ScannerFilter>(initialDefaults.scannerFilter);
  const [scannerQuery, setScannerQuery] = useState(initialDefaults.scannerQuery);
  const [scannerSortBy, setScannerSortBy] = useState<ScannerSortKey>(initialDefaults.scannerSortBy);
  const [scannerSortDir, setScannerSortDir] = useState<SortDir>(initialDefaults.scannerSortDir);
  const [quickMode, setQuickMode] = useState<QuickCoinMode>(initialDefaults.quickMode);
  const [favorites, setFavorites] = useState<string[]>(initialDefaults.favorites);
  const [recent, setRecent] = useState<RecentCoinEntry[]>(initialDefaults.recent);
  const [pickerFilter, setPickerFilter] = useState<ScannerFilter>("all");
  const [dragZone, setDragZone] = useState<{ zone: DockPosition; id: PanelId } | null>(null);
  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);

  const [symbols, setSymbols] = useState<SymbolTickerItem[]>([]);
  const [symbolsLoading, setSymbolsLoading] = useState(true);
  const symbolsCountRef = useRef(0);
  symbolsCountRef.current = symbols.length;
  const symbolsEtagRef = useRef<string | null>(null);
  const symbolsFetchedAtRef = useRef<number>(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [cacheTag, setCacheTag] = useState<string>("CACHE");
  const [lastSyncLabel, setLastSyncLabel] = useState<string | null>(null);
  const [perfTier, setPerfTier] = useState<PerfTier>("balanced");
  const [liveFps, setLiveFps] = useState<number | null>(null);
  const perfTierRef = useRef<PerfTier>("balanced");

  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [latest, setLatest] = useState<HudBar | null>(null);
  const [precision, setPrecision] = useState(2);
  const [divCount, setDivCount] = useState(0);
  const [boCount, setBoCount] = useState(0);
  const [latestDiv, setLatestDiv] = useState<RsiDivergence | null>(null);
  const [latestBo, setLatestBo] = useState<BreakoutSignal | null>(null);
  const [barCount, setBarCount] = useState(0);
  const [forecast, setForecast] = useState<ForecastResult | null>(null);

  const workspaceRef = useRef<HTMLDivElement>(null);
  const chartColRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pickerWrapRef = useRef<HTMLDivElement>(null);
  const isPanningRef = useRef(false);
  const pendingLoadOlderRef = useRef(false);
  const hudUpdaterRef = useRef<((bar: HudBar | null, fc: ForecastPoint | null) => void) | null>(null);
  const refs = useRef<ChartRefs | null>(null);
  const dataRef = useRef<ComputedData | null>(null);
  const forecastRef = useRef<ForecastResult | null>(null);
  const forecastByTimeRef = useRef<Map<number, ForecastPoint>>(new Map());
  const btCacheRef = useRef<{ key: string; metrics: BacktestMetrics | null } | null>(null);
  const clientKlineCacheRef = useRef<Map<string, ClientKlineEntry>>(new Map());
  const savedChartViewRef = useRef<SavedChartView | null>(null);
  const hasAppliedSavedViewRef = useRef(false);
  const hasLoadedFullRef = useRef(false);
  const hasMoreHistoryRef = useRef(true);
  const loadingOlderRef = useRef(false);
  const loadingRef = useRef(true);
  loadingRef.current = loading;
  const sessionGenRef = useRef(0);
  const inflightRef = useRef<AbortController | null>(null);
  const olderAbortRef = useRef<AbortController | null>(null);
  const forecastAbortRef = useRef<AbortController | null>(null);
  const clientForecastCacheRef = useRef<Map<string, ForecastResult | null>>(new Map());
  const hoverTimeRef = useRef<number | null>(null);
  const loadOlderRef = useRef<() => Promise<void>>(async () => {});
  const viewSaveTimerRef = useRef<number | null>(null);
  const nextZRef = useRef(45);

  const symbolRef = useRef(symbol);
  symbolRef.current = symbol;
  const intervalRef = useRef(interval);
  intervalRef.current = interval;
  const themeRef = useRef<ThemeMode>(theme);
  themeRef.current = theme;
  const horizonRef = useRef<ForecastHorizon>(horizon);
  horizonRef.current = horizon;
  const lrcLenRef = useRef<number>(resolvedLrcLen);
  lrcLenRef.current = resolvedLrcLen;
  const showVolumeRef = useRef(showVolume);
  showVolumeRef.current = showVolume;
  const showForecastRef = useRef(showForecast);
  showForecastRef.current = showForecast;
  const showModelsRef = useRef(showModels);
  showModelsRef.current = showModels;
  const showLrcRef = useRef(showLrc);
  showLrcRef.current = showLrc;
  const showBreakoutRef = useRef(showBreakout);
  showBreakoutRef.current = showBreakout;
  const showRsiRef = useRef(showRsi);
  showRsiRef.current = showRsi;
  const showRsiDivRef = useRef(showRsiDiv);
  showRsiDivRef.current = showRsiDiv;
  const volumeMergedRef = useRef(volumeMerged);
  volumeMergedRef.current = volumeMerged;
  const rsiMergedRef = useRef(rsiMerged);
  rsiMergedRef.current = rsiMerged;
  const paneOrderRef = useRef(paneOrder);
  paneOrderRef.current = paneOrder;
  const paneWeightsRef = useRef(paneWeights);
  paneWeightsRef.current = paneWeights;

  const coin = coinFromSymbol(symbol);
  const isCurrentFav = useMemo(() => favorites.some((f) => f.toUpperCase() === symbol.toUpperCase()), [favorites, symbol]);

  const applySavedWorkspace = useCallback((saved: ReturnType<typeof loadWorkspaceState>) => {
    setSymbol(saved.symbol);
    setIntervalTf(saved.interval);
    setHorizon(saved.horizon);
    setLrcSetting(saved.lrcSetting);
    setShowVolume(saved.showVolume);
    setShowForecast(saved.showForecast);
    setShowModels(saved.showModels);
    setShowLrc(saved.showLrc);
    setShowBreakout(saved.showBreakout);
    setShowEma921(saved.showEma921);
    setShowEma2050(saved.showEma2050);
    setShowRsi(saved.showRsi);
    setShowRsiDiv(saved.showRsiDiv);
    setVolumeMerged(saved.volumeMerged);
    setRsiMerged(saved.rsiMerged);
    setPaneOrder(saved.paneOrder);
    setPaneWeights(saved.paneWeights);
    setPanels(saved.panels);
    setSideGroupMode(saved.sideGroupMode);
    setActiveSideTab(saved.activeSideTab);
    setSideSplitRatio(saved.sideSplitRatio);
    setScannerFilter(saved.scannerFilter);
    setScannerQuery(saved.scannerQuery);
    setScannerSortBy(saved.scannerSortBy);
    setScannerSortDir(saved.scannerSortDir);
    setQuickMode(saved.quickMode);
    setFavorites(saved.favorites);
    setRecent(saved.recent.length > 0 ? saved.recent : recordRecentCoin([], saved.symbol, saved.interval));
    nextZRef.current = Math.max(45, saved.panels.forecast.zIndex, saved.panels.scanner.zIndex) + 1;
    if (saved.chartView) savedChartViewRef.current = saved.chartView;
  }, []);

  // Hydrate full persisted workspace once on mount + sync across tabs
  useEffect(() => {
    const saved = loadWorkspaceState();
    applySavedWorkspace(saved);
    if (saved.updatedAt > 0) {
      setRestoredNotice(`จำค่าล่าสุด: ${coinFromSymbol(saved.symbol)} · ${TF_LABELS[saved.interval]}`);
    }
    setHydrated(true);

    const onStorage = (e: StorageEvent) => {
      if (e.key === WORKSPACE_STORAGE_KEY && e.newValue) {
        applySavedWorkspace(parseWorkspaceState(e.newValue));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [applySavedWorkspace]);

  // Persist every workspace adjustment automatically
  useEffect(() => {
    if (!hydrated) return;
    saveWorkspaceState({
      version: 1,
      symbol,
      interval,
      horizon,
      lrcSetting,
      showVolume,
      showForecast,
      showModels,
      showLrc,
      showBreakout,
      showEma921,
      showEma2050,
      showRsi,
      showRsiDiv,
      volumeMerged,
      rsiMerged,
      paneOrder,
      paneWeights,
      panels,
      sideGroupMode,
      activeSideTab,
      sideSplitRatio,
      scannerFilter,
      scannerQuery,
      scannerSortBy,
      scannerSortDir,
      quickMode,
      favorites,
      recent,
      chartView: savedChartViewRef.current,
      updatedAt: Date.now(),
    });
  }, [
    hydrated,
    symbol,
    interval,
    horizon,
    lrcSetting,
    showVolume,
    showForecast,
    showModels,
    showLrc,
    showBreakout,
    showEma921,
    showEma2050,
    showRsi,
    showRsiDiv,
    volumeMerged,
    rsiMerged,
    paneOrder,
    paneWeights,
    panels,
    sideGroupMode,
    activeSideTab,
    sideSplitRatio,
    scannerFilter,
    scannerQuery,
    scannerSortBy,
    scannerSortDir,
    quickMode,
    favorites,
    recent,
  ]);

  // Sync theme with <html data-theme>
  useEffect(() => {
    setTheme(readDomTheme());
    const mo = new MutationObserver(() => setTheme(readDomTheme()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);

  // Auto-detect device hardware + probe real FPS to keep UI silky smooth
  useEffect(() => {
    return startAdaptivePerfMonitor((tier, fps) => {
      perfTierRef.current = tier;
      setPerfTier(tier);
      if (fps !== null) setLiveFps(fps);
    });
  }, []);

  // Fetch symbol directory with instant localStorage SWR + ETag 304 + min-gap throttle
  const fetchSymbols = useCallback(async (forceFresh = false) => {
    const now = Date.now();
    if (
      !forceFresh
      && symbolsCountRef.current > 0
      && symbolsFetchedAtRef.current > 0
      && now - symbolsFetchedAtRef.current < SYMBOLS_CLIENT_MIN_GAP_MS
    ) {
      return;
    }
    try {
      const url = forceFresh ? "/api/symbols?fresh=1" : "/api/symbols";
      const headers: Record<string, string> = {};
      if (!forceFresh && symbolsEtagRef.current) {
        headers["If-None-Match"] = symbolsEtagRef.current;
      }
      const res = await fetch(url, {
        cache: forceFresh ? "no-store" : "default",
        headers,
      });
      if (res.status === 304) {
        symbolsFetchedAtRef.current = Date.now();
        setLastSyncLabel(formatBkkHms(symbolsFetchedAtRef.current));
        try {
          const raw = window.localStorage.getItem(SYMBOLS_CACHE_KEY);
          if (raw) {
            const cur = JSON.parse(raw) as { symbols?: SymbolTickerItem[]; etag?: string | null };
            if (Array.isArray(cur.symbols)) {
              window.localStorage.setItem(
                SYMBOLS_CACHE_KEY,
                JSON.stringify({ updatedAt: symbolsFetchedAtRef.current, etag: symbolsEtagRef.current, symbols: cur.symbols }),
              );
            }
          }
        } catch {
          /* ignore quota */
        }
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as { symbols?: SymbolTickerItem[] };
      if (Array.isArray(json.symbols)) {
        const etag = res.headers.get("ETag");
        const storedAt = Date.now();
        symbolsEtagRef.current = etag;
        symbolsFetchedAtRef.current = storedAt;
        setLastSyncLabel(formatBkkHms(storedAt));
        setSymbols(json.symbols);
        const payload = JSON.stringify({ updatedAt: storedAt, etag, symbols: json.symbols });
        try {
          window.localStorage.setItem(SYMBOLS_CACHE_KEY, payload);
        } catch {
          try {
            window.sessionStorage.setItem(SYMBOLS_CACHE_KEY, payload);
          } catch {
            /* ignore storage quota errors */
          }
        }
      }
    } catch {
      /* non-blocking */
    } finally {
      setSymbolsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cachedAge = Infinity;
    try {
      const raw = window.localStorage.getItem(SYMBOLS_CACHE_KEY) ?? window.sessionStorage.getItem(SYMBOLS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { updatedAt?: number; etag?: string | null; symbols?: SymbolTickerItem[] };
        const age = Date.now() - (parsed.updatedAt ?? 0);
        if (Array.isArray(parsed.symbols) && parsed.symbols.length > 0 && age >= 0 && age < SYMBOLS_CLIENT_MAX_AGE_MS) {
          cachedAge = age;
          symbolsEtagRef.current = typeof parsed.etag === "string" ? parsed.etag : null;
          symbolsFetchedAtRef.current = parsed.updatedAt ?? 0;
          setSymbols(parsed.symbols);
          setSymbolsLoading(false);
        }
      }
    } catch {
      /* ignore */
    }
    if (cachedAge >= SYMBOLS_CLIENT_MIN_GAP_MS) {
      void fetchSymbols(false);
    }
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchSymbols(false);
    }, SYMBOLS_REFRESH_MS);
    const onWake = () => {
      if (document.visibilityState === "visible") void fetchSymbols(false);
    };
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [fetchSymbols]);

  // Close symbol picker popover when clicking outside
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerWrapRef.current && !pickerWrapRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [pickerOpen]);

  const clearDivergences = useCallback((r: ChartRefs) => {
    for (const s of r.divPriceSeries) r.chart.removeSeries(s);
    for (const s of r.divRsiSeries) r.chart.removeSeries(s);
    r.divPriceSeries = [];
    r.divRsiSeries = [];
    r.rsiMarkers?.setMarkers([]);
  }, []);

  const syncCandleMarkers = useCallback((r: ChartRefs, mode: ThemeMode, divEnabled: boolean, boEnabled: boolean) => {
    const data = dataRef.current;
    if (!data) {
      r.candleMarkers.setMarkers([]);
      return;
    }
    const p = PALETTE[mode];
    const markers: SeriesMarker<Time>[] = [];

    if (divEnabled && data.divs.length > 0) {
      for (const d of data.divs.slice(-MAX_DIV_LINES)) {
        const isBull = d.kind === "bull" || d.kind === "h_bull";
        markers.push({
          time: d.endTime as UTCTimestamp,
          position: isBull ? "belowBar" : "aboveBar",
          color: divColor(d.kind, p),
          shape: isBull ? "arrowUp" : "arrowDown",
          text: d.label,
        });
      }
    }

    if (boEnabled && data.breakouts.length > 0) {
      for (const b of data.breakouts.slice(-MAX_BO_MARKERS)) {
        const isBo = b.kind === "breakout";
        markers.push({
          time: b.time as UTCTimestamp,
          position: isBo ? "belowBar" : "aboveBar",
          color: isBo ? p.up : p.down,
          shape: isBo ? "arrowUp" : "arrowDown",
          text: b.label,
        });
      }
    }

    markers.sort((a, b) => Number(a.time) - Number(b.time));
    r.candleMarkers.setMarkers(markers);
  }, []);

  const syncDivergences = useCallback((r: ChartRefs, mode: ThemeMode, enabled: boolean) => {
    clearDivergences(r);
    const data = dataRef.current;
    if (!enabled || !data || data.divs.length === 0) {
      syncCandleMarkers(r, mode, enabled, showBreakoutRef.current);
      return;
    }

    const p = PALETTE[mode];
    const recent = data.divs.slice(-MAX_DIV_LINES);
    const priceFmt = { type: "price" as const, precision: data.precision, minMove: data.minMove };
    const rsiMarkers: SeriesMarker<Time>[] = [];
    const pricePaneIdx = r.candle.getPane().paneIndex();
    const rsiPaneIdx = r.rsi ? r.rsi.getPane().paneIndex() : -1;

    for (const d of recent) {
      const color = divColor(d.kind, p);
      const isHidden = d.kind === "h_bull" || d.kind === "h_bear";
      const isBull = d.kind === "bull" || d.kind === "h_bull";
      const style = isHidden ? LineStyle.Dashed : LineStyle.Solid;
      const t1 = d.startTime as UTCTimestamp;
      const t2 = d.endTime as UTCTimestamp;

      const ps = r.chart.addSeries(LineSeries, {
        color,
        lineWidth: 2,
        lineStyle: style,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        priceFormat: priceFmt,
      }, pricePaneIdx);
      ps.setData([{ time: t1, value: d.startPrice }, { time: t2, value: d.endPrice }]);
      r.divPriceSeries.push(ps);

      if (r.rsi && rsiPaneIdx >= 0) {
        const rs = r.chart.addSeries(LineSeries, {
          color,
          lineWidth: 2,
          lineStyle: style,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          priceScaleId: r.rsiIsOverlay ? "rsi-overlay" : "right",
          priceFormat: { type: "price", precision: 1, minMove: 0.1 },
          autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
        }, rsiPaneIdx);
        rs.setData([{ time: t1, value: d.startRsi }, { time: t2, value: d.endRsi }]);
        r.divRsiSeries.push(rs);

        rsiMarkers.push({
          time: t2,
          position: isBull ? "belowBar" : "aboveBar",
          color,
          shape: "circle",
          text: d.label,
        });
      }
    }

    rsiMarkers.sort((a, b) => Number(a.time) - Number(b.time));
    r.rsiMarkers?.setMarkers(rsiMarkers);
    syncCandleMarkers(r, mode, enabled, showBreakoutRef.current);
  }, [clearDivergences, syncCandleMarkers]);

  const syncForecastOnChart = useCallback((r: ChartRefs, fc: ForecastResult | null, mode: ThemeMode, enabled: boolean, modelsEnabled: boolean, prec: number, minMove: number) => {
    for (const l of r.fcLines) r.candle.removePriceLine(l);
    r.fcLines = [];

    const priceFmt = { type: "price" as const, precision: prec, minMove };
    for (const s of [r.fcMedian, r.fcP90, r.fcP10, r.fcP75, r.fcP25, r.fcLrc, r.fcHolt, r.fcAnalog, r.fcRegime]) {
      s.applyOptions({ priceFormat: priceFmt });
    }

    if (!fc) {
      r.fcMedian.setData([]);
      r.fcP90.setData([]);
      r.fcP10.setData([]);
      r.fcP75.setData([]);
      r.fcP25.setData([]);
      r.fcLrc.setData([]);
      r.fcHolt.setData([]);
      r.fcAnalog.setData([]);
      r.fcRegime.setData([]);
      return;
    }

    r.fcMedian.setData(fc.points.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.median })));
    r.fcP90.setData(fc.points.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.p90 })));
    r.fcP10.setData(fc.points.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.p10 })));
    r.fcP75.setData(fc.points.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.p75 })));
    r.fcP25.setData(fc.points.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.p25 })));
    r.fcLrc.setData(fc.points.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.lrc })));
    r.fcHolt.setData(fc.points.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.holt })));
    r.fcAnalog.setData(fc.points.filter((pt) => pt.analog !== null).map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.analog! })));
    r.fcRegime.setData(fc.points.map((pt) => ({ time: pt.time as UTCTimestamp, value: pt.regime })));

    r.fcMedian.applyOptions({ visible: enabled });
    r.fcP90.applyOptions({ visible: enabled });
    r.fcP10.applyOptions({ visible: enabled });
    r.fcP75.applyOptions({ visible: enabled });
    r.fcP25.applyOptions({ visible: enabled });

    const showEachModel = enabled && modelsEnabled;
    r.fcLrc.applyOptions({ visible: showEachModel });
    r.fcHolt.applyOptions({ visible: showEachModel });
    r.fcAnalog.applyOptions({ visible: showEachModel });
    r.fcRegime.applyOptions({ visible: showEachModel });

    if (enabled) {
      const p = PALETTE[mode];
      r.fcLines.push(
        r.candle.createPriceLine({
          price: fc.targetPrice,
          color: p.fcMedian,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `เป้า +${fc.horizon}`,
        }),
        r.candle.createPriceLine({
          price: fc.upperP90,
          color: p.fcBandOuter,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "P90 บน",
        }),
        r.candle.createPriceLine({
          price: fc.lowerP10,
          color: p.fcBandOuter,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "P10 ล่าง",
        }),
      );
    }
  }, []);

  const measurePaneMetrics = useCallback((r: ChartRefs, order: readonly ChartPaneId[]) => {
    window.requestAnimationFrame(() => {
      if (refs.current !== r) return;
      const active: ChartPaneId[] = [];
      for (const id of order) {
        if (id === "price") active.push("price");
        else if (id === "volume" && r.volume && !r.volumeIsOverlay) active.push("volume");
        else if (id === "rsi" && r.rsi && !r.rsiIsOverlay) active.push("rsi");
      }
      const metrics: { id: ChartPaneId; top: number; height: number }[] = [];
      let top = 0;
      for (let i = 0; i < active.length; i++) {
        const sz = r.chart.paneSize(i);
        const h = sz?.height ?? 0;
        metrics.push({ id: active[i], top, height: h });
        top += h;
      }
      setPaneMetrics((prev) =>
        prev.length === metrics.length
        && prev.every((m, idx) => m.id === metrics[idx].id && Math.abs(m.top - metrics[idx].top) < 1 && Math.abs(m.height - metrics[idx].height) < 1)
          ? prev
          : metrics,
      );
    });
  }, []);

  const syncPaneLayout = useCallback((r: ChartRefs, mode: ThemeMode, order: readonly ChartPaneId[], weights: ChartPaneWeights) => {
    const p = PALETTE[mode];
    const active: ChartPaneId[] = [];
    for (const id of order) {
      if (id === "price") active.push("price");
      else if (id === "volume" && r.volume && !r.volumeIsOverlay) active.push("volume");
      else if (id === "rsi" && r.rsi && !r.rsiIsOverlay) active.push("rsi");
    }

    const getPaneById = (id: ChartPaneId) => {
      if (id === "price") return r.candle.getPane();
      if (id === "volume") return r.volume ? r.volume.getPane() : null;
      return r.rsi ? r.rsi.getPane() : null;
    };

    for (let targetIdx = 0; targetIdx < active.length; targetIdx++) {
      const pane = getPaneById(active[targetIdx]);
      if (pane && pane.paneIndex() !== targetIdx) {
        pane.moveTo(targetIdx);
      }
    }

    const totalWeight = active.reduce((acc, id) => acc + weights[id], 0) || 1;
    for (const id of active) {
      const pane = getPaneById(id);
      if (pane) pane.setStretchFactor(weights[id] / totalWeight);
    }

    const pricePaneIdx = r.candle.getPane().paneIndex();
    r.chart.priceScale("right", pricePaneIdx).applyOptions({
      scaleMargins: { top: 0.08, bottom: r.volumeIsOverlay || r.rsiIsOverlay ? 0.24 : 0.06 },
      borderColor: p.border,
    });
    if (r.volume && !r.volumeIsOverlay) {
      r.chart.priceScale("right", r.volume.getPane().paneIndex()).applyOptions({
        scaleMargins: { top: 0.14, bottom: 0.02 },
        borderColor: p.border,
      });
    }
    if (r.rsi && !r.rsiIsOverlay) {
      r.chart.priceScale("right", r.rsi.getPane().paneIndex()).applyOptions({
        scaleMargins: { top: 0.08, bottom: 0.08 },
        borderColor: p.border,
      });
    }
    measurePaneMetrics(r, order);
  }, [measurePaneMetrics]);

  const detachVolumePane = useCallback((r: ChartRefs) => {
    if (!r.volume) return;
    const oldPaneIdx = r.volume.getPane().paneIndex();
    const pricePaneIdx = r.candle.getPane().paneIndex();
    const wasOverlay = r.volumeIsOverlay;
    const panesBefore = r.chart.panes().length;
    r.chart.removeSeries(r.volume);
    r.volume = null;
    r.volumeIsOverlay = false;
    if (
      !wasOverlay
      && r.chart.panes().length === panesBefore
      && oldPaneIdx !== pricePaneIdx
      && (!r.rsi || r.rsiIsOverlay || r.rsi.getPane().paneIndex() !== oldPaneIdx)
      && oldPaneIdx < r.chart.panes().length
    ) {
      r.chart.removePane(oldPaneIdx);
    }
    syncPaneLayout(r, themeRef.current, paneOrderRef.current, paneWeightsRef.current);
  }, [syncPaneLayout]);

  const attachVolumePane = useCallback((r: ChartRefs, mode: ThemeMode, merged: boolean) => {
    if (r.volume && r.volumeIsOverlay === merged) return;
    if (r.volume) detachVolumePane(r);
    const p = PALETTE[mode];
    const targetPaneIdx = merged ? r.candle.getPane().paneIndex() : r.chart.addPane().paneIndex();
    const vol = r.chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: "volume" },
        priceScaleId: merged ? "vol-overlay" : "right",
        title: merged ? "" : "Vol",
        lastValueVisible: !merged,
        priceLineVisible: false,
      },
      targetPaneIdx,
    );
    if (merged) {
      r.chart.priceScale("vol-overlay", targetPaneIdx).applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } });
    }
    r.volume = vol;
    r.volumeIsOverlay = merged;

    if (dataRef.current) {
      const upC = merged ? p.volOverlayUp : p.volUp;
      const dnC = merged ? p.volOverlayDown : p.volDown;
      vol.setData(
        dataRef.current.candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? upC : dnC,
        })),
      );
    }
    syncPaneLayout(r, mode, paneOrderRef.current, paneWeightsRef.current);
  }, [detachVolumePane, syncPaneLayout]);

  const detachRsiPane = useCallback((r: ChartRefs) => {
    if (!r.rsi) return;
    for (const s of r.divRsiSeries) r.chart.removeSeries(s);
    r.divRsiSeries = [];
    r.rsiMarkers?.setMarkers([]);
    r.rsiMarkers = null;
    for (const l of r.rsiLines) r.rsi.removePriceLine(l);
    r.rsiLines = [];
    const oldPaneIdx = r.rsi.getPane().paneIndex();
    const pricePaneIdx = r.candle.getPane().paneIndex();
    const wasOverlay = r.rsiIsOverlay;
    const panesBefore = r.chart.panes().length;
    r.chart.removeSeries(r.rsi);
    r.rsi = null;
    r.rsiIsOverlay = false;
    if (
      !wasOverlay
      && r.chart.panes().length === panesBefore
      && oldPaneIdx !== pricePaneIdx
      && (!r.volume || r.volumeIsOverlay || r.volume.getPane().paneIndex() !== oldPaneIdx)
      && oldPaneIdx < r.chart.panes().length
    ) {
      r.chart.removePane(oldPaneIdx);
    }
    syncPaneLayout(r, themeRef.current, paneOrderRef.current, paneWeightsRef.current);
  }, [syncPaneLayout]);

  const attachRsiPane = useCallback((r: ChartRefs, mode: ThemeMode, merged: boolean) => {
    if (r.rsi && r.rsiIsOverlay === merged) return;
    if (r.rsi) detachRsiPane(r);
    const p = PALETTE[mode];
    const targetPaneIdx = merged ? r.candle.getPane().paneIndex() : r.chart.addPane().paneIndex();
    const rsi = r.chart.addSeries(
      LineSeries,
      {
        color: p.rsi,
        lineWidth: 2,
        title: "RSI 14",
        priceScaleId: merged ? "rsi-overlay" : "right",
        priceLineVisible: false,
        lastValueVisible: !merged,
        crosshairMarkerRadius: 3,
        priceFormat: { type: "price", precision: 1, minMove: 0.1 },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      },
      targetPaneIdx,
    );
    if (merged) {
      r.chart.priceScale("rsi-overlay", targetPaneIdx).applyOptions({ scaleMargins: { top: 0.68, bottom: 0.02 } });
    }
    const l70 = rsi.createPriceLine({ price: 70, color: p.down, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: !merged, title: merged ? "" : "70" });
    const l50 = rsi.createPriceLine({ price: 50, color: p.rsiMid, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: "" });
    const l30 = rsi.createPriceLine({ price: 30, color: p.up, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: !merged, title: merged ? "" : "30" });
    r.rsi = rsi;
    r.rsiIsOverlay = merged;
    r.rsiMarkers = createSeriesMarkers(rsi, []);
    r.rsiLines = [l70, l50, l30];

    if (dataRef.current) rsi.setData(dataRef.current.rsi14);
    syncPaneLayout(r, mode, paneOrderRef.current, paneWeightsRef.current);
    syncDivergences(r, mode, showRsiDivRef.current);
  }, [detachRsiPane, syncDivergences, syncPaneLayout]);

  // Create lightweight-charts v5 instance once + ResizeObserver
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const mode = themeRef.current;
    const p = PALETTE[mode];
    const w = Math.max(320, el.clientWidth || 960);
    const h = Math.max(320, el.clientHeight || 560);

    const chart = createChart(el, { ...chartThemeOptions(mode), width: w, height: h });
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
    chart.priceScale("right", 0).applyOptions({ scaleMargins: { top: 0.08, bottom: 0.06 } });

    const ema9 = chart.addSeries(LineSeries, { color: p.ema9, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 3 });
    const ema21 = chart.addSeries(LineSeries, { color: p.ema21, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 3 });
    const ema20 = chart.addSeries(LineSeries, { color: p.ema20, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 3, visible: false });
    const sma50 = chart.addSeries(LineSeries, { color: p.sma50, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 3, visible: false });
    const lrcUpper = chart.addSeries(LineSeries, { color: p.lrcUpper, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 3, visible: showLrcRef.current });
    const lrcMid = chart.addSeries(LineSeries, { color: p.lrcMid, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 2, visible: showLrcRef.current });
    const lrcLower = chart.addSeries(LineSeries, { color: p.lrcLower, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 3, visible: showLrcRef.current });
    const boUpper = chart.addSeries(LineSeries, { color: p.boUpper, lineWidth: 1, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 2, visible: showBreakoutRef.current });
    const boLower = chart.addSeries(LineSeries, { color: p.boLower, lineWidth: 1, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 2, visible: showBreakoutRef.current });

    const fcMedian = chart.addSeries(LineSeries, { color: p.fcMedian, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerRadius: 4, visible: showForecastRef.current });
    const fcP90 = chart.addSeries(LineSeries, { color: p.fcBandOuter, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 2, visible: showForecastRef.current });
    const fcP10 = chart.addSeries(LineSeries, { color: p.fcBandOuter, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 2, visible: showForecastRef.current });
    const fcP75 = chart.addSeries(LineSeries, { color: p.fcBandInner, lineWidth: 1, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 2, visible: showForecastRef.current });
    const fcP25 = chart.addSeries(LineSeries, { color: p.fcBandInner, lineWidth: 1, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerRadius: 2, visible: showForecastRef.current });

    const fcLrc = chart.addSeries(LineSeries, { color: p.fcLrc, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, visible: false });
    const fcHolt = chart.addSeries(LineSeries, { color: p.fcHolt, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, visible: false });
    const fcAnalog = chart.addSeries(LineSeries, { color: p.fcAnalog, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, visible: false });
    const fcRegime = chart.addSeries(LineSeries, { color: p.fcRegime, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, visible: false });

    const watermark = createTextWatermark(chart.panes()[0], {
      horzAlign: "center",
      vertAlign: "center",
      lines: [{ text: `${coinFromSymbol(symbol)}USDT · ${TF_LABELS[interval]}`, color: p.watermark, fontSize: 34, fontStyle: "bold" }],
    });

    const candleMarkers = createSeriesMarkers(candle, []);
    const bundle: ChartRefs = {
      chart,
      candle,
      candleMarkers,
      volume: null,
      volumeIsOverlay: false,
      ema9,
      ema21,
      ema20,
      sma50,
      lrcUpper,
      lrcMid,
      lrcLower,
      boUpper,
      boLower,
      fcMedian,
      fcP90,
      fcP10,
      fcP75,
      fcP25,
      fcLrc,
      fcHolt,
      fcAnalog,
      fcRegime,
      fcLines: [],
      rsi: null,
      rsiIsOverlay: false,
      rsiMarkers: null,
      rsiLines: [],
      divPriceSeries: [],
      divRsiSeries: [],
      watermark,
    };

    if (showVolumeRef.current) attachVolumePane(bundle, mode, volumeMergedRef.current);
    if (showRsiRef.current) attachRsiPane(bundle, mode, rsiMergedRef.current);
    refs.current = bundle;

    let crosshairRaf: number | null = null;
    let pendingCrosshairTime: number | null = null;
    let lastCrosshairFlush = 0;
    let viewIdleHandle: number | null = null;

    const cancelScheduledViewSave = () => {
      if (viewSaveTimerRef.current !== null) {
        window.clearTimeout(viewSaveTimerRef.current);
        viewSaveTimerRef.current = null;
      }
      if (viewIdleHandle !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(viewIdleHandle);
        viewIdleHandle = null;
      }
    };

    const scheduleViewSave = (nextView: SavedChartView | null) => {
      if (!nextView) return;
      cancelScheduledViewSave();
      viewSaveTimerRef.current = window.setTimeout(() => {
        viewSaveTimerRef.current = null;
        const persist = () => {
          viewIdleHandle = null;
          try {
            const cur = loadWorkspaceState();
            saveWorkspaceState({ ...cur, chartView: nextView, updatedAt: Date.now() });
          } catch {
            /* ignore */
          }
        };
        if (typeof window.requestIdleCallback === "function") {
          viewIdleHandle = window.requestIdleCallback(persist, { timeout: 1200 });
        } else {
          persist();
        }
      }, 500);
    };

    const flushCrosshair = () => {
      crosshairRaf = null;
      const t = pendingCrosshairTime;
      if (t === null) {
        hudUpdaterRef.current?.(null, null);
        return;
      }
      const histBar = dataRef.current?.byTime.get(t) ?? null;
      if (histBar) {
        hudUpdaterRef.current?.(histBar, null);
      } else {
        hudUpdaterRef.current?.(null, forecastByTimeRef.current.get(t) ?? null);
      }
    };

    const onStageMouseDown = (ev: MouseEvent) => {
      if (ev.button !== 0 || isPanningRef.current) return;
      isPanningRef.current = true;
      chartColRef.current?.classList.add("is-panning");
      cancelScheduledViewSave();
      if (crosshairRaf !== null) {
        window.cancelAnimationFrame(crosshairRaf);
        crosshairRaf = null;
      }
    };

    const onWindowMouseUp = () => {
      if (!isPanningRef.current) return;
      isPanningRef.current = false;
      chartColRef.current?.classList.remove("is-panning");
      flushCrosshair();
      scheduleViewSave(savedChartViewRef.current);
      if (pendingLoadOlderRef.current) {
        pendingLoadOlderRef.current = false;
        void loadOlderRef.current();
      }
    };

    el.addEventListener("mousedown", onStageMouseDown, { capture: true });
    window.addEventListener("mouseup", onWindowMouseUp);
    window.addEventListener("blur", onWindowMouseUp);

    chart.subscribeCrosshairMove((param) => {
      const t = typeof param.time === "number" ? param.time : null;
      if (t === hoverTimeRef.current) return;
      hoverTimeRef.current = t;
      pendingCrosshairTime = t;
      // Pause React HUD updates completely during mouse-down drag pan
      if (isPanningRef.current) return;
      const throttleMs = PERF_PROFILES[perfTierRef.current].crosshairThrottleMs;
      if (throttleMs <= 0) {
        if (crosshairRaf !== null) return;
        crosshairRaf = window.requestAnimationFrame(flushCrosshair);
        return;
      }
      const now = performance.now();
      if (now - lastCrosshairFlush < throttleMs) {
        if (crosshairRaf !== null) return;
        crosshairRaf = window.requestAnimationFrame(() => {
          lastCrosshairFlush = performance.now();
          flushCrosshair();
        });
        return;
      }
      lastCrosshairFlush = now;
      if (crosshairRaf !== null) return;
      crosshairRaf = window.requestAnimationFrame(flushCrosshair);
    });

    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (!range) return;
      if (
        range.from < LOAD_MORE_EDGE_BARS
        && hasMoreHistoryRef.current
        && !loadingOlderRef.current
        && !loadingRef.current
        && (dataRef.current?.candles.length ?? 0) > 0
      ) {
        if (isPanningRef.current) {
          pendingLoadOlderRef.current = true;
        } else {
          void loadOlderRef.current();
        }
      }
    });

    chart.timeScale().subscribeVisibleTimeRangeChange((tr) => {
      if (!hasLoadedFullRef.current || loadingRef.current || !tr) return;
      const from = typeof tr.from === "number" ? tr.from : null;
      const to = typeof tr.to === "number" ? tr.to : null;
      if (from === null || to === null || to <= from) return;
      const nextView: SavedChartView = {
        symbol: symbolRef.current,
        interval: intervalRef.current,
        from,
        to,
      };
      savedChartViewRef.current = nextView;
      if (isPanningRef.current) return;
      scheduleViewSave(nextView);
    });

    const fitSize = () => {
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (cw > 0 && ch > 0) {
        chart.resize(cw, ch);
        measurePaneMetrics(bundle, paneOrderRef.current);
      }
    };
    const onStageMouseUp = () => {
      window.requestAnimationFrame(() => {
        if (refs.current !== bundle) return;
        const active: { id: ChartPaneId; factor: number }[] = [
          { id: "price", factor: bundle.candle.getPane().getStretchFactor() },
        ];
        if (bundle.volume && !bundle.volumeIsOverlay) {
          active.push({ id: "volume", factor: bundle.volume.getPane().getStretchFactor() });
        }
        if (bundle.rsi && !bundle.rsiIsOverlay) {
          active.push({ id: "rsi", factor: bundle.rsi.getPane().getStretchFactor() });
        }
        if (active.length > 1) {
          const sum = active.reduce((acc, a) => acc + a.factor, 0) || 1;
          const prev = paneWeightsRef.current;
          const next: ChartPaneWeights = { ...prev };
          for (const a of active) {
            next[a.id] = Math.max(0.08, Math.min(0.90, Number((a.factor / sum).toFixed(4))));
          }
          if (
            Math.abs(next.price - prev.price) > 0.005
            || Math.abs(next.volume - prev.volume) > 0.005
            || Math.abs(next.rsi - prev.rsi) > 0.005
          ) {
            setPaneWeights(next);
          }
        }
        measurePaneMetrics(bundle, paneOrderRef.current);
      });
    };
    el.addEventListener("mouseup", onStageMouseUp);
    const raf = window.requestAnimationFrame(fitSize);
    const ro = new ResizeObserver(fitSize);
    ro.observe(el);

    return () => {
      isPanningRef.current = false;
      pendingLoadOlderRef.current = false;
      chartColRef.current?.classList.remove("is-panning");
      el.removeEventListener("mousedown", onStageMouseDown, { capture: true });
      window.removeEventListener("mouseup", onWindowMouseUp);
      window.removeEventListener("blur", onWindowMouseUp);
      el.removeEventListener("mouseup", onStageMouseUp);
      cancelScheduledViewSave();
      if (crosshairRaf !== null) window.cancelAnimationFrame(crosshairRaf);
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      refs.current = null;
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachRsiPane, attachVolumePane, measurePaneMetrics]);

  // Apply Dark / Light theme live without losing zoom/pan
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    const p = PALETTE[theme];
    r.chart.applyOptions(chartThemeOptions(theme));
    r.candle.applyOptions({
      upColor: p.up, downColor: p.down,
      borderUpColor: p.up, borderDownColor: p.down,
      wickUpColor: p.up, wickDownColor: p.down,
    });
    r.ema9.applyOptions({ color: p.ema9 });
    r.ema21.applyOptions({ color: p.ema21 });
    r.ema20.applyOptions({ color: p.ema20 });
    r.sma50.applyOptions({ color: p.sma50 });
    r.lrcUpper.applyOptions({ color: p.lrcUpper });
    r.lrcMid.applyOptions({ color: p.lrcMid });
    r.lrcLower.applyOptions({ color: p.lrcLower });
    r.boUpper.applyOptions({ color: p.boUpper });
    r.boLower.applyOptions({ color: p.boLower });
    r.fcMedian.applyOptions({ color: p.fcMedian });
    r.fcP90.applyOptions({ color: p.fcBandOuter });
    r.fcP10.applyOptions({ color: p.fcBandOuter });
    r.fcP75.applyOptions({ color: p.fcBandInner });
    r.fcP25.applyOptions({ color: p.fcBandInner });
    r.fcLrc.applyOptions({ color: p.fcLrc });
    r.fcHolt.applyOptions({ color: p.fcHolt });
    r.fcAnalog.applyOptions({ color: p.fcAnalog });
    r.fcRegime.applyOptions({ color: p.fcRegime });
    if (r.rsi) {
      r.rsi.applyOptions({ color: p.rsi });
      const colors = [p.down, p.rsiMid, p.up];
      r.rsiLines.forEach((l, i) => l.applyOptions({ color: colors[i] }));
      if (!r.rsiIsOverlay) {
        r.chart.priceScale("right", r.rsi.getPane().paneIndex()).applyOptions({ borderColor: p.border });
      }
    }
    if (r.volume && !r.volumeIsOverlay) {
      r.chart.priceScale("right", r.volume.getPane().paneIndex()).applyOptions({ borderColor: p.border });
    }
    if (dataRef.current) {
      if (r.volume) {
        const upC = r.volumeIsOverlay ? p.volOverlayUp : p.volUp;
        const dnC = r.volumeIsOverlay ? p.volOverlayDown : p.volDown;
        r.volume.setData(
          dataRef.current.candles.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.volume,
            color: c.close >= c.open ? upC : dnC,
          })),
        );
      }
      syncDivergences(r, theme, showRsiDivRef.current);
      syncForecastOnChart(r, forecastRef.current, theme, showForecastRef.current, showModelsRef.current, dataRef.current.precision, dataRef.current.minMove);
    }
  }, [theme, syncDivergences, syncForecastOnChart]);

  // Watermark sync
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.watermark.applyOptions({
      lines: [{ text: `${coin}USDT · ${TF_LABELS[interval]}`, color: PALETTE[theme].watermark, fontSize: 34, fontStyle: "bold" }],
    });
  }, [theme, coin, interval]);

  // Recompute lightweight LRC channel immediately and fetch heavy ensemble + backtest from backend
  useEffect(() => {
    const prev = dataRef.current;
    const r = refs.current;
    if (!prev || prev.candles.length === 0) return;

    const computed = buildComputed(prev.candles, resolvedLrcLen);
    dataRef.current = computed;
    setLatest(computed.latest);
    if (hoverTimeRef.current !== null) {
      hudUpdaterRef.current?.(computed.byTime.get(hoverTimeRef.current) ?? null, null);
    }
    if (r) {
      r.lrcUpper.setData(computed.lrcUpper);
      r.lrcMid.setData(computed.lrcMid);
      r.lrcLower.setData(computed.lrcLower);
    }

    const lastBar = computed.candles[computed.candles.length - 1];
    const fcKey = `${symbol}|${interval}|${horizon}|${resolvedLrcLen}|${lastBar.time}|${lastBar.close}|${computed.candles.length}`;

    const applyFc = (fc: ForecastResult | null) => {
      forecastRef.current = fc;
      const map = new Map<number, ForecastPoint>();
      if (fc) {
        for (const pt of fc.points) {
          if (pt.step > 0) map.set(pt.time, pt);
        }
      }
      forecastByTimeRef.current = map;
      setForecast(fc);
      const curR = refs.current;
      if (curR) {
        syncForecastOnChart(
          curR,
          fc,
          themeRef.current,
          showForecastRef.current,
          showModelsRef.current,
          computed.precision,
          computed.minMove,
        );
      }
    };

    if (clientForecastCacheRef.current.has(fcKey)) {
      applyFc(clientForecastCacheRef.current.get(fcKey) ?? null);
      return;
    }

    forecastAbortRef.current?.abort();
    const ac = new AbortController();
    forecastAbortRef.current = ac;

    void (async () => {
      try {
        const res = await fetch(
          `/api/forecast?symbol=${encodeURIComponent(symbol)}&interval=${interval}&horizon=${horizon}&lrc=${resolvedLrcLen}`,
          { cache: "no-store", signal: ac.signal },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { forecast?: ForecastResult | null };
        if (ac.signal.aborted) return;
        if (json.forecast !== undefined) {
          const fc = json.forecast ?? null;
          const fcMap = clientForecastCacheRef.current;
          if (fcMap.has(fcKey)) fcMap.delete(fcKey);
          fcMap.set(fcKey, fc);
          while (fcMap.size > 64) {
            const oldest = fcMap.keys().next().value;
            if (!oldest) break;
            fcMap.delete(oldest);
          }
          applyFc(fc);
        }
      } catch {
        /* fallback only if offline / backend unreachable and not aborted */
        if (ac.signal.aborted) return;
        const closedTime =
          computed.candles.length >= 2
            ? computed.candles[computed.candles.length - 2].time
            : computed.candles[0].time;
        const btKey = `${symbol}|${interval}|${horizon}|${resolvedLrcLen}|${closedTime}`;
        const hasBt = btCacheRef.current?.key === btKey;
        const fc = buildForecastResult(computed.candles, interval, horizon, {
          includeBacktest: !hasBt,
          cachedBacktest: hasBt ? btCacheRef.current?.metrics : null,
          lrcLength: resolvedLrcLen,
        });
        if (fc && !hasBt) btCacheRef.current = { key: btKey, metrics: fc.backtest };
        applyFc(fc);
      } finally {
        if (forecastAbortRef.current === ac) forecastAbortRef.current = null;
      }
    })();

    return () => {
      ac.abort();
    };
  }, [horizon, resolvedLrcLen, symbol, interval, syncForecastOnChart]);

  // Overlay & pane visibility / merge / order toggles
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    if (showVolume) attachVolumePane(r, themeRef.current, volumeMerged);
    else detachVolumePane(r);
  }, [showVolume, volumeMerged, attachVolumePane, detachVolumePane]);

  useEffect(() => {
    const r = refs.current;
    if (!r || !dataRef.current) return;
    syncForecastOnChart(r, forecastRef.current, themeRef.current, showForecast, showModels, dataRef.current.precision, dataRef.current.minMove);
  }, [showForecast, showModels, syncForecastOnChart]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.lrcUpper.applyOptions({ visible: showLrc });
    r.lrcMid.applyOptions({ visible: showLrc });
    r.lrcLower.applyOptions({ visible: showLrc });
  }, [showLrc]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.ema9.applyOptions({ visible: showEma921 });
    r.ema21.applyOptions({ visible: showEma921 });
  }, [showEma921]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.ema20.applyOptions({ visible: showEma2050 });
    r.sma50.applyOptions({ visible: showEma2050 });
  }, [showEma2050]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    if (showRsi) attachRsiPane(r, themeRef.current, rsiMerged);
    else detachRsiPane(r);
  }, [showRsi, rsiMerged, attachRsiPane, detachRsiPane]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    syncPaneLayout(r, themeRef.current, paneOrder, paneWeights);
  }, [paneOrder, paneWeights, syncPaneLayout]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.boUpper.applyOptions({ visible: showBreakout });
    r.boLower.applyOptions({ visible: showBreakout });
    syncCandleMarkers(r, themeRef.current, showRsiDivRef.current, showBreakout);
  }, [showBreakout, syncCandleMarkers]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    syncDivergences(r, themeRef.current, showRsiDiv);
  }, [showRsiDiv, syncDivergences]);

  const applyChartSeriesData = useCallback((r: ChartRefs, computed: ComputedData, mode: ThemeMode) => {
    const p = PALETTE[mode];
    const priceFmt = { type: "price" as const, precision: computed.precision, minMove: computed.minMove };
    r.candle.applyOptions({ priceFormat: priceFmt });
    r.ema9.applyOptions({ priceFormat: priceFmt });
    r.ema21.applyOptions({ priceFormat: priceFmt });
    r.ema20.applyOptions({ priceFormat: priceFmt });
    r.sma50.applyOptions({ priceFormat: priceFmt });
    r.lrcUpper.applyOptions({ priceFormat: priceFmt });
    r.lrcMid.applyOptions({ priceFormat: priceFmt });
    r.lrcLower.applyOptions({ priceFormat: priceFmt });
    r.boUpper.applyOptions({ priceFormat: priceFmt });
    r.boLower.applyOptions({ priceFormat: priceFmt });

    r.candle.setData(computed.candles.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close })));
    if (r.volume) {
      const upC = r.volumeIsOverlay ? p.volOverlayUp : p.volUp;
      const dnC = r.volumeIsOverlay ? p.volOverlayDown : p.volDown;
      r.volume.setData(computed.candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.volume, color: c.close >= c.open ? upC : dnC })));
    }
    r.ema9.setData(computed.ema9);
    r.ema21.setData(computed.ema21);
    r.ema20.setData(computed.ema20);
    r.sma50.setData(computed.sma50);
    r.lrcUpper.setData(computed.lrcUpper);
    r.lrcMid.setData(computed.lrcMid);
    r.lrcLower.setData(computed.lrcLower);
    r.boUpper.setData(computed.boUpper);
    r.boLower.setData(computed.boLower);
    if (r.rsi) r.rsi.setData(computed.rsi14);
    syncDivergences(r, mode, showRsiDivRef.current);
  }, [syncDivergences]);

  // Auto-load older candles when user pans/zooms near left edge
  const loadOlderKlines = useCallback(async () => {
    if (loadingOlderRef.current || !hasMoreHistoryRef.current || loadingRef.current) return;
    const prevData = dataRef.current;
    if (!prevData || prevData.candles.length === 0) return;

    const gen = sessionGenRef.current;
    const oldest = prevData.candles[0].time;
    loadingOlderRef.current = true;
    setLoadingOlder(true);

    olderAbortRef.current?.abort();
    const ac = new AbortController();
    olderAbortRef.current = ac;

    try {
      const res = await fetch(
        `/api/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${HISTORY_PAGE_LIMIT}&before=${oldest}`,
        { cache: "no-store", signal: ac.signal },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { candles?: Candle[]; hasMore?: boolean };
      if (ac.signal.aborted || sessionGenRef.current !== gen) return;

      const older = Array.isArray(json.candles) ? json.candles : [];
      if (older.length === 0) {
        hasMoreHistoryRef.current = false;
        setHasMoreHistory(false);
        return;
      }

      const currentCandles = dataRef.current?.candles ?? prevData.candles;
      const mergedMap = new Map<number, Candle>();
      for (const c of older) mergedMap.set(c.time, c);
      for (const c of currentCandles) mergedMap.set(c.time, c);
      const merged = Array.from(mergedMap.values())
        .sort((a, b) => a.time - b.time)
        .slice(-MAX_LOADED_CANDLES);

      const prependedCount = merged.length - currentCandles.length;
      const nextHasMore = json.hasMore === true && prependedCount > 0 && merged.length < MAX_LOADED_CANDLES;
      hasMoreHistoryRef.current = nextHasMore;
      setHasMoreHistory(nextHasMore);

      if (prependedCount <= 0) return;

      const r = refs.current;
      const prevRange = r ? r.chart.timeScale().getVisibleLogicalRange() : null;
      const computed = buildComputed(merged, lrcLenRef.current);
      dataRef.current = computed;
      setPrecision(computed.precision);
      setDivCount(computed.divs.length);
      setBoCount(computed.breakouts.length);
      setLatestDiv(computed.divs[computed.divs.length - 1] ?? null);
      setLatestBo(computed.latestBreakout);
      setBarCount(merged.length);

      if (r) {
        applyChartSeriesData(r, computed, themeRef.current);
        if (prevRange) {
          r.chart.timeScale().setVisibleLogicalRange({
            from: prevRange.from + prependedCount,
            to: prevRange.to + prependedCount,
          });
        }
      }
    } catch {
      /* non-fatal on pan-left fetch; user can pan again */
    } finally {
      if (olderAbortRef.current === ac) olderAbortRef.current = null;
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [symbol, interval, applyChartSeriesData]);

  loadOlderRef.current = loadOlderKlines;

  const putClientForecastCache = useCallback((key: string, fc: ForecastResult | null) => {
    const fcMap = clientForecastCacheRef.current;
    if (fcMap.has(key)) fcMap.delete(key);
    fcMap.set(key, fc);
    while (fcMap.size > 64) {
      const oldest = fcMap.keys().next().value;
      if (!oldest) break;
      fcMap.delete(oldest);
    }
  }, []);

  const renderChartBundle = useCallback(
    (
      candles: Candle[],
      prevLen: number,
      newBars: number,
      resetZoom: boolean,
      targetSymbol: string,
      targetInterval: KlineInterval,
      serverForecast?: ForecastResult | null,
    ) => {
      const lrcLen = lrcLenRef.current;
      const computed = buildComputed(candles, lrcLen);
      dataRef.current = computed;
      setLatest(computed.latest);
      setPrecision(computed.precision);
      setDivCount(computed.divs.length);
      setBoCount(computed.breakouts.length);
      setLatestDiv(computed.divs[computed.divs.length - 1] ?? null);
      setLatestBo(computed.latestBreakout);
      setBarCount(candles.length);
      setError(null);

      // Prefer backend-computed forecast (0 CPU on client); fall back cleanly when absent
      const h = horizonRef.current;
      const lastBar = candles[candles.length - 1];
      const fcKey = `${targetSymbol}|${targetInterval}|${h}|${lrcLen}|${lastBar.time}|${lastBar.close}|${candles.length}`;
      let fc: ForecastResult | null;
      if (serverForecast !== undefined) {
        fc = serverForecast;
        putClientForecastCache(fcKey, fc);
      } else if (clientForecastCacheRef.current.has(fcKey)) {
        fc = clientForecastCacheRef.current.get(fcKey) ?? null;
      } else {
        const closedTime = candles.length >= 2 ? candles[candles.length - 2].time : candles[0].time;
        const btKey = `${targetSymbol}|${targetInterval}|${h}|${lrcLen}|${closedTime}`;
        const hasBt = btCacheRef.current?.key === btKey;
        fc = buildForecastResult(candles, targetInterval, h, {
          includeBacktest: !hasBt,
          cachedBacktest: hasBt ? btCacheRef.current?.metrics : null,
          lrcLength: lrcLen,
        });
        if (fc && !hasBt) {
          btCacheRef.current = { key: btKey, metrics: fc.backtest };
        }
        putClientForecastCache(fcKey, fc);
      }
      forecastRef.current = fc;
      const map = new Map<number, ForecastPoint>();
      if (fc) {
        for (const pt of fc.points) {
          if (pt.step > 0) map.set(pt.time, pt);
        }
      }
      forecastByTimeRef.current = map;
      setForecast(fc);

      const r = refs.current;
      if (r) {
        const p = PALETTE[themeRef.current];
        const savedRange = resetZoom ? null : r.chart.timeScale().getVisibleLogicalRange();
        applyChartSeriesData(r, computed, themeRef.current);
        syncForecastOnChart(r, fc, themeRef.current, showForecastRef.current, showModelsRef.current, computed.precision, computed.minMove);

        r.watermark.applyOptions({
          lines: [{ text: `${coinFromSymbol(targetSymbol)}USDT · ${TF_LABELS[targetInterval]}`, color: p.watermark, fontSize: 34, fontStyle: "bold" }],
        });

        if (resetZoom) {
          let restoredSaved = false;
          const savedView = savedChartViewRef.current;
          if (
            !hasAppliedSavedViewRef.current
            && savedView
            && savedView.symbol === targetSymbol
            && savedView.interval === targetInterval
            && candles.length >= 2
          ) {
            const minT = candles[0].time;
            const maxT = candles[candles.length - 1].time;
            if (savedView.to >= minT && savedView.from <= maxT) {
              try {
                r.chart.timeScale().setVisibleRange({
                  from: savedView.from as UTCTimestamp,
                  to: savedView.to as UTCTimestamp,
                });
                restoredSaved = true;
              } catch {
                restoredSaved = false;
              }
            }
          }
          hasAppliedSavedViewRef.current = true;
          if (!restoredSaved) {
            const n = candles.length;
            if (n > INITIAL_VISIBLE_BARS) {
              r.chart.timeScale().setVisibleLogicalRange({ from: n - INITIAL_VISIBLE_BARS, to: n + h + 6 });
            } else {
              r.chart.timeScale().fitContent();
            }
          }
        } else if (savedRange) {
          const atLiveEdge = prevLen > 0 && savedRange.to >= prevLen - 2;
          const shift = newBars > 0 && atLiveEdge ? newBars : 0;
          r.chart.timeScale().setVisibleLogicalRange({ from: savedRange.from + shift, to: savedRange.to + shift });
        }
      }
    },
    [applyChartSeriesData, putClientForecastCache, syncForecastOnChart],
  );

  const putClientCache = useCallback((sym: string, tf: KlineInterval, candles: Candle[], hasMore: boolean) => {
    const key = `${sym}|${tf}`;
    const map = clientKlineCacheRef.current;
    if (map.has(key)) map.delete(key);
    map.set(key, { candles, hasMore, fetchedAt: Date.now() });
    while (map.size > MAX_CLIENT_KLINE_CACHE) {
      const oldestKey = map.keys().next().value;
      if (!oldestKey) break;
      map.delete(oldestKey);
    }
  }, []);

  // Fetch klines with 2-tier cache (client instant LRU + server SWR cache)
  const fetchKlines = useCallback(async (resetZoom: boolean, forceFresh = false) => {
    inflightRef.current?.abort();
    const ac = new AbortController();
    inflightRef.current = ac;
    const cacheKey = `${symbol}|${interval}`;
    const cachedClient = resetZoom && !forceFresh ? clientKlineCacheRef.current.get(cacheKey) : undefined;
    let usedClientInstant = false;

    if (resetZoom) {
      sessionGenRef.current += 1;
      olderAbortRef.current?.abort();
      olderAbortRef.current = null;
      loadingOlderRef.current = false;
      setLoadingOlder(false);
      setError(null);
      hudUpdaterRef.current?.(null, null);
      hoverTimeRef.current = null;

      if (cachedClient && cachedClient.candles.length > 0) {
        usedClientInstant = true;
        hasLoadedFullRef.current = true;
        hasMoreHistoryRef.current = cachedClient.hasMore;
        setHasMoreHistory(cachedClient.hasMore);
        setLoading(false);
        setCacheTag("CLIENT");
        const cLast = cachedClient.candles[cachedClient.candles.length - 1];
        const cFcKey = `${symbol}|${interval}|${horizonRef.current}|${lrcLenRef.current}|${cLast.time}|${cLast.close}|${cachedClient.candles.length}`;
        const cachedFc = clientForecastCacheRef.current.has(cFcKey)
          ? clientForecastCacheRef.current.get(cFcKey)
          : undefined;
        renderChartBundle(cachedClient.candles, 0, 0, true, symbol, interval, cachedFc);
        if (Date.now() - cachedClient.fetchedAt <= CLIENT_KLINE_FRESH_MS[interval]) {
          inflightRef.current = null;
          return;
        }
      } else {
        hasMoreHistoryRef.current = true;
        setHasMoreHistory(true);
        dataRef.current = null;
        forecastRef.current = null;
        forecastByTimeRef.current = new Map();
        hasLoadedFullRef.current = false;
        setLoading(true);
        setLatest(null);
        setForecast(null);
        setBoCount(0);
        setLatestBo(null);
      }
    }

    const gen = sessionGenRef.current;

    try {
      const prevCandles = (!resetZoom || usedClientInstant) && dataRef.current ? dataRef.current.candles : [];
      const reqLimit =
        !forceFresh && (!resetZoom || usedClientInstant) && hasLoadedFullRef.current && prevCandles.length > 0
          ? KLINE_TICK_LIMIT
          : KLINE_HISTORY_LIMIT;
      const freshParam = forceFresh ? "&fresh=1" : "";
      const fcQuery =
        reqLimit >= KLINE_HISTORY_LIMIT
          ? `&includeForecast=1&horizon=${horizonRef.current}&lrc=${lrcLenRef.current}`
          : "";
      const res = await fetch(
        `/api/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${reqLimit}${fcQuery}${freshParam}`,
        { cache: "no-store", signal: ac.signal },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const hdrCache = res.headers.get("X-JChart-Cache");
      if (hdrCache) setCacheTag(hdrCache);
      const json = (await res.json()) as { candles?: Candle[]; hasMore?: boolean; forecast?: ForecastResult | null };
      if (ac.signal.aborted || sessionGenRef.current !== gen) return;

      const fetched = Array.isArray(json.candles) ? json.candles : [];
      if (fetched.length === 0) throw new Error("empty");

      let nextHasMore = hasMoreHistoryRef.current;
      if (reqLimit >= KLINE_HISTORY_LIMIT) {
        nextHasMore = json.hasMore === true;
        hasMoreHistoryRef.current = nextHasMore;
        setHasMoreHistory(nextHasMore);
      }

      const prevLastTime = prevCandles.length > 0 ? prevCandles[prevCandles.length - 1].time : null;
      const prevLastClose = prevCandles.length > 0 ? prevCandles[prevCandles.length - 1].close : null;
      let candles = fetched;
      if (prevCandles.length > 0 && reqLimit < KLINE_HISTORY_LIMIT) {
        const merged = new Map<number, Candle>();
        for (const c of prevCandles) merged.set(c.time, c);
        for (const c of fetched) merged.set(c.time, c);
        candles = Array.from(merged.values()).sort((a, b) => a.time - b.time).slice(-MAX_LOADED_CANDLES);
      } else {
        hasLoadedFullRef.current = true;
      }

      putClientCache(symbol, interval, candles, nextHasMore);

      const prevLen = prevCandles.length;
      const newBars = prevLastTime === null ? 0 : candles.filter((c) => c.time > prevLastTime).length;
      const lastNow = candles[candles.length - 1];
      let serverForecast = json.forecast;
      if (
        serverForecast === undefined
        && prevCandles.length > 0
        && reqLimit < KLINE_HISTORY_LIMIT
        && (newBars > 0 || prevLastClose !== lastNow.close)
      ) {
        try {
          const fcRes = await fetch(
            `/api/forecast?symbol=${encodeURIComponent(symbol)}&interval=${interval}&horizon=${horizonRef.current}&lrc=${lrcLenRef.current}`,
            { cache: "no-store", signal: ac.signal },
          );
          if (fcRes.ok && !ac.signal.aborted && sessionGenRef.current === gen) {
            const fcJson = (await fcRes.json()) as { forecast?: ForecastResult | null };
            if (fcJson.forecast !== undefined) serverForecast = fcJson.forecast ?? null;
          }
        } catch {
          /* fall back inside renderChartBundle only if unreachable */
        }
      }
      renderChartBundle(candles, prevLen, newBars, resetZoom && !usedClientInstant, symbol, interval, serverForecast);
      setLastSyncLabel(formatBkkHms());
    } catch {
      if (!ac.signal.aborted && resetZoom && !usedClientInstant) {
        setError(`ดึงแท่งเทียน ${symbol} (${TF_LABELS[interval]}) จากเซิร์ฟเวอร์ข้อมูลตลาดไม่สำเร็จ`);
      }
    } finally {
      if (inflightRef.current === ac) {
        inflightRef.current = null;
        setLoading(false);
      }
    }
  }, [symbol, interval, renderChartBundle, putClientCache]);

  useEffect(() => {
    if (!hydrated) return;
    void fetchKlines(true, false);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchKlines(false, false);
    }, REFRESH_MS);
    const onWake = () => {
      if (document.visibilityState === "visible") void fetchKlines(false, false);
    };
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
      inflightRef.current?.abort();
      olderAbortRef.current?.abort();
      forecastAbortRef.current?.abort();
    };
  }, [hydrated, fetchKlines]);

  const focusForecast = useCallback(() => {
    const r = refs.current;
    const n = dataRef.current?.candles.length ?? 0;
    if (!r || n === 0) return;
    r.chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, n - 120),
      to: n + horizon + 6,
    });
  }, [horizon]);

  const handleSelectSymbol = useCallback((nextRawSym: string) => {
    const nextSym = normalizeSymbol(nextRawSym);
    if (!nextSym) return;
    if (nextSym !== symbolRef.current) {
      savedChartViewRef.current = null;
    }
    setSymbol(nextSym);
    setRecent((prev) => recordRecentCoin(prev, nextSym, intervalRef.current));
    setPickerOpen(false);
    setPickerQuery("");
  }, []);

  const handleSelectInterval = useCallback((nextTf: KlineInterval) => {
    if (nextTf !== intervalRef.current) {
      savedChartViewRef.current = null;
    }
    setIntervalTf(nextTf);
    setRecent((prev) => recordRecentCoin(prev, symbolRef.current, nextTf));
  }, []);

  const handleToggleFavorite = useCallback((sym: string) => {
    setFavorites((prev) => toggleFavoriteSymbol(prev, sym));
  }, []);

  const handleScannerSortChange = useCallback((k: ScannerSortKey, d: SortDir) => {
    setScannerSortBy(k);
    setScannerSortDir(d);
  }, []);

  const handleScannerRefresh = useCallback(() => {
    void fetchSymbols(false);
  }, [fetchSymbols]);

  const handleResetWorkspace = useCallback(() => {
    const def = createDefaultWorkspaceState();
    clearWorkspaceState();
    try {
      window.localStorage.removeItem(SCANNER_COL_STORAGE_KEY);
      window.localStorage.removeItem(SYMBOLS_CACHE_KEY);
      window.sessionStorage.removeItem(SYMBOLS_CACHE_KEY);
    } catch {
      /* ignore */
    }
    savedChartViewRef.current = null;
    hasAppliedSavedViewRef.current = true;
    applySavedWorkspace(def);
    window.dispatchEvent(new Event("jc-reset-columns"));
    setRestoredNotice("รีเซ็ตเป็นค่าเริ่มต้นแล้ว");
    window.setTimeout(() => setRestoredNotice(null), 2600);
    window.requestAnimationFrame(() => focusForecast());
  }, [applySavedWorkspace, focusForecast]);

  const handleMovePane = useCallback(
    (id: ChartPaneId, dir: "up" | "down") => {
      const visibleIds: ChartPaneId[] = paneMetrics.map((m) => m.id);
      setPaneOrder((prev) => movePaneInOrder(prev, visibleIds, id, dir));
    },
    [paneMetrics],
  );

  const handleChangeDock = useCallback((id: PanelId, nextDock: DockPosition, customFloatRect?: FloatRect) => {
    if (nextDock === "left" || nextDock === "right") {
      setActiveSideTab(id);
    }
    setPanels((prev) => {
      const cur = prev[id];
      const wasVert = cur.dock === "top" || cur.dock === "bottom";
      const nextVert = nextDock === "top" || nextDock === "bottom";
      let nextSize = cur.size;
      if (nextDock !== "float" && wasVert !== nextVert) {
        nextSize = nextVert ? 255 : id === "forecast" ? 360 : 520;
      }
      const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
      const vh = typeof window !== "undefined" ? window.innerHeight : 900;
      const clampedSize = nextDock === "float" ? cur.size : clampDockSize(nextDock, nextSize, vw, vh);
      return {
        ...prev,
        [id]: {
          ...cur,
          open: true,
          dock: nextDock,
          size: clampedSize,
          floatRect: customFloatRect ?? cur.floatRect,
          zIndex: nextZRef.current++,
        },
      };
    });
  }, []);

  const handleUpdateFloatRect = useCallback((id: PanelId, rect: FloatRect) => {
    setPanels((prev) => ({
      ...prev,
      [id]: { ...prev[id], floatRect: rect },
    }));
  }, []);

  const handleBringToFront = useCallback((id: PanelId) => {
    setPanels((prev) => ({
      ...prev,
      [id]: { ...prev[id], zIndex: nextZRef.current++ },
    }));
  }, []);

  const handleTogglePanelOpen = useCallback((id: PanelId) => {
    setPanels((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        open: !prev[id].open,
        zIndex: !prev[id].open ? nextZRef.current++ : prev[id].zIndex,
      },
    }));
  }, []);

  const handleClosePanel = useCallback((id: PanelId) => {
    setPanels((prev) => ({
      ...prev,
      [id]: { ...prev[id], open: false },
    }));
  }, []);

  const handleDragZoneChange = useCallback((zone: DockPosition | null, id: PanelId | null) => {
    if (!zone || !id) {
      setDragZone(null);
      return;
    }
    setDragZone((prev) => (prev?.zone === zone && prev?.id === id ? prev : { zone, id }));
  }, []);

  const startSlotSplitterResize = useCallback((ids: readonly PanelId[], dock: DockPosition, e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || dock === "float" || ids.length === 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startSize = Math.max(...ids.map((id) => panels[id].size));
    const isVertDock = dock === "top" || dock === "bottom";

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = isVertDock ? "row-resize" : "col-resize";
    document.body.style.userSelect = "none";

    let rafId: number | null = null;
    let lastX = startX;
    let lastY = startY;

    const flush = () => {
      rafId = null;
      const dx = lastX - startX;
      const dy = lastY - startY;
      let raw = startSize;
      if (dock === "left") raw = startSize + dx;
      else if (dock === "right") raw = startSize - dx;
      else if (dock === "top") raw = startSize + dy;
      else if (dock === "bottom") raw = startSize - dy;
      const next = clampDockSize(dock, raw, window.innerWidth, window.innerHeight);
      setPanels((prev) => {
        const copy = { ...prev };
        for (const id of ids) {
          copy[id] = { ...copy[id], size: next };
        }
        return copy;
      });
    };

    const onMove = (ev: globalThis.MouseEvent) => {
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (rafId === null) rafId = window.requestAnimationFrame(flush);
    };

    const onUp = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      flush();
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [panels]);

  const startInnerSplitResize = useCallback((axis: "row" | "col", e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const stackEl = e.currentTarget.parentElement;
    if (!stackEl) return;
    const rect = stackEl.getBoundingClientRect();
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = axis === "row" ? "row-resize" : "col-resize";
    document.body.style.userSelect = "none";

    let rafId: number | null = null;
    let lastX = e.clientX;
    let lastY = e.clientY;

    const flush = () => {
      rafId = null;
      const total = axis === "row" ? rect.height : rect.width;
      if (total <= 20) return;
      const offset = axis === "row" ? lastY - rect.top : lastX - rect.left;
      const ratio = Math.max(0.22, Math.min(0.78, Number((offset / total).toFixed(4))));
      setSideSplitRatio(ratio);
    };

    const onMove = (ev: globalThis.MouseEvent) => {
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (rafId === null) rafId = window.requestAnimationFrame(flush);
    };

    const onUp = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      flush();
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

  const symbolMap = useMemo(() => {
    const map = new Map<string, SymbolTickerItem>();
    for (const s of symbols) map.set(s.symbol.toUpperCase(), s);
    return map;
  }, [symbols]);

  const favSet = useMemo(() => new Set(favorites.map((s) => s.toUpperCase())), [favorites]);

  const quickBarCoins = useMemo(() => {
    if (quickMode === "fav") {
      return favorites.map((sym) => ({ sym, tfLabel: null as string | null, tip: "เหรียญโปรด" }));
    }
    if (quickMode === "recent") {
      return recent.map((r) => ({
        sym: r.symbol,
        tfLabel: TF_LABELS[r.interval] ?? r.interval,
        tip: `เปิดล่าสุด ${formatRelativeTimeTh(r.visitedAt)} (เปิด ${r.count} ครั้ง)`,
      }));
    }
    const topFromMarket = symbols.slice(0, 14).map((s) => s.symbol);
    const list = topFromMarket.length > 0 ? topFromMarket : [...DEFAULT_FAVORITES];
    return list.map((sym) => ({ sym, tfLabel: null as string | null, tip: "วอลุ่ม 24 ชม. สูงสุด" }));
  }, [quickMode, favorites, recent, symbols]);

  const pickerMatches = useMemo(() => {
    const q = pickerQuery.trim().toUpperCase();
    let pool = symbols;
    if (pickerFilter === "fav") {
      pool = symbols.filter((s) => favSet.has(s.symbol));
    } else if (pickerFilter === "recent") {
      const order = new Map<string, number>();
      recent.forEach((r, i) => order.set(r.symbol, i));
      pool = symbols.filter((s) => order.has(s.symbol)).sort((a, b) => (order.get(a.symbol) ?? 99) - (order.get(b.symbol) ?? 99));
    }
    if (!q) return pool.slice(0, 35);
    return pool.filter((s) => s.coin.includes(q) || s.symbol.includes(q)).slice(0, 45);
  }, [symbols, pickerFilter, favSet, recent, pickerQuery]);

  const liveTone: MotionTone = latest ? (latest.pct > 0 ? "up" : latest.pct < 0 ? "down" : "flat") : "flat";
  const fmtTopPx = (v: number) => formatChartPrice(v, precision);
  const fmtTopPct = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;

  const renderDockPanel = (id: PanelId) => {
    const layout = panels[id];
    if (!layout.open) return null;
    if (id === "forecast") {
      return (
        <DockPanelFrame
          key="forecast"
          id="forecast"
          title="พยากรณ์ราคา"
          badge={forecast ? `+${forecast.horizon}` : undefined}
          layout={layout}
          workspaceRef={workspaceRef}
          onChangeDock={handleChangeDock}
          onUpdateFloatRect={handleUpdateFloatRect}
          onBringToFront={handleBringToFront}
          onClose={handleClosePanel}
          onDragZoneChange={handleDragZoneChange}
        >
          <ForecastBody precision={precision} forecast={forecast} />
        </DockPanelFrame>
      );
    }
    return (
      <DockPanelFrame
        key="scanner"
        id="scanner"
        title="ตลาดเหรียญ"
        badge={symbols.length > 0 ? String(symbols.length) : "…"}
        layout={layout}
        workspaceRef={workspaceRef}
        onChangeDock={handleChangeDock}
        onUpdateFloatRect={handleUpdateFloatRect}
        onBringToFront={handleBringToFront}
        onClose={handleClosePanel}
        onDragZoneChange={handleDragZoneChange}
      >
        <MarketScannerBody
          symbol={symbol}
          symbols={symbols}
          symbolsLoading={symbolsLoading}
          scannerFilter={scannerFilter}
          onScannerFilterChange={setScannerFilter}
          scannerQuery={scannerQuery}
          onScannerQueryChange={setScannerQuery}
          sortBy={scannerSortBy}
          sortDir={scannerSortDir}
          onSortChange={handleScannerSortChange}
          favorites={favorites}
          onToggleFavorite={handleToggleFavorite}
          recent={recent}
          onSelectSymbol={handleSelectSymbol}
          onRefreshSymbols={handleScannerRefresh}
        />
      </DockPanelFrame>
    );
  };

  const panelOrder: PanelId[] = ["forecast", "scanner"];
  const topPanels = panelOrder.filter((id) => panels[id].open && panels[id].dock === "top");
  const leftPanels = panelOrder.filter((id) => panels[id].open && panels[id].dock === "left");
  const rightPanels = panelOrder.filter((id) => panels[id].open && panels[id].dock === "right");
  const bottomPanels = panelOrder.filter((id) => panels[id].open && panels[id].dock === "bottom");
  const floatPanels = panelOrder.filter((id) => panels[id].open && panels[id].dock === "float");
  const dropSideW = Math.min(520, Math.max(320, Math.max(panels.forecast.size, panels.scanner.size)));

  const renderSideSlot = (dock: "left" | "right", ids: PanelId[]) => {
    if (ids.length === 0) return null;
    const isMulti = ids.length > 1;
    const slotWidth =
      isMulti && sideGroupMode === "columns"
        ? Math.max(680, ids.reduce((sum, id) => sum + panels[id].size, 0))
        : Math.max(...ids.map((id) => panels[id].size));
    const activeId = ids.includes(activeSideTab) ? activeSideTab : ids[0];
    const fcDirBadge = forecast
      ? forecast.direction === "BULLISH"
        ? "ขาขึ้น"
        : forecast.direction === "BEARISH"
          ? "ขาลง"
          : "ทรงตัว"
      : undefined;

    const splitter = (
      <div
        className="jc-splitter is-v"
        role="separator"
        aria-orientation="vertical"
        aria-label={dock === "left" ? "ลากปรับความกว้างแผงซ้าย" : "ลากปรับความกว้างแผงขวา"}
        title="กดค้างแล้วลากซ้าย-ขวาเพื่อปรับความกว้าง · ดับเบิลคลิกคืนค่าเริ่มต้น"
        onMouseDown={(e) => startSlotSplitterResize(ids, dock, e)}
        onDoubleClick={() => {
          ids.forEach((id) => handleChangeDock(id, dock));
          setSideSplitRatio(0.48);
        }}
      />
    );

    const body = !isMulti ? (
      <div className="dock-slot-stack is-col">{renderDockPanel(ids[0])}</div>
    ) : (
      <div className="dock-group-wrap">
        <div className="dock-group-bar" role="toolbar" aria-label="จัดวางแผงด้านข้าง">
          <div className="dock-group-tabs" role="tablist">
            {ids.map((id) => {
              const isCurrent = sideGroupMode === "tabs" && activeId === id;
              const label = id === "scanner" ? "ตลาดเหรียญ" : "พยากรณ์ราคา";
              const badge =
                id === "scanner"
                  ? symbols.length > 0
                    ? String(symbols.length)
                    : "…"
                  : fcDirBadge;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  className={`dock-group-tab${isCurrent ? " is-on" : ""}`}
                  onClick={() => {
                    setActiveSideTab(id);
                    setSideGroupMode("tabs");
                  }}
                  title={`แสดง ${label} เต็มความสูง`}
                >
                  <span>{label}</span>
                  {badge && <span className="dock-group-badge num">{badge}</span>}
                </button>
              );
            })}
          </div>
          <div className="dock-group-modes" role="group" aria-label="โหมดจัดวางแผง">
            <button
              type="button"
              className={`dock-group-mode-btn${sideGroupMode === "tabs" ? " is-on" : ""}`}
              aria-pressed={sideGroupMode === "tabs"}
              onClick={() => setSideGroupMode("tabs")}
              title="แสดงทีละแผงเต็มความสูง (สลับแท็บ)"
            >
              เต็มช่อง
            </button>
            <button
              type="button"
              className={`dock-group-mode-btn${sideGroupMode === "columns" ? " is-on" : ""}`}
              aria-pressed={sideGroupMode === "columns"}
              onClick={() => setSideGroupMode("columns")}
              title="วาง 2 แผงเคียงกันเต็มความสูง"
            >
              2 คอลัมน์
            </button>
            <button
              type="button"
              className={`dock-group-mode-btn${sideGroupMode === "stack" ? " is-on" : ""}`}
              aria-pressed={sideGroupMode === "stack"}
              onClick={() => setSideGroupMode("stack")}
              title="ซ้อนบน-ล่างพร้อมเส้นลากปรับความสูง"
            >
              ซ้อน
            </button>
          </div>
        </div>

        {sideGroupMode === "tabs" && (
          <div className="dock-slot-stack is-single">{renderDockPanel(activeId)}</div>
        )}
        {sideGroupMode === "columns" && (
          <div className="dock-slot-stack is-split-row">
            <div className="dock-split-pane" style={{ flex: `${sideSplitRatio} 1 0%` }}>
              {renderDockPanel(ids[0])}
            </div>
            <div
              className="jc-splitter is-v"
              role="separator"
              aria-orientation="vertical"
              aria-label="ลากปรับสัดส่วนคอลัมน์"
              title="กดค้างแล้วลากซ้าย-ขวาเพื่อปรับสัดส่วน · ดับเบิลคลิกแบ่งครึ่ง"
              onMouseDown={(e) => startInnerSplitResize("col", e)}
              onDoubleClick={() => setSideSplitRatio(0.48)}
            />
            <div className="dock-split-pane" style={{ flex: `${1 - sideSplitRatio} 1 0%` }}>
              {renderDockPanel(ids[1])}
            </div>
          </div>
        )}
        {sideGroupMode === "stack" && (
          <div className="dock-slot-stack is-split-col">
            <div className="dock-split-pane" style={{ flex: `${sideSplitRatio} 1 0%` }}>
              {renderDockPanel(ids[0])}
            </div>
            <div
              className="jc-splitter is-h"
              role="separator"
              aria-orientation="horizontal"
              aria-label="ลากปรับความสูงระหว่าง 2 แผง"
              title="กดค้างแล้วลากขึ้น-ลงเพื่อปรับความสูง · ดับเบิลคลิกแบ่งครึ่ง"
              onMouseDown={(e) => startInnerSplitResize("row", e)}
              onDoubleClick={() => setSideSplitRatio(0.48)}
            />
            <div className="dock-split-pane" style={{ flex: `${1 - sideSplitRatio} 1 0%` }}>
              {renderDockPanel(ids[1])}
            </div>
          </div>
        )}
      </div>
    );

    return (
      <div className={`dock-slot is-${dock}`}>
        <div className="dock-slot-item is-v" style={{ width: `${slotWidth}px` }}>
          {dock === "left" ? (
            <>
              {body}
              {splitter}
            </>
          ) : (
            <>
              {splitter}
              {body}
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="jc-shell">
      <header className="jc-topbar">
        <div className="jc-brand">
          <BrandEmblem />
          <div className="jc-brand-txt">
            <h1>
              JCHART
              <LiveTelemetry tone={liveTone} />
            </h1>
            <span>กราฟคริปโตและพยากรณ์ราคา</span>
          </div>
        </div>

        <div className="jc-sym-grp">
          <div className="jc-sym-pick" ref={pickerWrapRef}>
            <button
              type="button"
              className="jc-sym-btn"
              onClick={() => setPickerOpen((v) => !v)}
              aria-expanded={pickerOpen}
              title="คลิกเพื่อค้นหาและเปลี่ยนเหรียญจากฐานข้อมูลตลาดสด (Perpetual)"
            >
              <span>{coin}<small>/USDT</small></span>
              <span className="jc-sym-caret" aria-hidden="true">▾</span>
            </button>

            {pickerOpen && (
              <div className="jc-popover" role="dialog" aria-label="ค้นหาเหรียญตลาดสด">
                <input
                  type="search"
                  className="jc-input"
                  autoFocus
                  placeholder="พิมพ์ชื่อเหรียญ เช่น BTC, ETH, PEPE…"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                />
                <div className="jc-pop-tabs" role="group" aria-label="ตัวกรองค้นหาเหรียญ">
                  <button
                    type="button"
                    className={`jc-pop-tab${pickerFilter === "all" ? " is-on" : ""}`}
                    onClick={() => setPickerFilter("all")}
                  >
                    ทั้งหมด ({symbols.length})
                  </button>
                  <button
                    type="button"
                    className={`jc-pop-tab${pickerFilter === "fav" ? " is-on" : ""}`}
                    onClick={() => setPickerFilter("fav")}
                  >
                    ★ โปรด ({favSet.size})
                  </button>
                  <button
                    type="button"
                    className={`jc-pop-tab${pickerFilter === "recent" ? " is-on" : ""}`}
                    onClick={() => setPickerFilter("recent")}
                  >
                    🕒 ล่าสุด ({recent.length})
                  </button>
                </div>
                <div className="jc-pop-list">
                  {pickerMatches.length > 0 ? (
                    pickerMatches.map((item) => {
                      const starred = favSet.has(item.symbol);
                      return (
                        <div
                          key={item.symbol}
                          className={`jc-pop-item${item.symbol === symbol ? " is-on" : ""}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => handleSelectSymbol(item.symbol)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleSelectSymbol(item.symbol);
                            }
                          }}
                        >
                          <span className="jc-pop-name">
                            <button
                              type="button"
                              className={`sc-star-btn${starred ? " is-fav" : ""}`}
                              aria-label={starred ? `นำดาวออกจาก ${item.coin}` : `ติดดาว ${item.coin}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleFavorite(item.symbol);
                              }}
                            >
                              {starred ? "★" : "☆"}
                            </button>
                            <b>{item.coin}/USDT</b>
                          </span>
                          <span className="mono">{item.lastPrice}</span>
                          <span className={`mono ${item.priceChangePercent >= 0 ? "pos" : "neg"}`}>
                            {item.priceChangePercent >= 0 ? "+" : ""}{item.priceChangePercent.toFixed(2)}%
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <div className="fc-meta">
                      {symbolsLoading ? "กำลังโหลดรายชื่อเหรียญ…" : "ไม่พบเหรียญในรายการนี้"}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`btn btn-sm jc-fav-btn${isCurrentFav ? " is-fav" : ""}`}
            aria-pressed={isCurrentFav}
            onClick={() => handleToggleFavorite(symbol)}
            title={isCurrentFav ? `นำ ${coin} ออกจากรายการโปรด` : `ติดดาว ${coin} ในรายการโปรด`}
          >
            {isCurrentFav ? "★ โปรด" : "☆ ติดดาว"}
          </button>

          {latest && (
            <span className="jc-px num">
              <AnimatedPrice value={latest.close} format={fmtTopPx} />
              <AnimatedPrice
                value={latest.pct}
                format={fmtTopPct}
                className={latest.pct >= 0 ? "pos" : "neg"}
                flashClassName="is-small"
              />
            </span>
          )}

          <span
            className="jc-live-tag"
            title={`ระบบแคชความเร็วสูง (${cacheTag}) + ซิงก์ข้อมูลล่าสุดอัตโนมัติ + ปรับความลื่นไหลตามเครื่อง (${PERF_PROFILES[perfTier].labelTh}${liveFps ? ` · ${liveFps} FPS` : ""})`}
          >
            <span className="beacon" aria-hidden="true" />
            {lastSyncLabel ? `ข้อมูลสด · ${lastSyncLabel}` : "ข้อมูลสด · อัตโนมัติ"}
          </span>
        </div>

        <div className="jc-ctrl-grp">
          <div className="jc-seg-box" role="group" aria-label="เลือก Timeframe">
            {KLINE_INTERVALS.map((tf) => (
              <button
                key={tf}
                type="button"
                className={`jc-seg-btn${interval === tf ? " is-on" : ""}`}
                aria-pressed={interval === tf}
                onClick={() => handleSelectInterval(tf)}
              >
                {TF_LABELS[tf]}
              </button>
            ))}
          </div>

          <div className="jc-seg-box" role="group" aria-label="ระยะพยากรณ์ล่วงหน้า">
            <span className="jc-seg-label">พยากรณ์</span>
            {FORECAST_HORIZONS.map((h) => (
              <button
                key={h}
                type="button"
                className={`jc-seg-btn${horizon === h ? " is-on" : ""}`}
                aria-pressed={horizon === h}
                onClick={() => setHorizon(h)}
                title={`พยากรณ์ล่วงหน้า ${h} แท่ง`}
              >
                +{h}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-sm btn-top"
            onClick={focusForecast}
            disabled={loading || barCount === 0}
            title="ซูมดูช่วงปัจจุบันพร้อมเส้นพยากรณ์ล่วงหน้า"
          >
            โฟกัสพยากรณ์
          </button>
          <button
            type="button"
            className="btn btn-sm btn-top"
            onClick={() => refs.current?.chart.timeScale().fitContent()}
            disabled={loading || barCount === 0}
            title={`ซูมดูแท่งเทียนทั้งหมด ${barCount || KLINE_HISTORY_LIMIT} แท่ง`}
          >
            ดูทั้งหมด
          </button>
          <button
            type="button"
            className={`btn btn-sm btn-top${panels.forecast.open ? " is-panel-on" : ""}`}
            onClick={() => handleTogglePanelOpen("forecast")}
            aria-pressed={panels.forecast.open}
            title="เปิด/ปิดหน้าต่างพยากรณ์ราคา"
          >
            📊 พยากรณ์
          </button>
          <button
            type="button"
            className={`btn btn-sm btn-top${panels.scanner.open ? " is-panel-on" : ""}`}
            onClick={() => handleTogglePanelOpen("scanner")}
            aria-pressed={panels.scanner.open}
            title="เปิด/ปิดตารางตลาดเหรียญ"
          >
            📋 ตลาด ({symbols.length || "…"})
          </button>
          <ThemeToggle />
        </div>
      </header>

      <div className="jc-coins-bar" role="navigation" aria-label="แถบเลือกเหรียญเร็วและประวัติล่าสุด">
        <div className="jc-qmode-seg" role="group" aria-label="โหมดรายการเหรียญเร็ว">
          <button
            type="button"
            className={`jc-qmode-btn${quickMode === "fav" ? " is-on" : ""}`}
            onClick={() => setQuickMode("fav")}
          >
            ★ โปรด ({favSet.size})
          </button>
          <button
            type="button"
            className={`jc-qmode-btn${quickMode === "recent" ? " is-on" : ""}`}
            onClick={() => setQuickMode("recent")}
          >
            🕒 ล่าสุด ({recent.length})
          </button>
          <button
            type="button"
            className={`jc-qmode-btn${quickMode === "popular" ? " is-on" : ""}`}
            onClick={() => setQuickMode("popular")}
          >
            🔥 ยอดนิยม
          </button>
        </div>

        <div className="jc-coins-strip">
          {quickBarCoins.length > 0 ? (
            quickBarCoins.map(({ sym, tfLabel, tip }) => {
              const c = coinFromSymbol(sym);
              const ticker = symbolMap.get(sym);
              const starred = favSet.has(sym);
              return (
                <div
                  key={`${quickMode}-${sym}`}
                  className={`coin-pill${sym === symbol ? " is-on" : ""}`}
                  title={`${c}/USDT · ${tip}`}
                >
                  <button
                    type="button"
                    className={`coin-pill-star${starred ? " is-fav" : ""}`}
                    aria-label={starred ? `นำดาวออกจาก ${c}` : `ติดดาว ${c}`}
                    onClick={() => handleToggleFavorite(sym)}
                  >
                    {starred ? "★" : "☆"}
                  </button>
                  <button
                    type="button"
                    className="coin-pill-go"
                    aria-pressed={sym === symbol}
                    onClick={() => handleSelectSymbol(sym)}
                  >
                    <span>{c}</span>
                    {tfLabel && <small className="coin-pill-tf">{tfLabel}</small>}
                    {ticker && (
                      <AnimatedPrice
                        value={ticker.priceChangePercent}
                        format={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`}
                        className={`coin-pill-chg num ${ticker.priceChangePercent >= 0 ? "pos" : "neg"}`}
                        flashClassName="is-small"
                        duration={320}
                      />
                    )}
                  </button>
                </div>
              );
            })
          ) : (
            <span className="jc-coins-empty">
              {quickMode === "fav"
                ? "ยังไม่มีเหรียญติดดาว — กด ☆ ที่เหรียญเพื่อเพิ่ม"
                : "ยังไม่มีประวัติการเลือกเหรียญ"}
            </span>
          )}
        </div>

        <div className="jc-coins-actions">
          {quickMode === "recent" && recent.length > 0 && (
            <button
              type="button"
              className="coin-act-btn"
              onClick={() => setRecent([])}
              title="ล้างประวัติเหรียญที่เลือกทั้งหมด"
            >
              ล้างประวัติ
            </button>
          )}
          <button
            type="button"
            className="coin-act-btn"
            onClick={() => setPickerOpen(true)}
            title="เปิดหน้าต่างค้นหาเหรียญทั้งหมด"
          >
            + ค้นหา
          </button>
          <span
            className="jc-save-pill"
            title={restoredNotice ?? "ระบบบันทึกเหรียญ, TF, อินดิเคเตอร์, ซูมกราฟ และตำแหน่งหน้าต่างทั้งหมดให้อัตโนมัติ"}
          >
            💾 จำค่าทั้งหมด
          </span>
          <button
            type="button"
            className="coin-act-btn"
            onClick={handleResetWorkspace}
            title="ล้างค่าที่บันทึกไว้ทั้งหมดและกลับสู่หน้าจอเริ่มต้น"
          >
            ↺ รีเซ็ต
          </button>
        </div>
      </div>

      <div className="jc-toolbar">
        <div className="jc-toggles" role="group" aria-label="เปิด/ปิดอินดิเคเตอร์และพยากรณ์">
          <button type="button" className={`ind-pill${showForecast ? " is-on" : ""}`} aria-pressed={showForecast} onClick={() => setShowForecast((v) => !v)}>
            <span className="ind-sw sw-fc" aria-hidden="true" />เส้นพยากรณ์ (P10–P90)
          </button>
          <button
            type="button"
            className={`ind-pill${showModels ? " is-on" : ""}`}
            aria-pressed={showModels}
            disabled={!showForecast}
            onClick={() => setShowModels((v) => !v)}
          >
            <span className="ind-sw sw-models" aria-hidden="true" />4 โมเดลแยก
          </button>
          <button type="button" className={`ind-pill${showVolume ? " is-on" : ""}`} aria-pressed={showVolume} onClick={() => setShowVolume((v) => !v)}>
            <span className="ind-sw sw-vol" aria-hidden="true" />ปริมาณซื้อขาย
          </button>
          <button type="button" className={`ind-pill${showLrc ? " is-on" : ""}`} aria-pressed={showLrc} onClick={() => setShowLrc((v) => !v)}>
            <span className="ind-sw sw-lrc" aria-hidden="true" />LRC {resolvedLrcLen} (±2σ)
          </button>
          <div className="jc-lrc-seg" role="group" aria-label="ความยาว LRC">
            <span className="jc-lrc-lbl">LRC</span>
            {LRC_LENGTH_OPTIONS.map((opt) => (
              <button
                key={String(opt)}
                type="button"
                className={`jc-lrc-btn${lrcSetting === opt ? " is-on" : ""}`}
                aria-pressed={lrcSetting === opt}
                onClick={() => setLrcSetting(opt)}
                title={opt === "auto" ? "เลือกความยาว LRC อัตโนมัติตาม Timeframe (15m=200, 1H=150, 4H=200, 1D=150)" : `ตั้งความยาว LRC เป็น ${opt} แท่ง`}
              >
                {opt === "auto" ? "อัตโนมัติ" : opt}
              </button>
            ))}
          </div>
          <button type="button" className={`ind-pill${showEma921 ? " is-on" : ""}`} aria-pressed={showEma921} onClick={() => setShowEma921((v) => !v)}>
            <span className="ind-sw sw-ema9" aria-hidden="true" /><span className="ind-sw sw-ema21" aria-hidden="true" />EMA 9/21
          </button>
          <button type="button" className={`ind-pill${showEma2050 ? " is-on" : ""}`} aria-pressed={showEma2050} onClick={() => setShowEma2050((v) => !v)}>
            <span className="ind-sw sw-ema20" aria-hidden="true" /><span className="ind-sw sw-sma50" aria-hidden="true" />EMA 20 / SMA 50
          </button>
          <button type="button" className={`ind-pill${showRsi ? " is-on" : ""}`} aria-pressed={showRsi} onClick={() => setShowRsi((v) => !v)}>
            <span className="ind-sw sw-rsi" aria-hidden="true" />RSI 14
          </button>
          <button type="button" className={`ind-pill${showRsiDiv ? " is-on" : ""}`} aria-pressed={showRsiDiv} onClick={() => setShowRsiDiv((v) => !v)}>
            <span className="ind-sw sw-div" aria-hidden="true" />RSI กลับตัว{divCount > 0 ? ` (${divCount})` : ""}
          </button>
          <button
            type="button"
            className={`ind-pill${showBreakout ? " is-on" : ""}`}
            aria-pressed={showBreakout}
            onClick={() => setShowBreakout((v) => !v)}
            title="สัญญาณทะลุแนวต้าน / หลุดแนวรับ 20 แท่ง พร้อมเส้นระดับราคาและวอลุ่มยืนยัน"
          >
            <span className="ind-sw sw-bo" aria-hidden="true" />ทะลุแนวต้าน / หลุดแนวรับ{boCount > 0 ? ` (${boCount})` : ""}
          </button>
        </div>
        <span className="jc-hint">
          {loadingOlder
            ? `กำลังโหลดอดีตเพิ่ม… (มี ${barCount.toLocaleString("en-US")} แท่ง)`
            : barCount > 0
              ? `ย้อนหลัง ${barCount.toLocaleString("en-US")} แท่ง${hasMoreHistory ? " · เลื่อนซ้ายโหลดเพิ่มอัตโนมัติ" : " (ครบทั้งหมด)"} · เวลาไทย (UTC+7)`
              : "เวลาไทย (UTC+7)"}
        </span>
      </div>

      <main className="jc-workspace" ref={workspaceRef}>
        {topPanels.length > 0 && (
          <div className="dock-slot is-top">
            <div
              className="dock-slot-item is-h"
              style={{ height: `${Math.max(...topPanels.map((id) => panels[id].size))}px` }}
            >
              <div className="dock-slot-stack is-row">
                {topPanels.map((id) => renderDockPanel(id))}
              </div>
              <div
                className="jc-splitter is-h"
                role="separator"
                aria-orientation="horizontal"
                aria-label="ลากปรับความสูงแผงด้านบน"
                title="กดค้างแล้วลากขึ้น-ลงเพื่อปรับความสูง · ดับเบิลคลิกคืนค่าเริ่มต้น"
                onMouseDown={(e) => startSlotSplitterResize(topPanels, "top", e)}
                onDoubleClick={() => topPanels.forEach((id) => handleChangeDock(id, "top"))}
              />
            </div>
          </div>
        )}

        <div className="jc-ws-mid">
          {renderSideSlot("left", leftPanels)}

          <div className="jc-chart-col" ref={chartColRef}>
            <ChartHud
              latest={latest}
              latestDiv={latestDiv}
              latestBo={latestBo}
              precision={precision}
              forecastAnchorPrice={forecast?.anchorPrice ?? null}
              showLrc={showLrc}
              showEma921={showEma921}
              showEma2050={showEma2050}
              showRsi={showRsi}
              showRsiDiv={showRsiDiv}
              showBreakout={showBreakout}
              hudUpdaterRef={hudUpdaterRef}
            />

            <div ref={stageRef} className="jc-stage" />

            {paneMetrics.map((m, idx) => {
              const showControls = paneMetrics.length > 1 || (showVolume && volumeMerged) || (showRsi && rsiMerged);
              if (!showControls || m.height < 26) return null;
              const label = m.id === "price" ? "ราคา" : m.id === "volume" ? "ปริมาณซื้อขาย" : "RSI 14";
              return (
                <div
                  key={m.id}
                  className="pane-ctrl"
                  style={{ top: `${Math.round(m.top + 6)}px` }}
                  role="group"
                  aria-label={`จัดการช่อง ${label}`}
                >
                  <span className="pane-ctrl-lbl">{label}</span>
                  {m.id === "price" && showVolume && volumeMerged && (
                    <button
                      type="button"
                      className="pane-ctrl-btn is-merge"
                      onClick={() => setVolumeMerged(false)}
                      title="แยกปริมาณซื้อขายออกเป็นช่องปรับความสูงอิสระ"
                    >
                      แยกวอลุ่ม ⊞
                    </button>
                  )}
                  {m.id === "price" && showRsi && rsiMerged && (
                    <button
                      type="button"
                      className="pane-ctrl-btn is-merge"
                      onClick={() => setRsiMerged(false)}
                      title="แยก RSI 14 ออกเป็นช่องปรับความสูงอิสระ"
                    >
                      แยก RSI ⊞
                    </button>
                  )}
                  {m.id !== "price" && (
                    <button
                      type="button"
                      className="pane-ctrl-btn is-merge"
                      onClick={() => (m.id === "volume" ? setVolumeMerged(true) : setRsiMerged(true))}
                      title={`รวม ${label} เข้ากับกราฟราคา`}
                    >
                      ⊟ รวม
                    </button>
                  )}
                  {paneMetrics.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="pane-ctrl-btn"
                        disabled={idx === 0}
                        onClick={() => handleMovePane(m.id, "up")}
                        title={`เลื่อน ${label} ขึ้น`}
                        aria-label={`เลื่อน ${label} ขึ้น`}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        className="pane-ctrl-btn"
                        disabled={idx === paneMetrics.length - 1}
                        onClick={() => handleMovePane(m.id, "down")}
                        title={`เลื่อน ${label} ลง`}
                        aria-label={`เลื่อน ${label} ลง`}
                      >
                        ▼
                      </button>
                    </>
                  )}
                  {m.id !== "price" && (
                    <button
                      type="button"
                      className="pane-ctrl-btn is-close"
                      onClick={() => (m.id === "volume" ? setShowVolume(false) : setShowRsi(false))}
                      title={`ซ่อนช่อง ${label}`}
                      aria-label={`ซ่อนช่อง ${label}`}
                    >
                      ✕
                    </button>
                  )}
                </div>
              );
            })}

            {loading && (
              <div className="chart-overlay" role="status">
                <RadarSweep />
                <span className="chart-overlay-txt">
                  <span className="spin" aria-hidden="true" /> กำลังโหลดกราฟ {coin}/USDT ({TF_LABELS[interval]})…
                </span>
              </div>
            )}
            {!loading && error && (
              <div className="chart-overlay is-err" role="alert">
                <span className="chart-overlay-txt">{error}</span>
                <button type="button" className="btn btn-sm btn-gold" onClick={() => void fetchKlines(true, true)}>ลองใหม่</button>
              </div>
            )}
          </div>

          {renderSideSlot("right", rightPanels)}
        </div>

        {bottomPanels.length > 0 && (
          <div className="dock-slot is-bottom">
            <div
              className="dock-slot-item is-h"
              style={{ height: `${Math.max(...bottomPanels.map((id) => panels[id].size))}px` }}
            >
              <div
                className="jc-splitter is-h"
                role="separator"
                aria-orientation="horizontal"
                aria-label="ลากปรับความสูงแผงด้านล่าง"
                title="กดค้างแล้วลากขึ้น-ลงเพื่อปรับความสูง · ดับเบิลคลิกคืนค่าเริ่มต้น"
                onMouseDown={(e) => startSlotSplitterResize(bottomPanels, "bottom", e)}
                onDoubleClick={() => bottomPanels.forEach((id) => handleChangeDock(id, "bottom"))}
              />
              <div className="dock-slot-stack is-row">
                {bottomPanels.map((id) => renderDockPanel(id))}
              </div>
            </div>
          </div>
        )}

        {floatPanels.map((id) => renderDockPanel(id))}

        {dragZone && (
          <div
            className="dock-overlay"
            style={{ "--drop-side-w": `${dropSideW}px` } as React.CSSProperties}
            aria-hidden="true"
          >
            <div className={`dock-zone is-left${dragZone.zone === "left" ? " is-hot" : ""}`}>◧ ยึดซ้าย</div>
            <div className={`dock-zone is-right${dragZone.zone === "right" ? " is-hot" : ""}`}>◨ ยึดขวา</div>
            <div className={`dock-zone is-top${dragZone.zone === "top" ? " is-hot" : ""}`}>⬒ ยึดบน</div>
            <div className={`dock-zone is-bottom${dragZone.zone === "bottom" ? " is-hot" : ""}`}>⬓ ยึดล่าง</div>
            <div className={`dock-zone is-float${dragZone.zone === "float" ? " is-hot" : ""}`}>❐ ปล่อยเพื่อลอยอิสระ</div>
          </div>
        )}
      </main>
    </div>
  );
}
