import {
  computeTickerAdvice,
  type ClickHouseSymbolTicker,
  type SymbolBaseMetrics,
} from "./clickhouse.ts";
import { normalizeSymbol, type Candle, type KlineInterval } from "./indicators.ts";

export interface LivePriceTick {
  symbol: string;
  price: number;
  timeMs: number;
}

export interface Live24hStat {
  symbol: string;
  lastPrice: number;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  priceChangePercent: number;
  quoteVolume: number;
  tradeCount: number;
  closeTimeMs: number;
}

export interface LiveTickerSnapshot {
  updatedAt: number;
  source: "live_feed";
  ticks: ReadonlyMap<string, LivePriceTick>;
  prices: Readonly<Record<string, number>>;
  etag: string;
  jsonPayload: string;
}

export interface Live24hSnapshot {
  updatedAt: number;
  stats: ReadonlyMap<string, Live24hStat>;
}

export const LIVE_TICKER_FRESH_TTL_MS = 2_500;
export const LIVE_TICKER_STALE_TTL_MS = 60_000;
export const LIVE_24H_FRESH_TTL_MS = 10_000;
export const LIVE_24H_STALE_TTL_MS = 180_000;

const DEFAULT_LIVE_TICKER_URL = "https://fapi.binance.com/fapi/v1/ticker/price";
const DEFAULT_LIVE_24H_URL = "https://fapi.binance.com/fapi/v1/ticker/24hr";

const globalLiveStore = globalThis as typeof globalThis & {
  __jcLiveTickerSnapshot?: LiveTickerSnapshot | null;
  __jcLiveTickerInflight?: Promise<LiveTickerSnapshot | null> | null;
  __jcLive24hSnapshot?: Live24hSnapshot | null;
  __jcLive24hInflight?: Promise<Live24hSnapshot | null> | null;
};

/** Convert chart interval to bucket duration in seconds. */
export function intervalToSec(interval: KlineInterval): number {
  switch (interval) {
    case "5m":
      return 300;
    case "15m":
      return 900;
    case "1h":
      return 3600;
    case "4h":
      return 14400;
    case "1d":
      return 86400;
  }
}

/** Parse raw futures ticker price array into a deduplicated USDT symbol map. */
export function parseLiveTickerPayload(raw: unknown, nowMs = Date.now()): Map<string, LivePriceTick> {
  const out = new Map<string, LivePriceTick>();
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const sym = normalizeSymbol(typeof rec.symbol === "string" ? rec.symbol : "");
    if (!sym || !sym.endsWith("USDT")) continue;
    const price = Number(rec.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const rawTime = Number(rec.time);
    const timeMs = Number.isFinite(rawTime) && rawTime > 1e12 ? rawTime : nowMs;
    out.set(sym, { symbol: sym, price, timeMs });
  }
  return out;
}

/** Parse raw futures 24h rolling ticker array into a deduplicated USDT symbol map. */
export function parseLive24hPayload(raw: unknown, nowMs = Date.now()): Map<string, Live24hStat> {
  const out = new Map<string, Live24hStat>();
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const sym = normalizeSymbol(typeof rec.symbol === "string" ? rec.symbol : "");
    if (!sym || !sym.endsWith("USDT")) continue;
    const lastPrice = Number(rec.lastPrice);
    if (!Number.isFinite(lastPrice) || lastPrice <= 0) continue;
    const openPrice = Number(rec.openPrice);
    const highPrice = Number(rec.highPrice);
    const lowPrice = Number(rec.lowPrice);
    const pct = Number(rec.priceChangePercent);
    const quoteVolume = Number(rec.quoteVolume);
    const tradeCount = Number(rec.count);
    const rawCloseTime = Number(rec.closeTime);
    out.set(sym, {
      symbol: sym,
      lastPrice,
      openPrice: Number.isFinite(openPrice) && openPrice > 0 ? openPrice : 0,
      highPrice: Number.isFinite(highPrice) && highPrice > 0 ? highPrice : 0,
      lowPrice: Number.isFinite(lowPrice) && lowPrice > 0 ? lowPrice : 0,
      priceChangePercent: Number.isFinite(pct) ? pct : 0,
      quoteVolume: Number.isFinite(quoteVolume) && quoteVolume > 0 ? quoteVolume : 0,
      tradeCount: Number.isFinite(tradeCount) && tradeCount >= 0 ? tradeCount : 0,
      closeTimeMs: Number.isFinite(rawCloseTime) && rawCloseTime > 1e12 ? rawCloseTime : nowMs,
    });
  }
  return out;
}

/**
 * Overlay a live market price tick onto the newest candle (updating current bucket or appending a new live bar)
 * without mutating the source array.
 */
export function applyLivePriceToCandles(
  candles: readonly Candle[],
  interval: KlineInterval,
  live: LivePriceTick | null,
): Candle[] {
  if (candles.length === 0 || !live || !Number.isFinite(live.price) || live.price <= 0) {
    return candles as Candle[];
  }
  const bucketSec = intervalToSec(interval);
  const tickSec = Math.floor((Number.isFinite(live.timeMs) && live.timeMs > 0 ? live.timeMs : Date.now()) / 1000);
  const liveBarTime = Math.floor(tickSec / bucketSec) * bucketSec;
  const last = candles[candles.length - 1];

  if (liveBarTime === last.time) {
    if (last.close === live.price && live.price <= last.high && live.price >= last.low) {
      return candles as Candle[];
    }
    const next = candles.slice();
    next[next.length - 1] = {
      ...last,
      close: live.price,
      high: Math.max(last.high, live.price),
      low: Math.min(last.low, live.price),
    };
    return next;
  }

  if (liveBarTime > last.time && liveBarTime - last.time <= bucketSec * 4) {
    const open = last.close;
    const next = candles.slice();
    next.push({
      time: liveBarTime,
      open,
      high: Math.max(open, live.price),
      low: Math.min(open, live.price),
      close: live.price,
      volume: 0,
    });
    return next;
  }

  return candles as Candle[];
}

/**
 * Merge historical ClickHouse anchors (1h/4h opens, buy ratio, SMA24h) with live 24h stats and fastest live price.
 */
export function patchSymbolWithHybridLive(
  base: SymbolBaseMetrics,
  livePrice: number | null,
  live24h: Live24hStat | null,
): ClickHouseSymbolTicker {
  const px =
    livePrice !== null && Number.isFinite(livePrice) && livePrice > 0
      ? livePrice
      : live24h && Number.isFinite(live24h.lastPrice) && live24h.lastPrice > 0
        ? live24h.lastPrice
        : base.ticker.lastPrice;

  if (px === base.ticker.lastPrice && !live24h) {
    return base.ticker;
  }

  const open24h = live24h && live24h.openPrice > 0 ? live24h.openPrice : base.open24h;
  const priceChangePercent =
    open24h > 0
      ? ((px - open24h) / open24h) * 100
      : live24h
        ? live24h.priceChangePercent
        : base.ticker.priceChangePercent;

  const change1hPct = base.open1h > 0 ? ((px - base.open1h) / base.open1h) * 100 : base.ticker.change1hPct;
  const change4hPct = base.open4h > 0 ? ((px - base.open4h) / base.open4h) * 100 : 0;

  let hi = px;
  let lo = px;
  if (live24h && live24h.highPrice > 0 && live24h.lowPrice > 0) {
    if (live24h.highPrice > hi) hi = live24h.highPrice;
    if (live24h.lowPrice < lo) lo = live24h.lowPrice;
  } else {
    if (base.high24h > hi) hi = base.high24h;
    if (base.low24h > 0 && base.low24h < lo) lo = base.low24h;
  }

  const range24hPct = lo > 0 && hi >= lo ? ((hi - lo) / lo) * 100 : base.ticker.range24hPct;
  const isSqueeze = range24hPct > 0 && range24hPct <= 3.8;
  const quoteVolume = live24h && live24h.quoteVolume > 0 ? live24h.quoteVolume : base.ticker.quoteVolume;
  const tradeCount24h = live24h && live24h.tradeCount > 0 ? live24h.tradeCount : base.ticker.tradeCount24h;

  const advice = computeTickerAdvice({
    lastPrice: px,
    change1hPct,
    change4hPct,
    change24hPct: priceChangePercent,
    buyRatioPct: base.ticker.buyRatioPct,
    sma24h: base.sma24h,
    prevHi23h: base.prevHi23h,
    prevLo23h: base.prevLo23h,
  });

  return {
    ...base.ticker,
    lastPrice: px,
    priceChangePercent,
    change1hPct,
    range24hPct,
    isSqueeze,
    quoteVolume,
    tradeCount24h,
    ...advice,
  };
}

/**
 * Patch client scanner array in place structurally while preserving identity for unchanged symbol objects.
 */
export function patchClientSymbolsWithLivePrices<
  T extends { symbol: string; lastPrice: number; change1hPct: number; priceChangePercent: number },
>(
  prev: readonly T[],
  prices: Readonly<Record<string, number>>,
): { next: T[]; changedCount: number } {
  let changedCount = 0;
  const next = new Array<T>(prev.length);

  for (let i = 0; i < prev.length; i++) {
    const item = prev[i];
    const livePx = prices[item.symbol];
    if (!Number.isFinite(livePx) || livePx <= 0 || livePx === item.lastPrice || item.lastPrice <= 0) {
      next[i] = item;
      continue;
    }

    const ratio = livePx / item.lastPrice;
    const old24 = 1 + item.priceChangePercent / 100;
    const next24 = old24 > 0.001 ? (old24 * ratio - 1) * 100 : item.priceChangePercent;
    const old1h = 1 + item.change1hPct / 100;
    const next1h = old1h > 0.001 ? (old1h * ratio - 1) * 100 : item.change1hPct;

    next[i] = {
      ...item,
      lastPrice: livePx,
      priceChangePercent: next24,
      change1hPct: next1h,
    };
    changedCount++;
  }

  return { next: changedCount > 0 ? next : (prev as T[]), changedCount };
}

function isLiveOverlayEnabled(): boolean {
  return process.env.LIVE_TICKER_ENABLED !== "0";
}

function buildLiveSnapshot(ticks: Map<string, LivePriceTick>, updatedAt: number): LiveTickerSnapshot {
  const prices: Record<string, number> = {};
  for (const [sym, tick] of ticks) {
    prices[sym] = tick.price;
  }
  const safeTs = Math.max(0, Math.round(updatedAt));
  const etag = `W/"live-${safeTs}-${ticks.size}"`;
  return {
    updatedAt: safeTs,
    source: "live_feed",
    ticks,
    prices,
    etag,
    jsonPayload: JSON.stringify({ updatedAt: safeTs, source: "live_feed", prices }),
  };
}

/** Return the shared in-memory live price snapshot without network I/O (null if expired past stale TTL). */
export function getCachedLiveTickerSnapshot(): LiveTickerSnapshot | null {
  const snap = globalLiveStore.__jcLiveTickerSnapshot ?? null;
  if (!snap || Date.now() - snap.updatedAt > LIVE_TICKER_STALE_TTL_MS) return null;
  return snap;
}

/** Return the shared in-memory live 24h rolling stats snapshot without network I/O (null if expired past stale TTL). */
export function getCachedLive24hSnapshot(): Live24hSnapshot | null {
  const snap = globalLiveStore.__jcLive24hSnapshot ?? null;
  if (!snap || Date.now() - snap.updatedAt > LIVE_24H_STALE_TTL_MS) return null;
  return snap;
}

/** Refresh live futures price ticks with single-flight coalescing across all concurrent callers. */
export async function refreshLiveTickers(): Promise<LiveTickerSnapshot | null> {
  if (!isLiveOverlayEnabled()) return null;
  if (globalLiveStore.__jcLiveTickerInflight) {
    return globalLiveStore.__jcLiveTickerInflight;
  }

  const job = (async () => {
    try {
      const url = process.env.LIVE_TICKER_URL?.trim() || DEFAULT_LIVE_TICKER_URL;
      const res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(4_000),
      });
      if (!res.ok) return getCachedLiveTickerSnapshot();
      const raw: unknown = await res.json();
      const now = Date.now();
      const ticks = parseLiveTickerPayload(raw, now);
      if (ticks.size === 0) return getCachedLiveTickerSnapshot();
      const snap = buildLiveSnapshot(ticks, now);
      globalLiveStore.__jcLiveTickerSnapshot = snap;
      return snap;
    } catch {
      return getCachedLiveTickerSnapshot();
    }
  })();

  globalLiveStore.__jcLiveTickerInflight = job;
  try {
    return await job;
  } finally {
    globalLiveStore.__jcLiveTickerInflight = null;
  }
}

/** Refresh live 24h futures market statistics with single-flight coalescing across all callers. */
export async function refreshLive24hStats(): Promise<Live24hSnapshot | null> {
  if (!isLiveOverlayEnabled()) return null;
  if (globalLiveStore.__jcLive24hInflight) {
    return globalLiveStore.__jcLive24hInflight;
  }

  const job = (async () => {
    try {
      const url = process.env.LIVE_24H_URL?.trim() || DEFAULT_LIVE_24H_URL;
      const res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(4_500),
      });
      if (!res.ok) return getCachedLive24hSnapshot();
      const raw: unknown = await res.json();
      const now = Date.now();
      const stats = parseLive24hPayload(raw, now);
      if (stats.size === 0) return getCachedLive24hSnapshot();
      const snap: Live24hSnapshot = { updatedAt: now, stats };
      globalLiveStore.__jcLive24hSnapshot = snap;
      return snap;
    } catch {
      return getCachedLive24hSnapshot();
    }
  })();

  globalLiveStore.__jcLive24hInflight = job;
  try {
    return await job;
  } finally {
    globalLiveStore.__jcLive24hInflight = null;
  }
}

/** Get shared live price snapshot with SWR semantics (0ms wait on stale hit). */
export async function getLiveTickerSnapshot(opts: { force?: boolean } = {}): Promise<LiveTickerSnapshot | null> {
  if (!isLiveOverlayEnabled()) return null;
  const cached = globalLiveStore.__jcLiveTickerSnapshot ?? null;
  const now = Date.now();
  if (!opts.force && cached) {
    const age = Math.max(0, now - cached.updatedAt);
    if (age < LIVE_TICKER_FRESH_TTL_MS) return cached;
    if (age < LIVE_TICKER_STALE_TTL_MS) {
      void refreshLiveTickers().catch(() => {});
      return cached;
    }
  }
  return refreshLiveTickers();
}

/** Get shared 24h rolling stats snapshot with SWR semantics. */
export async function getLive24hSnapshot(opts: { force?: boolean } = {}): Promise<Live24hSnapshot | null> {
  if (!isLiveOverlayEnabled()) return null;
  const cached = globalLiveStore.__jcLive24hSnapshot ?? null;
  const now = Date.now();
  if (!opts.force && cached) {
    const age = Math.max(0, now - cached.updatedAt);
    if (age < LIVE_24H_FRESH_TTL_MS) return cached;
    if (age < LIVE_24H_STALE_TTL_MS) {
      void refreshLive24hStats().catch(() => {});
      return cached;
    }
  }
  return refreshLive24hStats();
}

/** Read current cached live tick for a symbol and trigger background refresh if stale. */
export function getLivePriceForSymbol(symbol: string): LivePriceTick | null {
  if (!isLiveOverlayEnabled()) return null;
  const raw = globalLiveStore.__jcLiveTickerSnapshot ?? null;
  if (!raw || Date.now() - raw.updatedAt >= LIVE_TICKER_FRESH_TTL_MS) {
    void refreshLiveTickers().catch(() => {});
  }
  const valid = getCachedLiveTickerSnapshot();
  return valid?.ticks.get(symbol) ?? null;
}
