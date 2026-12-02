import {
  buildOhlcvSql,
  calcLookbackDays,
  getClickHouseConfig,
  parseClickHouseCandles,
  queryClickHouseTsv,
} from "./clickhouse.ts";
import { INTERVAL_SECONDS, normalizeMarketType, type Candle, type KlineInterval, type MarketType } from "./indicators.ts";
import { buildKlineCacheKey, getKlineCacheTtl, getSharedKlineCache } from "./klineCache.ts";
import { getSharedRedisCache } from "./redisCache.ts";

export interface QueryPayload {
  candles: Candle[];
  hasMore: boolean;
}

interface RedisKlineEntry extends QueryPayload {
  storedAt: number;
}

export type RedisKlineLookup =
  | { status: "HIT" | "STALE"; candles: Candle[]; hasMore: boolean; ageSec: number; tier: "L2-REDIS" }
  | { status: "MISS" };

export function buildRedisKlineKey(
  symbol: string,
  interval: KlineInterval,
  limit: number,
  before: number | null,
  market: MarketType,
): string {
  return `jc:kl:v1:${market}:${symbol}:${interval}:${limit}:${before ?? "latest"}`;
}

function redisKlineTtlSec(interval: KlineInterval, before: number | null): number {
  return before !== null ? 7200 : Math.ceil(getKlineCacheTtl(interval, false).staleMs / 1000);
}

const globalFeedStore = globalThis as typeof globalThis & {
  __jcKlineInflight?: Map<string, Promise<QueryPayload>>;
};

function getInflightMap(): Map<string, Promise<QueryPayload>> {
  if (!globalFeedStore.__jcKlineInflight) {
    globalFeedStore.__jcKlineInflight = new Map<string, Promise<QueryPayload>>();
  }
  return globalFeedStore.__jcKlineInflight;
}

function normalizeCursorBefore(before: number | null, interval: KlineInterval): number | null {
  if (before === null) return null;
  const bucketSec = INTERVAL_SECONDS[interval];
  return Math.floor(before / bucketSec) * bucketSec;
}

/**
 * Fetch candles from the time-series store with single-flight deduplication and warm the shared LRU cache.
 */
export async function queryAndCacheKlines(
  symbol: string,
  interval: KlineInterval,
  limit: number,
  before: number | null,
  market: MarketType = "um_futures",
): Promise<QueryPayload> {
  const safeMarket = normalizeMarketType(market) ?? "um_futures";
  const safeBefore = normalizeCursorBefore(before, interval);
  const inflight = getInflightMap();
  const key = buildKlineCacheKey(symbol, interval, limit, safeBefore, safeMarket);
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const cfg = getClickHouseConfig();
    const queryLimit = limit + 1;
    const hasBefore = safeBefore !== null;
    const days = calcLookbackDays(interval, queryLimit);
    const baseParams: Record<string, string | number> = hasBefore
      ? { sym: symbol, lim: queryLimit, days, before: safeBefore }
      : { sym: symbol, lim: queryLimit, days };

    let rows = await queryClickHouseTsv(
      buildOhlcvSql(cfg.database, interval, { hasBefore, bounded: true, market: safeMarket }),
      baseParams,
    );
    let parsed = parseClickHouseCandles(rows);

    if (parsed.length < queryLimit) {
      const unboundedParams: Record<string, string | number> = hasBefore
        ? { sym: symbol, lim: queryLimit, before: safeBefore }
        : { sym: symbol, lim: queryLimit };
      rows = await queryClickHouseTsv(
        buildOhlcvSql(cfg.database, interval, { hasBefore, bounded: false, market: safeMarket }),
        unboundedParams,
        25_000,
      );
      parsed = parseClickHouseCandles(rows);
    }

    if (hasBefore && safeBefore !== null) {
      parsed = parsed.filter((c) => c.time < safeBefore);
    }

    const hasMore = parsed.length > limit;
    const candles = hasMore ? parsed.slice(-limit) : parsed;
    if (candles.length > 0) {
      const storedAt = Date.now();
      getSharedKlineCache().set(symbol, interval, limit, safeBefore, candles, hasMore, storedAt, safeMarket);
      void getSharedRedisCache()
        .setJson(
          buildRedisKlineKey(symbol, interval, limit, safeBefore, safeMarket),
          { candles, hasMore, storedAt } satisfies RedisKlineEntry,
          redisKlineTtlSec(interval, safeBefore),
        )
        .catch(() => {});
    }
    return { candles, hasMore };
  })();

  inflight.set(key, job);
  try {
    return await job;
  } finally {
    inflight.delete(key);
  }
}

/**
 * L2 lookup: on an L1 miss, try the shared Redis copy. A hit always hydrates L1 (keeping the original `storedAt`);
 * a STALE hit also triggers a deduplicated background refresh from the origin.
 */
export async function getKlinesWithRedis(
  symbol: string,
  interval: KlineInterval,
  limit: number,
  before: number | null,
  market: MarketType = "um_futures",
  fresh = false,
): Promise<RedisKlineLookup> {
  if (fresh) return { status: "MISS" };
  const redis = getSharedRedisCache();
  if (!redis.isEnabled()) return { status: "MISS" };
  const safeMarket = normalizeMarketType(market) ?? "um_futures";
  const safeBefore = normalizeCursorBefore(before, interval);
  const entry = await redis.getJson<RedisKlineEntry>(buildRedisKlineKey(symbol, interval, limit, safeBefore, safeMarket));
  if (!entry || !Array.isArray(entry.candles) || entry.candles.length === 0 || typeof entry.storedAt !== "number") {
    return { status: "MISS" };
  }
  const ttl = getKlineCacheTtl(interval, safeBefore !== null);
  const ageMs = Math.max(0, Date.now() - entry.storedAt);
  if (ageMs > ttl.staleMs) return { status: "MISS" };
  getSharedKlineCache().set(symbol, interval, limit, safeBefore, entry.candles, !!entry.hasMore, entry.storedAt, safeMarket);
  const status = ageMs <= ttl.freshMs ? "HIT" : "STALE";
  if (status === "STALE") {
    void queryAndCacheKlines(symbol, interval, limit, safeBefore, safeMarket).catch(() => {});
  }
  return { status, candles: entry.candles, hasMore: !!entry.hasMore, ageSec: Math.round(ageMs / 1000), tier: "L2-REDIS" };
}
