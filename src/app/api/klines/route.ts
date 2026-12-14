import { parseBeforeTs } from "@/lib/clickhouse";
import { getSharedForecastCache, parseForecastHorizon, parseLrcLengthParam } from "@/lib/forecastCache";
import { clampLimit, normalizeMarketType, normalizeSymbol, parseInterval } from "@/lib/indicators";
import { getSharedKlineCache } from "@/lib/klineCache";
import { getKlinesWithRedis, queryAndCacheKlines } from "@/lib/klineFeed";
import {
  applyLivePriceToCandles,
  getCachedLiveTickerSnapshot,
  getLiveTickerSnapshot,
  LIVE_TICKER_FRESH_TTL_MS,
} from "@/lib/liveTickerOverlay";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

type CacheTier = "L1" | "L2-REDIS" | "ORIGIN" | "BYPASS";

function buildCacheHeaders(
  status: string,
  ageSec: number,
  hasBefore: boolean,
  fresh: boolean,
  tier: CacheTier,
  forecastCache?: "HIT" | "COMPUTED",
): HeadersInit {
  const cc = fresh
    ? "no-store"
    : hasBefore
      ? "public, max-age=1800, s-maxage=3600, stale-while-revalidate=7200"
      : "public, max-age=2, s-maxage=3, stale-while-revalidate=30";
  const headers: Record<string, string> = {
    "Cache-Control": cc,
    "X-JChart-Cache": status,
    "X-JChart-Cache-Age": String(ageSec),
    "X-JChart-Cache-Tier": tier,
  };
  if (forecastCache) {
    headers["X-JChart-Forecast-Cache"] = forecastCache;
  }
  return headers;
}

/**
 * GET /api/klines?symbol=BTCUSDT&market=um_futures&interval=1h&limit=1500&before=<unixSec>&includeForecast=1&horizon=24&lrc=auto&fresh=1
 * Multi-tier LRU + SWR cached OHLCV feed aggregated into 5m/15m/1h/4h/1d with optional server-computed forecast.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const symbol = normalizeSymbol(sp.get("symbol"));
  if (!symbol) {
    return Response.json({ error: "bad_symbol" }, { status: 400, headers: NO_STORE });
  }
  const market = normalizeMarketType(sp.get("market"));
  if (!market) {
    return Response.json({ error: "bad_market" }, { status: 400, headers: NO_STORE });
  }
  const interval = parseInterval(sp.get("interval"));
  if (!interval) {
    return Response.json({ error: "bad_interval" }, { status: 400, headers: NO_STORE });
  }
  const before = parseBeforeTs(sp.get("before"));
  if (Number.isNaN(before)) {
    return Response.json({ error: "bad_before" }, { status: 400, headers: NO_STORE });
  }
  const limit = clampLimit(sp.get("limit"));
  const fresh = sp.get("fresh") === "1";
  const hasBefore = before !== null;
  const includeForecast = sp.get("includeForecast") === "1" && !hasBefore;
  const horizon = parseForecastHorizon(sp.get("horizon"));
  const lrcLength = parseLrcLengthParam(sp.get("lrc"), interval);
  const useLiveFuturesOverlay = !hasBefore && market === "um_futures";

  const buildPayload = async (
    source: string,
    cacheStatus: string,
    rawCandles: Awaited<ReturnType<typeof queryAndCacheKlines>>["candles"],
    hasMore: boolean,
    liveTick: ReturnType<NonNullable<ReturnType<typeof getCachedLiveTickerSnapshot>>["ticks"]["get"]> | null | undefined,
  ) => {
    const candles = useLiveFuturesOverlay ? applyLivePriceToCandles(rawCandles, interval, liveTick ?? null) : rawCandles;
    if (!includeForecast || candles.length === 0) {
      return {
        body: { symbol, market, interval, source, cache: cacheStatus, candles, hasMore },
        forecastCache: undefined as "HIT" | "COMPUTED" | undefined,
      };
    }
    const fcRes = await getSharedForecastCache().getOrComputeWithRedis(symbol, interval, candles, horizon, lrcLength, market);
    return {
      body: {
        symbol,
        market,
        interval,
        source,
        cache: cacheStatus,
        candles,
        hasMore,
        forecast: fcRes.forecast,
        forecastCache: fcRes.cache,
      },
      forecastCache: fcRes.cache,
    };
  };

  let liveSnap: ReturnType<typeof getCachedLiveTickerSnapshot> = null;
  if (useLiveFuturesOverlay) {
    liveSnap = getCachedLiveTickerSnapshot();
    if (!liveSnap || fresh) {
      liveSnap = await getLiveTickerSnapshot({ force: fresh }).catch(() => liveSnap);
    } else if (Date.now() - liveSnap.updatedAt >= LIVE_TICKER_FRESH_TTL_MS) {
      void getLiveTickerSnapshot().catch(() => {});
    }
  }
  const liveTick = useLiveFuturesOverlay ? (liveSnap?.ticks.get(symbol) ?? null) : null;

  if (!fresh) {
    const cached = getSharedKlineCache().get(symbol, interval, limit, before, Date.now(), market);
    if (cached.status === "HIT" || cached.status === "SLICE") {
      const { body, forecastCache } = await buildPayload("market_cache", cached.status, cached.candles, cached.hasMore, liveTick);
      return Response.json(body, {
        headers: buildCacheHeaders(cached.status, cached.ageSec, hasBefore, false, "L1", forecastCache),
      });
    }
    if (cached.status === "STALE") {
      // Background revalidation (fire-and-forget deduplicated via inflight)
      void queryAndCacheKlines(symbol, interval, limit, before, market).catch(() => {});
      const { body, forecastCache } = await buildPayload("market_cache", "STALE", cached.candles, cached.hasMore, liveTick);
      return Response.json(body, {
        headers: buildCacheHeaders("STALE", cached.ageSec, hasBefore, false, "L1", forecastCache),
      });
    }

    const l2 = await getKlinesWithRedis(symbol, interval, limit, before, market, false);
    if (l2.status === "HIT" || l2.status === "STALE") {
      const { body, forecastCache } = await buildPayload("market_cache", l2.status, l2.candles, l2.hasMore, liveTick);
      return Response.json(body, {
        headers: buildCacheHeaders(l2.status, l2.ageSec, hasBefore, false, l2.tier, forecastCache),
      });
    }
  }

  try {
    const { candles, hasMore } = await queryAndCacheKlines(symbol, interval, limit, before, market);
    if (candles.length === 0) {
      if (hasBefore) {
        return Response.json(
          { symbol, market, interval, source: "market_feed", cache: "MISS", candles: [], hasMore: false },
          { headers: buildCacheHeaders("MISS", 0, true, fresh, fresh ? "BYPASS" : "ORIGIN") },
        );
      }
      return Response.json({ error: "no_data" }, { status: 404, headers: NO_STORE });
    }
    const status = fresh ? "BYPASS" : "MISS";
    const { body, forecastCache } = await buildPayload("market_feed", status, candles, hasMore, liveTick);
    return Response.json(body, {
      headers: buildCacheHeaders(status, 0, hasBefore, fresh, fresh ? "BYPASS" : "ORIGIN", forecastCache),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "query_error";
    console.error("Market klines query failed:", market, symbol, interval, msg);
    return Response.json({ error: "market_feed_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
