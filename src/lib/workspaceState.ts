import {
  DEFAULT_CHART_SYNC,
  getChartLayoutPreset,
  MAX_CHART_SLOTS,
  type ChartSlotState,
  type ChartSyncOptions,
} from "./chartLayouts.ts";
import { FIBO_LOOKBACK_OPTIONS, type FiboLookbackSetting } from "./fibonacci.ts";
import { FORECAST_HORIZONS, type ForecastHorizon } from "./forecast.ts";
import { KLINE_INTERVALS, LRC_LENGTH_OPTIONS, type KlineInterval, type LrcLengthSetting } from "./indicators.ts";

export { DEFAULT_CHART_SYNC, type ChartSlotState, type ChartSyncOptions };

export interface SavedFiboAnchor {
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
}

const MAX_MANUAL_FIBOS = 30;

export const WORKSPACE_STORAGE_KEY = "jc_workspace_v1";
export const DEFAULT_FAVORITES = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "BNBUSDT",
  "XRPUSDT",
  "DOGEUSDT",
  "SUIUSDT",
  "AVAXUSDT",
] as const;
export const MAX_RECENT_COINS = 16;
export const MIN_SIDE_WIDTH = 320;
export const MAX_SIDE_WIDTH = 920;
export const MIN_DOCK_H = 160;
export const MAX_DOCK_H = 560;
export const MIN_FLOAT_W = 320;
export const MIN_FLOAT_H = 240;

export type DockPosition = "left" | "right" | "top" | "bottom" | "float";
export type PanelId = "forecast" | "scanner";
export type SideGroupMode = "tabs" | "columns" | "stack";
export type WorkspaceMarket = "um_futures" | "spot" | "alpha";

export interface FloatRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DockPanelLayout {
  open: boolean;
  dock: DockPosition;
  size: number;
  floatRect: FloatRect;
  zIndex: number;
}

export interface ChartPaneWeights {
  price: number;
  volume: number;
  rsi: number;
  cvd: number;
}

export type ChartPaneId = "price" | "volume" | "rsi" | "cvd";

export const DEFAULT_PANE_ORDER: readonly ChartPaneId[] = ["price", "volume", "rsi", "cvd"];

export const DEFAULT_PANE_WEIGHTS: ChartPaneWeights = {
  price: 0.62,
  volume: 0.16,
  rsi: 0.22,
  cvd: 0.16,
};

export type ScannerFilter = "all" | "fav" | "recent" | "squeeze" | "neg_funding";
export type ScannerSortKey =
  | "coin"
  | "lastPrice"
  | "change1hPct"
  | "priceChangePercent"
  | "range24hPct"
  | "quoteVolume"
  | "buyRatioPct"
  | "fundingRatePct"
  | "adviceScore";
export type SortDir = "asc" | "desc";
export type QuickCoinMode = "fav" | "recent" | "popular";

export interface RecentCoinEntry {
  symbol: string;
  interval: KlineInterval;
  visitedAt: number;
  count: number;
}

export interface SavedChartView {
  symbol: string;
  interval: KlineInterval;
  from: number;
  to: number;
}

export interface WorkspaceState {
  version: 1;
  market: WorkspaceMarket;
  symbol: string;
  interval: KlineInterval;
  horizon: ForecastHorizon;
  lrcSetting: LrcLengthSetting;
  showVolume: boolean;
  showForecast: boolean;
  showModels: boolean;
  showLrc: boolean;
  showBreakout: boolean;
  showEma921: boolean;
  showEma2050: boolean;
  showRsi: boolean;
  showRsiDiv: boolean;
  showCvd: boolean;
  showVpvr: boolean;
  showRiskPlan: boolean;
  showFibo: boolean;
  fiboLookback: FiboLookbackSetting;
  showFiboExt: boolean;
  showFiboBg: boolean;
  manualFibos: Record<string, SavedFiboAnchor>;
  volumeMerged: boolean;
  rsiMerged: boolean;
  paneOrder: ChartPaneId[];
  paneWeights: ChartPaneWeights;
  panels: Record<PanelId, DockPanelLayout>;
  sideGroupMode: SideGroupMode;
  activeSideTab: PanelId;
  sideSplitRatio: number;
  scannerFilter: ScannerFilter;
  scannerQuery: string;
  scannerSortBy: ScannerSortKey;
  scannerSortDir: SortDir;
  quickMode: QuickCoinMode;
  favorites: string[];
  recent: RecentCoinEntry[];
  chartView: SavedChartView | null;
  chartLayoutId: string;
  chartSync: ChartSyncOptions;
  chartSlots: ChartSlotState[];
  updatedAt: number;
}

const VALID_MARKETS: readonly WorkspaceMarket[] = ["um_futures", "spot", "alpha"];
const VALID_DOCKS: readonly DockPosition[] = ["left", "right", "top", "bottom", "float"];
const VALID_SIDE_GROUP_MODES: readonly SideGroupMode[] = ["tabs", "columns", "stack"];
const VALID_SCANNER_FILTERS: readonly ScannerFilter[] = ["all", "fav", "recent", "squeeze", "neg_funding"];
const VALID_SORT_KEYS: readonly ScannerSortKey[] = [
  "coin",
  "lastPrice",
  "change1hPct",
  "priceChangePercent",
  "range24hPct",
  "quoteVolume",
  "buyRatioPct",
  "fundingRatePct",
  "adviceScore",
];

/** Default layout for each independent dockable/floatable panel. */
export function createDefaultPanels(): Record<PanelId, DockPanelLayout> {
  return {
    forecast: {
      open: true,
      dock: "right",
      size: 480,
      floatRect: { x: 80, y: 120, w: 390, h: 560 },
      zIndex: 40,
    },
    scanner: {
      open: true,
      dock: "right",
      size: 480,
      floatRect: { x: 140, y: 160, w: 720, h: 460 },
      zIndex: 41,
    },
  };
}

/** Return a fresh copy of the default workspace state. */
export function createDefaultWorkspaceState(): WorkspaceState {
  return {
    version: 1,
    market: "um_futures",
    symbol: "BTCUSDT",
    interval: "1h",
    horizon: 24,
    lrcSetting: "auto",
    showVolume: true,
    showForecast: true,
    showModels: false,
    showLrc: true,
    showBreakout: true,
    showEma921: true,
    showEma2050: false,
    showRsi: true,
    showRsiDiv: false,
    showCvd: false,
    showVpvr: false,
    showRiskPlan: false,
    showFibo: false,
    fiboLookback: "auto",
    showFiboExt: true,
    showFiboBg: true,
    manualFibos: {},
    volumeMerged: false,
    rsiMerged: false,
    paneOrder: [...DEFAULT_PANE_ORDER],
    paneWeights: { ...DEFAULT_PANE_WEIGHTS },
    panels: createDefaultPanels(),
    sideGroupMode: "tabs",
    activeSideTab: "scanner",
    sideSplitRatio: 0.48,
    scannerFilter: "all",
    scannerQuery: "",
    scannerSortBy: "quoteVolume",
    scannerSortDir: "desc",
    quickMode: "fav",
    favorites: [...DEFAULT_FAVORITES],
    recent: [],
    chartView: null,
    chartLayoutId: "1",
    chartSync: { ...DEFAULT_CHART_SYNC },
    chartSlots: [],
    updatedAt: 0,
  };
}

/** Validate and uppercase a trading pair symbol; returns null if malformed. */
export function normalizeSymbol(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toUpperCase();
  if (!/^[A-Z0-9_\u4e00-\u9fff]{2,24}$/.test(s)) return null;
  return s;
}

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function isValidInterval(v: unknown): v is KlineInterval {
  return typeof v === "string" && (KLINE_INTERVALS as readonly string[]).includes(v);
}

function isValidHorizon(v: unknown): v is ForecastHorizon {
  return typeof v === "number" && (FORECAST_HORIZONS as readonly number[]).includes(v);
}

function isValidLrcSetting(v: unknown): v is LrcLengthSetting {
  return (v === "auto" || typeof v === "number") && (LRC_LENGTH_OPTIONS as readonly (string | number)[]).includes(v);
}

function isValidFiboLookback(v: unknown): v is FiboLookbackSetting {
  return (v === "auto" || typeof v === "number") && (FIBO_LOOKBACK_OPTIONS as readonly (string | number)[]).includes(v);
}

function isValidDock(v: unknown): v is DockPosition {
  return typeof v === "string" && (VALID_DOCKS as readonly string[]).includes(v);
}

/** Clamp docked panel size (width for left/right, height for top/bottom). */
export function clampDockSize(
  dock: DockPosition,
  px: number,
  viewportW = 1440,
  viewportH = 900,
): number {
  const vw = Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1440;
  const vh = Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 900;
  if (dock === "left" || dock === "right") {
    const maxW = Math.min(MAX_SIDE_WIDTH, Math.max(MIN_SIDE_WIDTH, vw - 360));
    const safe = Number.isFinite(px) ? Math.round(px) : MIN_SIDE_WIDTH;
    return Math.max(MIN_SIDE_WIDTH, Math.min(maxW, safe));
  }
  const maxH = Math.min(MAX_DOCK_H, Math.max(MIN_DOCK_H, vh - 260));
  const safe = Number.isFinite(px) ? Math.round(px) : MIN_DOCK_H;
  return Math.max(MIN_DOCK_H, Math.min(maxH, safe));
}

/** Clamp draggable side panel width to keep both chart and panel usable. */
export function clampSideWidth(px: number, viewportWidth?: number): number {
  return clampDockSize("right", px, viewportWidth ?? 1440, 900);
}

/** Clamp floating window geometry inside viewport bounds with minimum dimensions. */
export function clampFloatRect(rect: FloatRect, viewportW = 1440, viewportH = 900): FloatRect {
  const vw = Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1440;
  const vh = Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 900;
  const maxW = Math.max(MIN_FLOAT_W, vw - 24);
  const maxH = Math.max(MIN_FLOAT_H, vh - 80);
  const w = Math.max(MIN_FLOAT_W, Math.min(maxW, Number.isFinite(rect.w) ? Math.round(rect.w) : MIN_FLOAT_W));
  const h = Math.max(MIN_FLOAT_H, Math.min(maxH, Number.isFinite(rect.h) ? Math.round(rect.h) : MIN_FLOAT_H));
  const maxX = Math.max(8, vw - w - 8);
  const maxY = Math.max(48, vh - 60);
  const x = Math.max(8, Math.min(maxX, Number.isFinite(rect.x) ? Math.round(rect.x) : 40));
  const y = Math.max(48, Math.min(maxY, Number.isFinite(rect.y) ? Math.round(rect.y) : 96));
  return { x, y, w, h };
}

/** Detect which dock zone a pointer coordinate targets within workspace bounds. */
export function detectDockZone(
  clientX: number,
  clientY: number,
  bounds: { left: number; top: number; width: number; height: number },
): DockPosition {
  const w = Math.max(1, bounds.width);
  const h = Math.max(1, bounds.height);
  const rx = (clientX - bounds.left) / w;
  const ry = (clientY - bounds.top) / h;
  if (rx <= 0.25) return "left";
  if (rx >= 0.75) return "right";
  if (ry <= 0.18) return "top";
  if (ry >= 0.80) return "bottom";
  return "float";
}

function parsePanelLayout(raw: unknown, fallback: DockPanelLayout): DockPanelLayout {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const p = raw as Record<string, unknown>;
  const dock = isValidDock(p.dock) ? p.dock : fallback.dock;
  const rawSize = typeof p.size === "number" && Number.isFinite(p.size) ? p.size : fallback.size;
  const size =
    dock === "float"
      ? fallback.size
      : clampDockSize(dock, rawSize, 1920, 1200);

  let floatRect = fallback.floatRect;
  if (p.floatRect && typeof p.floatRect === "object" && !Array.isArray(p.floatRect)) {
    const fr = p.floatRect as Record<string, unknown>;
    if (
      typeof fr.x === "number" && Number.isFinite(fr.x)
      && typeof fr.y === "number" && Number.isFinite(fr.y)
      && typeof fr.w === "number" && Number.isFinite(fr.w)
      && typeof fr.h === "number" && Number.isFinite(fr.h)
    ) {
      floatRect = {
        x: Math.round(fr.x),
        y: Math.round(fr.y),
        w: Math.max(MIN_FLOAT_W, Math.round(fr.w)),
        h: Math.max(MIN_FLOAT_H, Math.round(fr.h)),
      };
    }
  }

  const zIndex =
    typeof p.zIndex === "number" && Number.isFinite(p.zIndex) && p.zIndex >= 10 && p.zIndex <= 500
      ? Math.round(p.zIndex)
      : fallback.zIndex;

  return {
    open: asBool(p.open, fallback.open),
    dock,
    size,
    floatRect,
    zIndex,
  };
}

/** Parse persisted workspace JSON safely, validating each field against allowed values. */
export function parseWorkspaceState(raw: string | null | undefined): WorkspaceState {
  const def = createDefaultWorkspaceState();
  if (!raw || typeof raw !== "string") return def;
  let obj: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return def;
    obj = parsed as Record<string, unknown>;
  } catch {
    return def;
  }

  const market: WorkspaceMarket =
    typeof obj.market === "string" && (VALID_MARKETS as readonly string[]).includes(obj.market)
      ? (obj.market as WorkspaceMarket)
      : def.market;
  const symbol = normalizeSymbol(obj.symbol) ?? def.symbol;
  const interval = isValidInterval(obj.interval) ? obj.interval : def.interval;
  const horizon = isValidHorizon(obj.horizon) ? obj.horizon : def.horizon;
  const lrcSetting = isValidLrcSetting(obj.lrcSetting) ? obj.lrcSetting : def.lrcSetting;
  const fiboLookback = isValidFiboLookback(obj.fiboLookback) ? obj.fiboLookback : def.fiboLookback;

  const manualFibos: Record<string, SavedFiboAnchor> = {};
  if (obj.manualFibos && typeof obj.manualFibos === "object" && !Array.isArray(obj.manualFibos)) {
    for (const [rawKey, rawVal] of Object.entries(obj.manualFibos as Record<string, unknown>)) {
      if (Object.keys(manualFibos).length >= MAX_MANUAL_FIBOS) break;
      const parts = rawKey.split("|");
      if (parts.length !== 2) continue;
      const kSym = normalizeSymbol(parts[0]);
      const kTf = parts[1];
      if (!kSym || !isValidInterval(kTf) || !rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) continue;
      const rv = rawVal as Record<string, unknown>;
      const startTime = Number(rv.startTime);
      const startPrice = Number(rv.startPrice);
      const endTime = Number(rv.endTime);
      const endPrice = Number(rv.endPrice);
      if (
        !Number.isFinite(startTime) || startTime <= 0
        || !Number.isFinite(endTime) || endTime <= 0
        || !Number.isFinite(startPrice) || startPrice <= 0
        || !Number.isFinite(endPrice) || endPrice <= 0
        || Math.abs(endPrice - startPrice) <= 0
      ) {
        continue;
      }
      manualFibos[`${kSym}|${kTf}`] = { startTime, startPrice, endTime, endPrice };
    }
  }

  const rawPaneW =
    obj.paneWeights && typeof obj.paneWeights === "object" && !Array.isArray(obj.paneWeights)
      ? (obj.paneWeights as Record<string, unknown>)
      : null;
  const clampW = (val: unknown, fb: number) =>
    typeof val === "number" && Number.isFinite(val) ? Math.max(0.08, Math.min(0.90, Number(val.toFixed(4)))) : fb;
  const paneWeights: ChartPaneWeights = {
    price: clampW(rawPaneW?.price, def.paneWeights.price),
    volume: clampW(rawPaneW?.volume, def.paneWeights.volume),
    rsi: clampW(rawPaneW?.rsi, def.paneWeights.rsi),
    cvd: clampW(rawPaneW?.cvd, def.paneWeights.cvd),
  };

  let paneOrder: ChartPaneId[] = [...DEFAULT_PANE_ORDER];
  if (
    Array.isArray(obj.paneOrder)
    && (obj.paneOrder.length === DEFAULT_PANE_ORDER.length || obj.paneOrder.length === 3)
  ) {
    const valid = obj.paneOrder.filter(
      (x): x is ChartPaneId => x === "price" || x === "volume" || x === "rsi" || x === "cvd",
    );
    if (valid.length === obj.paneOrder.length && new Set(valid).size === obj.paneOrder.length) {
      const missing = DEFAULT_PANE_ORDER.filter((p) => !valid.includes(p));
      paneOrder = [...valid, ...missing];
    }
  }

  const rawPanels =
    obj.panels && typeof obj.panels === "object" && !Array.isArray(obj.panels)
      ? (obj.panels as Record<string, unknown>)
      : null;

  const panels: Record<PanelId, DockPanelLayout> = {
    forecast: parsePanelLayout(rawPanels?.forecast, def.panels.forecast),
    scanner: parsePanelLayout(rawPanels?.scanner, def.panels.scanner),
  };

  const sideGroupMode: SideGroupMode =
    typeof obj.sideGroupMode === "string" && (VALID_SIDE_GROUP_MODES as readonly string[]).includes(obj.sideGroupMode)
      ? (obj.sideGroupMode as SideGroupMode)
      : def.sideGroupMode;
  const activeSideTab: PanelId =
    obj.activeSideTab === "forecast" || obj.activeSideTab === "scanner" ? obj.activeSideTab : def.activeSideTab;
  const sideSplitRatio =
    typeof obj.sideSplitRatio === "number" && Number.isFinite(obj.sideSplitRatio)
      ? Math.max(0.22, Math.min(0.78, Number(obj.sideSplitRatio.toFixed(4))))
      : def.sideSplitRatio;

  const scannerFilter: ScannerFilter =
    typeof obj.scannerFilter === "string" && (VALID_SCANNER_FILTERS as readonly string[]).includes(obj.scannerFilter)
      ? (obj.scannerFilter as ScannerFilter)
      : def.scannerFilter;
  const scannerQuery = typeof obj.scannerQuery === "string" ? obj.scannerQuery.slice(0, 64) : def.scannerQuery;
  const scannerSortBy: ScannerSortKey =
    typeof obj.scannerSortBy === "string" && (VALID_SORT_KEYS as readonly string[]).includes(obj.scannerSortBy)
      ? (obj.scannerSortBy as ScannerSortKey)
      : def.scannerSortBy;
  const scannerSortDir: SortDir = obj.scannerSortDir === "asc" ? "asc" : "desc";
  const quickMode: QuickCoinMode =
    obj.quickMode === "recent" || obj.quickMode === "popular" ? obj.quickMode : "fav";

  let favorites = def.favorites;
  if (Array.isArray(obj.favorites)) {
    const seen = new Set<string>();
    const cleanFavs: string[] = [];
    for (const item of obj.favorites) {
      const sym = normalizeSymbol(item);
      if (sym && !seen.has(sym)) {
        seen.add(sym);
        cleanFavs.push(sym);
      }
      if (cleanFavs.length >= 200) break;
    }
    favorites = cleanFavs;
  }

  const recent: RecentCoinEntry[] = [];
  if (Array.isArray(obj.recent)) {
    const seen = new Set<string>();
    for (const item of obj.recent) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const r = item as Record<string, unknown>;
      const sym = normalizeSymbol(r.symbol);
      if (!sym || seen.has(sym)) continue;
      seen.add(sym);
      const tf = isValidInterval(r.interval) ? r.interval : "1h";
      const visitedAt = typeof r.visitedAt === "number" && Number.isFinite(r.visitedAt) && r.visitedAt > 0 ? Math.round(r.visitedAt) : 0;
      const count = typeof r.count === "number" && Number.isFinite(r.count) && r.count >= 1 ? Math.round(r.count) : 1;
      recent.push({ symbol: sym, interval: tf, visitedAt, count });
      if (recent.length >= MAX_RECENT_COINS) break;
    }
  }

  let chartView: SavedChartView | null = null;
  if (obj.chartView && typeof obj.chartView === "object" && !Array.isArray(obj.chartView)) {
    const cv = obj.chartView as Record<string, unknown>;
    const cvSym = normalizeSymbol(cv.symbol);
    if (
      cvSym
      && isValidInterval(cv.interval)
      && typeof cv.from === "number"
      && typeof cv.to === "number"
      && Number.isFinite(cv.from)
      && Number.isFinite(cv.to)
      && cv.from > 0
      && cv.to > cv.from
    ) {
      chartView = { symbol: cvSym, interval: cv.interval, from: cv.from, to: cv.to };
    }
  }

  const chartLayoutId =
    typeof obj.chartLayoutId === "string"
      ? getChartLayoutPreset(obj.chartLayoutId).id
      : def.chartLayoutId;

  const rawSync =
    obj.chartSync && typeof obj.chartSync === "object" && !Array.isArray(obj.chartSync)
      ? (obj.chartSync as Record<string, unknown>)
      : null;
  const chartSync: ChartSyncOptions = {
    symbol: asBool(rawSync?.symbol, DEFAULT_CHART_SYNC.symbol),
    interval: asBool(rawSync?.interval, DEFAULT_CHART_SYNC.interval),
    crosshair: asBool(rawSync?.crosshair, DEFAULT_CHART_SYNC.crosshair),
    time: asBool(rawSync?.time, DEFAULT_CHART_SYNC.time),
    dateRange: asBool(rawSync?.dateRange, DEFAULT_CHART_SYNC.dateRange),
  };

  const chartSlots: ChartSlotState[] = [];
  if (Array.isArray(obj.chartSlots)) {
    const usedSlotIds = new Set<number>();
    for (const item of obj.chartSlots) {
      if (chartSlots.length >= MAX_CHART_SLOTS) break;
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const s = item as Record<string, unknown>;
      const sym = normalizeSymbol(s.symbol);
      if (!sym) continue;
      const tf = isValidInterval(s.interval) ? s.interval : def.interval;
      let id =
        typeof s.id === "number" && Number.isInteger(s.id) && s.id >= 0 && !usedSlotIds.has(s.id)
          ? s.id
          : chartSlots.length;
      while (usedSlotIds.has(id)) id++;
      usedSlotIds.add(id);
      chartSlots.push({ id, symbol: sym, interval: tf });
    }
  }

  const updatedAt =
    typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) && obj.updatedAt >= 0
      ? Math.round(obj.updatedAt)
      : 0;

  return {
    version: 1,
    market,
    symbol,
    interval,
    horizon,
    lrcSetting,
    showVolume: asBool(obj.showVolume, def.showVolume),
    showForecast: asBool(obj.showForecast, def.showForecast),
    showModels: asBool(obj.showModels, def.showModels),
    showLrc: asBool(obj.showLrc, def.showLrc),
    showBreakout: asBool(obj.showBreakout, def.showBreakout),
    showEma921: asBool(obj.showEma921, def.showEma921),
    showEma2050: asBool(obj.showEma2050, def.showEma2050),
    showRsi: asBool(obj.showRsi, def.showRsi),
    showRsiDiv: asBool(obj.showRsiDiv, def.showRsiDiv),
    showCvd: asBool(obj.showCvd, def.showCvd),
    showVpvr: asBool(obj.showVpvr, def.showVpvr),
    showRiskPlan: asBool(obj.showRiskPlan, def.showRiskPlan),
    showFibo: asBool(obj.showFibo, def.showFibo),
    fiboLookback,
    showFiboExt: asBool(obj.showFiboExt, def.showFiboExt),
    showFiboBg: asBool(obj.showFiboBg, def.showFiboBg),
    manualFibos,
    volumeMerged: asBool(obj.volumeMerged, def.volumeMerged),
    rsiMerged: asBool(obj.rsiMerged, def.rsiMerged),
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
    chartView,
    chartLayoutId,
    chartSync,
    chartSlots,
    updatedAt,
  };
}

/** Load workspace state from localStorage cleanly. */
export function loadWorkspaceState(): WorkspaceState {
  if (typeof window === "undefined") return createDefaultWorkspaceState();
  try {
    return parseWorkspaceState(window.localStorage.getItem(WORKSPACE_STORAGE_KEY));
  } catch {
    return createDefaultWorkspaceState();
  }
}

/** Persist workspace state to localStorage; returns false on quota/privacy error. */
export function saveWorkspaceState(state: WorkspaceState): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/** Remove saved workspace state from localStorage. */
export function clearWorkspaceState(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** Toggle a symbol in the favorite watchlist (adds new favorites at front, deduplicated). */
export function toggleFavoriteSymbol(favorites: readonly string[], sym: string): string[] {
  const norm = normalizeSymbol(sym);
  if (!norm) return [...favorites];
  const exists = favorites.some((f) => f.toUpperCase() === norm);
  if (exists) {
    return favorites.filter((f) => f.toUpperCase() !== norm);
  }
  const seen = new Set<string>([norm]);
  const out = [norm];
  for (const f of favorites) {
    const fn = normalizeSymbol(f);
    if (fn && !seen.has(fn)) {
      seen.add(fn);
      out.push(fn);
    }
  }
  return out;
}

/** Record a coin selection into recently viewed history (newest first, increments count). */
export function recordRecentCoin(
  recent: readonly RecentCoinEntry[],
  sym: string,
  interval: KlineInterval,
  now = Date.now(),
  max = MAX_RECENT_COINS,
): RecentCoinEntry[] {
  const norm = normalizeSymbol(sym);
  if (!norm) return [...recent];
  const prev = recent.find((r) => r.symbol.toUpperCase() === norm);
  const nextEntry: RecentCoinEntry = {
    symbol: norm,
    interval,
    visitedAt: Math.round(now),
    count: (prev?.count ?? 0) + 1,
  };
  const rest = recent.filter((r) => r.symbol.toUpperCase() !== norm);
  return [nextEntry, ...rest].slice(0, Math.max(1, max));
}

/** Swap a chart pane with its adjacent visible neighbor in paneOrder. */
export function movePaneInOrder(
  order: readonly ChartPaneId[],
  visibleIds: readonly ChartPaneId[],
  id: ChartPaneId,
  dir: "up" | "down",
): ChartPaneId[] {
  const visSet = new Set(visibleIds);
  const active = order.filter((p) => visSet.has(p));
  const visIdx = active.indexOf(id);
  if (visIdx < 0) return [...order];
  const swapVisIdx = dir === "up" ? visIdx - 1 : visIdx + 1;
  if (swapVisIdx < 0 || swapVisIdx >= active.length) return [...order];

  const targetId = active[swapVisIdx];
  const next = [...order];
  const idxA = next.indexOf(id);
  const idxB = next.indexOf(targetId);
  if (idxA < 0 || idxB < 0) return [...order];
  [next[idxA], next[idxB]] = [next[idxB], next[idxA]];
  return next;
}

/** Format a Unix-ms timestamp into concise Thai relative time. */
export function formatRelativeTimeTh(ts: number, now = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return "เมื่อกี้";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ชม.ที่แล้ว`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} วันที่แล้ว`;
}
