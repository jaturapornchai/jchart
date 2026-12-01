import {
  getBulkFundingSnapshot,
  getSymbolDerivativesWithTier,
} from "@/lib/derivativesFeed";
import { normalizeSymbol } from "@/lib/indicators";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/derivatives?symbol=BTCUSDT or GET /api/derivatives?bulk=1
 * Returns per-symbol derivatives telemetry (funding, OI, L/S ratios) or compact bulk funding summary.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const fresh = sp.get("fresh") === "1";

  if (sp.get("bulk") === "1") {
    try {
      const { snapshot, cacheStatus, tier } = await getBulkFundingSnapshot({ force: fresh });
      const items = Array.from(snapshot.entries.values()).map((e) => ({
        symbol: e.symbol,
        fundingRatePct: e.fundingRatePct,
        dailyFundingPct: e.dailyFundingPct,
        nextFundingTimeMs: e.nextFundingTimeMs,
        fundingIntervalHours: e.fundingIntervalHours,
        markPrice: e.markPrice,
        indexPrice: e.indexPrice,
        basisPct: e.basisPct,
      }));
      return Response.json(
        {
          updatedAt: snapshot.updatedAt,
          count: items.length,
          cache: cacheStatus,
          items,
        },
        {
          headers: {
            "Cache-Control": fresh
              ? "no-store"
              : "public, max-age=10, s-maxage=15, stale-while-revalidate=60",
            "X-JChart-Cache": fresh ? "BYPASS" : cacheStatus,
            "X-JChart-Cache-Tier": fresh ? "BYPASS" : tier,
          },
        },
      );
    } catch {
      return Response.json({ error: "derivatives_unavailable" }, { status: 502, headers: NO_STORE });
    }
  }

  const symbol = normalizeSymbol(sp.get("symbol"));
  if (!symbol) {
    return Response.json({ error: "bad_symbol" }, { status: 400, headers: NO_STORE });
  }

  try {
    const { data, tier } = await getSymbolDerivativesWithTier(symbol, { force: fresh });
    return Response.json(data, {
      headers: {
        "Cache-Control": fresh
          ? "no-store"
          : "public, max-age=10, s-maxage=20, stale-while-revalidate=40",
        "X-JChart-Cache-Tier": fresh ? "BYPASS" : tier,
      },
    });
  } catch {
    return Response.json({ error: "derivatives_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
