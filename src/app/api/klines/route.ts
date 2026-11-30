import { parseBeforeTs } from "@/lib/clickhouse";
import { getSharedForecastCache, parseForecastHorizon, parseLrcLengthParam } from "@/lib/forecastCache";
import { clampLimit, normalizeSymbol, parseInterval } from "@/lib/indicators";
import { getSharedKlineCache } from "@/lib/klineCache";
import { queryAndCacheKlines } from "@/lib/klineFeed";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

function buildCacheHeaders(
  status: string,
  ageSec: number,
  hasBefore: boolean,
  fresh: boolean,
  forecastCache?: "HIT" | "COMPUTED",
): HeadersInit {
  const cc = fresh
    ? "no-store"
    : hasBefore
      ? "public, max-age=1800, s-maxage=3600, stale-while-revalidate=7200"
      : "public, max-age=15, s-maxage=20, stale-while-revalidate=120";
  const headers: Record<string, string> = {
    "Cache-Control": cc,
    "X-JChart-Cache": status,
    "X-JChart-Cache-Age": String(ageSec),
  };
  if (forecastCache) {
    headers["X-JChart-Forecast-Cache"] = forecastCache;
  }
  return headers;
}

/**
 * GET /api/klines?symbol=BTCUSDT&interval=1h&limit=1500&before=<unixSec>&includeForecast=1&horizon=24&lrc=auto&fresh=1
 * Multi-tier LRU + SWR cached OHLCV feed aggregated into 15m/1h/4h/1d with optional server-computed forecast.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const symbol = normalizeSymbol(sp.get("symbol"));
  if (!symbol) {
    return Response.json({ error: "bad_symbol" }, { status: 400, headers: NO_STORE });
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

  const buildPayload = (
    source: string,
    cacheStatus: string,
    candles: Awaited<ReturnType<typeof queryAndCacheKlines>>["candles"],
    hasMore: boolean,
  ) => {
    if (!includeForecast || candles.length === 0) {
      return {
        body: { symbol, interval, source, cache: cacheStatus, candles, hasMore },
        forecastCache: undefined as "HIT" | "COMPUTED" | undefined,
      };
    }
    const fcRes = getSharedForecastCache().getOrCompute(symbol, interval, candles, horizon, lrcLength);
    return {
      body: {
        symbol,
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

  if (!fresh) {
    const cached = getSharedKlineCache().get(symbol, interval, limit, before);
    if (cached.status === "HIT" || cached.status === "SLICE") {
      const { body, forecastCache } = buildPayload("market_cache", cached.status, cached.candles, cached.hasMore);
      return Response.json(body, {
        headers: buildCacheHeaders(cached.status, cached.ageSec, hasBefore, false, forecastCache),
      });
    }
    if (cached.status === "STALE") {
      // Background revalidation (fire-and-forget deduplicated via inflight)
      void queryAndCacheKlines(symbol, interval, limit, before).catch(() => {});
      const { body, forecastCache } = buildPayload("market_cache", "STALE", cached.candles, cached.hasMore);
      return Response.json(body, {
        headers: buildCacheHeaders("STALE", cached.ageSec, hasBefore, false, forecastCache),
      });
    }
  }

  try {
    const { candles, hasMore } = await queryAndCacheKlines(symbol, interval, limit, before);
    if (candles.length === 0) {
      if (hasBefore) {
        return Response.json(
          { symbol, interval, source: "market_feed", cache: "MISS", candles: [], hasMore: false },
          { headers: buildCacheHeaders("MISS", 0, true, fresh) },
        );
      }
      return Response.json({ error: "no_data" }, { status: 404, headers: NO_STORE });
    }
    const status = fresh ? "BYPASS" : "MISS";
    const { body, forecastCache } = buildPayload("market_feed", status, candles, hasMore);
    return Response.json(body, {
      headers: buildCacheHeaders(status, 0, hasBefore, fresh, forecastCache),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "query_error";
    console.error("Market klines query failed:", symbol, interval, msg);
    return Response.json({ error: "market_feed_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
