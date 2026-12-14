"use client";

import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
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
import { AnimatedPrice, BrandEmblem, LiveTelemetry, RadarSweep, SplitFlap, type MotionTone } from "./MotionWidgets";
import { ThemeToggle } from "./ThemeToggle";
import { FontSizeControl } from "./FontSizeControl";
import { FONT_SCALE_EVENT, readDocumentFontScale } from "@/lib/fontScale";
import {
  CandleCloseCountdown,
  DerivativesStrip,
  FundingCountdownChip,
  MarketRegimeStrip,
  type MarketRegimeData,
  type SymbolDerivativesData,
} from "./CryptoTopWidgets";
import { RiskPlannerPopover, type RiskPlanState } from "./RiskPlannerPopover";
import { AlertsDrawer, type NewPriceAlertInput } from "./AlertsDrawer";
import { PERF_PROFILES, startAdaptivePerfMonitor, type PerfTier } from "@/lib/perfTier";
import { applyLivePriceToCandles, patchClientSymbolsWithLivePrices } from "@/lib/liveTickerOverlay";
import {
  calcCvdSeries,
  calcRiskPlan,
  type CvdDivergence,
  type CvdPoint,
} from "@/lib/cryptoIndicators";
import { VpvrPrimitive } from "@/lib/vpvrPrimitive";
import { RiskPlannerPrimitive, type RiskHandleKind } from "@/lib/riskPlannerPrimitive";
import {
  addPriceAlert,
  clearTriggeredAlerts,
  evaluateAlerts,
  loadPriceAlerts,
  playAlertChime,
  removePriceAlert,
  requestAlertNotificationPermission,
  savePriceAlerts,
  sendAlertNotification,
  type PriceAlert,
} from "@/lib/priceAlerts";
import {
  buildFiboSet,
  detectAutoFiboAnchor,
  FIBO_LOOKBACK_OPTIONS,
  resolveFiboLookback,
  summarizeFiboZone,
  type FiboLookbackSetting,
  type FiboSet,
} from "@/lib/fibonacci";
import { FiboOverlayPrimitive } from "@/lib/fiboOverlayPrimitive";
import {
  clampDockSize,
  clearWorkspaceState,
  createDefaultWorkspaceState,
  DEFAULT_FAVORITES,
  DEFAULT_PANE_ORDER,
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
  type SavedFiboAnchor,
  type ScannerFilter,
  type ScannerSortKey,
  type SideGroupMode,
  type SortDir,
  type WorkspaceMarket,
} from "@/lib/workspaceState";
import {
  getChartLayoutPreset,
  ensureChartSlots,
  swapChartSlots,
  type ChartSyncOptions,
  type ChartSlotState,
} from "@/lib/chartLayouts";
import { LayoutPresetIcon, LayoutMenuPopover, layoutPresetName } from "./LayoutMenuPopover";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { useI18n } from "./LanguageProvider";
import { formatBkkCrosshair, formatBkkTick, formatRelativeTime, type I18nKey } from "@/lib/i18n";
import { MultiChartGrid } from "./MultiChartGrid";
import {
  calcReplayVisibleRange,
  replayIntervalMs,
  createInitialReplayPaper,
  openReplayPosition,
  closeReplayPosition,
  type ReplaySpeed,
  type ReplayPaperState,
} from "@/lib/barReplay";
import { ReplayOverlayPrimitive } from "@/lib/replayOverlayPrimitive";
import { ReplayBar } from "./ReplayBar";

const TF_LABELS: Record<KlineInterval, string> = { "5m": "5m", "15m": "15m", "1h": "1H", "4h": "4H", "1d": "1D" };
const MARKET_LABELS: Record<WorkspaceMarket, string> = { um_futures: "Futures", spot: "Spot", alpha: "Alpha" };
const MARKET_OPTIONS: readonly WorkspaceMarket[] = ["um_futures", "spot", "alpha"];
const LIVE_PRICE_POLL_MS = 3_000;
const REFRESH_MS = 15_000;
const SYMBOLS_REFRESH_MS = 20_000;
const REGIME_REFRESH_MS = 60_000;
const DERIVATIVES_REFRESH_MS = 25_000;
const DERIVATIVES_CACHE_TTL_MS = 20_000;
const SYMBOLS_CACHE_KEY_PREFIX = "jc_symbols_cache_v2";
const symbolsCacheKey = (m: WorkspaceMarket) => `${SYMBOLS_CACHE_KEY_PREFIX}_${m}`;
const SYMBOLS_CLIENT_MAX_AGE_MS = 1_800_000;
const SYMBOLS_CLIENT_MIN_GAP_MS = 5_000;
const SCANNER_COL_STORAGE_KEY = "jc_col_pct_v1_market_scanner_9col";
const LEGACY_SCANNER_COL_STORAGE_KEY = "jc_col_pct_v1_market_scanner_8col";
const LAYOUT_CACHE_REV_KEY = "jc_layout_rev";
const CURRENT_LAYOUT_CACHE_REV = "2026-12-01-pro2";
const VISITOR_STORAGE_KEY = "jc_vid_v1";
const VISITOR_POLL_MS = 60_000;
const MAX_CLIENT_KLINE_CACHE = 32;
const CLIENT_KLINE_FRESH_MS: Record<KlineInterval, number> = {
  "5m": 5_000,
  "15m": 8_000,
  "1h": 12_000,
  "4h": 20_000,
  "1d": 30_000,
};
function formatBkkHms(ms: number, intlLocale: string): string {
  return new Intl.DateTimeFormat(intlLocale, {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

/** รหัสสัญญาณจาก backend → คีย์พจนานุกรม (labelTh ของ backend ใช้เป็น fallback เท่านั้น) */
const DIV_SIG_KEY: Record<string, I18nKey> = {
  bull: "sig.rsiBull",
  h_bull: "sig.rsiHiddenBull",
  bear: "sig.rsiBear",
  h_bear: "sig.rsiHiddenBear",
};
function breakoutSigKey(kind: string, strong: boolean): I18nKey {
  if (kind === "breakout") return strong ? "sig.breakoutStrong" : "sig.breakout";
  return strong ? "sig.breakdownStrong" : "sig.breakdown";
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
  fiboAnchor: string;
  fiboEdge: string;
  fiboRetrace: string;
  fiboMid: string;
  fiboGold: string;
  fiboExt: string;
  cvdLine: string;
  cvdUp: string;
  cvdDown: string;
  cvdZero: string;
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
    fiboAnchor: "rgba(247, 198, 49, 0.70)",
    fiboEdge: "rgba(148, 163, 184, 0.62)",
    fiboRetrace: "rgba(56, 189, 248, 0.65)",
    fiboMid: "rgba(167, 139, 250, 0.72)",
    fiboGold: "#f7c631",
    fiboExt: "rgba(45, 212, 191, 0.68)",
    cvdLine: "#38bdf8",
    cvdUp: "rgba(38, 214, 135, 0.56)",
    cvdDown: "rgba(242, 85, 107, 0.56)",
    cvdZero: "rgba(148, 163, 184, 0.32)",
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
    fiboAnchor: "rgba(0, 71, 171, 0.65)",
    fiboEdge: "rgba(71, 85, 105, 0.58)",
    fiboRetrace: "rgba(2, 132, 199, 0.62)",
    fiboMid: "rgba(109, 40, 217, 0.68)",
    fiboGold: "#0047ab",
    fiboExt: "rgba(13, 148, 136, 0.65)",
    cvdLine: "#0047ab",
    cvdUp: "rgba(7, 133, 76, 0.50)",
    cvdDown: "rgba(207, 38, 59, 0.50)",
    cvdZero: "rgba(71, 85, 105, 0.28)",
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
  cvdPoints: CvdPoint[];
  cvdDivs: CvdDivergence[];
  byTime: Map<number, HudBar>;
  latest: HudBar | null;
}

function seedDefaultRiskPlan(
  candles: readonly Candle[],
  precision: number,
  side: "long" | "short" = "long",
): RiskPlanState | null {
  if (!candles || candles.length === 0) return null;
  const entry = candles[candles.length - 1].close;
  if (!Number.isFinite(entry) || entry <= 0) return null;
  const slice = candles.slice(-15);
  let trSum = 0;
  let trCount = 0;
  for (let i = 1; i < slice.length; i++) {
    const cur = slice[i];
    const prev = slice[i - 1];
    const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    if (Number.isFinite(tr) && tr > 0) {
      trSum += tr;
      trCount += 1;
    }
  }
  const atr = trCount > 0 ? trSum / trCount : 0;
  const rawRisk = atr > 0 ? atr * 1.5 : entry * 0.02;
  const riskDist = Math.max(entry * 0.004, Math.min(entry * 0.08, rawRisk));
  const dp = Math.min(8, Math.max(0, precision + 1));
  const roundPx = (v: number) => Number(v.toFixed(dp));
  const stopLoss = roundPx(side === "long" ? Math.max(entry * 0.0001, entry - riskDist) : entry + riskDist);
  const takeProfit = roundPx(side === "long" ? entry + riskDist * 2 : Math.max(entry * 0.0001, entry - riskDist * 2));
  return {
    side,
    entry: roundPx(entry),
    stopLoss,
    takeProfit,
    leverage: 10,
    marginUsd: 100,
  };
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
  const cvdRes = calcCvdSeries(candles);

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
      // Project closed-bar regression line 1 step forward onto the forming candle
      lm = lrc.endMid - lrc.slopeTv;
      lu = lm + lrc.upperMult * lrc.stdDev;
      ll = lm - lrc.lowerMult * lrc.stdDev;
      lrcUpper.push({ time: t, value: lu });
      lrcMid.push({ time: t, value: lm });
      lrcLower.push({ time: t, value: ll });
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
    cvdPoints: cvdRes.points,
    cvdDivs: cvdRes.divergences,
    byTime,
    latest,
  };
}

function chartThemeOptions(mode: ThemeMode, intlLocale: string) {
  const p = PALETTE[mode];
  return {
    layout: {
      background: { type: ColorType.Solid, color: p.bg },
      textColor: p.text,
      fontFamily: 'var(--mono), "JetBrains Mono", Consolas, monospace',
      fontSize: Math.round(11 * readDocumentFontScale()),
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

function findReplayCutIndex(candles: readonly Candle[], targetTime: number): number {
  const n = candles.length;
  if (n === 0) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < targetTime) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(candles[lo - 1].time - targetTime) <= Math.abs(candles[lo].time - targetTime)) {
    return lo - 1;
  }
  return lo;
}

function resolveSlotsForMarket(
  existing: readonly ChartSlotState[],
  count: number,
  fallbackSymbol: string,
  fallbackInterval: KlineInterval,
  marketSymbols: readonly string[],
): ChartSlotState[] {
  if (marketSymbols.length === 0) {
    return ensureChartSlots(existing, count, fallbackSymbol, fallbackInterval);
  }
  const validSet = new Set(marketSymbols);
  const safeFallback = validSet.has(fallbackSymbol) ? fallbackSymbol : marketSymbols[0];
  const used = new Set<string>();
  for (const s of existing) {
    if (validSet.has(s.symbol)) used.add(s.symbol);
  }
  const cleaned = existing.map((slot) => {
    if (validSet.has(slot.symbol)) return slot;
    const replacement = marketSymbols.find((sym) => !used.has(sym)) ?? safeFallback;
    used.add(replacement);
    return { ...slot, symbol: replacement };
  });
  return ensureChartSlots(cleaned, count, safeFallback, fallbackInterval, marketSymbols);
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
  fiboAnchorSeries: ISeriesApi<"Line">;
  fiboLines: IPriceLine[];
  fiboOverlay: FiboOverlayPrimitive;
  vpvrPrimitive: VpvrPrimitive;
  riskPrimitive: RiskPlannerPrimitive;
  replayOverlay: ReplayOverlayPrimitive;
  rsi: ISeriesApi<"Line"> | null;
  rsiIsOverlay: boolean;
  rsiMarkers: ISeriesMarkersPluginApi<Time> | null;
  rsiLines: IPriceLine[];
  cvdHist: ISeriesApi<"Histogram"> | null;
  cvdLine: ISeriesApi<"Line"> | null;
  cvdMarkers: ISeriesMarkersPluginApi<Time> | null;
  cvdZeroLine: IPriceLine | null;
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
  /** split-flap reset context: switching coins lands every digit calmly instead of faking a flip */
  symbol: string;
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
  showFibo: boolean;
  activeFibo: FiboSet | null;
  hudUpdaterRef: RefObject<((bar: HudBar | null, fc: ForecastPoint | null) => void) | null>;
}

const ChartHud = memo(function ChartHud({
  symbol,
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
  showFibo,
  activeFibo,
  hudUpdaterRef,
}: ChartHudProps) {
  const [hoverBar, setHoverBar] = useState<HudBar | null>(null);
  const [hoverForecast, setHoverForecast] = useState<ForecastPoint | null>(null);
  const { t, intlLocale } = useI18n();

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
          <span className="hud-fc-tag">{t("hud.forecastTag", { n: hoverForecast.step })}</span>
          <span className="hud-t">{formatBkkCrosshair(hoverForecast.time, intlLocale)}</span>
          <span>{t("hud.median")} <b className="gold mono">{formatChartPrice(hoverForecast.median, precision)}</b></span>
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

  const fiboSummary = showFibo ? summarizeFiboZone(activeFibo, activeBar.close) : null;

  return (
    <div className="chart-hud" aria-live="off">
      <div className="hud-row">
        <span className="hud-t">{formatBkkCrosshair(activeBar.time, intlLocale)}</span>
        <span>{t("hud.open")} <b className="mono">{formatChartPrice(activeBar.open, precision)}</b></span>
        <span>{t("hud.high")} <b className="mono">{formatChartPrice(activeBar.high, precision)}</b></span>
        <span>{t("hud.low")} <b className="mono">{formatChartPrice(activeBar.low, precision)}</b></span>
        <span>
          {t("hud.close")}{" "}
          {!hoverBar ? (
            <AnimatedPrice
              value={activeBar.close}
              format={(v) => formatChartPrice(v, precision)}
              className={`mono ${activeBar.pct >= 0 ? "pos" : "neg"}`}
              flashClassName="is-small"
              duration={300}
              resetKey={symbol}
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
            resetKey={symbol}
          />
        ) : (
          <span className={`mono ${activeBar.pct >= 0 ? "pos" : "neg"}`}>{pctStr}</span>
        )}
        <span>{t("hud.volume")} <b className="mono">{formatVolume(activeBar.volume)}</b></span>
      </div>
      <div className="hud-row hud-inds">
        {showLrc && activeBar.lrcMid !== null && (
          <>
            <span className="hud-lrc-up">{t("hud.lrcUpper")} <b>{formatChartPrice(activeBar.lrcUpper, precision)}</b></span>
            <span className="hud-lrc-mid">{t("hud.lrcMid")} <b>{formatChartPrice(activeBar.lrcMid, precision)}</b></span>
            <span className="hud-lrc-lo">{t("hud.lrcLower")} <b>{formatChartPrice(activeBar.lrcLower, precision)}</b></span>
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
          <span className="gold" title={t("hud.signalAt", { time: formatBkkCrosshair(activeDiv.endTime, intlLocale) })}>
            {t("hud.latest")}: {DIV_SIG_KEY[activeDiv.kind] ? t(DIV_SIG_KEY[activeDiv.kind]) : activeDiv.labelTh}
          </span>
        )}
        {showBreakout && activeBo && (
          <span
            className={`hud-bo ${activeBo.kind === "breakout" ? "is-bo" : "is-bd"}`}
            title={t("hud.signalAt", { time: formatBkkCrosshair(activeBo.time, intlLocale) })}
          >
            {activeBo.kind === "breakout" ? "▲" : "▼"} {t("hud.latest")}: {t(breakoutSigKey(activeBo.kind, activeBo.strong))} ({t("hud.volTimes", { n: activeBo.volRatio.toFixed(1) })})
          </span>
        )}
        {showFibo && fiboSummary && (
          <span
            className="hud-fibo"
            title={t("hud.fiboTitle", { mode: activeFibo?.anchor.mode === "manual" ? t("tg.fiboManual") : t("hud.fiboAuto") })}
          >
            Fibo ({activeFibo?.anchor.mode === "manual" ? t("tg.fiboManual") : activeFibo?.direction === "up" ? t("common.up") : t("common.down")})
            {fiboSummary.goldenPrice !== null && (
              <> 61.8% <b>{formatChartPrice(fiboSummary.goldenPrice, precision)}</b></>
            )}
            {" · "}{t("hud.nearest")} <b>{fiboSummary.nearest.label}</b> ({fiboSummary.distPct >= 0 ? "+" : ""}{fiboSummary.distPct.toFixed(1)}%)
          </span>
        )}
      </div>
    </div>
  );
});

export function TradingForecastApp() {
  const { t, locale, intlLocale } = useI18n();
  // callback ที่ใช้ deps [] อ่านภาษาปัจจุบันผ่าน ref เพื่อไม่ให้ข้อความค้างเป็นภาษาเก่า
  const tRef = useRef(t);
  const intlLocaleRef = useRef(intlLocale);
  useEffect(() => {
    tRef.current = t;
    intlLocaleRef.current = intlLocale;
  }, [t, intlLocale]);
  const initialDefaults = useMemo(() => createDefaultWorkspaceState(), []);
  const [hydrated, setHydrated] = useState(false);
  const [market, setMarket] = useState<WorkspaceMarket>(initialDefaults.market);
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
  const [showCvd, setShowCvd] = useState(initialDefaults.showCvd);
  const [showVpvr, setShowVpvr] = useState(initialDefaults.showVpvr);
  const [showRiskPlan, setShowRiskPlan] = useState(initialDefaults.showRiskPlan);
  const [riskPopoverOpen, setRiskPopoverOpen] = useState(false);
  const [riskPlans, setRiskPlans] = useState<Record<string, RiskPlanState>>({});
  const [showFibo, setShowFibo] = useState(initialDefaults.showFibo);
  const [fiboLookback, setFiboLookback] = useState<FiboLookbackSetting>(initialDefaults.fiboLookback);
  const [showFiboExt, setShowFiboExt] = useState(initialDefaults.showFiboExt);
  const [showFiboBg, setShowFiboBg] = useState(initialDefaults.showFiboBg);
  const [manualFibos, setManualFibos] = useState<Record<string, SavedFiboAnchor>>(initialDefaults.manualFibos);
  const [fiboDrawMode, setFiboDrawMode] = useState<"idle" | "pickA" | "pickB">("idle");
  const [fiboDraftA, setFiboDraftA] = useState<{ time: number; price: number } | null>(null);
  const [activeFibo, setActiveFibo] = useState<FiboSet | null>(null);
  const [volumeMerged, setVolumeMerged] = useState(initialDefaults.volumeMerged);
  const [rsiMerged, setRsiMerged] = useState(initialDefaults.rsiMerged);
  const [paneOrder, setPaneOrder] = useState<ChartPaneId[]>(initialDefaults.paneOrder);
  const [paneWeights, setPaneWeights] = useState<ChartPaneWeights>(initialDefaults.paneWeights);
  const [paneMetrics, setPaneMetrics] = useState<{ id: ChartPaneId; top: number; height: number }[]>([]);
  const [chartLayoutId, setChartLayoutId] = useState<string>(initialDefaults.chartLayoutId);
  const [chartSync, setChartSync] = useState<ChartSyncOptions>(initialDefaults.chartSync);
  const [chartSlots, setChartSlots] = useState<ChartSlotState[]>(initialDefaults.chartSlots);
  const [activeSlotIndex, setActiveSlotIndex] = useState<number>(0);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);

  const [replayMode, setReplayMode] = useState<"idle" | "pick" | "ready">("idle");
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>(1);
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayTotalBars, setReplayTotalBars] = useState(0);
  const [replayPaper, setReplayPaper] = useState<ReplayPaperState>(() => createInitialReplayPaper(10_000));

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
  const [restoredNotice, setRestoredNotice] = useState<{ kind: "restored"; coin: string; tf: string } | { kind: "reset" } | null>(null);

  const [symbols, setSymbols] = useState<SymbolTickerItem[]>([]);
  const [symbolsLoading, setSymbolsLoading] = useState(true);
  const symbolsRef = useRef<SymbolTickerItem[]>([]);
  symbolsRef.current = symbols;
  const symbolsCountRef = useRef(0);
  symbolsCountRef.current = symbols.length;
  const symbolsEtagMapRef = useRef<Map<WorkspaceMarket, string | null>>(new Map());
  const symbolsFetchedAtMapRef = useRef<Map<WorkspaceMarket, number>>(new Map());
  const symbolsMemoryCacheRef = useRef<Map<WorkspaceMarket, SymbolTickerItem[]>>(new Map());
  const livePriceEtagRef = useRef<string | null>(null);
  const livePriceInflightRef = useRef(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [cacheTag, setCacheTag] = useState<string>("CACHE");
  const [lastSyncMs, setLastSyncMs] = useState<number | null>(null);
  const [todayVisitors, setTodayVisitors] = useState<number | null>(null);
  const [perfTier, setPerfTier] = useState<PerfTier>("balanced");
  const [liveFps, setLiveFps] = useState<number | null>(null);
  const perfTierRef = useRef<PerfTier>("balanced");

  const [regime, setRegime] = useState<MarketRegimeData | null>(null);
  const regimeFetchedAtRef = useRef<number>(0);
  const [derivativesData, setDerivativesData] = useState<SymbolDerivativesData | null>(null);
  const [derivativesLoading, setDerivativesLoading] = useState(false);
  const derivCacheRef = useRef<Map<string, { data: SymbolDerivativesData; fetchedAt: number }>>(new Map());

  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const alertsRef = useRef<PriceAlert[]>([]);
  alertsRef.current = alerts;
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alertToast, setAlertToast] = useState<string | null>(null);
  const alertsWrapRef = useRef<HTMLDivElement>(null);
  const alertToastTimerRef = useRef<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreHistory, setHasMoreHistory] = useState(true);
  const [error, setError] = useState<{ symbol: string; tf: string } | null>(null);
  const [latest, setLatest] = useState<HudBar | null>(null);
  const [precision, setPrecision] = useState(2);
  const [divCount, setDivCount] = useState(0);
  const [cvdDivCount, setCvdDivCount] = useState(0);
  const [boCount, setBoCount] = useState(0);
  const [latestDiv, setLatestDiv] = useState<RsiDivergence | null>(null);
  const [latestBo, setLatestBo] = useState<BreakoutSignal | null>(null);
  const [barCount, setBarCount] = useState(0);
  const [forecast, setForecast] = useState<ForecastResult | null>(null);

  const workspaceRef = useRef<HTMLDivElement>(null);
  const chartColRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pickerWrapRef = useRef<HTMLDivElement>(null);
  const layoutWrapRef = useRef<HTMLDivElement>(null);
  const isPanningRef = useRef(false);
  const pendingLoadOlderRef = useRef(false);
  const hudUpdaterRef = useRef<((bar: HudBar | null, fc: ForecastPoint | null) => void) | null>(null);
  const refs = useRef<ChartRefs | null>(null);
  const dataRef = useRef<ComputedData | null>(null);
  const dataMetaRef = useRef<{ symbol: string; interval: KlineInterval; market: WorkspaceMarket } | null>(null);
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

  const marketRef = useRef<WorkspaceMarket>(market);
  marketRef.current = market;
  const symbolRef = useRef(symbol);
  symbolRef.current = symbol;
  const intervalRef = useRef(interval);
  intervalRef.current = interval;
  const precisionRef = useRef(precision);
  precisionRef.current = precision;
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
  const showCvdRef = useRef(showCvd);
  showCvdRef.current = showCvd;
  const showVpvrRef = useRef(showVpvr);
  showVpvrRef.current = showVpvr;
  const showRiskPlanRef = useRef(showRiskPlan);
  showRiskPlanRef.current = showRiskPlan;
  const draggingRiskHandleRef = useRef<RiskHandleKind | null>(null);
  const showFiboRef = useRef(showFibo);
  showFiboRef.current = showFibo;
  const fiboLookbackRef = useRef(fiboLookback);
  fiboLookbackRef.current = fiboLookback;
  const showFiboExtRef = useRef(showFiboExt);
  showFiboExtRef.current = showFiboExt;
  const showFiboBgRef = useRef(showFiboBg);
  showFiboBgRef.current = showFiboBg;
  const manualFibosRef = useRef(manualFibos);
  manualFibosRef.current = manualFibos;
  const fiboDrawModeRef = useRef(fiboDrawMode);
  fiboDrawModeRef.current = fiboDrawMode;
  const fiboDraftARef = useRef(fiboDraftA);
  fiboDraftARef.current = fiboDraftA;
  const volumeMergedRef = useRef(volumeMerged);
  volumeMergedRef.current = volumeMerged;
  const rsiMergedRef = useRef(rsiMerged);
  rsiMergedRef.current = rsiMerged;
  const paneOrderRef = useRef(paneOrder);
  paneOrderRef.current = paneOrder;
  const paneWeightsRef = useRef(paneWeights);
  paneWeightsRef.current = paneWeights;
  const replayModeRef = useRef<"idle" | "pick" | "ready">("idle");
  replayModeRef.current = replayMode;
  const replayIndexRef = useRef(0);
  replayIndexRef.current = replayIndex;
  const replayPaperRef = useRef<ReplayPaperState>(replayPaper);
  replayPaperRef.current = replayPaper;
  const masterReplayCandlesRef = useRef<Candle[]>([]);
  const commitReplayCutRef = useRef<(idx: number) => void>(() => {});
  /** Last applied replay bar index → lets the replay effect auto-scroll the window left on Play/Step. */
  const prevReplayIdxRef = useRef<number | null>(null);

  const coin = coinFromSymbol(symbol);
  const isCurrentFav = useMemo(() => favorites.some((f) => f.toUpperCase() === symbol.toUpperCase()), [favorites, symbol]);

  const riskPlanKey = `${market}|${symbol}`;
  const activeRiskPlan = useMemo(
    () => (showRiskPlan ? (riskPlans[riskPlanKey] ?? null) : null),
    [showRiskPlan, riskPlans, riskPlanKey],
  );
  const activeRiskPlanRef = useRef<RiskPlanState | null>(null);
  activeRiskPlanRef.current = activeRiskPlan;
  const activeFiboRef = useRef<FiboSet | null>(null);
  activeFiboRef.current = activeFibo;
  const riskMetrics = useMemo(
    () => (activeRiskPlan ? calcRiskPlan(activeRiskPlan) : null),
    [activeRiskPlan],
  );

  const applySavedWorkspace = useCallback((saved: ReturnType<typeof loadWorkspaceState>) => {
    setMarket(saved.market);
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
    setShowCvd(saved.showCvd);
    setShowVpvr(saved.showVpvr);
    setShowRiskPlan(saved.showRiskPlan);
    setShowFibo(saved.showFibo);
    setFiboLookback(saved.fiboLookback);
    setShowFiboExt(saved.showFiboExt);
    setShowFiboBg(saved.showFiboBg);
    setManualFibos(saved.manualFibos);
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
    setChartLayoutId(saved.chartLayoutId);
    setChartSync(saved.chartSync);
    setChartSlots(saved.chartSlots);
    nextZRef.current = Math.max(45, saved.panels.forecast.zIndex, saved.panels.scanner.zIndex) + 1;
    if (saved.chartView) savedChartViewRef.current = saved.chartView;
  }, []);

  // Hydrate full persisted workspace once on mount + sync across tabs
  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_SCANNER_COL_STORAGE_KEY);
      window.localStorage.removeItem(SYMBOLS_CACHE_KEY_PREFIX);
      if (window.localStorage.getItem(LAYOUT_CACHE_REV_KEY) !== CURRENT_LAYOUT_CACHE_REV) {
        window.localStorage.removeItem(SCANNER_COL_STORAGE_KEY);
        window.localStorage.removeItem("jc_risk_pop_pos_v1");
        for (const m of MARKET_OPTIONS) {
          window.localStorage.removeItem(symbolsCacheKey(m));
          window.sessionStorage.removeItem(symbolsCacheKey(m));
        }
        window.localStorage.setItem(LAYOUT_CACHE_REV_KEY, CURRENT_LAYOUT_CACHE_REV);
      }
    } catch {
      /* private mode / quota */
    }
    const saved = loadWorkspaceState();
    applySavedWorkspace(saved);
    if (saved.updatedAt > 0) {
      setRestoredNotice({ kind: "restored", coin: coinFromSymbol(saved.symbol), tf: TF_LABELS[saved.interval] });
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
      market,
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
      showCvd,
      showVpvr,
      showRiskPlan,
      showFibo,
      fiboLookback,
      showFiboExt,
      showFiboBg,
      manualFibos,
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
      chartLayoutId,
      chartSync,
      chartSlots,
      updatedAt: Date.now(),
    });
  }, [
    hydrated,
    market,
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
    showCvd,
    showVpvr,
    showRiskPlan,
    showFibo,
    fiboLookback,
    showFiboExt,
    showFiboBg,
    manualFibos,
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
    chartLayoutId,
    chartSync,
    chartSlots,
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

  // Fetch symbol directory per market with instant localStorage SWR + ETag 304 + min-gap throttle
  const fetchSymbols = useCallback(async (forceFresh = false, targetMarket: WorkspaceMarket = marketRef.current) => {
    const now = Date.now();
    const lastFetched = symbolsFetchedAtMapRef.current.get(targetMarket) ?? 0;
    const memCached = symbolsMemoryCacheRef.current.get(targetMarket);
    if (
      !forceFresh
      && memCached
      && memCached.length > 0
      && lastFetched > 0
      && now - lastFetched < SYMBOLS_CLIENT_MIN_GAP_MS
    ) {
      return;
    }
    try {
      const url = `/api/symbols?market=${targetMarket}${forceFresh ? "&fresh=1" : ""}`;
      const headers: Record<string, string> = {};
      const curEtag = symbolsEtagMapRef.current.get(targetMarket);
      if (!forceFresh && curEtag) {
        headers["If-None-Match"] = curEtag;
      }
      const res = await fetch(url, {
        cache: forceFresh ? "no-store" : "default",
        headers,
      });
      if (res.status === 304) {
        const syncedAt = Date.now();
        symbolsFetchedAtMapRef.current.set(targetMarket, syncedAt);
        if (marketRef.current === targetMarket) {
          setLastSyncMs(syncedAt);
        }
        try {
          const cacheKey = symbolsCacheKey(targetMarket);
          const raw = window.localStorage.getItem(cacheKey);
          if (raw) {
            const cur = JSON.parse(raw) as { symbols?: SymbolTickerItem[]; etag?: string | null };
            if (Array.isArray(cur.symbols)) {
              window.localStorage.setItem(
                cacheKey,
                JSON.stringify({ updatedAt: syncedAt, etag: curEtag ?? null, symbols: cur.symbols }),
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
        symbolsEtagMapRef.current.set(targetMarket, etag);
        symbolsFetchedAtMapRef.current.set(targetMarket, storedAt);
        symbolsMemoryCacheRef.current.set(targetMarket, json.symbols);
        if (marketRef.current === targetMarket) {
          setLastSyncMs(storedAt);
          setSymbols(json.symbols);
          if (json.symbols.length > 0 && !json.symbols.some((s) => s.symbol === symbolRef.current)) {
            const preferred = json.symbols.find((s) => s.symbol === "BTCUSDT") ?? json.symbols[0];
            if (preferred) {
              savedChartViewRef.current = null;
              setSymbol(preferred.symbol);
            }
          }
        }
        const persistCache = () => {
          const cacheKey = symbolsCacheKey(targetMarket);
          const payload = JSON.stringify({ updatedAt: storedAt, etag, symbols: json.symbols });
          try {
            window.localStorage.setItem(cacheKey, payload);
          } catch {
            try {
              window.sessionStorage.setItem(cacheKey, payload);
            } catch {
              /* ignore storage quota errors */
            }
          }
        };
        if (typeof window.requestIdleCallback === "function") {
          window.requestIdleCallback(persistCache, { timeout: 1_500 });
        } else {
          window.setTimeout(persistCache, 0);
        }
      }
    } catch {
      /* non-blocking */
    } finally {
      if (marketRef.current === targetMarket) {
        setSymbolsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    let cachedAge = Infinity;
    const memList = symbolsMemoryCacheRef.current.get(market);
    if (memList && memList.length > 0) {
      cachedAge = Math.max(0, Date.now() - (symbolsFetchedAtMapRef.current.get(market) ?? 0));
      setSymbols(memList);
      setSymbolsLoading(false);
      if (!memList.some((s) => s.symbol === symbolRef.current)) {
        const preferred = memList.find((s) => s.symbol === "BTCUSDT") ?? memList[0];
        if (preferred) {
          savedChartViewRef.current = null;
          setSymbol(preferred.symbol);
        }
      }
    } else {
      let hydratedFromDisk = false;
      try {
        const cacheKey = symbolsCacheKey(market);
        const raw = window.localStorage.getItem(cacheKey) ?? window.sessionStorage.getItem(cacheKey);
        if (raw) {
          const parsed = JSON.parse(raw) as { updatedAt?: number; etag?: string | null; symbols?: SymbolTickerItem[] };
          const age = Date.now() - (parsed.updatedAt ?? 0);
          if (Array.isArray(parsed.symbols) && parsed.symbols.length > 0 && age >= 0 && age < SYMBOLS_CLIENT_MAX_AGE_MS) {
            cachedAge = age;
            hydratedFromDisk = true;
            symbolsEtagMapRef.current.set(market, typeof parsed.etag === "string" ? parsed.etag : null);
            symbolsFetchedAtMapRef.current.set(market, parsed.updatedAt ?? 0);
            symbolsMemoryCacheRef.current.set(market, parsed.symbols);
            setSymbols(parsed.symbols);
            setSymbolsLoading(false);
            if (!parsed.symbols.some((s) => s.symbol === symbolRef.current)) {
              const preferred = parsed.symbols.find((s) => s.symbol === "BTCUSDT") ?? parsed.symbols[0];
              if (preferred) {
                savedChartViewRef.current = null;
                setSymbol(preferred.symbol);
              }
            }
          }
        }
      } catch {
        /* ignore */
      }
      if (!hydratedFromDisk) {
        setSymbols([]);
        setSymbolsLoading(true);
      }
    }

    if (cachedAge >= SYMBOLS_CLIENT_MIN_GAP_MS) {
      void fetchSymbols(false, market);
    }
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchSymbols(false, market);
    }, SYMBOLS_REFRESH_MS);
    const onWake = () => {
      if (document.visibilityState === "visible") void fetchSymbols(false, market);
    };
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [hydrated, market, fetchSymbols]);

  // Fetch Market Regime on load + every 60s
  useEffect(() => {
    if (!hydrated) return;
    let ac: AbortController | null = null;
    const loadRegime = async () => {
      ac?.abort();
      const ctrl = new AbortController();
      ac = ctrl;
      try {
        const res = await fetch("/api/regime", { cache: "no-store", signal: ctrl.signal });
        if (!res.ok || ctrl.signal.aborted) return;
        const json = (await res.json()) as MarketRegimeData;
        if (ctrl.signal.aborted) return;
        if (json && typeof json.regimeCode === "string") {
          regimeFetchedAtRef.current = Date.now();
          setRegime(json);
        }
      } catch {
        /* non-blocking */
      }
    };
    void loadRegime();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadRegime();
    }, REGIME_REFRESH_MS);
    const onWake = () => {
      if (document.visibilityState === "visible" && Date.now() - regimeFetchedAtRef.current >= 45_000) {
        void loadRegime();
      }
    };
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      ac?.abort();
      window.clearInterval(id);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [hydrated]);

  // Fetch per-symbol Derivatives telemetry on Futures (symbol change + every 25s)
  useEffect(() => {
    if (!hydrated || market !== "um_futures") {
      setDerivativesData(null);
      setDerivativesLoading(false);
      return;
    }
    let ac: AbortController | null = null;
    const cached = derivCacheRef.current.get(symbol);
    if (cached) {
      setDerivativesData(cached.data);
      setDerivativesLoading(false);
    } else {
      setDerivativesData(null);
      setDerivativesLoading(true);
    }

    const loadDerivatives = async (force = false) => {
      const cur = derivCacheRef.current.get(symbol);
      if (!force && cur && Date.now() - cur.fetchedAt < DERIVATIVES_CACHE_TTL_MS) {
        return;
      }
      ac?.abort();
      const ctrl = new AbortController();
      ac = ctrl;
      try {
        const res = await fetch(`/api/derivatives?symbol=${encodeURIComponent(symbol)}`, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (!res.ok || ctrl.signal.aborted) return;
        const json = (await res.json()) as SymbolDerivativesData;
        if (ctrl.signal.aborted) return;
        derivCacheRef.current.set(symbol, { data: json, fetchedAt: Date.now() });
        while (derivCacheRef.current.size > 48) {
          const oldest = derivCacheRef.current.keys().next().value;
          if (!oldest) break;
          derivCacheRef.current.delete(oldest);
        }
        setDerivativesData(json);
      } catch {
        /* non-blocking */
      } finally {
        if (!ctrl.signal.aborted) setDerivativesLoading(false);
      }
    };

    void loadDerivatives(false);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadDerivatives(true);
    }, DERIVATIVES_REFRESH_MS);
    return () => {
      ac?.abort();
      window.clearInterval(id);
    };
  }, [hydrated, market, symbol]);

  // Load persisted price alerts & evaluate against live market prices
  useEffect(() => {
    if (!hydrated) return;
    setAlerts(loadPriceAlerts());
  }, [hydrated]);

  const runAlertEvaluation = useCallback((extraPrices?: Record<string, number>) => {
    const curAlerts = alertsRef.current;
    if (curAlerts.length === 0 || curAlerts.every((a) => a.triggeredAt !== null)) return;
    const priceMap = new Map<string, number>();
    for (const s of symbolsRef.current) {
      if (Number.isFinite(s.lastPrice) && s.lastPrice > 0) priceMap.set(s.symbol, s.lastPrice);
    }
    if (extraPrices) {
      for (const [k, v] of Object.entries(extraPrices)) {
        if (Number.isFinite(v) && v > 0) priceMap.set(k.toUpperCase(), v);
      }
    }
    const curLatest = dataRef.current?.latest;
    if (curLatest && Number.isFinite(curLatest.close) && curLatest.close > 0) {
      priceMap.set(symbolRef.current, curLatest.close);
    }
    const res = evaluateAlerts(curAlerts, priceMap);
    if (res.triggered.length > 0) {
      savePriceAlerts(res.alerts);
      setAlerts(res.alerts);
      playAlertChime();
      for (const al of res.triggered) {
        sendAlertNotification(al, priceMap.get(al.symbol));
      }
      const first = res.triggered[0];
      const condText = first.condition === "above" ? tRef.current("alert.touchUp") : tRef.current("alert.touchDown");
      const extraCount = res.triggered.length > 1 ? ` ${tRef.current("alert.extra", { n: res.triggered.length - 1 })}` : "";
      const alertPrec = calcPricePrecision([first.targetPrice]).precision;
      setAlertToast(`🔔 ${coinFromSymbol(first.symbol)} ${condText} ${formatChartPrice(first.targetPrice, alertPrec)}${extraCount}`);
      if (alertToastTimerRef.current !== null) window.clearTimeout(alertToastTimerRef.current);
      alertToastTimerRef.current = window.setTimeout(() => setAlertToast(null), 6000);
    }
  }, []);

  useEffect(() => {
    runAlertEvaluation();
  }, [symbols, latest?.close, runAlertEvaluation]);

  useEffect(() => {
    return () => {
      if (alertToastTimerRef.current !== null) window.clearTimeout(alertToastTimerRef.current);
    };
  }, []);

  // Close symbol picker, alerts drawer, or layout menu when clicking outside
  useEffect(() => {
    if (!pickerOpen && !alertsOpen && !layoutMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerOpen && pickerWrapRef.current && !pickerWrapRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
      if (alertsOpen && alertsWrapRef.current && !alertsWrapRef.current.contains(e.target as Node)) {
        setAlertsOpen(false);
      }
      if (layoutMenuOpen && layoutWrapRef.current && !layoutWrapRef.current.contains(e.target as Node)) {
        setLayoutMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [pickerOpen, alertsOpen, layoutMenuOpen]);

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

    if (replayModeRef.current !== "idle" && data.candles.length > 0) {
      const maxBarTime = data.candles[data.candles.length - 1].time;
      const paper = replayPaperRef.current;
      for (const tr of paper.trades) {
        if (tr.entryTime <= maxBarTime) {
          markers.push({
            time: tr.entryTime as UTCTimestamp,
            position: tr.side === "long" ? "belowBar" : "aboveBar",
            color: tr.side === "long" ? p.up : p.down,
            shape: tr.side === "long" ? "arrowUp" : "arrowDown",
            text: tr.side === "long" ? "Long" : "Short",
          });
        }
        if (tr.exitTime <= maxBarTime) {
          markers.push({
            time: tr.exitTime as UTCTimestamp,
            position: tr.side === "long" ? "aboveBar" : "belowBar",
            color: tr.pnlUsd >= 0 ? p.fiboGold : p.down,
            shape: tr.side === "long" ? "arrowDown" : "arrowUp",
            text: tRef.current("chart.closedPnl", { pnl: `${tr.pnlUsd >= 0 ? "+" : "-"}$${Math.abs(tr.pnlUsd).toFixed(0)}` }),
          });
        }
      }
      if (paper.position && paper.position.entryTime <= maxBarTime) {
        const pos = paper.position;
        markers.push({
          time: pos.entryTime as UTCTimestamp,
          position: pos.side === "long" ? "belowBar" : "aboveBar",
          color: pos.side === "long" ? p.up : p.down,
          shape: pos.side === "long" ? "arrowUp" : "arrowDown",
          text: pos.side === "long" ? "Long" : "Short",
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
          title: tRef.current("chart.targetMarker", { n: fc.horizon }),
        }),
        r.candle.createPriceLine({
          price: fc.upperP90,
          color: p.fcBandOuter,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: tRef.current("chart.p90Marker"),
        }),
        r.candle.createPriceLine({
          price: fc.lowerP10,
          color: p.fcBandOuter,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: tRef.current("chart.p10Marker"),
        }),
      );
    }
  }, []);

  const syncFiboOnChart = useCallback(
    (
      r: ChartRefs,
      mode: ThemeMode,
      enabled: boolean,
      fiboSet: FiboSet | null,
      draftA: { time: number; price: number } | null,
      opts: {
        showBands: boolean;
        includeExtensions: boolean;
        drawMode: "idle" | "pickA" | "pickB";
        precision: number;
      },
    ) => {
      for (const l of r.fiboLines) r.candle.removePriceLine(l);
      r.fiboLines = [];
      const p = PALETTE[mode];

      // The canvas layer owns every animated Fibonacci pixel; price lines stay for the price-scale labels.
      r.fiboOverlay.setState({
        theme: mode,
        visible: enabled,
        showBands: opts.showBands,
        includeExtensions: opts.includeExtensions,
        precision: opts.precision,
        committed: enabled ? fiboSet : null,
        drawMode: opts.drawMode,
        draftA,
      });

      if (draftA && Number.isFinite(draftA.price) && draftA.price > 0) {
        r.fiboAnchorSeries.setData([]);
        r.fiboLines.push(
          r.candle.createPriceLine({
            price: draftA.price,
            color: p.fiboGold,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: tRef.current("chart.fiboAMarker"),
          }),
        );
        return;
      }

      if (!enabled || !fiboSet) {
        r.fiboAnchorSeries.setData([]);
        return;
      }

      const { startTime, startPrice, endTime, endPrice } = fiboSet.anchor;
      if (startTime < endTime) {
        r.fiboAnchorSeries.setData([
          { time: startTime as UTCTimestamp, value: startPrice },
          { time: endTime as UTCTimestamp, value: endPrice },
        ]);
      } else if (endTime < startTime) {
        r.fiboAnchorSeries.setData([
          { time: endTime as UTCTimestamp, value: endPrice },
          { time: startTime as UTCTimestamp, value: startPrice },
        ]);
      } else {
        r.fiboAnchorSeries.setData([]);
      }
      r.fiboAnchorSeries.applyOptions({ color: p.fiboAnchor, visible: true });

      for (const lvl of fiboSet.levels) {
        let color = p.fiboRetrace;
        let lineWidth: 1 | 2 = 1;
        let lineStyle = LineStyle.Dashed;

        if (lvl.isGolden) {
          color = p.fiboGold;
          lineWidth = 2;
          lineStyle = LineStyle.Solid;
        } else if (lvl.isExtension) {
          color = p.fiboExt;
          lineStyle = LineStyle.Dotted;
        } else if (lvl.ratio === 0 || lvl.ratio === 1) {
          color = p.fiboEdge;
          lineStyle = LineStyle.Solid;
        } else if (lvl.ratio === 0.5) {
          color = p.fiboMid;
        }

        r.fiboLines.push(
          r.candle.createPriceLine({
            price: lvl.price,
            color,
            lineWidth,
            lineStyle,
            axisLabelVisible: true,
            title: `Fibo ${lvl.label}`,
          }),
        );
      }
    },
    [],
  );

  const measurePaneMetrics = useCallback((r: ChartRefs, order: readonly ChartPaneId[]) => {
    window.requestAnimationFrame(() => {
      if (refs.current !== r) return;
      const active: ChartPaneId[] = [];
      for (const id of order) {
        if (id === "price") active.push("price");
        else if (id === "volume" && r.volume && !r.volumeIsOverlay) active.push("volume");
        else if (id === "rsi" && r.rsi && !r.rsiIsOverlay) active.push("rsi");
        else if (id === "cvd" && r.cvdLine) active.push("cvd");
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
      else if (id === "cvd" && r.cvdLine) active.push("cvd");
    }

    const getPaneById = (id: ChartPaneId) => {
      if (id === "price") return r.candle.getPane();
      if (id === "volume") return r.volume ? r.volume.getPane() : null;
      if (id === "rsi") return r.rsi ? r.rsi.getPane() : null;
      return r.cvdLine ? r.cvdLine.getPane() : null;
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
    if (r.cvdLine) {
      r.chart.priceScale("right", r.cvdLine.getPane().paneIndex()).applyOptions({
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
      && (!r.cvdLine || r.cvdLine.getPane().paneIndex() !== oldPaneIdx)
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
      && (!r.cvdLine || r.cvdLine.getPane().paneIndex() !== oldPaneIdx)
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

  const syncCvdSeriesData = useCallback((r: ChartRefs, computed: ComputedData, mode: ThemeMode) => {
    if (!r.cvdHist || !r.cvdLine) return;
    const p = PALETTE[mode];
    r.cvdHist.setData(
      computed.cvdPoints.map((pt) => ({
        time: pt.time as UTCTimestamp,
        value: pt.delta,
        color: pt.delta >= 0 ? p.cvdUp : p.cvdDown,
      })),
    );
    r.cvdLine.setData(
      computed.cvdPoints.map((pt) => ({
        time: pt.time as UTCTimestamp,
        value: pt.cvd,
      })),
    );
    const markers: SeriesMarker<Time>[] = computed.cvdDivs.slice(-MAX_DIV_LINES).map((d) => ({
      time: d.time as UTCTimestamp,
      position: d.kind === "bull" ? "belowBar" : "aboveBar",
      color: d.kind === "bull" ? p.up : p.down,
      shape: d.kind === "bull" ? "arrowUp" : "arrowDown",
      text: d.kind === "bull" ? "CVD+" : "CVD-",
    }));
    markers.sort((a, b) => Number(a.time) - Number(b.time));
    r.cvdMarkers?.setMarkers(markers);
  }, []);

  const detachCvdPane = useCallback((r: ChartRefs) => {
    if (!r.cvdLine && !r.cvdHist) return;
    r.cvdMarkers?.setMarkers([]);
    r.cvdMarkers = null;
    if (r.cvdZeroLine && r.cvdLine) {
      r.cvdLine.removePriceLine(r.cvdZeroLine);
    }
    r.cvdZeroLine = null;
    const oldPaneIdx = r.cvdLine ? r.cvdLine.getPane().paneIndex() : r.cvdHist!.getPane().paneIndex();
    const pricePaneIdx = r.candle.getPane().paneIndex();
    const panesBefore = r.chart.panes().length;
    if (r.cvdLine) {
      r.chart.removeSeries(r.cvdLine);
      r.cvdLine = null;
    }
    if (r.cvdHist) {
      r.chart.removeSeries(r.cvdHist);
      r.cvdHist = null;
    }
    if (
      r.chart.panes().length === panesBefore
      && oldPaneIdx !== pricePaneIdx
      && (!r.volume || r.volumeIsOverlay || r.volume.getPane().paneIndex() !== oldPaneIdx)
      && (!r.rsi || r.rsiIsOverlay || r.rsi.getPane().paneIndex() !== oldPaneIdx)
      && oldPaneIdx < r.chart.panes().length
    ) {
      r.chart.removePane(oldPaneIdx);
    }
    syncPaneLayout(r, themeRef.current, paneOrderRef.current, paneWeightsRef.current);
  }, [syncPaneLayout]);

  const attachCvdPane = useCallback((r: ChartRefs, mode: ThemeMode) => {
    if (r.cvdLine && r.cvdHist) return;
    if (r.cvdLine || r.cvdHist) detachCvdPane(r);
    const p = PALETTE[mode];
    const targetPaneIdx = r.chart.addPane().paneIndex();
    const cvdHist = r.chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: "volume" },
        priceScaleId: "cvd-delta",
        title: "",
        lastValueVisible: false,
        priceLineVisible: false,
      },
      targetPaneIdx,
    );
    r.chart.priceScale("cvd-delta", targetPaneIdx).applyOptions({ scaleMargins: { top: 0.45, bottom: 0.04 } });
    const cvdLine = r.chart.addSeries(
      LineSeries,
      {
        color: p.cvdLine,
        lineWidth: 2,
        title: "CVD",
        priceScaleId: "right",
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerRadius: 3,
        priceFormat: { type: "volume" },
      },
      targetPaneIdx,
    );
    const zeroLine = cvdLine.createPriceLine({
      price: 0,
      color: p.cvdZero,
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: false,
      title: "",
    });
    r.cvdHist = cvdHist;
    r.cvdLine = cvdLine;
    r.cvdMarkers = createSeriesMarkers(cvdLine, []);
    r.cvdZeroLine = zeroLine;

    if (dataRef.current) {
      syncCvdSeriesData(r, dataRef.current, mode);
    }
    syncPaneLayout(r, mode, paneOrderRef.current, paneWeightsRef.current);
  }, [detachCvdPane, syncCvdSeriesData, syncPaneLayout]);

  // Create lightweight-charts v5 instance once + ResizeObserver
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const mode = themeRef.current;
    const p = PALETTE[mode];
    const w = Math.max(320, el.clientWidth || 960);
    const h = Math.max(320, el.clientHeight || 560);

    const chart = createChart(el, { ...chartThemeOptions(mode, intlLocaleRef.current), width: w, height: h });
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
    const fiboAnchorSeries = chart.addSeries(LineSeries, { color: p.fiboAnchor, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, visible: showFiboRef.current });

    const fiboOverlay = new FiboOverlayPrimitive();
    const vpvrPrimitive = new VpvrPrimitive();
    const riskPrimitive = new RiskPlannerPrimitive();
    const replayOverlay = new ReplayOverlayPrimitive();
    fiboOverlay.setLabels(tRef.current("fibo.pointA"), tRef.current("fibo.pointB"));
    replayOverlay.setPickHint(tRef.current("rp.pickBanner"));
    candle.attachPrimitive(vpvrPrimitive);
    candle.attachPrimitive(fiboOverlay);
    candle.attachPrimitive(riskPrimitive);
    candle.attachPrimitive(replayOverlay);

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
      fiboAnchorSeries,
      fiboLines: [],
      fiboOverlay,
      vpvrPrimitive,
      riskPrimitive,
      replayOverlay,
      rsi: null,
      rsiIsOverlay: false,
      rsiMarkers: null,
      rsiLines: [],
      cvdHist: null,
      cvdLine: null,
      cvdMarkers: null,
      cvdZeroLine: null,
      divPriceSeries: [],
      divRsiSeries: [],
      watermark,
    };

    if (showVolumeRef.current) attachVolumePane(bundle, mode, volumeMergedRef.current);
    if (showRsiRef.current) attachRsiPane(bundle, mode, rsiMergedRef.current);
    if (showCvdRef.current) attachCvdPane(bundle, mode);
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
        const fcPt = showForecastRef.current ? (forecastByTimeRef.current.get(t) ?? null) : null;
        hudUpdaterRef.current?.(null, fcPt);
      }
    };

    let downX = 0;
    let downY = 0;
    let lastDragDist = 0;

    const resolvePricePaneY = (ev: MouseEvent): number | null => {
      const pricePane = bundle.candle.getPane();
      const paneEl = pricePane.getHTMLElement();
      if (!paneEl) return null;
      const paneRect = paneEl.getBoundingClientRect();
      const leftScaleW = bundle.chart.priceScale("left").width();
      const paneSz = bundle.chart.paneSize(pricePane.paneIndex());
      const localX = ev.clientX - paneRect.left - leftScaleW;
      const localY = ev.clientY - paneRect.top;
      if (
        localX < 0
        || localX > paneSz.width
        || localY < 0
        || localY > paneSz.height
      ) {
        return null;
      }
      return localY;
    };

    const onStageMouseDown = (ev: MouseEvent) => {
      if (ev.button !== 0 || isPanningRef.current) return;
      if (showRiskPlanRef.current && activeRiskPlanRef.current) {
        const localY = resolvePricePaneY(ev);
        if (localY !== null) {
          const hit = bundle.riskPrimitive.hitTestHandle(localY, 9);
          if (hit) {
            ev.stopPropagation();
            ev.preventDefault();
            draggingRiskHandleRef.current = hit;
            bundle.chart.applyOptions({ handleScroll: { pressedMouseMove: false } });
            document.body.style.cursor = "ns-resize";
            cancelScheduledViewSave();
            return;
          }
        }
      }
      downX = ev.clientX;
      downY = ev.clientY;
      lastDragDist = 0;
      isPanningRef.current = true;
      chartColRef.current?.classList.add("is-panning");
      cancelScheduledViewSave();
      if (crosshairRaf !== null) {
        window.cancelAnimationFrame(crosshairRaf);
        crosshairRaf = null;
      }
    };

    const onWindowMouseMove = (ev: MouseEvent) => {
      const handle = draggingRiskHandleRef.current;
      if (!handle) return;
      const pricePane = bundle.candle.getPane();
      const paneEl = pricePane.getHTMLElement();
      if (!paneEl) return;
      const paneRect = paneEl.getBoundingClientRect();
      const paneSz = bundle.chart.paneSize(pricePane.paneIndex());
      const clampedY = Math.max(0, Math.min(paneSz.height, ev.clientY - paneRect.top));
      const px = bundle.candle.coordinateToPrice(clampedY);
      if (px === null || !Number.isFinite(px) || px <= 0) return;
      const dp = Math.min(8, Math.max(0, precisionRef.current + 1));
      const rounded = Number(px.toFixed(dp));
      if (!Number.isFinite(rounded) || rounded <= 0) return;
      const rkKey = `${marketRef.current}|${symbolRef.current}`;
      setRiskPlans((prev) => {
        const cur = prev[rkKey];
        if (!cur) return prev;
        const next: RiskPlanState =
          handle === "entry"
            ? { ...cur, entry: rounded }
            : handle === "sl"
              ? { ...cur, stopLoss: rounded }
              : { ...cur, takeProfit: rounded };
        return { ...prev, [rkKey]: next };
      });
    };

    const onWindowMouseUp = (ev?: Event) => {
      if (draggingRiskHandleRef.current) {
        draggingRiskHandleRef.current = null;
        document.body.style.cursor = "";
        bundle.chart.applyOptions({ handleScroll: { pressedMouseMove: true } });
        return;
      }
      if (!isPanningRef.current) return;
      if (ev && "clientX" in ev && "clientY" in ev) {
        const me = ev as MouseEvent;
        lastDragDist = Math.hypot(me.clientX - downX, me.clientY - downY);
      }
      isPanningRef.current = false;
      chartColRef.current?.classList.remove("is-panning");
      flushCrosshair();
      scheduleViewSave(savedChartViewRef.current);
      if (pendingLoadOlderRef.current) {
        pendingLoadOlderRef.current = false;
        void loadOlderRef.current();
      }
    };

    /** Pane-0-local pointer resolution shared by the Fibo click picker and the live hover overlay. */
    const resolvePanePoint = (ev: MouseEvent): { x: number; y: number; price: number; time: number } | null => {
      const curCandles = dataRef.current?.candles;
      if (!curCandles || curCandles.length === 0) return null;

      const pricePane = bundle.candle.getPane();
      const paneIdx = pricePane.paneIndex();
      const paneEl = pricePane.getHTMLElement();
      if (!paneEl) return null;
      const paneRect = paneEl.getBoundingClientRect();
      const paneSz = bundle.chart.paneSize(paneIdx);
      const leftScaleW = bundle.chart.priceScale("left", paneIdx).width();
      const localX = ev.clientX - (paneRect.left + leftScaleW);
      const localY = ev.clientY - paneRect.top;
      if (localX < 0 || localX > paneSz.width || localY < 0 || localY > paneSz.height) return null;

      const price = bundle.candle.coordinateToPrice(localY);
      if (price === null || !Number.isFinite(price) || price <= 0) return null;

      const timeScale = bundle.chart.timeScale();
      const rawTime = timeScale.coordinateToTime(localX);
      const rawLogical = timeScale.coordinateToLogical(localX);

      let time: number;
      if (typeof rawTime === "number" && Number.isFinite(rawTime)) {
        time = rawTime;
      } else if (typeof rawLogical === "number" && Number.isFinite(rawLogical)) {
        const clampedIdx = Math.min(curCandles.length - 1, Math.max(0, Math.round(rawLogical)));
        time = curCandles[clampedIdx].time;
      } else {
        time = curCandles[curCandles.length - 1].time;
      }
      return { x: localX, y: localY, price, time };
    };

    // Live Fibo/Replay cursor feed & Risk handle cursor feedback: canvas-only, so hovering never re-renders React.
    const onStageMouseMove = (ev: MouseEvent) => {
      if (replayModeRef.current === "pick") {
        const pt = resolvePanePoint(ev);
        if (pt) {
          el.style.cursor = "col-resize";
          bundle.replayOverlay.setHover({
            x: pt.x,
            timeLabel: formatBkkCrosshair(pt.time, intlLocaleRef.current),
          });
        } else {
          el.style.cursor = "";
          bundle.replayOverlay.setHover(null);
        }
        return;
      }
      if (fiboDrawModeRef.current !== "idle") {
        const pt = resolvePanePoint(ev);
        bundle.fiboOverlay.setHoverTarget(
          pt ? { time: pt.time, price: pt.price, x: pt.x, y: pt.y } : null,
        );
        return;
      }
      if (showRiskPlanRef.current && activeRiskPlanRef.current && !isPanningRef.current && !draggingRiskHandleRef.current) {
        const localY = resolvePricePaneY(ev);
        const hit = localY !== null ? bundle.riskPrimitive.hitTestHandle(localY, 9) : null;
        el.style.cursor = hit ? "ns-resize" : "";
      } else if (el.style.cursor) {
        el.style.cursor = "";
      }
    };

    const onStageMouseLeave = () => {
      if (el.style.cursor) el.style.cursor = "";
      if (replayModeRef.current === "pick") {
        bundle.replayOverlay.setHover(null);
      }
      if (fiboDrawModeRef.current === "idle") return;
      bundle.fiboOverlay.setHoverTarget(null);
    };

    const onStageClick = (ev: MouseEvent) => {
      if (ev.button !== 0 || lastDragDist >= 5) return;
      if (replayModeRef.current === "pick") {
        const pt = resolvePanePoint(ev);
        if (!pt) return;
        const master = masterReplayCandlesRef.current.length > 0
          ? masterReplayCandlesRef.current
          : (dataRef.current?.candles ?? []);
        if (master.length < 12) return;
        const rawIdx = findReplayCutIndex(master, pt.time);
        const maxIdx = Math.max(10, master.length - 2);
        const clampedIdx = Math.max(10, Math.min(maxIdx, rawIdx));
        commitReplayCutRef.current(clampedIdx);
        return;
      }
      const modeNow = fiboDrawModeRef.current;
      if (modeNow === "idle") return;
      const pt = resolvePanePoint(ev);
      if (!pt) return;
      const clickedPrice = pt.price;
      const clickedTime = pt.time;

      if (modeNow === "pickA") {
        setFiboDraftA({ time: clickedTime, price: clickedPrice });
        setFiboDrawMode("pickB");
      } else if (modeNow === "pickB") {
        const draftA = fiboDraftARef.current;
        if (!draftA) {
          setFiboDrawMode("idle");
          return;
        }
        if (Math.abs(clickedPrice - draftA.price) <= 0) return;
        const key = `${marketRef.current}|${symbolRef.current}|${intervalRef.current}`;
        setManualFibos((prev) => {
          const entries = Object.entries(prev).filter(([k]) => k !== key);
          entries.push([
            key,
            {
              startTime: draftA.time,
              startPrice: draftA.price,
              endTime: clickedTime,
              endPrice: clickedPrice,
            },
          ]);
          return Object.fromEntries(entries.slice(-30));
        });
        setShowFibo(true);
        setFiboDraftA(null);
        setFiboDrawMode("idle");
      }
    };

    el.addEventListener("mousedown", onStageMouseDown, { capture: true });
    el.addEventListener("click", onStageClick);
    el.addEventListener("mousemove", onStageMouseMove);
    el.addEventListener("mouseleave", onStageMouseLeave);
    window.addEventListener("mousemove", onWindowMouseMove);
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
        && replayModeRef.current === "idle"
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
      if (replayModeRef.current !== "idle") return;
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
        if (bundle.cvdLine) {
          active.push({ id: "cvd", factor: bundle.cvdLine.getPane().getStretchFactor() });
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
            || Math.abs(next.cvd - prev.cvd) > 0.005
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
      draggingRiskHandleRef.current = null;
      document.body.style.cursor = "";
      pendingLoadOlderRef.current = false;
      chartColRef.current?.classList.remove("is-panning");
      el.removeEventListener("mousedown", onStageMouseDown, { capture: true });
      el.removeEventListener("click", onStageClick);
      el.removeEventListener("mousemove", onStageMouseMove);
      el.removeEventListener("mouseleave", onStageMouseLeave);
      window.removeEventListener("mousemove", onWindowMouseMove);
      window.removeEventListener("mouseup", onWindowMouseUp);
      window.removeEventListener("blur", onWindowMouseUp);
      el.removeEventListener("mouseup", onStageMouseUp);
      cancelScheduledViewSave();
      if (crosshairRaf !== null) window.cancelAnimationFrame(crosshairRaf);
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      refs.current = null;
      candle.detachPrimitive(vpvrPrimitive);
      candle.detachPrimitive(fiboOverlay);
      candle.detachPrimitive(riskPrimitive);
      candle.detachPrimitive(replayOverlay);
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachCvdPane, attachRsiPane, attachVolumePane, measurePaneMetrics]);

  // Localize canvas overlay captions (Fibo anchors, replay cut pill) and repaint on language change
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.fiboOverlay.setLabels(t("fibo.pointA"), t("fibo.pointB"));
    r.replayOverlay.setPickHint(t("rp.pickBanner"));
  }, [locale, t]);

  // Global A-/A+ font scale → resize chart axis text + canvas overlays instantly (no CSS zoom)
  useEffect(() => {
    const onScale = (e: Event) => {
      const raw = Number((e as CustomEvent<number>).detail);
      const scale = Number.isFinite(raw) && raw > 0 ? raw : readDocumentFontScale();
      const r = refs.current;
      if (!r) return;
      r.chart.applyOptions({ layout: { fontSize: Math.round(11 * scale) } });
      r.fiboOverlay.redraw();
      r.vpvrPrimitive.redraw();
      r.riskPrimitive.redraw();
      r.replayOverlay.redraw();
    };
    window.addEventListener(FONT_SCALE_EVENT, onScale);
    return () => window.removeEventListener(FONT_SCALE_EVENT, onScale);
  }, []);

  // Apply Dark / Light theme live without losing zoom/pan
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    const p = PALETTE[theme];
    r.chart.applyOptions(chartThemeOptions(theme, intlLocaleRef.current));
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
    if (r.cvdLine) {
      r.cvdLine.applyOptions({ color: p.cvdLine });
      r.cvdZeroLine?.applyOptions({ color: p.cvdZero });
      r.chart.priceScale("right", r.cvdLine.getPane().paneIndex()).applyOptions({ borderColor: p.border });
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
      if (r.cvdLine && r.cvdHist) {
        syncCvdSeriesData(r, dataRef.current, theme);
      }
      syncDivergences(r, theme, showRsiDivRef.current);
      syncForecastOnChart(r, forecastRef.current, theme, showForecastRef.current, showModelsRef.current, dataRef.current.precision, dataRef.current.minMove);
      syncFiboOnChart(r, theme, showFiboRef.current, activeFiboRef.current, fiboDraftARef.current, {
        showBands: showFiboBgRef.current,
        includeExtensions: showFiboExtRef.current,
        drawMode: fiboDrawModeRef.current,
        precision: dataRef.current.precision,
      });
    }
  }, [theme, intlLocale, syncCvdSeriesData, syncDivergences, syncForecastOnChart, syncFiboOnChart]);

  // Watermark sync
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.watermark.applyOptions({
      lines: [{ text: `${coin}USDT · ${TF_LABELS[interval]}`, color: PALETTE[theme].watermark, fontSize: 34, fontStyle: "bold" }],
    });
  }, [theme, coin, interval]);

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

  // Recompute lightweight LRC channel immediately and fetch heavy ensemble + backtest from backend
  useEffect(() => {
    const prev = dataRef.current;
    const meta = dataMetaRef.current;
    const r = refs.current;
    if (!prev || prev.candles.length === 0 || !meta || meta.symbol !== symbol || meta.interval !== interval || meta.market !== market) {
      return;
    }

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

    if (replayModeRef.current !== "idle") {
      forecastRef.current = null;
      forecastByTimeRef.current = new Map();
      setForecast(null);
      if (r) {
        syncForecastOnChart(r, null, themeRef.current, false, false, computed.precision, computed.minMove);
      }
      return;
    }

    const lastBar = computed.candles[computed.candles.length - 1];
    const fcKey = `${market}|${symbol}|${interval}|${horizon}|${resolvedLrcLen}|${lastBar.time}|${lastBar.close}|${computed.candles.length}`;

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

    const computeLocalFc = () => {
      const closedTime =
        computed.candles.length >= 2
          ? computed.candles[computed.candles.length - 2].time
          : computed.candles[0].time;
      const btKey = `${market}|${symbol}|${interval}|${horizon}|${resolvedLrcLen}|${closedTime}`;
      const hasBt = btCacheRef.current?.key === btKey;
      const fc = buildForecastResult(computed.candles, interval, horizon, {
        includeBacktest: !hasBt,
        cachedBacktest: hasBt ? btCacheRef.current?.metrics : null,
        lrcLength: resolvedLrcLen,
      });
      if (fc && !hasBt) btCacheRef.current = { key: btKey, metrics: fc.backtest };
      putClientForecastCache(fcKey, fc);
      applyFc(fc);
    };

    forecastAbortRef.current?.abort();
    const ac = new AbortController();
    forecastAbortRef.current = ac;

    void (async () => {
      try {
        const res = await fetch(
          `/api/forecast?symbol=${encodeURIComponent(symbol)}&market=${encodeURIComponent(market)}&interval=${interval}&horizon=${horizon}&lrc=${resolvedLrcLen}`,
          { cache: "no-store", signal: ac.signal },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { forecast?: ForecastResult | null };
        if (ac.signal.aborted) return;
        if (json.forecast !== undefined) {
          const fc = json.forecast ?? null;
          putClientForecastCache(fcKey, fc);
          applyFc(fc);
        }
      } catch {
        /* fallback only if offline / backend unreachable and not aborted */
        if (ac.signal.aborted) return;
        computeLocalFc();
      } finally {
        if (forecastAbortRef.current === ac) forecastAbortRef.current = null;
      }
    })();

    return () => {
      ac.abort();
    };
  }, [market, horizon, resolvedLrcLen, symbol, interval, syncForecastOnChart, putClientForecastCache]);

  // Overlay & pane visibility / merge / order toggles
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    if (showVolume) attachVolumePane(r, themeRef.current, volumeMerged);
    else detachVolumePane(r);
  }, [showVolume, volumeMerged, attachVolumePane, detachVolumePane]);

  useEffect(() => {
    const r = refs.current;
    if (!r || !dataRef.current || replayModeRef.current !== "idle") return;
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
    if (showCvd) attachCvdPane(r, themeRef.current);
    else detachCvdPane(r);
  }, [showCvd, attachCvdPane, detachCvdPane]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.vpvrPrimitive.setState({
      theme,
      visible: showVpvr,
      candles: showVpvr ? (dataRef.current?.candles ?? []) : [],
      precision,
    });
  }, [theme, showVpvr, barCount, latest?.close, latest?.time, precision]);

  useEffect(() => {
    if (!showRiskPlan || riskPlans[riskPlanKey]) return;
    const meta = dataMetaRef.current;
    if (!meta || meta.symbol !== symbol || meta.market !== market) return;
    const candles = dataRef.current?.candles;
    if (!candles || candles.length === 0) return;
    const seeded = seedDefaultRiskPlan(candles, precision);
    if (seeded) {
      setRiskPlans((prev) => (prev[riskPlanKey] ? prev : { ...prev, [riskPlanKey]: seeded }));
    }
  }, [showRiskPlan, market, symbol, riskPlanKey, barCount, precision, riskPlans]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.riskPrimitive.setState({
      theme,
      visible: showRiskPlan,
      plan: activeRiskPlan,
      precision,
    });
  }, [theme, showRiskPlan, activeRiskPlan, precision]);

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

  // Cancel any in-progress A->B manual Fibo drawing on symbol/TF/market switch or Escape key
  useEffect(() => {
    setFiboDrawMode("idle");
    setFiboDraftA(null);
  }, [market, symbol, interval]);

  // Leaving draw mode must drop the stale cursor so the overlay stops its RAF loop
  useEffect(() => {
    if (fiboDrawMode !== "idle") return;
    refs.current?.fiboOverlay.setHoverTarget(null);
  }, [fiboDrawMode]);

  useEffect(() => {
    if (fiboDrawMode === "idle") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFiboDrawMode("idle");
        setFiboDraftA(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fiboDrawMode]);

  // Compute & render Auto/Manual Fibonacci retracement + extension levels on chart
  const fiboKey = `${market}|${symbol}|${interval}`;
  const activeManualFibo = manualFibos[fiboKey] ?? null;
  const resolvedFiboLookback = resolveFiboLookback(fiboLookback, interval);

  useEffect(() => {
    const candles = dataRef.current?.candles;
    let nextFibo: FiboSet | null = null;
    if (showFibo && candles && candles.length >= 5) {
      const lastBarTime = candles[candles.length - 1].time;
      const manualAllowed =
        activeManualFibo
        && (replayMode === "idle" || Math.max(activeManualFibo.startTime, activeManualFibo.endTime) <= lastBarTime);
      const anchor = manualAllowed
        ? { ...activeManualFibo, mode: "manual" as const }
        : detectAutoFiboAnchor(candles, resolvedFiboLookback);
      nextFibo = buildFiboSet(anchor, { includeExtensions: showFiboExt });
    }
    setActiveFibo(nextFibo);
    const r = refs.current;
    if (r) {
      syncFiboOnChart(r, themeRef.current, showFibo, nextFibo, fiboDraftA, {
        showBands: showFiboBg,
        includeExtensions: showFiboExt,
        drawMode: fiboDrawMode,
        precision: dataRef.current?.precision ?? 2,
      });
    }
  }, [
    showFibo,
    replayMode,
    resolvedFiboLookback,
    showFiboExt,
    showFiboBg,
    fiboDrawMode,
    activeManualFibo,
    fiboDraftA,
    barCount,
    latest?.time,
    latest?.high,
    latest?.low,
    syncFiboOnChart,
  ]);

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
    r.fiboAnchorSeries.applyOptions({ priceFormat: priceFmt });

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
    if (r.cvdLine && r.cvdHist) syncCvdSeriesData(r, computed, mode);
    if (showVpvrRef.current) {
      r.vpvrPrimitive.setState({
        theme: mode,
        visible: true,
        candles: computed.candles,
        precision: computed.precision,
      });
    }
    syncDivergences(r, mode, showRsiDivRef.current);
  }, [syncCvdSeriesData, syncDivergences]);

  // Auto-load older candles when user pans/zooms near left edge
  const loadOlderKlines = useCallback(async () => {
    if (replayModeRef.current !== "idle" || loadingOlderRef.current || !hasMoreHistoryRef.current || loadingRef.current) return;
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
        `/api/klines?symbol=${encodeURIComponent(symbol)}&market=${market}&interval=${interval}&limit=${HISTORY_PAGE_LIMIT}&before=${oldest}`,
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
      setCvdDivCount(computed.cvdDivs.length);
      setBoCount(computed.breakouts.length);
      setLatestDiv(computed.divs[computed.divs.length - 1] ?? null);
      setLatestBo(computed.latestBreakout);
      setBarCount(merged.length);
      if (hoverTimeRef.current !== null) {
        hudUpdaterRef.current?.(computed.byTime.get(hoverTimeRef.current) ?? null, null);
      }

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
  }, [market, symbol, interval, applyChartSeriesData]);

  loadOlderRef.current = loadOlderKlines;

  const renderChartBundle = useCallback(
    (
      candles: Candle[],
      prevLen: number,
      newBars: number,
      resetZoom: boolean,
      targetSymbol: string,
      targetInterval: KlineInterval,
      targetMarket: WorkspaceMarket,
      serverForecast?: ForecastResult | null,
    ) => {
      const lrcLen = lrcLenRef.current;
      const computed = buildComputed(candles, lrcLen);
      dataRef.current = computed;
      dataMetaRef.current = { symbol: targetSymbol, interval: targetInterval, market: targetMarket };
      setLatest(computed.latest);
      if (hoverTimeRef.current !== null) {
        hudUpdaterRef.current?.(computed.byTime.get(hoverTimeRef.current) ?? null, null);
      }
      setPrecision(computed.precision);
      setDivCount(computed.divs.length);
      setCvdDivCount(computed.cvdDivs.length);
      setBoCount(computed.breakouts.length);
      setLatestDiv(computed.divs[computed.divs.length - 1] ?? null);
      setLatestBo(computed.latestBreakout);
      setBarCount(candles.length);
      setError(null);

      // Prefer backend-computed forecast (0 CPU on client); fall back cleanly when absent
      const h = horizonRef.current;
      const lastBar = candles[candles.length - 1];
      const fcKey = `${targetMarket}|${targetSymbol}|${targetInterval}|${h}|${lrcLen}|${lastBar.time}|${lastBar.close}|${candles.length}`;
      let fc: ForecastResult | null;
      if (serverForecast !== undefined) {
        fc = serverForecast;
        putClientForecastCache(fcKey, fc);
      } else if (clientForecastCacheRef.current.has(fcKey)) {
        fc = clientForecastCacheRef.current.get(fcKey) ?? null;
      } else {
        const closedTime = candles.length >= 2 ? candles[candles.length - 2].time : candles[0].time;
        const btKey = `${targetMarket}|${targetSymbol}|${targetInterval}|${h}|${lrcLen}|${closedTime}`;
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

  const putClientCache = useCallback((mkt: WorkspaceMarket, sym: string, tf: KlineInterval, candles: Candle[], hasMore: boolean) => {
    const key = `${mkt}|${sym}|${tf}`;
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
    if (!resetZoom && replayModeRef.current !== "idle") return;
    inflightRef.current?.abort();
    forecastAbortRef.current?.abort();
    forecastAbortRef.current = null;
    const ac = new AbortController();
    inflightRef.current = ac;
    const cacheKey = `${market}|${symbol}|${interval}`;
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
        const cFcKey = `${market}|${symbol}|${interval}|${horizonRef.current}|${lrcLenRef.current}|${cLast.time}|${cLast.close}|${cachedClient.candles.length}`;
        const cachedFc = clientForecastCacheRef.current.has(cFcKey)
          ? clientForecastCacheRef.current.get(cFcKey)
          : undefined;
        renderChartBundle(cachedClient.candles, 0, 0, true, symbol, interval, market, cachedFc);
        if (Date.now() - cachedClient.fetchedAt <= CLIENT_KLINE_FRESH_MS[interval]) {
          inflightRef.current = null;
          return;
        }
      } else {
        hasMoreHistoryRef.current = true;
        setHasMoreHistory(true);
        dataRef.current = null;
        dataMetaRef.current = null;
        forecastRef.current = null;
        forecastByTimeRef.current = new Map();
        hasLoadedFullRef.current = false;
        setLoading(true);
        setLatest(null);
        setForecast(null);
        setDivCount(0);
        setLatestDiv(null);
        setBarCount(0);
        setBoCount(0);
        setCvdDivCount(0);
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
        `/api/klines?symbol=${encodeURIComponent(symbol)}&market=${market}&interval=${interval}&limit=${reqLimit}${fcQuery}${freshParam}`,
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

      putClientCache(market, symbol, interval, candles, nextHasMore);

      if (replayModeRef.current !== "idle") {
        setLastSyncMs(Date.now());
        return;
      }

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
            `/api/forecast?symbol=${encodeURIComponent(symbol)}&market=${encodeURIComponent(market)}&interval=${interval}&horizon=${horizonRef.current}&lrc=${lrcLenRef.current}`,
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
      renderChartBundle(candles, prevLen, newBars, resetZoom && !usedClientInstant, symbol, interval, market, serverForecast);
      setLastSyncMs(Date.now());
    } catch {
      if (!ac.signal.aborted && resetZoom && !usedClientInstant) {
        setError({ symbol, tf: TF_LABELS[interval] });
      }
    } finally {
      if (inflightRef.current === ac) {
        inflightRef.current = null;
        setLoading(false);
      }
    }
  }, [market, symbol, interval, renderChartBundle, putClientCache]);

  useEffect(() => {
    if (!hydrated) return;
    void fetchKlines(true, false);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible" && replayModeRef.current === "idle") void fetchKlines(false, false);
    }, REFRESH_MS);
    const onWake = () => {
      if (document.visibilityState === "visible" && replayModeRef.current === "idle") void fetchKlines(false, false);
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

  // Lightweight 3-second shared live price tick sync (non-blocking scanner patch + O(1) last candle update)
  useEffect(() => {
    if (!hydrated) return;

    const pollLivePrices = async () => {
      if (document.visibilityState !== "visible") return;
      if (isPanningRef.current || livePriceInflightRef.current) return;
      livePriceInflightRef.current = true;

      try {
        const headers: Record<string, string> = {};
        if (livePriceEtagRef.current) {
          headers["If-None-Match"] = livePriceEtagRef.current;
        }
        const res = await fetch("/api/live-prices", { cache: "no-store", headers });
        if (res.status === 304) {
          setLastSyncMs(Date.now());
          return;
        }
        if (!res.ok) return;

        const etag = res.headers.get("ETag");
        if (etag) livePriceEtagRef.current = etag;
        const json = (await res.json()) as { updatedAt?: number; prices?: Record<string, number> };
        if (isPanningRef.current || !json.prices) return;

        const prices = json.prices;
        const tickTimeMs = typeof json.updatedAt === "number" && json.updatedAt > 0 ? json.updatedAt : Date.now();

        runAlertEvaluation(prices);

        if (marketRef.current !== "um_futures") {
          setLastSyncMs(tickTimeMs);
          return;
        }

        startTransition(() => {
          setSymbols((prev) => {
            if (prev.length === 0) return prev;
            const resPatch = patchClientSymbolsWithLivePrices(prev, prices);
            return resPatch.changedCount > 0 ? resPatch.next : prev;
          });
        });

        const activeSym = symbolRef.current;
        const activeTf = intervalRef.current;
        const livePx = prices[activeSym];
        const curData = dataRef.current;

        if (replayModeRef.current === "idle" && curData && curData.candles.length > 0 && curData.latest && Number.isFinite(livePx) && livePx > 0) {
          const nextCandles = applyLivePriceToCandles(curData.candles, activeTf, {
            symbol: activeSym,
            price: livePx,
            timeMs: tickTimeMs,
          });
          const prevLast = curData.candles[curData.candles.length - 1];
          const nextLast = nextCandles[nextCandles.length - 1];
          const barChanged =
            nextLast.time > prevLast.time
            || nextLast.close !== prevLast.close
            || nextLast.high !== prevLast.high
            || nextLast.low !== prevLast.low
            || nextLast.volume !== prevLast.volume;

          if (nextLast.time >= prevLast.time && barChanged) {
            const isNewBar = nextLast.time > prevLast.time;
            curData.candles = nextCandles;

            const closes = nextCandles.map((c) => c.close);
            const tailIdx = closes.length - 1;
            const tLast = nextLast.time as UTCTimestamp;
            const e9Arr = calcEma(closes, 9);
            const e21Arr = calcEma(closes, 21);
            const e20Arr = calcEma(closes, 20);
            const s50Arr = calcSma(closes, 50);
            const r14Arr = calcRsi(closes, 14);
            const lastE9 = e9Arr[tailIdx];
            const lastE21 = e21Arr[tailIdx];
            const lastE20 = e20Arr[tailIdx];
            const lastS50 = s50Arr[tailIdx];
            const lastR14 = r14Arr[tailIdx];

            const upsertPoint = (arr: { time: UTCTimestamp; value: number }[], val: number | null) => {
              if (val === null) return;
              const prevPt = arr[arr.length - 1];
              if (prevPt && Number(prevPt.time) === nextLast.time) {
                prevPt.value = val;
              } else {
                arr.push({ time: tLast, value: val });
              }
            };
            upsertPoint(curData.ema9, lastE9);
            upsertPoint(curData.ema21, lastE21);
            upsertPoint(curData.ema20, lastE20);
            upsertPoint(curData.sma50, lastS50);
            upsertPoint(curData.rsi14, lastR14);

            const cvdRes = calcCvdSeries(nextCandles);
            curData.cvdPoints = cvdRes.points;
            const cvdDivChanged = cvdRes.divergences.length !== curData.cvdDivs.length;
            curData.cvdDivs = cvdRes.divergences;
            const lastCvd = cvdRes.points[cvdRes.points.length - 1] ?? null;

            const bo = detectBreakouts(nextCandles, { lookback: 20, minGap: 6, strongVolRatio: 1.5 });
            const lastBoUpper = bo.upper[tailIdx];
            const lastBoLower = bo.lower[tailIdx];
            const boByTime = new Map<number, BreakoutSignal>();
            for (const sig of bo.signals) boByTime.set(sig.time, sig);
            const lastBoSig = boByTime.get(nextLast.time) ?? null;
            const prevBoSigCount = curData.breakouts.length;
            curData.breakouts = bo.signals;
            curData.breakoutByTime = boByTime;
            curData.latestBreakout = bo.signals[bo.signals.length - 1] ?? null;
            upsertPoint(curData.boUpper, lastBoUpper);
            upsertPoint(curData.boLower, lastBoLower);

            let rsiDivChanged = false;
            if (isNewBar) {
              const divs = detectRsiDivergences(nextCandles, r14Arr, { includeHidden: false });
              rsiDivChanged = divs.length !== curData.divs.length;
              curData.divs = divs;
              const divByEnd = new Map<number, RsiDivergence>();
              for (const d of divs) divByEnd.set(d.endTime, d);
              curData.divByEndTime = divByEnd;
            }

            const lrcLen = lrcLenRef.current;
            let curLrc = curData.lrc;
            if (isNewBar) {
              const lrcCandles = nextCandles.length > lrcLen ? nextCandles.slice(0, -1) : nextCandles;
              curLrc = calcLinRegChannel(lrcCandles, lrcLen, 2.0, 2.0);
              curData.lrc = curLrc;
              const nextLrcU: { time: UTCTimestamp; value: number }[] = [];
              const nextLrcM: { time: UTCTimestamp; value: number }[] = [];
              const nextLrcL: { time: UTCTimestamp; value: number }[] = [];
              if (curLrc) {
                for (let idx = curLrc.startIndex; idx <= curLrc.endIndex; idx++) {
                  const jBack = curLrc.endIndex - idx;
                  const m = curLrc.endMid + curLrc.slopeTv * jBack;
                  const u = m + curLrc.upperMult * curLrc.stdDev;
                  const l = m - curLrc.lowerMult * curLrc.stdDev;
                  const cBar = nextCandles[idx];
                  const tt = cBar.time as UTCTimestamp;
                  nextLrcU.push({ time: tt, value: u });
                  nextLrcM.push({ time: tt, value: m });
                  nextLrcL.push({ time: tt, value: l });
                  const existingHud = curData.byTime.get(cBar.time);
                  if (existingHud) {
                    existingHud.lrcUpper = u;
                    existingHud.lrcMid = m;
                    existingHud.lrcLower = l;
                  }
                }
                if (nextCandles.length > lrcLen && curLrc.endIndex === nextCandles.length - 2) {
                  const pm = curLrc.endMid - curLrc.slopeTv;
                  nextLrcU.push({ time: tLast, value: pm + curLrc.upperMult * curLrc.stdDev });
                  nextLrcM.push({ time: tLast, value: pm });
                  nextLrcL.push({ time: tLast, value: pm - curLrc.lowerMult * curLrc.stdDev });
                }
              }
              curData.lrcUpper = nextLrcU;
              curData.lrcMid = nextLrcM;
              curData.lrcLower = nextLrcL;
            }

            let lu = curData.latest.lrcUpper;
            let lm = curData.latest.lrcMid;
            let ll = curData.latest.lrcLower;
            if (curLrc && nextCandles.length > lrcLen && curLrc.endIndex === nextCandles.length - 2) {
              lm = curLrc.endMid - curLrc.slopeTv;
              lu = lm + curLrc.upperMult * curLrc.stdDev;
              ll = lm - curLrc.lowerMult * curLrc.stdDev;
            } else if (curLrc && curLrc.endIndex === nextCandles.length - 1) {
              lm = curLrc.endMid;
              lu = curLrc.endUpper;
              ll = curLrc.endLower;
            }

            const nextPct = nextLast.open > 0 ? ((nextLast.close - nextLast.open) / nextLast.open) * 100 : 0;
            const nextLatest: HudBar = {
              time: nextLast.time,
              open: nextLast.open,
              high: nextLast.high,
              low: nextLast.low,
              close: nextLast.close,
              volume: nextLast.volume,
              pct: nextPct,
              ema9: lastE9,
              ema21: lastE21,
              ema20: lastE20,
              sma50: lastS50,
              lrcUpper: lu,
              lrcMid: lm,
              lrcLower: ll,
              rsi14: lastR14,
              boUpper: lastBoUpper,
              boLower: lastBoLower,
              breakout: lastBoSig,
            };
            curData.latest = nextLatest;
            curData.byTime.set(nextLast.time, nextLatest);

            const r = refs.current;
            if (r) {
              const p = PALETTE[themeRef.current];
              try {
                r.candle.update({
                  time: tLast,
                  open: nextLast.open,
                  high: nextLast.high,
                  low: nextLast.low,
                  close: nextLast.close,
                });
                if (r.volume) {
                  const upC = r.volumeIsOverlay ? p.volOverlayUp : p.volUp;
                  const dnC = r.volumeIsOverlay ? p.volOverlayDown : p.volDown;
                  r.volume.update({
                    time: tLast,
                    value: nextLast.volume,
                    color: nextLast.close >= nextLast.open ? upC : dnC,
                  });
                }
                if (lastE9 !== null) r.ema9.update({ time: tLast, value: lastE9 });
                if (lastE21 !== null) r.ema21.update({ time: tLast, value: lastE21 });
                if (lastE20 !== null) r.ema20.update({ time: tLast, value: lastE20 });
                if (lastS50 !== null) r.sma50.update({ time: tLast, value: lastS50 });
                if (lastBoUpper !== null) r.boUpper.update({ time: tLast, value: lastBoUpper });
                if (lastBoLower !== null) r.boLower.update({ time: tLast, value: lastBoLower });
                if (r.rsi && lastR14 !== null) r.rsi.update({ time: tLast, value: lastR14 });
                if (lastCvd && r.cvdHist && r.cvdLine) {
                  r.cvdHist.update({
                    time: tLast,
                    value: lastCvd.delta,
                    color: lastCvd.delta >= 0 ? p.cvdUp : p.cvdDown,
                  });
                  r.cvdLine.update({ time: tLast, value: lastCvd.cvd });
                  if (cvdDivChanged && r.cvdMarkers) {
                    const mks: SeriesMarker<Time>[] = curData.cvdDivs.slice(-MAX_DIV_LINES).map((d) => ({
                      time: d.time as UTCTimestamp,
                      position: d.kind === "bull" ? "belowBar" : "aboveBar",
                      color: d.kind === "bull" ? p.up : p.down,
                      shape: d.kind === "bull" ? "arrowUp" : "arrowDown",
                      text: d.kind === "bull" ? "CVD+" : "CVD-",
                    }));
                    mks.sort((a, b) => Number(a.time) - Number(b.time));
                    r.cvdMarkers.setMarkers(mks);
                  }
                }
                if (isNewBar) {
                  r.lrcUpper.setData(curData.lrcUpper);
                  r.lrcMid.setData(curData.lrcMid);
                  r.lrcLower.setData(curData.lrcLower);
                  if (rsiDivChanged) {
                    syncDivergences(r, themeRef.current, showRsiDivRef.current);
                  } else if (bo.signals.length !== prevBoSigCount || lastBoSig) {
                    syncCandleMarkers(r, themeRef.current, showRsiDivRef.current, showBreakoutRef.current);
                  }
                } else if (bo.signals.length !== prevBoSigCount || lastBoSig) {
                  syncCandleMarkers(r, themeRef.current, showRsiDivRef.current, showBreakoutRef.current);
                }
                if (showVpvrRef.current) {
                  r.vpvrPrimitive.setState({
                    theme: themeRef.current,
                    visible: true,
                    candles: nextCandles,
                    precision: curData.precision,
                  });
                }
              } catch {
                /* ignore if chart instance was mid-reset */
              }
            }

            if (isNewBar) setBarCount(nextCandles.length);
            if (bo.signals.length !== prevBoSigCount) {
              setBoCount(bo.signals.length);
              setLatestBo(curData.latestBreakout);
            }
            if (cvdDivChanged) setCvdDivCount(curData.cvdDivs.length);
            if (rsiDivChanged) {
              setDivCount(curData.divs.length);
              setLatestDiv(curData.divs[curData.divs.length - 1] ?? null);
            }
            if (hoverTimeRef.current === nextLast.time) {
              hudUpdaterRef.current?.(nextLatest, null);
            }
            setLatest(nextLatest);
            putClientCache("um_futures", activeSym, activeTf, nextCandles, hasMoreHistoryRef.current);
          }
        }

        setLastSyncMs(tickTimeMs);
      } catch {
        /* non-blocking: next 3s tick or 15s full sync will recover */
      } finally {
        livePriceInflightRef.current = false;
      }
    };

    const id = window.setInterval(() => {
      void pollLivePrices();
    }, LIVE_PRICE_POLL_MS);
    const onWake = () => {
      if (document.visibilityState === "visible") void pollLivePrices();
    };
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [hydrated, putClientCache, runAlertEvaluation]);

  // Daily unique visitor pill: record once per mount, then poll the shared counter smoothly.
  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;

    const readStoredId = (): string | null => {
      try {
        return window.localStorage.getItem(VISITOR_STORAGE_KEY);
      } catch {
        return null;
      }
    };

    async function recordVisit() {
      const clientId = readStoredId();
      // Non-PII device signature: viewport class only, no fingerprint of user identity.
      const screenSig = `${window.screen?.width || 0}x${window.screen?.height || 0}|${Math.round((window.devicePixelRatio || 1) * 10)}`;
      try {
        const res = await fetch("/api/visitors", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId, screenSig }),
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { todayUnique?: unknown; clientId?: unknown };
        if (cancelled) return;
        const serverVid = json.clientId;
        if (typeof serverVid === "string" && serverVid) {
          try {
            window.localStorage.setItem(VISITOR_STORAGE_KEY, serverVid);
          } catch {
            /* private mode / quota: cookie anchor still dedupes */
          }
        }
        if (typeof json.todayUnique === "number") setTodayVisitors(json.todayUnique);
      } catch {
        /* non-blocking: the poll below recovers */
      }
    }

    const refreshVisitors = async () => {
      try {
        const res = await fetch("/api/visitors", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { todayUnique?: unknown };
        if (cancelled) return;
        if (typeof json.todayUnique === "number") setTodayVisitors(json.todayUnique);
      } catch {
        /* non-blocking */
      }
    };

    void recordVisit();

    const id = window.setInterval(() => {
      void refreshVisitors();
    }, VISITOR_POLL_MS);
    const onWake = () => {
      if (document.visibilityState === "visible") void refreshVisitors();
    };
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [hydrated]);

  const activeLayoutPreset = useMemo(() => getChartLayoutPreset(chartLayoutId), [chartLayoutId]);
  const isMultiChart = activeLayoutPreset.count > 1;
  const symbolOptions = useMemo(() => symbols.map((s) => s.symbol), [symbols]);
  const resolvedChartSlots = useMemo(
    () => resolveSlotsForMarket(chartSlots, activeLayoutPreset.count, symbol, interval, symbolOptions),
    [chartSlots, activeLayoutPreset.count, symbol, interval, symbolOptions],
  );
  const livePriceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of symbols) {
      if (Number.isFinite(s.lastPrice) && s.lastPrice > 0) {
        map.set(s.symbol, s.lastPrice);
      }
    }
    return map;
  }, [symbols]);

  const handleExitReplay = useCallback(() => {
    const master = masterReplayCandlesRef.current;
    masterReplayCandlesRef.current = [];
    replayModeRef.current = "idle";
    prevReplayIdxRef.current = null;
    hoverTimeRef.current = null;
    hudUpdaterRef.current?.(null, null);
    setReplayPlaying(false);
    setReplayMode("idle");
    setReplayTotalBars(0);
    const r = refs.current;
    if (r) {
      r.replayOverlay.setState({ theme: themeRef.current, picking: false });
      r.replayOverlay.setHover(null);
      r.chart.timeScale().applyOptions({
        shiftVisibleRangeOnNewBar: true,
        allowShiftVisibleRangeOnWhitespaceReplacement: true,
      });
    }
    if (master.length > 0) {
      renderChartBundle(master, master.length, 0, true, symbolRef.current, intervalRef.current, marketRef.current);
    }
    void fetchKlines(false, false);
  }, [fetchKlines, renderChartBundle]);

  const commitReplayCut = useCallback((idx: number) => {
    const master = masterReplayCandlesRef.current;
    if (master.length < 12) return;
    const clamped = Math.max(10, Math.min(master.length - 2, idx));
    replayModeRef.current = "ready";
    prevReplayIdxRef.current = null;
    replayIndexRef.current = clamped;
    setReplayPlaying(false);
    setReplayIndex(clamped);
    setReplayMode("ready");
    const r = refs.current;
    if (r) {
      r.replayOverlay.setState({ theme: themeRef.current, picking: false });
      r.replayOverlay.setHover(null);
      r.chart.timeScale().applyOptions({
        shiftVisibleRangeOnNewBar: false,
        allowShiftVisibleRangeOnWhitespaceReplacement: false,
      });
    }
  }, []);
  commitReplayCutRef.current = commitReplayCut;

  const handleEnterReplay = useCallback(() => {
    if (replayModeRef.current !== "idle") {
      handleExitReplay();
      return;
    }
    const master = dataRef.current?.candles ? [...dataRef.current.candles] : [];
    if (master.length < 12) return;
    if (isMultiChart) {
      setChartLayoutId("1");
    }
    setFiboDraftA(null);
    setFiboDrawMode("idle");
    masterReplayCandlesRef.current = master;
    replayModeRef.current = "pick";
    replayIndexRef.current = master.length - 1;
    setReplayTotalBars(master.length);
    setReplayPlaying(false);
    setReplayIndex(master.length - 1);
    setReplayPaper(createInitialReplayPaper(10_000));
    setReplayMode("pick");
    refs.current?.replayOverlay.setState({ theme: themeRef.current, picking: true });
  }, [handleExitReplay, isMultiChart]);

  const handlePickCut = useCallback(() => {
    const master = masterReplayCandlesRef.current;
    if (master.length < 12) return;
    setReplayPlaying(false);
    prevReplayIdxRef.current = null;
    replayModeRef.current = "pick";
    setReplayMode("pick");
    const r = refs.current;
    if (r) {
      hoverTimeRef.current = null;
      hudUpdaterRef.current?.(null, null);
      const prevRange = r.chart.timeScale().getVisibleLogicalRange();
      const computed = buildComputed(master, lrcLenRef.current);
      dataRef.current = computed;
      setLatest(computed.latest);
      setPrecision(computed.precision);
      setDivCount(computed.divs.length);
      setCvdDivCount(computed.cvdDivs.length);
      setBoCount(computed.breakouts.length);
      setLatestDiv(computed.divs[computed.divs.length - 1] ?? null);
      setLatestBo(computed.latestBreakout);
      setBarCount(master.length);
      applyChartSeriesData(r, computed, themeRef.current);
      if (prevRange) r.chart.timeScale().setVisibleLogicalRange(prevRange);
      r.replayOverlay.setState({ theme: themeRef.current, picking: true });
    }
  }, [applyChartSeriesData]);

  const handleReplayStepBack = useCallback(() => {
    setReplayPlaying(false);
    setReplayIndex((i) => Math.max(0, i - 1));
  }, []);

  const handleReplayStepForward = useCallback(() => {
    setReplayPlaying(false);
    setReplayIndex((i) => {
      const maxIdx = Math.max(0, masterReplayCandlesRef.current.length - 1);
      return Math.min(maxIdx, i + 1);
    });
  }, []);

  const handleReplayTogglePlay = useCallback(() => {
    if (replayModeRef.current !== "ready") return;
    setReplayPlaying((p) => !p);
  }, []);

  const handleReplayScrub = useCallback((idx: number) => {
    setReplayPlaying(false);
    const maxIdx = Math.max(0, masterReplayCandlesRef.current.length - 1);
    setReplayIndex(Math.max(0, Math.min(maxIdx, Math.round(idx))));
  }, []);

  const handleReplayBuy = useCallback(() => {
    const master = masterReplayCandlesRef.current;
    const bar = master[replayIndexRef.current] ?? dataRef.current?.latest;
    if (!bar || !Number.isFinite(bar.close) || bar.close <= 0) return;
    setReplayPaper((prev) => {
      const margin = Math.min(1000, Math.max(0, prev.balanceUsd > 0 ? prev.balanceUsd : 0));
      const lev = activeRiskPlanRef.current?.leverage ?? 10;
      if (margin <= 0) return prev;
      return openReplayPosition(prev, "long", bar.close, bar.time, margin, lev);
    });
  }, []);

  const handleReplaySell = useCallback(() => {
    const master = masterReplayCandlesRef.current;
    const bar = master[replayIndexRef.current] ?? dataRef.current?.latest;
    if (!bar || !Number.isFinite(bar.close) || bar.close <= 0) return;
    setReplayPaper((prev) => {
      const margin = Math.min(1000, Math.max(0, prev.balanceUsd > 0 ? prev.balanceUsd : 0));
      const lev = activeRiskPlanRef.current?.leverage ?? 10;
      if (margin <= 0) return prev;
      return openReplayPosition(prev, "short", bar.close, bar.time, margin, lev);
    });
  }, []);

  const handleReplayClosePos = useCallback(() => {
    const master = masterReplayCandlesRef.current;
    const bar = master[replayIndexRef.current] ?? dataRef.current?.latest;
    if (!bar || !Number.isFinite(bar.close) || bar.close <= 0) return;
    setReplayPaper((prev) => closeReplayPosition(prev, bar.close, bar.time));
  }, []);

  const handleReplayResetPaper = useCallback(() => {
    setReplayPaper(createInitialReplayPaper(10_000));
  }, []);

  // Sync replay canvas primitive with theme & picking state
  useEffect(() => {
    refs.current?.replayOverlay.setState({
      theme,
      picking: replayMode === "pick",
    });
  }, [theme, replayMode]);

  // Sync paper trade entry/exit arrows on candles
  useEffect(() => {
    const r = refs.current;
    if (!r || !dataRef.current) return;
    syncCandleMarkers(r, themeRef.current, showRsiDivRef.current, showBreakoutRef.current);
  }, [replayPaper, replayMode, syncCandleMarkers]);

  // Recompute & render truncated candle slice whenever replayIndex changes in "ready" mode
  useEffect(() => {
    if (replayMode !== "ready") return;
    const master = masterReplayCandlesRef.current;
    const r = refs.current;
    if (!r || master.length === 0) return;
    const idx = Math.max(0, Math.min(master.length - 1, replayIndex));
    const slice = master.slice(0, idx + 1);
    hoverTimeRef.current = null;
    hudUpdaterRef.current?.(null, null);
    const prevRange = r.chart.timeScale().getVisibleLogicalRange();
    const computed = buildComputed(slice, lrcLenRef.current);
    dataRef.current = computed;
    forecastRef.current = null;
    forecastByTimeRef.current = new Map();
    setForecast(null);
    setLatest(computed.latest);
    setPrecision(computed.precision);
    setDivCount(computed.divs.length);
    setCvdDivCount(computed.cvdDivs.length);
    setBoCount(computed.breakouts.length);
    setLatestDiv(computed.divs[computed.divs.length - 1] ?? null);
    setLatestBo(computed.latestBreakout);
    setBarCount(slice.length);
    applyChartSeriesData(r, computed, themeRef.current);
    syncForecastOnChart(r, null, themeRef.current, false, false, computed.precision, computed.minMove);
    const nextRange = calcReplayVisibleRange(prevRange, prevReplayIdxRef.current, idx);
    prevReplayIdxRef.current = idx;
    if (nextRange) {
      r.chart.timeScale().setVisibleLogicalRange(nextRange);
    }
  }, [replayMode, replayIndex, applyChartSeriesData, syncForecastOnChart]);

  // Playback timer
  useEffect(() => {
    if (!replayPlaying || replayMode !== "ready") return;
    const ms = replayIntervalMs(replaySpeed);
    const id = window.setInterval(() => {
      setReplayIndex((prev) => {
        const maxIdx = Math.max(0, masterReplayCandlesRef.current.length - 1);
        return prev < maxIdx ? prev + 1 : prev;
      });
    }, ms);
    return () => window.clearInterval(id);
  }, [replayPlaying, replayMode, replaySpeed]);

  // Auto-pause at last bar
  useEffect(() => {
    if (!replayPlaying || replayMode !== "ready") return;
    const maxIdx = Math.max(0, masterReplayCandlesRef.current.length - 1);
    if (replayIndex >= maxIdx) {
      setReplayPlaying(false);
    }
  }, [replayPlaying, replayMode, replayIndex]);

  // Escape exits pick mode
  useEffect(() => {
    if (replayMode !== "pick") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleExitReplay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [replayMode, handleExitReplay]);

  // Reset replay cleanly if symbol, interval, or market changes
  useEffect(() => {
    if (replayModeRef.current === "idle") return;
    replayModeRef.current = "idle";
    prevReplayIdxRef.current = null;
    masterReplayCandlesRef.current = [];
    setReplayPlaying(false);
    setReplayMode("idle");
    setReplayTotalBars(0);
    setReplayPaper(createInitialReplayPaper(10_000));
    const r = refs.current;
    if (r) {
      r.replayOverlay.setState({ theme: themeRef.current, picking: false });
      r.replayOverlay.setHover(null);
      r.chart.timeScale().applyOptions({
        shiftVisibleRangeOnNewBar: true,
        allowShiftVisibleRangeOnWhitespaceReplacement: true,
      });
    }
  }, [symbol, interval, market]);

  const handleSelectLayout = useCallback((nextLayoutId: string) => {
    const nextPreset = getChartLayoutPreset(nextLayoutId);
    if (nextPreset.count > 1 && replayModeRef.current !== "idle") {
      handleExitReplay();
    }
    setChartLayoutId(nextPreset.id);
    setChartSlots((prev) => resolveSlotsForMarket(prev, nextPreset.count, symbolRef.current, intervalRef.current, symbolOptions));
    setActiveSlotIndex((prev) => (prev >= nextPreset.count ? 0 : prev));
    setLayoutMenuOpen(false);
    if (nextPreset.count === 1) {
      window.requestAnimationFrame(() => {
        const r = refs.current;
        const el = stageRef.current;
        if (r && el && el.clientWidth > 0 && el.clientHeight > 0) {
          r.chart.resize(el.clientWidth, el.clientHeight);
        }
      });
    }
  }, [handleExitReplay, symbolOptions]);

  const handleToggleChartSync = useCallback((key: keyof ChartSyncOptions) => {
    const nextVal = !chartSync[key];
    setChartSync((prev) => ({ ...prev, [key]: nextVal }));
    if (key === "symbol" && nextVal) {
      const targetSym = resolvedChartSlots[activeSlotIndex]?.symbol ?? symbolRef.current;
      setChartSlots((prev) =>
        resolveSlotsForMarket(prev, activeLayoutPreset.count, targetSym, intervalRef.current, symbolOptions).map((s) => ({
          ...s,
          symbol: targetSym,
        })),
      );
      if (targetSym !== symbolRef.current) {
        savedChartViewRef.current = null;
        setSymbol(targetSym);
      }
    }
    if (key === "interval" && nextVal) {
      const targetTf = resolvedChartSlots[activeSlotIndex]?.interval ?? intervalRef.current;
      setChartSlots((prev) =>
        resolveSlotsForMarket(prev, activeLayoutPreset.count, symbolRef.current, targetTf, symbolOptions).map((s) => ({
          ...s,
          interval: targetTf,
        })),
      );
      if (targetTf !== intervalRef.current) {
        savedChartViewRef.current = null;
        setIntervalTf(targetTf);
      }
    }
  }, [chartSync, resolvedChartSlots, activeSlotIndex, activeLayoutPreset.count, symbolOptions]);

  const handleSelectSlot = useCallback((idx: number) => {
    setActiveSlotIndex(idx);
    const slot = resolvedChartSlots[idx];
    if (!slot) return;
    if (slot.symbol !== symbolRef.current) {
      savedChartViewRef.current = null;
      setSymbol(slot.symbol);
    }
    if (slot.interval !== intervalRef.current) {
      savedChartViewRef.current = null;
      setIntervalTf(slot.interval);
    }
  }, [resolvedChartSlots]);

  const handleSlotSymbolChange = useCallback((idx: number, rawSym: string) => {
    const nextSym = normalizeSymbol(rawSym);
    if (!nextSym) return;
    const syncAll = chartSync.symbol;
    setChartSlots((prev) => {
      const base = resolveSlotsForMarket(prev, activeLayoutPreset.count, symbolRef.current, intervalRef.current, symbolOptions);
      return base.map((slot, i) => (syncAll || i === idx ? { ...slot, symbol: nextSym } : slot));
    });
    if (syncAll || idx === activeSlotIndex) {
      if (nextSym !== symbolRef.current) {
        savedChartViewRef.current = null;
        setSymbol(nextSym);
      }
      const tf = resolvedChartSlots[idx]?.interval ?? intervalRef.current;
      setRecent((prev) => recordRecentCoin(prev, nextSym, tf));
    }
  }, [chartSync.symbol, activeLayoutPreset.count, activeSlotIndex, resolvedChartSlots, symbolOptions]);

  const handleSlotIntervalChange = useCallback((idx: number, nextTf: KlineInterval) => {
    const syncAll = chartSync.interval;
    setChartSlots((prev) => {
      const base = resolveSlotsForMarket(prev, activeLayoutPreset.count, symbolRef.current, intervalRef.current, symbolOptions);
      return base.map((slot, i) => (syncAll || i === idx ? { ...slot, interval: nextTf } : slot));
    });
    if (syncAll || idx === activeSlotIndex) {
      if (nextTf !== intervalRef.current) {
        savedChartViewRef.current = null;
        setIntervalTf(nextTf);
      }
      const sym = resolvedChartSlots[idx]?.symbol ?? symbolRef.current;
      setRecent((prev) => recordRecentCoin(prev, sym, nextTf));
    }
  }, [chartSync.interval, activeLayoutPreset.count, activeSlotIndex, resolvedChartSlots, symbolOptions]);

  const handleSwapSlots = useCallback((fromIdx: number, toIdx: number) => {
    setChartSlots((prev) => {
      const base = resolveSlotsForMarket(prev, activeLayoutPreset.count, symbolRef.current, intervalRef.current, symbolOptions);
      return swapChartSlots(base, fromIdx, toIdx);
    });
    // ช่อง active ต้องตามกราฟที่ถูกสลับไป (symbol/interval ของ active ไม่เปลี่ยน)
    setActiveSlotIndex((cur) => (cur === fromIdx ? toIdx : cur === toIdx ? fromIdx : cur));
  }, [activeLayoutPreset.count, symbolOptions]);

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
    if (isMultiChart) {
      const syncAll = chartSync.symbol;
      setChartSlots((prev) => {
        const base = resolveSlotsForMarket(prev, activeLayoutPreset.count, symbolRef.current, intervalRef.current, symbolOptions);
        return base.map((slot, i) => (syncAll || i === activeSlotIndex ? { ...slot, symbol: nextSym } : slot));
      });
    }
    setRecent((prev) => recordRecentCoin(prev, nextSym, intervalRef.current));
    setPickerOpen(false);
    setPickerQuery("");
  }, [isMultiChart, chartSync.symbol, activeLayoutPreset.count, activeSlotIndex, symbolOptions]);

  const handleSelectInterval = useCallback((nextTf: KlineInterval) => {
    if (nextTf !== intervalRef.current) {
      savedChartViewRef.current = null;
    }
    setIntervalTf(nextTf);
    if (isMultiChart) {
      const syncAll = chartSync.interval;
      setChartSlots((prev) => {
        const base = resolveSlotsForMarket(prev, activeLayoutPreset.count, symbolRef.current, intervalRef.current, symbolOptions);
        return base.map((slot, i) => (syncAll || i === activeSlotIndex ? { ...slot, interval: nextTf } : slot));
      });
    }
    setRecent((prev) => recordRecentCoin(prev, symbolRef.current, nextTf));
  }, [isMultiChart, chartSync.interval, activeLayoutPreset.count, activeSlotIndex, symbolOptions]);

  const handleToggleFavorite = useCallback((sym: string) => {
    setFavorites((prev) => toggleFavoriteSymbol(prev, sym));
  }, []);

  const handleScannerSortChange = useCallback((k: ScannerSortKey, d: SortDir) => {
    setScannerSortBy(k);
    setScannerSortDir(d);
  }, []);

  const handleScannerRefresh = useCallback(() => {
    void fetchSymbols(false, marketRef.current);
  }, [fetchSymbols]);

  const handleSelectMarket = useCallback((nextMarket: WorkspaceMarket) => {
    if (nextMarket === marketRef.current) return;
    savedChartViewRef.current = null;
    setMarket(nextMarket);
    if (nextMarket !== "um_futures") {
      setScannerFilter((cur) => (cur === "neg_funding" ? "all" : cur));
      setScannerSortBy((cur) => (cur === "fundingRatePct" ? "quoteVolume" : cur));
    }
  }, []);

  const handleAddAlert = useCallback((input: NewPriceAlertInput) => {
    setAlerts(addPriceAlert(input));
    void requestAlertNotificationPermission();
  }, []);

  const handleDeleteAlert = useCallback((id: string) => {
    setAlerts(removePriceAlert(id));
  }, []);

  const handleClearTriggeredAlerts = useCallback(() => {
    setAlerts(clearTriggeredAlerts());
  }, []);

  const handleRiskPlanChange = useCallback((next: RiskPlanState) => {
    const key = `${marketRef.current}|${symbolRef.current}`;
    const dp = Math.min(8, Math.max(0, precisionRef.current + 1));
    const roundPx = (v: number) => Number(v.toFixed(dp));
    setRiskPlans((prev) => {
      const cur = prev[key];
      let adjusted = next;
      if (cur && cur.side !== next.side && Number.isFinite(next.entry) && next.entry > 0) {
        const slDist = Math.max(next.entry * 0.002, Math.abs(next.entry - next.stopLoss));
        const tpDist = Math.max(next.entry * 0.004, Math.abs(next.takeProfit - next.entry));
        adjusted = {
          ...next,
          stopLoss: roundPx(next.side === "long" ? Math.max(next.entry * 0.0001, next.entry - slDist) : next.entry + slDist),
          takeProfit: roundPx(next.side === "long" ? next.entry + tpDist : Math.max(next.entry * 0.0001, next.entry - tpDist)),
        };
      }
      return { ...prev, [key]: adjusted };
    });
  }, []);

  const handleApplyRiskRR = useCallback((rr: number) => {
    const key = `${marketRef.current}|${symbolRef.current}`;
    const dp = Math.min(8, Math.max(0, precisionRef.current + 1));
    const roundPx = (v: number) => Number(v.toFixed(dp));
    setRiskPlans((prev) => {
      const cur = prev[key];
      if (!cur || !Number.isFinite(cur.entry) || cur.entry <= 0) return prev;
      const dist = Math.max(cur.entry * 0.001, Math.abs(cur.entry - cur.stopLoss));
      const tp = cur.side === "long" ? cur.entry + dist * rr : Math.max(cur.entry * 0.0001, cur.entry - dist * rr);
      return { ...prev, [key]: { ...cur, takeProfit: roundPx(tp) } };
    });
  }, []);

  const handleResetRiskPlan = useCallback(() => {
    const candles = dataRef.current?.candles;
    if (!candles || candles.length === 0) return;
    const key = `${marketRef.current}|${symbolRef.current}`;
    setRiskPlans((prev) => {
      const side = prev[key]?.side ?? "long";
      const seeded = seedDefaultRiskPlan(candles, precisionRef.current, side);
      return seeded ? { ...prev, [key]: seeded } : prev;
    });
  }, []);

  const handleResetWorkspace = useCallback(() => {
    const def = createDefaultWorkspaceState();
    clearWorkspaceState();
    try {
      window.localStorage.removeItem(SCANNER_COL_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_SCANNER_COL_STORAGE_KEY);
      for (const m of MARKET_OPTIONS) {
        window.localStorage.removeItem(symbolsCacheKey(m));
        window.sessionStorage.removeItem(symbolsCacheKey(m));
      }
    } catch {
      /* ignore */
    }
    savedChartViewRef.current = null;
    hasAppliedSavedViewRef.current = true;
    setRiskPlans({});
    setRiskPopoverOpen(false);
    setAlertsOpen(false);
    setLayoutMenuOpen(false);
    setActiveSlotIndex(0);
    if (replayModeRef.current !== "idle") {
      handleExitReplay();
    }
    applySavedWorkspace(def);
    window.dispatchEvent(new Event("jc-reset-columns"));
    setRestoredNotice({ kind: "reset" });
    window.setTimeout(() => setRestoredNotice(null), 2600);
    window.requestAnimationFrame(() => focusForecast());
  }, [applySavedWorkspace, focusForecast, handleExitReplay]);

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
      return favorites.map((sym) => ({ sym, tfLabel: null as string | null, tip: t("app.tipFav") }));
    }
    if (quickMode === "recent") {
      return recent.map((r) => ({
        sym: r.symbol,
        tfLabel: TF_LABELS[r.interval] ?? r.interval,
        tip: t("app.tipRecent", { time: formatRelativeTime(r.visitedAt, intlLocale), n: r.count }),
      }));
    }
    const topFromMarket = symbols.slice(0, 14).map((s) => s.symbol);
    const list = topFromMarket.length > 0 ? topFromMarket : [...DEFAULT_FAVORITES];
    return list.map((sym) => ({ sym, tfLabel: null as string | null, tip: t("app.tipTopVolume") }));
  }, [quickMode, favorites, recent, symbols, t, intlLocale]);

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
  const activeTicker = symbolMap.get(symbol);
  const fibo618Price = useMemo(
    () => activeFibo?.levels.find((l) => Math.abs(l.ratio - 0.618) < 0.001)?.price ?? null,
    [activeFibo],
  );
  const activeAlertsCount = useMemo(
    () => alerts.filter((a) => a.triggeredAt === null).length,
    [alerts],
  );

  const renderDockPanel = (id: PanelId) => {
    const layout = panels[id];
    if (!layout.open) return null;
    if (id === "forecast") {
      return (
        <DockPanelFrame
          key="forecast"
          id="forecast"
          title={t("dock.panelForecast")}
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
        title={t("dock.panelScanner")}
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
          market={market}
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
        ? t("common.up")
        : forecast.direction === "BEARISH"
          ? t("common.down")
          : t("common.flat")
      : undefined;

    const splitter = (
      <div
        className="jc-splitter is-v"
        role="separator"
        aria-orientation="vertical"
        aria-label={dock === "left" ? t("dock.resizeWidthLeftAria") : t("dock.resizeWidthRightAria")}
        title={t("dock.resizeWidthTitle")}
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
        <div className="dock-group-bar" role="toolbar" aria-label={t("dock.groupAria")}>
          <div className="dock-group-tabs" role="tablist">
            {ids.map((id) => {
              const isCurrent = sideGroupMode === "tabs" && activeId === id;
              const label = id === "scanner" ? t("dock.panelScanner") : t("dock.panelForecast");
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
                  title={t("dock.showFull", { label })}
                >
                  <span>{label}</span>
                  {badge && <span className="dock-group-badge num">{badge}</span>}
                </button>
              );
            })}
          </div>
          <div className="dock-group-modes" role="group" aria-label={t("dock.modesAria")}>
            <button
              type="button"
              className={`dock-group-mode-btn${sideGroupMode === "tabs" ? " is-on" : ""}`}
              aria-pressed={sideGroupMode === "tabs"}
              onClick={() => setSideGroupMode("tabs")}
              title={t("dock.modeTabsTitle")}
            >
              {t("dock.modeTabs")}
            </button>
            <button
              type="button"
              className={`dock-group-mode-btn${sideGroupMode === "columns" ? " is-on" : ""}`}
              aria-pressed={sideGroupMode === "columns"}
              onClick={() => setSideGroupMode("columns")}
              title={t("dock.modeColsTitle")}
            >
              {t("dock.modeCols")}
            </button>
            <button
              type="button"
              className={`dock-group-mode-btn${sideGroupMode === "stack" ? " is-on" : ""}`}
              aria-pressed={sideGroupMode === "stack"}
              onClick={() => setSideGroupMode("stack")}
              title={t("dock.modeStackTitle")}
            >
              {t("dock.modeStack")}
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
              aria-label={t("dock.resizeColsAria")}
              title={t("dock.resizeColsTitle")}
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
              aria-label={t("dock.resizeSplitAria")}
              title={t("dock.resizeSplitTitle")}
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
            <span>{t("app.subtitle")}</span>
          </div>
        </div>

        <div className="jc-sym-grp">
          <div className="jc-seg-box jc-market-seg" role="group" aria-label={t("app.marketGroup")}>
            <span className="jc-seg-label">{t("app.market")}</span>
            {MARKET_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                className={`jc-seg-btn${market === m ? " is-on" : ""}`}
                aria-pressed={market === m}
                onClick={() => handleSelectMarket(m)}
                title={
                  m === "um_futures"
                    ? t("app.marketFutures")
                    : m === "spot"
                      ? t("app.marketSpot")
                      : t("app.marketAlpha")
                }
              >
                {MARKET_LABELS[m]}
              </button>
            ))}
          </div>

          <div className="jc-sym-pick" ref={pickerWrapRef}>
            <button
              type="button"
              className="jc-sym-btn"
              onClick={() => setPickerOpen((v) => !v)}
              aria-expanded={pickerOpen}
              title={t("app.symbolPickTitle", { market: MARKET_LABELS[market] })}
            >
              <span>{coin}<small>/USDT</small></span>
              <span className="jc-sym-caret" aria-hidden="true">▾</span>
            </button>

            {pickerOpen && (
              <div className="jc-popover" role="dialog" aria-label={t("app.symbolDialog")}>
                <input
                  type="search"
                  className="jc-input"
                  autoFocus
                  placeholder={t("app.symbolPlaceholder")}
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                />
                <div className="jc-pop-tabs" role="group" aria-label={t("app.symbolFilter")}>
                  <button
                    type="button"
                    className={`jc-pop-tab${pickerFilter === "all" ? " is-on" : ""}`}
                    onClick={() => setPickerFilter("all")}
                  >
                    {t("app.tabAll", { n: symbols.length })}
                  </button>
                  <button
                    type="button"
                    className={`jc-pop-tab${pickerFilter === "fav" ? " is-on" : ""}`}
                    onClick={() => setPickerFilter("fav")}
                  >
                    ★ {t("app.tabFav", { n: favSet.size })}
                  </button>
                  <button
                    type="button"
                    className={`jc-pop-tab${pickerFilter === "recent" ? " is-on" : ""}`}
                    onClick={() => setPickerFilter("recent")}
                  >
                    🕒 {t("app.tabRecent", { n: recent.length })}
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
                              aria-label={starred ? t("app.unstarAria", { coin: item.coin }) : t("app.starAria", { coin: item.coin })}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleFavorite(item.symbol);
                              }}
                            >
                              {starred ? "★" : "☆"}
                            </button>
                            <b>{item.coin}/USDT</b>
                          </span>
                          <span className="mono">{formatChartPrice(item.lastPrice, calcPricePrecision([item.lastPrice]).precision)}</span>
                          <span className={`mono ${item.priceChangePercent >= 0 ? "pos" : "neg"}`}>
                            {item.priceChangePercent >= 0 ? "+" : ""}{item.priceChangePercent.toFixed(2)}%
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <div className="fc-meta">
                      {symbolsLoading ? t("app.symbolsLoading") : t("app.symbolsEmpty")}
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
            title={isCurrentFav ? t("app.favRemoveTitle", { coin }) : t("app.favAddTitle", { coin })}
          >
            {isCurrentFav ? `★ ${t("app.favOn")}` : `☆ ${t("app.favOff")}`}
          </button>

          {latest && (
            <span className="jc-px num">
              <AnimatedPrice value={latest.close} format={fmtTopPx} resetKey={symbol} />
              <AnimatedPrice
                value={latest.pct}
                format={fmtTopPct}
                className={latest.pct >= 0 ? "pos" : "neg"}
                flashClassName="is-small"
                resetKey={symbol}
              />
            </span>
          )}

          <span
            className="jc-live-tag"
            title={t("app.liveTitle", { cache: cacheTag, perf: `${t(`perf.${perfTier}` as I18nKey)}${liveFps ? ` · ${liveFps} FPS` : ""}` })}
          >
            <span className="beacon" aria-hidden="true" />
            {lastSyncMs !== null ? t("app.liveData", { time: formatBkkHms(lastSyncMs, intlLocale) }) : t("app.liveAuto")}
          </span>

          {todayVisitors !== null && (
            <span
              className="jc-visitor-tag num"
              title={t("app.visitorsTitle")}
            >
              <svg className="jc-vis-ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <circle cx="8" cy="5.2" r="2.6" />
                <path d="M2.8 13.4c.5-2.5 2.5-3.9 5.2-3.9s4.7 1.4 5.2 3.9" />
              </svg>
              <span>{t("app.visitorsToday")}</span>
              <b><SplitFlap value={todayVisitors.toLocaleString("en-US")} compact resetKey="visitors" /></b>
              <span>{t("app.visitorsUnit")}</span>
            </span>
          )}
        </div>

        <div className="jc-ctrl-grp">
          <div className="jc-seg-box" role="group" aria-label={t("app.tfGroup")}>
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

          <div className="jc-seg-box" role="group" aria-label={t("app.horizonGroup")}>
            <span className="jc-seg-label">{t("app.forecast")}</span>
            {FORECAST_HORIZONS.map((h) => (
              <button
                key={h}
                type="button"
                className={`jc-seg-btn${horizon === h ? " is-on" : ""}`}
                aria-pressed={horizon === h}
                onClick={() => setHorizon(h)}
                title={t("app.horizonTitle", { n: h })}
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
            title={t("app.focusForecastTitle")}
          >
            {t("app.focusForecast")}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-top"
            onClick={() => refs.current?.chart.timeScale().fitContent()}
            disabled={loading || barCount === 0 || isMultiChart}
            title={t("app.viewAllTitle", { n: barCount || KLINE_HISTORY_LIMIT })}
          >
            {t("app.viewAll")}
          </button>
          <button
            type="button"
            className={`btn btn-sm btn-top jc-replay-trigger-btn${replayMode !== "idle" ? " is-panel-on" : ""}`}
            onClick={handleEnterReplay}
            aria-pressed={replayMode !== "idle"}
            disabled={loading || barCount < 12}
            title={replayMode === "idle" ? t("app.replayOnTitle") : t("app.replayOffTitle")}
          >
            ⏪ {t("app.replay")}
          </button>
          <button
            type="button"
            className={`btn btn-sm btn-top${panels.forecast.open ? " is-panel-on" : ""}`}
            onClick={() => handleTogglePanelOpen("forecast")}
            aria-pressed={panels.forecast.open}
            title={t("app.panelForecastTitle")}
          >
            📊 {t("app.panelForecast")}
          </button>
          <button
            type="button"
            className={`btn btn-sm btn-top${panels.scanner.open ? " is-panel-on" : ""}`}
            onClick={() => handleTogglePanelOpen("scanner")}
            aria-pressed={panels.scanner.open}
            title={t("app.panelMarketTitle")}
          >
            📋 {t("app.panelMarket", { n: symbols.length || "…" })}
          </button>

          <MarketRegimeStrip regime={regime} />
          <CandleCloseCountdown interval={interval} />
          {market === "um_futures" && (
            <FundingCountdownChip
              fundingRatePct={activeTicker?.fundingRatePct ?? derivativesData?.funding?.fundingRatePct ?? null}
              nextFundingTimeMs={activeTicker?.nextFundingTimeMs ?? derivativesData?.funding?.nextFundingTimeMs ?? null}
              dailyFundingPct={activeTicker?.dailyFundingPct ?? derivativesData?.funding?.dailyFundingPct ?? null}
            />
          )}

          <div className="jc-alerts-wrap" ref={alertsWrapRef}>
            <button
              type="button"
              className={`btn btn-sm btn-top jc-alerts-btn${alertsOpen ? " is-panel-on" : ""}`}
              aria-expanded={alertsOpen}
              onClick={() => setAlertsOpen((v) => !v)}
              title={t("app.alertsTitle")}
            >
              🔔 {t("app.alerts")}
              {activeAlertsCount > 0 && <span className="jc-alerts-badge num">{activeAlertsCount}</span>}
            </button>
            {alertsOpen && (
              <AlertsDrawer
                alerts={alerts}
                currentSymbol={symbol}
                currentPrice={latest?.close ?? activeTicker?.lastPrice ?? null}
                fibo618Price={fibo618Price}
                precision={precision}
                onAdd={handleAddAlert}
                onDelete={handleDeleteAlert}
                onClearTriggered={handleClearTriggeredAlerts}
                onTestChime={playAlertChime}
                onClose={() => setAlertsOpen(false)}
              />
            )}
          </div>

          <div className="jc-layout-wrap" ref={layoutWrapRef}>
            <button
              type="button"
              className={`btn btn-sm btn-top jc-layout-btn${layoutMenuOpen || isMultiChart ? " is-panel-on" : ""}`}
              aria-expanded={layoutMenuOpen}
              onClick={() => setLayoutMenuOpen((v) => !v)}
              title={t("app.layoutTitle", { preset: layoutPresetName(activeLayoutPreset, t, locale) })}
            >
              <LayoutPresetIcon preset={activeLayoutPreset} size={18} />
              <span>{t("app.layout")}</span>
              {isMultiChart && <span className="jc-layout-count num">{activeLayoutPreset.count}</span>}
            </button>
            {layoutMenuOpen && (
              <LayoutMenuPopover
                layoutId={activeLayoutPreset.id}
                sync={chartSync}
                onSelectLayout={handleSelectLayout}
                onToggleSync={handleToggleChartSync}
                onClose={() => setLayoutMenuOpen(false)}
              />
            )}
          </div>

          <ThemeToggle />

          <LanguageSwitcher />

          <FontSizeControl />

          <a
            className="btn jc-github-link"
            href="https://github.com/jaturapornchai/jchart"
            target="_blank"
            rel="noopener noreferrer"
            title={t("app.githubTitle")}
            aria-label={t("app.githubAria")}
          >
            <svg className="jc-gh-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
              <path
                fill="currentColor"
                d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59 .4 .07 .55-.17 .55-.38 0-.19-.01-.82-.01-1.49-2.01 .37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53 .63-.01 1.08 .58 1.23 0.82 0.72 1.21 1.87 .87 2.33 .66 .07-.52 .28-.87 .51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87 .31-1.59 .82-2.15-.08-.2-.36-1.02 .08-2.12 0 0 .67-.21 2.2 .82 .64-.18 1.32-.27 2-.27s1.36 .09 2 .27c1.53-1.04 2.2-.82 2.2-.82 .44 1.1 .16 1.92 .08 2.12 .51 .56 .82 1.27 .82 2.15 0 3.07-1.87 3.75-3.65 3.95 .29 .25 .54 .73 .54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21 .15 .46 .55 .38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
              />
            </svg>
            <span>GitHub</span>
          </a>
        </div>
      </header>

      <div className="jc-coins-bar" role="navigation" aria-label={t("app.coinsBarAria")}>
        <div className="jc-qmode-seg" role="group" aria-label={t("app.qmodeAria")}>
          <button
            type="button"
            className={`jc-qmode-btn${quickMode === "fav" ? " is-on" : ""}`}
            onClick={() => setQuickMode("fav")}
          >
            ★ {t("app.tabFav", { n: favSet.size })}
          </button>
          <button
            type="button"
            className={`jc-qmode-btn${quickMode === "recent" ? " is-on" : ""}`}
            onClick={() => setQuickMode("recent")}
          >
            🕒 {t("app.tabRecent", { n: recent.length })}
          </button>
          <button
            type="button"
            className={`jc-qmode-btn${quickMode === "popular" ? " is-on" : ""}`}
            onClick={() => setQuickMode("popular")}
          >
            🔥 {t("app.tabPopular")}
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
                    aria-label={starred ? t("app.unstarAria", { coin: c }) : t("app.starAria", { coin: c })}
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
                        resetKey={sym}
                        compact
                      />
                    )}
                  </button>
                </div>
              );
            })
          ) : (
            <span className="jc-coins-empty">
              {quickMode === "fav"
                ? t("app.favEmpty")
                : t("app.recentEmpty")}
            </span>
          )}
        </div>

        <div className="jc-coins-actions">
          {quickMode === "recent" && recent.length > 0 && (
            <button
              type="button"
              className="coin-act-btn"
              onClick={() => setRecent([])}
              title={t("app.clearHistoryTitle")}
            >
              {t("app.clearHistory")}
            </button>
          )}
          <button
            type="button"
            className="coin-act-btn"
            onClick={() => setPickerOpen(true)}
            title={t("app.searchBtnTitle")}
          >
            + {t("app.searchBtn")}
          </button>
          <span
            className="jc-save-pill"
            title={restoredNotice ? (restoredNotice.kind === "restored" ? t("app.restored", { coin: restoredNotice.coin, tf: restoredNotice.tf }) : t("app.resetDone")) : t("app.saveAllTitle")}
          >
            💾 {t("app.saveAll")}
          </span>
          <button
            type="button"
            className="coin-act-btn"
            onClick={handleResetWorkspace}
            title={t("app.resetAllTitle")}
          >
            ↺ {t("app.resetAll")}
          </button>
        </div>
      </div>

      <div className="jc-toolbar">
        <div className="jc-toggles" role="group" aria-label={t("tg.group")}>
          <button type="button" className={`ind-pill${showForecast ? " is-on" : ""}`} aria-pressed={showForecast} onClick={() => setShowForecast((v) => !v)}>
            <span className="ind-sw sw-fc" aria-hidden="true" />{t("tg.forecastLine")}
          </button>
          <button
            type="button"
            className={`ind-pill${showModels ? " is-on" : ""}`}
            aria-pressed={showModels}
            disabled={!showForecast}
            onClick={() => setShowModels((v) => !v)}
          >
            <span className="ind-sw sw-models" aria-hidden="true" />{t("tg.models")}
          </button>
          <button type="button" className={`ind-pill${showVolume ? " is-on" : ""}`} aria-pressed={showVolume} onClick={() => setShowVolume((v) => !v)}>
            <span className="ind-sw sw-vol" aria-hidden="true" />{t("tg.volume")}
          </button>
          <button type="button" className={`ind-pill${showLrc ? " is-on" : ""}`} aria-pressed={showLrc} onClick={() => setShowLrc((v) => !v)}>
            <span className="ind-sw sw-lrc" aria-hidden="true" />LRC {resolvedLrcLen} (±2σ)
          </button>
          <div className="jc-lrc-seg" role="group" aria-label={t("tg.lrcGroup")}>
            <span className="jc-lrc-lbl">LRC</span>
            {LRC_LENGTH_OPTIONS.map((opt) => (
              <button
                key={String(opt)}
                type="button"
                className={`jc-lrc-btn${lrcSetting === opt ? " is-on" : ""}`}
                aria-pressed={lrcSetting === opt}
                onClick={() => setLrcSetting(opt)}
                title={opt === "auto" ? t("tg.lrcAutoTitle") : t("tg.lrcTitle", { n: opt })}
              >
                {opt === "auto" ? t("common.auto") : opt}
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
            <span className="ind-sw sw-div" aria-hidden="true" />{t("tg.rsiDiv")}{divCount > 0 ? ` (${divCount})` : ""}
          </button>
          <button
            type="button"
            className={`ind-pill${showCvd ? " is-on" : ""}`}
            aria-pressed={showCvd}
            onClick={() => setShowCvd((v) => !v)}
            title={t("tg.cvdTitle")}
          >
            <span className="ind-sw sw-cvd" aria-hidden="true" />CVD{cvdDivCount > 0 ? ` (${cvdDivCount})` : ""}
          </button>
          <button
            type="button"
            className={`ind-pill${showVpvr ? " is-on" : ""}`}
            aria-pressed={showVpvr}
            onClick={() => setShowVpvr((v) => !v)}
            title={t("tg.vpvrTitle")}
          >
            <span className="ind-sw sw-vpvr" aria-hidden="true" />VPVR
          </button>
          <button
            type="button"
            className={`ind-pill${showRiskPlan ? " is-on" : ""}`}
            aria-pressed={showRiskPlan}
            onClick={() => {
              setShowRiskPlan((prev) => {
                const next = !prev;
                setRiskPopoverOpen(next);
                return next;
              });
            }}
            title={t("tg.riskTitle")}
          >
            <span className="ind-sw sw-risk" aria-hidden="true" />{t("tg.risk")}
          </button>
          {showRiskPlan && (
            <button
              type="button"
              className={`jc-lrc-btn jc-risk-edit-btn${riskPopoverOpen ? " is-on" : ""}`}
              aria-pressed={riskPopoverOpen}
              onClick={() => setRiskPopoverOpen((v) => !v)}
              title={t("tg.riskAdjustTitle")}
            >
              ⚙ {t("tg.riskAdjust")}
            </button>
          )}
          <button
            type="button"
            className={`ind-pill${showBreakout ? " is-on" : ""}`}
            aria-pressed={showBreakout}
            onClick={() => setShowBreakout((v) => !v)}
            title={t("tg.breakoutTitle")}
          >
            <span className="ind-sw sw-bo" aria-hidden="true" />{t("tg.breakout")}{boCount > 0 ? ` (${boCount})` : ""}
          </button>
          <button
            type="button"
            className={`ind-pill${showFibo ? " is-on" : ""}`}
            aria-pressed={showFibo}
            onClick={() =>
              setShowFibo((v) => {
                if (v) {
                  setFiboDrawMode("idle");
                  setFiboDraftA(null);
                }
                return !v;
              })
            }
            title={t("tg.fiboTitle")}
          >
            <span className="ind-sw sw-fibo" aria-hidden="true" />
            Fibo {activeManualFibo ? `(${t("tg.fiboManual")})` : showFibo ? `${resolvedFiboLookback}` : ""}
          </button>
          <button
            type="button"
            className={`ind-pill jc-fibo-draw-btn${fiboDrawMode !== "idle" ? " is-draw" : ""}`}
            aria-pressed={fiboDrawMode !== "idle"}
            onClick={() => {
              if (fiboDrawMode === "idle") {
                if (replayModeRef.current === "pick") handleExitReplay();
                setShowFibo(true);
                setFiboDraftA(null);
                setFiboDrawMode("pickA");
              } else {
                setFiboDraftA(null);
                setFiboDrawMode("idle");
              }
            }}
            title={
              fiboDrawMode === "idle"
                ? t("tg.fiboDrawHint")
                : t("tg.fiboDrawActive")
            }
          >
            <span className="jc-fibo-draw-ico" aria-hidden="true">✏️</span>
            {fiboDrawMode === "pickA" ? t("tg.fiboPlaceA") : fiboDrawMode === "pickB" ? t("tg.fiboPlaceB") : t("tg.fiboManual")}
          </button>
          {(showFibo || fiboDrawMode !== "idle") && (
            <div className="jc-lrc-seg jc-fibo-seg" role="group" aria-label={t("tg.fiboGroup")}>
              <span className="jc-lrc-lbl">Fibo</span>
              {activeManualFibo ? (
                <button
                  type="button"
                  className="jc-lrc-btn is-reset"
                  onClick={() =>
                    setManualFibos((prev) => {
                      const next = { ...prev };
                      delete next[fiboKey];
                      return next;
                    })
                  }
                  title={t("tg.fiboBackAutoTitle")}
                >
                  ↺ {t("tg.fiboBackAuto")}
                </button>
              ) : (
                FIBO_LOOKBACK_OPTIONS.map((opt) => (
                  <button
                    key={String(opt)}
                    type="button"
                    className={`jc-lrc-btn${fiboLookback === opt ? " is-on" : ""}`}
                    aria-pressed={fiboLookback === opt}
                    onClick={() => setFiboLookback(opt)}
                    title={
                      opt === "auto"
                        ? t("tg.fiboLookbackAutoTitle")
                        : t("tg.fiboLookbackTitle", { n: opt })
                    }
                  >
                    {opt === "auto" ? t("common.auto") : opt}
                  </button>
                ))
              )}
              <button
                type="button"
                className={`jc-lrc-btn${showFiboExt ? " is-on" : ""}`}
                aria-pressed={showFiboExt}
                onClick={() => setShowFiboExt((v) => !v)}
                title={t("tg.fiboExtTitle")}
              >
                Ext
              </button>
              <button
                type="button"
                className={`jc-lrc-btn${showFiboBg ? " is-on" : ""}`}
                aria-pressed={showFiboBg}
                onClick={() => setShowFiboBg((v) => !v)}
                title={t("tg.fiboBandTitle")}
              >
                {t("tg.fiboBand")}
              </button>
            </div>
          )}
        </div>
        <span className="jc-hint">
          {loadingOlder
            ? t("st.loadingMore", { n: barCount.toLocaleString(intlLocale) })
            : barCount > 0
              ? t("st.history", { n: barCount.toLocaleString(intlLocale), extra: hasMoreHistory ? t("st.historyMore") : t("st.historyAll") })
              : t("st.thaiTime")}
        </span>
      </div>

      {market === "um_futures" && (
        <div className="jc-deriv-bar">
          <DerivativesStrip loading={derivativesLoading} data={derivativesData} />
        </div>
      )}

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
                aria-label={t("pane.resizeTopAria")}
                title={t("pane.resizeHeightTitle")}
                onMouseDown={(e) => startSlotSplitterResize(topPanels, "top", e)}
                onDoubleClick={() => topPanels.forEach((id) => handleChangeDock(id, "top"))}
              />
            </div>
          </div>
        )}

        <div className="jc-ws-mid">
          {renderSideSlot("left", leftPanels)}

          <div className={`jc-chart-col${isMultiChart ? " is-multi" : ""}`} ref={chartColRef}>
            <ChartHud
              symbol={symbol}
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
              showFibo={showFibo}
              activeFibo={activeFibo}
              hudUpdaterRef={hudUpdaterRef}
            />

            <div
              ref={stageRef}
              className={`jc-stage${fiboDrawMode !== "idle" ? " is-drawing" : ""}${replayMode === "pick" ? " is-replay-pick" : ""}`}
            />

            {isMultiChart && (
              <MultiChartGrid
                preset={activeLayoutPreset}
                slots={resolvedChartSlots}
                activeSlotIndex={activeSlotIndex}
                market={market}
                theme={theme}
                sync={chartSync}
                showVolume={showVolume}
                showEma921={showEma921}
                showLrc={showLrc}
                lrcSetting={lrcSetting}
                symbolOptions={symbolOptions}
                livePrices={livePriceMap}
                onSelectSlot={handleSelectSlot}
                onSlotSymbolChange={handleSlotSymbolChange}
                onSlotIntervalChange={handleSlotIntervalChange}
                onSwapSlots={handleSwapSlots}
              />
            )}

            {!isMultiChart && replayMode !== "idle" && (
              <ReplayBar
                mode={replayMode}
                playing={replayPlaying}
                speed={replaySpeed}
                currentIndex={replayIndex}
                totalBars={replayTotalBars}
                currentTimeLabel={
                  replayIndex >= 0 && masterReplayCandlesRef.current[replayIndex]
                    ? formatBkkCrosshair(masterReplayCandlesRef.current[replayIndex].time, intlLocale)
                    : latest
                      ? formatBkkCrosshair(latest.time, intlLocale)
                      : "-"
                }
                currentPrice={
                  replayIndex >= 0 && masterReplayCandlesRef.current[replayIndex]
                    ? masterReplayCandlesRef.current[replayIndex].close
                    : latest
                      ? latest.close
                      : null
                }
                precision={precision}
                paper={replayPaper}
                onPickCut={handlePickCut}
                onStepBack={handleReplayStepBack}
                onTogglePlay={handleReplayTogglePlay}
                onStepForward={handleReplayStepForward}
                onSpeedChange={setReplaySpeed}
                onScrub={handleReplayScrub}
                onBuy={handleReplayBuy}
                onSell={handleReplaySell}
                onClosePosition={handleReplayClosePos}
                onResetPaper={handleReplayResetPaper}
                onExit={handleExitReplay}
              />
            )}

            {fiboDrawMode !== "idle" && (
              <div className="fibo-draw-banner" role="status">
                <span className="fibo-draw-dot" aria-hidden="true" />
                <span>
                  {fiboDrawMode === "pickA"
                    ? t("fibo.drawStartBanner")
                    : t("fibo.drawEndBanner")}
                </span>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => {
                    setFiboDraftA(null);
                    setFiboDrawMode("idle");
                  }}
                >
                  {t("fibo.cancel")}
                </button>
              </div>
            )}

            {paneMetrics.map((m, idx) => {
              const showControls = paneMetrics.length > 1 || (showVolume && volumeMerged) || (showRsi && rsiMerged);
              if (!showControls || m.height < 26) return null;
              const label =
                m.id === "price"
                  ? t("pane.price")
                  : m.id === "volume"
                    ? t("pane.volume")
                    : m.id === "rsi"
                      ? "RSI 14"
                      : t("pane.cvd");
              return (
                <div
                  key={m.id}
                  className="pane-ctrl"
                  style={{ top: `${Math.round(m.top + 6)}px` }}
                  role="group"
                  aria-label={t("pane.manageAria", { label })}
                >
                  <span className="pane-ctrl-lbl">{label}</span>
                  {m.id === "price" && showVolume && volumeMerged && (
                    <button
                      type="button"
                      className="pane-ctrl-btn is-merge"
                      onClick={() => setVolumeMerged(false)}
                      title={t("pane.splitVolumeTitle")}
                    >
                      {t("pane.splitVolume")} ⊞
                    </button>
                  )}
                  {m.id === "price" && showRsi && rsiMerged && (
                    <button
                      type="button"
                      className="pane-ctrl-btn is-merge"
                      onClick={() => setRsiMerged(false)}
                      title={t("pane.splitRsiTitle")}
                    >
                      {t("pane.splitRsi")} ⊞
                    </button>
                  )}
                  {(m.id === "volume" || m.id === "rsi") && (
                    <button
                      type="button"
                      className="pane-ctrl-btn is-merge"
                      onClick={() => (m.id === "volume" ? setVolumeMerged(true) : setRsiMerged(true))}
                      title={t("pane.mergeTitle", { label })}
                    >
                      ⊟ {t("pane.merge")}
                    </button>
                  )}
                  {paneMetrics.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="pane-ctrl-btn"
                        disabled={idx === 0}
                        onClick={() => handleMovePane(m.id, "up")}
                        title={t("pane.moveUp", { label })}
                        aria-label={t("pane.moveUp", { label })}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        className="pane-ctrl-btn"
                        disabled={idx === paneMetrics.length - 1}
                        onClick={() => handleMovePane(m.id, "down")}
                        title={t("pane.moveDown", { label })}
                        aria-label={t("pane.moveDown", { label })}
                      >
                        ▼
                      </button>
                    </>
                  )}
                  {m.id !== "price" && (
                    <button
                      type="button"
                      className="pane-ctrl-btn is-close"
                      onClick={() => {
                        if (m.id === "volume") setShowVolume(false);
                        else if (m.id === "rsi") setShowRsi(false);
                        else if (m.id === "cvd") setShowCvd(false);
                      }}
                      title={t("pane.hide", { label })}
                      aria-label={t("pane.hide", { label })}
                    >
                      ✕
                    </button>
                  )}
                </div>
              );
            })}

            {showRiskPlan && riskPopoverOpen && activeRiskPlan && riskMetrics && (
              <RiskPlannerPopover
                plan={activeRiskPlan}
                metrics={riskMetrics}
                precision={precision}
                onChange={handleRiskPlanChange}
                onApplyRR={handleApplyRiskRR}
                onReset={handleResetRiskPlan}
                onClose={() => setRiskPopoverOpen(false)}
              />
            )}

            {alertToast && (
              <div className="jc-alert-toast" role="status" aria-live="polite">
                <span>{alertToast}</span>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => setAlertToast(null)}
                  aria-label={t("common.dismiss")}
                >
                  ✕
                </button>
              </div>
            )}

            {loading && (
              <div className="chart-overlay" role="status">
                <RadarSweep />
                <span className="chart-overlay-txt">
                  <span className="spin" aria-hidden="true" /> {t("chart.loading", { coin, tf: TF_LABELS[interval] })}
                </span>
              </div>
            )}
            {!loading && error && (
              <div className="chart-overlay is-err" role="alert">
                <span className="chart-overlay-txt">{t("chart.fetchFail", { symbol: error.symbol, tf: error.tf })}</span>
                <button type="button" className="btn btn-sm btn-gold" onClick={() => void fetchKlines(true, true)}>{t("common.retry")}</button>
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
                aria-label={t("pane.resizeBottomAria")}
                title={t("pane.resizeHeightTitle")}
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
            <div className={`dock-zone is-left${dragZone.zone === "left" ? " is-hot" : ""}`}>◧ {t("dock.zoneLeft")}</div>
            <div className={`dock-zone is-right${dragZone.zone === "right" ? " is-hot" : ""}`}>◨ {t("dock.zoneRight")}</div>
            <div className={`dock-zone is-top${dragZone.zone === "top" ? " is-hot" : ""}`}>⬒ {t("dock.zoneTop")}</div>
            <div className={`dock-zone is-bottom${dragZone.zone === "bottom" ? " is-hot" : ""}`}>⬓ {t("dock.zoneBottom")}</div>
            <div className={`dock-zone is-float${dragZone.zone === "float" ? " is-hot" : ""}`}>❐ {t("dock.zoneFloat")}</div>
          </div>
        )}
      </main>
    </div>
  );
}
