import {
  buildSymbols24hSql,
  getClickHouseConfig,
  parseClickHouseSymbolBases,
  queryClickHouseTsv,
  type ClickHouseSymbolTicker,
  type SymbolBaseMetrics,
} from "./clickhouse.ts";
import {
  BULK_FUNDING_FRESH_TTL_MS,
  getBulkFundingSnapshot,
  getCachedBulkFunding,
  getCachedBulkFundingSnapshot,
} from "./derivativesFeed.ts";
import { normalizeMarketType, type MarketType } from "./indicators.ts";
import { getSharedRedisCache } from "./redisCache.ts";
import {
  getCachedLive24hSnapshot,
  getCachedLiveTickerSnapshot,
  getLive24hSnapshot,
  getLiveTickerSnapshot,
  patchSymbolWithHybridLive,
  type Live24hSnapshot,
  type LiveTickerSnapshot,
} from "./liveTickerOverlay.ts";

export const SYMBOLS_FRESH_TTL_MS = 3_000;
export const SYMBOLS_BASE_TTL_MS = 30_000;
export const SYMBOLS_STALE_TTL_MS = 600_000;

export const SYMBOLS_REDIS_TTL_SEC = 300;

export function buildRedisSymbolsKey(market: MarketType): string {
  return `jc:sym:v1:${market}`;
}

export interface SymbolsSnapshot {
  market: MarketType;
  updatedAt: number;
  baseUpdatedAt: number;
  source: "market_feed";
  symbols: ClickHouseSymbolTicker[];
  etag: string;
  jsonHit: string;
  jsonStale: string;
}

interface SymbolsBaseCache {
  updatedAt: number;
  rows: SymbolBaseMetrics[];
}

interface MarketSymbolsSlot {
  base: SymbolsBaseCache | null;
  baseInflight: Promise<SymbolsBaseCache> | null;
  snapshot: SymbolsSnapshot | null;
  overlayKey: string;
  inflight: Promise<SymbolsSnapshot> | null;
}

const globalSymbolsStore = globalThis as typeof globalThis & {
  __jcSymbolsByMarket?: Map<MarketType, MarketSymbolsSlot>;
};

function getMarketSlot(market: MarketType): MarketSymbolsSlot {
  if (!globalSymbolsStore.__jcSymbolsByMarket) {
    globalSymbolsStore.__jcSymbolsByMarket = new Map();
  }
  let slot = globalSymbolsStore.__jcSymbolsByMarket.get(market);
  if (!slot) {
    slot = {
      base: null,
      baseInflight: null,
      snapshot: null,
      overlayKey: "",
      inflight: null,
    };
    globalSymbolsStore.__jcSymbolsByMarket.set(market, slot);
  }
  return slot;
}

/** Pre-serialize a market snapshot once so concurrent GET /api/symbols hits incur 0ms JSON serialization. */
export function buildSymbolsSnapshot(
  symbols: ClickHouseSymbolTicker[],
  updatedAt = Date.now(),
  baseUpdatedAt = updatedAt,
  etagVersion?: string,
  market: MarketType = "um_futures",
): SymbolsSnapshot {
  const safeMarket = normalizeMarketType(market) ?? "um_futures";
  const safeTs = Math.max(0, Math.round(updatedAt));
  const safeBaseTs = Math.max(0, Math.round(baseUpdatedAt));
  const ver = etagVersion ?? `${safeTs}`;
  const etag = `W/"sym-${safeMarket}-${ver}-${symbols.length}"`;
  return {
    market: safeMarket,
    updatedAt: safeTs,
    baseUpdatedAt: safeBaseTs,
    source: "market_feed",
    symbols,
    etag,
    jsonHit: JSON.stringify({ market: safeMarket, updatedAt: safeTs, source: "market_feed", symbols, cache: "HIT" }),
    jsonStale: JSON.stringify({ market: safeMarket, updatedAt: safeTs, source: "market_feed", symbols, cache: "STALE" }),
  };
}

function buildCombinedSnapshot(
  market: MarketType,
  base: SymbolsBaseCache,
  live24h: Live24hSnapshot | null,
  livePx: LiveTickerSnapshot | null,
): SymbolsSnapshot {
  const slot = getMarketSlot(market);

  if (market !== "um_futures") {
    const overlayKey = `${market}|${base.updatedAt}`;
    if (slot.snapshot && slot.overlayKey === overlayKey) {
      return slot.snapshot;
    }
    const symbols = base.rows.map((row) => row.ticker);
    const next = buildSymbolsSnapshot(symbols, base.updatedAt, base.updatedAt, `${base.updatedAt}`, market);
    slot.snapshot = next;
    slot.overlayKey = overlayKey;
    return next;
  }

  const bulkFundingSnap = getCachedBulkFundingSnapshot();
  const bulkFunding = getCachedBulkFunding();
  if (
    bulkFunding === null
    || !bulkFundingSnap
    || Date.now() - bulkFundingSnap.updatedAt >= BULK_FUNDING_FRESH_TTL_MS
  ) {
    void getBulkFundingSnapshot().catch(() => {});
  }
  const fundingUpdatedAt = bulkFunding ? (bulkFundingSnap?.updatedAt ?? 1) : 0;

  const overlayKey = `${market}|${base.updatedAt}|${live24h?.updatedAt ?? 0}|${livePx?.updatedAt ?? 0}|${fundingUpdatedAt}`;
  if (slot.snapshot && slot.overlayKey === overlayKey) {
    return slot.snapshot;
  }

  const symbols = base.rows.map((row) => {
    const patched = patchSymbolWithHybridLive(
      row,
      livePx?.ticks.get(row.ticker.symbol)?.price ?? null,
      live24h?.stats.get(row.ticker.symbol) ?? null,
    );
    const f = bulkFunding?.get(patched.symbol) ?? null;
    return {
      ...patched,
      fundingRatePct: f ? f.fundingRatePct : null,
      dailyFundingPct: f ? f.dailyFundingPct : null,
      nextFundingTimeMs: f ? f.nextFundingTimeMs : null,
      basisPct: f ? f.basisPct : null,
      isSqueeze: patched.range24hPct > 0 && patched.range24hPct <= 3.8,
    };
  });
  symbols.sort((a, b) => b.quoteVolume - a.quoteVolume);

  const combinedUpdatedAt = Math.max(
    base.updatedAt,
    live24h?.updatedAt ?? 0,
    livePx?.updatedAt ?? 0,
    fundingUpdatedAt,
  );
  const ver = `${base.updatedAt}-${live24h?.updatedAt ?? 0}-${livePx?.updatedAt ?? 0}-${fundingUpdatedAt}`;
  const next = buildSymbolsSnapshot(symbols, combinedUpdatedAt, base.updatedAt, ver, market);
  slot.snapshot = next;
  slot.overlayKey = overlayKey;
  return next;
}

async function refreshClickHouseBase(market: MarketType): Promise<SymbolsBaseCache> {
  const slot = getMarketSlot(market);
  if (slot.baseInflight) {
    return slot.baseInflight;
  }
  const job = (async () => {
    const cfg = getClickHouseConfig();
    const rows = await queryClickHouseTsv(buildSymbols24hSql(cfg.database, market), {}, 15_000);
    const parsed = parseClickHouseSymbolBases(rows);
    if (parsed.length === 0 && slot.base && slot.base.rows.length > 0) {
      return slot.base;
    }
    const next: SymbolsBaseCache = { updatedAt: Date.now(), rows: parsed };
    slot.base = next;
    void getSharedRedisCache()
      .setJson(buildRedisSymbolsKey(market), next, SYMBOLS_REDIS_TTL_SEC)
      .catch(() => {});
    return next;
  })();

  slot.baseInflight = job;
  try {
    return await job;
  } finally {
    slot.baseInflight = null;
  }
}

/** Return the shared in-memory market scanner snapshot, recomposing live overlay on the fly if newer ticks exist. */
export function getCachedSymbolsSnapshot(market: MarketType = "um_futures"): SymbolsSnapshot | null {
  const safeMarket = normalizeMarketType(market) ?? "um_futures";
  const slot = getMarketSlot(safeMarket);
  const base = slot.base;
  if (!base) {
    return slot.snapshot ?? null;
  }
  if (safeMarket !== "um_futures") {
    return buildCombinedSnapshot(safeMarket, base, null, null);
  }
  return buildCombinedSnapshot(safeMarket, base, getCachedLive24hSnapshot(), getCachedLiveTickerSnapshot());
}

/**
 * L2 lookup for a cold process: when the in-memory base is missing, hydrate it from Redis BEFORE touching ClickHouse.
 * Returns null on L1 presence / Redis miss / expired. A base older than SYMBOLS_BASE_TTL_MS is served as-is while
 * a background refresh runs; otherwise live overlays (and funding) are composed via the normal refresh path.
 */
export async function getSymbolsFromRedis(market: MarketType = "um_futures"): Promise<SymbolsSnapshot | null> {
  const safeMarket = normalizeMarketType(market) ?? "um_futures";
  const slot = getMarketSlot(safeMarket);
  if (slot.base) return null;
  const redis = getSharedRedisCache();
  if (!redis.isEnabled()) return null;

  const entry = await redis.getJson<SymbolsBaseCache>(buildRedisSymbolsKey(safeMarket));
  if (!entry || typeof entry.updatedAt !== "number" || !Array.isArray(entry.rows) || entry.rows.length === 0) {
    return null;
  }
  const ageMs = Math.max(0, Date.now() - entry.updatedAt);
  if (ageMs > SYMBOLS_STALE_TTL_MS) return null;
  if (!slot.base) {
    slot.base = entry;
  }

  if (ageMs >= SYMBOLS_BASE_TTL_MS) {
    void refreshSymbols(false, safeMarket).catch(() => {});
    return getCachedSymbolsSnapshot(safeMarket);
  }
  return refreshSymbols(false, safeMarket).catch(() => getCachedSymbolsSnapshot(safeMarket));
}

/** Return age in ms of the underlying ClickHouse base metrics (for SWR triggering). */
export function getSymbolsBaseAgeMs(now = Date.now(), market: MarketType = "um_futures"): number {
  const safeMarket = normalizeMarketType(market) ?? "um_futures";
  const base = getMarketSlot(safeMarket).base;
  if (!base) return Number.POSITIVE_INFINITY;
  return Math.max(0, now - base.updatedAt);
}

/** Refresh ClickHouse base metrics (when stale/forced) + live 24h & price overlays with single-flight coalescing. */
export async function refreshSymbols(forceBase = false, market: MarketType = "um_futures"): Promise<SymbolsSnapshot> {
  const safeMarket = normalizeMarketType(market) ?? "um_futures";
  const slot = getMarketSlot(safeMarket);
  if (!forceBase && slot.inflight) {
    return slot.inflight;
  }
  const job = (async () => {
    const base = slot.base;
    const baseNeedsRefresh =
      forceBase || !base || Date.now() - base.updatedAt >= SYMBOLS_BASE_TTL_MS;

    if (safeMarket !== "um_futures") {
      const nextBase = baseNeedsRefresh ? await refreshClickHouseBase(safeMarket) : base;
      if (!nextBase) {
        throw new Error("symbols_base_unavailable");
      }
      return buildCombinedSnapshot(safeMarket, nextBase, null, null);
    }

    const fundingPromise = getBulkFundingSnapshot({ force: forceBase })
      .then((res) => res.snapshot.entries)
      .catch(() => null);

    const [baseRes, live24hRes, livePxRes] = await Promise.allSettled([
      baseNeedsRefresh ? refreshClickHouseBase(safeMarket) : Promise.resolve(base),
      getLive24hSnapshot({ force: forceBase }),
      getLiveTickerSnapshot({ force: forceBase }),
      fundingPromise,
    ]);

    const nextBase = baseRes.status === "fulfilled" ? baseRes.value : base ?? null;
    if (!nextBase) {
      throw baseRes.status === "rejected" ? baseRes.reason : new Error("symbols_base_unavailable");
    }

    const live24h = live24hRes.status === "fulfilled" ? live24hRes.value : getCachedLive24hSnapshot();
    const livePx = livePxRes.status === "fulfilled" ? livePxRes.value : getCachedLiveTickerSnapshot();
    return buildCombinedSnapshot(safeMarket, nextBase, live24h, livePx);
  })();

  if (!forceBase) {
    slot.inflight = job;
  }
  try {
    return await job;
  } finally {
    if (!forceBase) {
      slot.inflight = null;
    }
  }
}
