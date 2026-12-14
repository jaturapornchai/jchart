import type { Candle, KlineInterval, MarketType } from "./indicators.ts";

export interface KlineCacheTtl {
  freshMs: number;
  staleMs: number;
}

export type KlineCacheLookup =
  | { status: "HIT" | "STALE" | "SLICE"; candles: Candle[]; hasMore: boolean; ageSec: number }
  | { status: "MISS" };

interface CacheEntry {
  key: string;
  market: MarketType;
  symbol: string;
  interval: KlineInterval;
  limit: number;
  before: number | null;
  candles: Candle[];
  hasMore: boolean;
  storedAt: number;
}

/** Adaptive cache TTLs: immutable historical windows stay warm much longer than live latest candles. */
export function getKlineCacheTtl(interval: KlineInterval, hasBefore: boolean): KlineCacheTtl {
  if (hasBefore) {
    return { freshMs: 1_800_000, staleMs: 7_200_000 };
  }
  switch (interval) {
    case "5m":
      return { freshMs: 6_000, staleMs: 120_000 };
    case "15m":
      return { freshMs: 10_000, staleMs: 180_000 };
    case "1h":
      return { freshMs: 15_000, staleMs: 300_000 };
    case "4h":
      return { freshMs: 25_000, staleMs: 600_000 };
    case "1d":
      return { freshMs: 40_000, staleMs: 900_000 };
  }
}

export function buildKlineCacheKey(
  symbol: string,
  interval: KlineInterval,
  limit: number,
  before: number | null,
  market: MarketType = "um_futures",
): string {
  return `${market}|${symbol}|${interval}|${limit}|${before ?? "latest"}`;
}

/**
 * Bounded LRU + Stale-While-Revalidate cache for OHLCV series.
 * Supports sub-slice fast-path when a larger fresh `latest` series already covers a smaller `limit`.
 */
export class KlineLruCache {
  private readonly maxEntries: number;
  private readonly map = new Map<string, CacheEntry>();
  private hits = 0;
  private misses = 0;
  private staleHits = 0;
  private sliceHits = 0;

  constructor(maxEntries = 240) {
    this.maxEntries = Math.max(8, Math.round(maxEntries));
  }

  get(
    symbol: string,
    interval: KlineInterval,
    limit: number,
    before: number | null,
    now = Date.now(),
    market: MarketType = "um_futures",
  ): KlineCacheLookup {
    const key = buildKlineCacheKey(symbol, interval, limit, before, market);
    const hasBefore = before !== null;
    const ttl = getKlineCacheTtl(interval, hasBefore);

    const exact = this.map.get(key);
    let staleExact: CacheEntry | null = null;
    if (exact) {
      const ageMs = Math.max(0, now - exact.storedAt);
      if (ageMs <= ttl.freshMs) {
        this.touch(exact);
        this.hits++;
        return {
          status: "HIT",
          candles: exact.candles,
          hasMore: exact.hasMore,
          ageSec: Math.round(ageMs / 1000),
        };
      }
      if (ageMs <= ttl.staleMs) {
        staleExact = exact;
      } else {
        this.map.delete(key);
      }
    }

    // Sub-slice fast-path: if a larger fresh `latest` entry is already cached for this market+symbol+interval
    if (!hasBefore) {
      let best: CacheEntry | null = null;
      for (const entry of this.map.values()) {
        if (entry.before !== null) continue;
        if (entry.market !== market || entry.symbol !== symbol || entry.interval !== interval) continue;
        if (entry.candles.length < limit) continue;
        const ageMs = Math.max(0, now - entry.storedAt);
        if (ageMs <= ttl.freshMs && (!best || entry.storedAt > best.storedAt)) {
          best = entry;
        }
      }
      if (best) {
        this.touch(best);
        this.sliceHits++;
        const sliced = best.candles.slice(-limit);
        return {
          status: "SLICE",
          candles: sliced,
          hasMore: best.candles.length > limit ? true : best.hasMore,
          ageSec: Math.round(Math.max(0, now - best.storedAt) / 1000),
        };
      }
    }

    if (staleExact) {
      this.touch(staleExact);
      this.staleHits++;
      return {
        status: "STALE",
        candles: staleExact.candles,
        hasMore: staleExact.hasMore,
        ageSec: Math.round(Math.max(0, now - staleExact.storedAt) / 1000),
      };
    }

    this.misses++;
    return { status: "MISS" };
  }

  set(
    symbol: string,
    interval: KlineInterval,
    limit: number,
    before: number | null,
    candles: Candle[],
    hasMore: boolean,
    now = Date.now(),
    market: MarketType = "um_futures",
  ): void {
    const key = buildKlineCacheKey(symbol, interval, limit, before, market);
    if (this.map.has(key)) {
      this.map.delete(key);
    }
    this.map.set(key, {
      key,
      market,
      symbol,
      interval,
      limit,
      before,
      candles,
      hasMore,
      storedAt: now,
    });
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (!oldestKey) break;
      this.map.delete(oldestKey);
    }
  }

  getStats() {
    return {
      size: this.map.size,
      hits: this.hits,
      misses: this.misses,
      staleHits: this.staleHits,
      sliceHits: this.sliceHits,
    };
  }

  private touch(entry: CacheEntry): void {
    this.map.delete(entry.key);
    this.map.set(entry.key, entry);
  }
}

const globalKlineStore = globalThis as typeof globalThis & {
  __jcKlineCache?: KlineLruCache;
};

/** Shared process-wide 240-entry OHLCV cache across API routes and background pre-warmer. */
export function getSharedKlineCache(): KlineLruCache {
  if (!globalKlineStore.__jcKlineCache) {
    globalKlineStore.__jcKlineCache = new KlineLruCache(240);
  }
  return globalKlineStore.__jcKlineCache;
}
