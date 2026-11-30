import {
  getCachedSymbolsSnapshot,
  refreshSymbols,
  SYMBOLS_FRESH_TTL_MS,
  SYMBOLS_STALE_TTL_MS,
} from "@/lib/symbolsFeed";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/symbols?fresh=1
 * Returns active USDT-margined Perpetual pairs sorted by 24h quote volume, backed by shared SWR cache.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const fresh = sp.get("fresh") === "1";
  const now = Date.now();
  const cached = getCachedSymbolsSnapshot();

  if (!fresh && cached) {
    const ageMs = Math.max(0, now - cached.updatedAt);
    if (ageMs < SYMBOLS_FRESH_TTL_MS) {
      return Response.json(
        { ...cached, cache: "HIT" },
        {
          headers: {
            "Cache-Control": "public, max-age=20, s-maxage=30, stale-while-revalidate=120",
            "X-JChart-Cache": "HIT",
            "X-JChart-Cache-Age": String(Math.round(ageMs / 1000)),
          },
        },
      );
    }
    if (ageMs < SYMBOLS_STALE_TTL_MS) {
      void refreshSymbols().catch(() => {});
      return Response.json(
        { ...cached, cache: "STALE" },
        {
          headers: {
            "Cache-Control": "public, max-age=15, s-maxage=20, stale-while-revalidate=120",
            "X-JChart-Cache": "STALE",
            "X-JChart-Cache-Age": String(Math.round(ageMs / 1000)),
          },
        },
      );
    }
  }

  try {
    const data = await refreshSymbols();
    return Response.json(
      { ...data, cache: fresh ? "BYPASS" : "MISS" },
      {
        headers: {
          "Cache-Control": fresh ? "no-store" : "public, max-age=20, s-maxage=30, stale-while-revalidate=120",
          "X-JChart-Cache": fresh ? "BYPASS" : "MISS",
          "X-JChart-Cache-Age": "0",
        },
      },
    );
  } catch (e) {
    if (cached) {
      return Response.json(
        { ...cached, cache: "STALE" },
        { headers: { "Cache-Control": "no-store", "X-JChart-Cache": "STALE" } },
      );
    }
    const msg = e instanceof Error ? e.message : "query_error";
    console.error("Market symbols query failed:", msg);
    return Response.json({ error: "market_feed_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
