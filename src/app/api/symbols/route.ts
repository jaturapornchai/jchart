import { normalizeMarketType } from "@/lib/indicators";
import {
  getCachedSymbolsSnapshot,
  getSymbolsBaseAgeMs,
  getSymbolsFromRedis,
  refreshSymbols,
  SYMBOLS_BASE_TTL_MS,
  SYMBOLS_FRESH_TTL_MS,
  SYMBOLS_STALE_TTL_MS,
  type SymbolsSnapshot,
} from "@/lib/symbolsFeed";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

type CacheTier = "L1" | "L2-REDIS" | "ORIGIN" | "BYPASS";

function respondSnapshot(
  req: Request,
  snap: SymbolsSnapshot,
  cacheStatus: "HIT" | "STALE" | "MISS" | "BYPASS",
  ageSec: number,
  fresh: boolean,
  tier: CacheTier,
): Response {
  const ifNoneMatch = req.headers.get("if-none-match")?.trim() ?? "";
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    ETag: snap.etag,
    "Cache-Control": fresh
      ? "no-store"
      : "public, max-age=2, s-maxage=3, stale-while-revalidate=30",
    "X-JChart-Cache": cacheStatus,
    "X-JChart-Cache-Age": String(ageSec),
    "X-JChart-Cache-Tier": tier,
  };

  if (!fresh && ifNoneMatch && ifNoneMatch === snap.etag) {
    return new Response(null, { status: 304, headers });
  }

  const body =
    cacheStatus === "HIT"
      ? snap.jsonHit
      : cacheStatus === "STALE"
        ? snap.jsonStale
        : JSON.stringify({
            market: snap.market,
            updatedAt: snap.updatedAt,
            source: snap.source,
            symbols: snap.symbols,
            cache: cacheStatus,
          });

  return new Response(body, { status: 200, headers });
}

/**
 * GET /api/symbols?market=um_futures&fresh=1
 * Returns active USDT trading pairs for the requested market using base + live/funding overlay + ETag 304.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const market = normalizeMarketType(sp.get("market"));
  if (!market) {
    return Response.json({ error: "bad_market" }, { status: 400, headers: NO_STORE });
  }
  const fresh = sp.get("fresh") === "1";
  const now = Date.now();
  const cached = getCachedSymbolsSnapshot(market);

  if (!fresh && cached) {
    const ageMs = Math.max(0, now - cached.updatedAt);
    const ageSec = Math.round(ageMs / 1000);
    const baseStale = getSymbolsBaseAgeMs(now, market) >= SYMBOLS_BASE_TTL_MS;
    if (ageMs < SYMBOLS_FRESH_TTL_MS && !baseStale) {
      return respondSnapshot(req, cached, "HIT", ageSec, false, "L1");
    }
    if (ageMs < SYMBOLS_STALE_TTL_MS) {
      void refreshSymbols(false, market).catch(() => {});
      return respondSnapshot(req, cached, ageMs < SYMBOLS_FRESH_TTL_MS ? "HIT" : "STALE", ageSec, false, "L1");
    }
  }

  if (!fresh) {
    const l2 = await getSymbolsFromRedis(market).catch(() => null);
    if (l2) {
      const l2AgeMs = Math.max(0, now - l2.updatedAt);
      return respondSnapshot(
        req,
        l2,
        l2AgeMs < SYMBOLS_FRESH_TTL_MS ? "HIT" : "STALE",
        Math.round(l2AgeMs / 1000),
        false,
        "L2-REDIS",
      );
    }
  }

  try {
    const data = await refreshSymbols(fresh, market);
    return respondSnapshot(req, data, fresh ? "BYPASS" : "MISS", 0, fresh, fresh ? "BYPASS" : "ORIGIN");
  } catch (e) {
    if (cached) {
      const ageSec = Math.round(Math.max(0, now - cached.updatedAt) / 1000);
      return respondSnapshot(req, cached, "STALE", ageSec, false, "L1");
    }
    const msg = e instanceof Error ? e.message : "query_error";
    console.error("Market symbols query failed:", market, msg);
    return Response.json({ error: "market_feed_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
