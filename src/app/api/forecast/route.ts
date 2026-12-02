import { getSharedForecastCache, parseForecastHorizon, parseLrcLengthParam } from "@/lib/forecastCache";
import { normalizeMarketType, normalizeSymbol, parseInterval, type Candle } from "@/lib/indicators";
import { getSharedKlineCache } from "@/lib/klineCache";
import { getKlinesWithRedis, queryAndCacheKlines } from "@/lib/klineFeed";
import { applyLivePriceToCandles, getLivePriceForSymbol } from "@/lib/liveTickerOverlay";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/forecast?symbol=BTCUSDT&market=um_futures&interval=1h&horizon=48&lrc=200
 * Computes or returns cached 4-Model Ensemble forecast + Walk-Forward Backtest on the server.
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
  const horizon = parseForecastHorizon(sp.get("horizon"));
  const lrcLength = parseLrcLengthParam(sp.get("lrc"), interval);

  try {
    let candles: Candle[] | null = null;
    const cached = getSharedKlineCache().get(symbol, interval, 1500, null, Date.now(), market);
    if (cached.status === "HIT" || cached.status === "SLICE") {
      candles = cached.candles;
    } else if (cached.status === "STALE") {
      void queryAndCacheKlines(symbol, interval, 1500, null, market).catch(() => {});
      candles = cached.candles;
    } else {
      const l2 = await getKlinesWithRedis(symbol, interval, 1500, null, market, false);
      if (l2.status === "HIT" || l2.status === "STALE") {
        candles = l2.candles;
      } else {
        const fresh = await queryAndCacheKlines(symbol, interval, 1500, null, market);
        candles = fresh.candles;
      }
    }

    if (!candles || candles.length === 0) {
      return Response.json({ error: "no_data" }, { status: 404, headers: NO_STORE });
    }

    const overlaidCandles =
      market === "um_futures"
        ? applyLivePriceToCandles(candles, interval, getLivePriceForSymbol(symbol))
        : candles;

    const { forecast, cache, tier } = await getSharedForecastCache().getOrComputeWithRedis(
      symbol,
      interval,
      overlaidCandles,
      horizon,
      lrcLength,
      market,
    );
    return Response.json(
      { symbol, market, interval, horizon, lrcLength, forecast, cache },
      {
        headers: {
          "Cache-Control": "public, max-age=2, s-maxage=3, stale-while-revalidate=30",
          "X-JChart-Forecast-Cache": cache,
          "X-JChart-Cache-Tier": tier,
        },
      },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "forecast_error";
    console.error("Forecast computation failed:", symbol, interval, msg);
    return Response.json({ error: "forecast_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
