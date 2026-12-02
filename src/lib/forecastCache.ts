import {
  buildForecastResult,
  FORECAST_HORIZONS,
  type BacktestMetrics,
  type ForecastHorizon,
  type ForecastResult,
} from "./forecast.ts";
import { getSharedRedisCache } from "./redisCache.ts";
import { LRC_LENGTH_OPTIONS, resolveLrcLength, type Candle, type KlineInterval, type LrcLengthSetting, type MarketType } from "./indicators.ts";

interface ForecastEntry {
  key: string;
  forecast: ForecastResult | null;
}

interface BacktestEntry {
  key: string;
  metrics: BacktestMetrics | null;
}

export type ForecastCacheTier = "L1" | "L2-REDIS" | "ORIGIN";

const REDIS_FORECAST_TTL_SEC = 120;
const REDIS_BACKTEST_TTL_SEC = 900;

/** Parse forecast horizon query string safely, defaulting to 24 bars. */
export function parseForecastHorizon(raw: string | null | undefined): ForecastHorizon {
  if (!raw) return 24;
  const n = Number.parseInt(raw.trim(), 10);
  return (FORECAST_HORIZONS as readonly number[]).includes(n) ? (n as ForecastHorizon) : 24;
}

/** Parse LRC length query parameter (`auto` or fixed bar count) and resolve for the interval. */
export function parseLrcLengthParam(raw: string | null | undefined, interval: KlineInterval): number {
  if (!raw || raw.trim().toLowerCase() === "auto") {
    return resolveLrcLength("auto", interval);
  }
  const n = Number.parseInt(raw.trim(), 10);
  if ((LRC_LENGTH_OPTIONS as readonly (string | number)[]).includes(n)) {
    return resolveLrcLength(n as LrcLengthSetting, interval);
  }
  return resolveLrcLength("auto", interval);
}

/**
 * Bounded LRU cache for server-computed 4-Model Ensemble forecasts and Walk-Forward Backtest metrics.
 * Live ticks on the latest candle reuse the closed-bar backtest automatically.
 */
export class ForecastLruCache {
  private readonly maxEntries: number;
  private readonly forecastMap = new Map<string, ForecastEntry>();
  private readonly backtestMap = new Map<string, BacktestEntry>();
  private hits = 0;
  private misses = 0;

  constructor(maxEntries = 360) {
    this.maxEntries = Math.max(8, Math.round(maxEntries));
  }

  getOrCompute(
    symbol: string,
    interval: KlineInterval,
    candles: readonly Candle[],
    horizon: ForecastHorizon,
    lrcLength: number,
    market: MarketType = "um_futures",
  ): { forecast: ForecastResult | null; cache: "HIT" | "COMPUTED" } {
    if (candles.length < 30) {
      return { forecast: null, cache: "COMPUTED" };
    }
    const last = candles[candles.length - 1];
    const closed = candles.length >= 2 ? candles[candles.length - 2] : last;
    const fKey = `${market}|${symbol}|${interval}|${horizon}|${lrcLength}|${last.time}|${last.close}|${candles.length}`;

    const exact = this.forecastMap.get(fKey);
    if (exact) {
      this.touchForecast(exact);
      this.hits += 1;
      return { forecast: exact.forecast, cache: "HIT" };
    }

    this.misses += 1;
    const bKey = `${market}|${symbol}|${interval}|${horizon}|${lrcLength}|${closed.time}`;
    const btEntry = this.backtestMap.get(bKey);
    if (btEntry) {
      this.touchBacktest(btEntry);
    }

    const forecast = buildForecastResult(candles, interval, horizon, {
      includeBacktest: !btEntry,
      cachedBacktest: btEntry ? btEntry.metrics : null,
      lrcLength,
    });

    if (forecast && !btEntry) {
      this.setBacktest({ key: bKey, metrics: forecast.backtest });
    }
    this.setForecast({ key: fKey, forecast });
    return { forecast, cache: "COMPUTED" };
  }

  /**
   * L1 → L2 (Redis) → compute. Redis shares forecasts (120s) and closed-bar backtests (900s) across workers/restarts.
   * The sync `getOrCompute` stays untouched for callers/tests that must never await I/O.
   */
  async getOrComputeWithRedis(
    symbol: string,
    interval: KlineInterval,
    candles: readonly Candle[],
    horizon: ForecastHorizon,
    lrcLength: number,
    market: MarketType = "um_futures",
  ): Promise<{ forecast: ForecastResult | null; cache: "HIT" | "COMPUTED"; tier: ForecastCacheTier }> {
    if (candles.length < 30) {
      return { forecast: null, cache: "COMPUTED", tier: "ORIGIN" };
    }
    const last = candles[candles.length - 1];
    const closed = candles.length >= 2 ? candles[candles.length - 2] : last;
    const fKey = `${market}|${symbol}|${interval}|${horizon}|${lrcLength}|${last.time}|${last.close}|${candles.length}`;
    const bKey = `${market}|${symbol}|${interval}|${horizon}|${lrcLength}|${closed.time}`;

    const exact = this.forecastMap.get(fKey);
    if (exact) {
      this.touchForecast(exact);
      this.hits += 1;
      return { forecast: exact.forecast, cache: "HIT", tier: "L1" };
    }

    const redis = getSharedRedisCache();
    const redisForecast = await redis.getJson<ForecastResult>(`jc:fc:v2:${fKey}`);
    if (redisForecast) {
      this.setForecast({ key: fKey, forecast: redisForecast });
      this.hits += 1;
      return { forecast: redisForecast, cache: "HIT", tier: "L2-REDIS" };
    }

    this.misses += 1;
    let btEntry = this.backtestMap.get(bKey);
    if (btEntry) {
      this.touchBacktest(btEntry);
    } else {
      const redisBacktest = await redis.getJson<BacktestMetrics>(`jc:bt:v2:${bKey}`);
      if (redisBacktest) {
        btEntry = { key: bKey, metrics: redisBacktest };
        this.setBacktest(btEntry);
      }
    }

    const forecast = buildForecastResult(candles, interval, horizon, {
      includeBacktest: !btEntry,
      cachedBacktest: btEntry ? btEntry.metrics : null,
      lrcLength,
    });

    if (forecast && !btEntry) {
      this.setBacktest({ key: bKey, metrics: forecast.backtest });
      if (forecast.backtest) {
        void redis.setJson(`jc:bt:v2:${bKey}`, forecast.backtest, REDIS_BACKTEST_TTL_SEC).catch(() => {});
      }
    }
    this.setForecast({ key: fKey, forecast });
    if (forecast) {
      void redis.setJson(`jc:fc:v2:${fKey}`, forecast, REDIS_FORECAST_TTL_SEC).catch(() => {});
    }
    return { forecast, cache: "COMPUTED", tier: "ORIGIN" };
  }

  getStats() {
    return {
      size: this.forecastMap.size,
      backtestSize: this.backtestMap.size,
      hits: this.hits,
      misses: this.misses,
    };
  }

  private touchForecast(entry: ForecastEntry): void {
    this.forecastMap.delete(entry.key);
    this.forecastMap.set(entry.key, entry);
  }

  private setForecast(entry: ForecastEntry): void {
    if (this.forecastMap.has(entry.key)) {
      this.forecastMap.delete(entry.key);
    }
    this.forecastMap.set(entry.key, entry);
    while (this.forecastMap.size > this.maxEntries) {
      const oldest = this.forecastMap.keys().next().value;
      if (!oldest) break;
      this.forecastMap.delete(oldest);
    }
  }

  private touchBacktest(entry: BacktestEntry): void {
    this.backtestMap.delete(entry.key);
    this.backtestMap.set(entry.key, entry);
  }

  private setBacktest(entry: BacktestEntry): void {
    if (this.backtestMap.has(entry.key)) {
      this.backtestMap.delete(entry.key);
    }
    this.backtestMap.set(entry.key, entry);
    while (this.backtestMap.size > this.maxEntries) {
      const oldest = this.backtestMap.keys().next().value;
      if (!oldest) break;
      this.backtestMap.delete(oldest);
    }
  }
}

const globalForecastStore = globalThis as typeof globalThis & {
  __jcForecastCache?: ForecastLruCache;
};

/** Process-wide shared Forecast & Walk-Forward Backtest LRU cache. */
export function getSharedForecastCache(): ForecastLruCache {
  if (!globalForecastStore.__jcForecastCache) {
    globalForecastStore.__jcForecastCache = new ForecastLruCache(360);
  }
  return globalForecastStore.__jcForecastCache;
}
