import {
  getCachedSymbolsSnapshot,
  refreshSymbols,
  SYMBOLS_FRESH_TTL_MS,
  SYMBOLS_STALE_TTL_MS,
  type SymbolsSnapshot,
} from "@/lib/symbolsFeed";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

function respondSnapshot(
  req: Request,
  snap: SymbolsSnapshot,
  cacheStatus: "HIT" | "STALE" | "MISS" | "BYPASS",
  ageSec: number,
  fresh: boolean,
): Response {
  const ifNoneMatch = req.headers.get("if-none-match")?.trim() ?? "";
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    ETag: snap.etag,
    "Cache-Control": fresh
      ? "no-store"
      : "public, max-age=20, s-maxage=30, stale-while-revalidate=120",
    "X-JChart-Cache": cacheStatus,
    "X-JChart-Cache-Age": String(ageSec),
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
            updatedAt: snap.updatedAt,
            source: snap.source,
            symbols: snap.symbols,
            cache: cacheStatus,
          });

  return new Response(body, { status: 200, headers });
}

/**
 * GET /api/symbols?fresh=1
 * Returns active USDT-margined Perpetual pairs using pre-serialized SWR JSON + ETag 304 for high concurrency.
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const fresh = sp.get("fresh") === "1";
  const now = Date.now();
  const cached = getCachedSymbolsSnapshot();

  if (!fresh && cached) {
    const ageMs = Math.max(0, now - cached.updatedAt);
    const ageSec = Math.round(ageMs / 1000);
    if (ageMs < SYMBOLS_FRESH_TTL_MS) {
      return respondSnapshot(req, cached, "HIT", ageSec, false);
    }
    if (ageMs < SYMBOLS_STALE_TTL_MS) {
      void refreshSymbols().catch(() => {});
      return respondSnapshot(req, cached, "STALE", ageSec, false);
    }
  }

  try {
    const data = await refreshSymbols();
    return respondSnapshot(req, data, fresh ? "BYPASS" : "MISS", 0, fresh);
  } catch (e) {
    if (cached) {
      const ageSec = Math.round(Math.max(0, now - cached.updatedAt) / 1000);
      return respondSnapshot(req, cached, "STALE", ageSec, false);
    }
    const msg = e instanceof Error ? e.message : "query_error";
    console.error("Market symbols query failed:", msg);
    return Response.json({ error: "market_feed_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
