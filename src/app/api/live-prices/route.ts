import { getLiveTickerSnapshot, LIVE_TICKER_FRESH_TTL_MS } from "@/lib/liveTickerOverlay";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/live-prices
 * Shared in-memory real-time futures price snapshot with weak ETag / 304 support for all concurrent clients.
 */
export async function GET(req: Request) {
  const snap = await getLiveTickerSnapshot().catch(() => null);
  if (!snap) {
    return Response.json(
      { updatedAt: Date.now(), source: "live_feed", prices: {} },
      { status: 200, headers: NO_STORE },
    );
  }

  const ageSec = Math.round(Math.max(0, Date.now() - snap.updatedAt) / 1000);
  const maxAge = Math.max(1, Math.floor(LIVE_TICKER_FRESH_TTL_MS / 1000));
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    ETag: snap.etag,
    "Cache-Control": `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=10`,
    "X-JChart-Live-Age": String(ageSec),
  };

  const ifNoneMatch = req.headers.get("if-none-match")?.trim() ?? "";
  if (ifNoneMatch && ifNoneMatch === snap.etag) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(snap.jsonPayload, { status: 200, headers });
}
