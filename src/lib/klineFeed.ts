import {
  buildOhlcvSql,
  calcLookbackDays,
  getClickHouseConfig,
  parseClickHouseCandles,
  queryClickHouseTsv,
} from "./clickhouse.ts";
import { normalizeMarketType, type Candle, type KlineInterval, type MarketType } from "./indicators.ts";
import { buildKlineCacheKey, getSharedKlineCache } from "./klineCache.ts";

export interface QueryPayload {
  candles: Candle[];
  hasMore: boolean;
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
  const inflight = getInflightMap();
  const key = buildKlineCacheKey(symbol, interval, limit, before, safeMarket);
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const cfg = getClickHouseConfig();
    const queryLimit = limit + 1;
    const hasBefore = before !== null;
    const days = calcLookbackDays(interval, queryLimit);
    const baseParams: Record<string, string | number> = hasBefore
      ? { sym: symbol, lim: queryLimit, days, before }
      : { sym: symbol, lim: queryLimit, days };

    let rows = await queryClickHouseTsv(
      buildOhlcvSql(cfg.database, interval, { hasBefore, bounded: true, market: safeMarket }),
      baseParams,
    );
    let parsed = parseClickHouseCandles(rows);

    if (parsed.length < queryLimit) {
      const unboundedParams: Record<string, string | number> = hasBefore
        ? { sym: symbol, lim: queryLimit, before }
        : { sym: symbol, lim: queryLimit };
      rows = await queryClickHouseTsv(
        buildOhlcvSql(cfg.database, interval, { hasBefore, bounded: false, market: safeMarket }),
        unboundedParams,
        25_000,
      );
      parsed = parseClickHouseCandles(rows);
    }

    if (hasBefore) {
      parsed = parsed.filter((c) => c.time < before);
    }

    const hasMore = parsed.length > limit;
    const candles = hasMore ? parsed.slice(-limit) : parsed;
    if (candles.length > 0) {
      getSharedKlineCache().set(symbol, interval, limit, before, candles, hasMore, Date.now(), safeMarket);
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
