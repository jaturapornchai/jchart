import { extractClientIp, getSharedVisitorCounter } from "@/lib/visitorCounter";

export const dynamic = "force-dynamic";
const COOKIE_NAME = "jc_vid";
const NO_STORE = { "Cache-Control": "no-store" };

function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return null;
}

/**
 * GET /api/visitors
 * Returns today's deduplicated unique human visitor count (Asia/Bangkok day boundary).
 */
export async function GET() {
  const snap = getSharedVisitorCounter().getSnapshot();
  return Response.json(snap, {
    headers: { "Cache-Control": "public, max-age=15, s-maxage=15, stale-while-revalidate=30" },
  });
}

/**
 * POST /api/visitors
 * Records a visit using dual-anchor deduplication (visitor ID cookie/body + salted daily network/device hash).
 */
export async function POST(req: Request) {
  let body: { clientId?: unknown; screenSig?: unknown } = {};
  try {
    const parsed: unknown = await req.json();
    if (parsed && typeof parsed === "object") {
      body = parsed as { clientId?: unknown; screenSig?: unknown };
    }
  } catch {
    /* empty or malformed JSON still works via cookie & headers */
  }

  const cookieVid = parseCookieValue(req.headers.get("cookie"), COOKIE_NAME);
  const bodyVid = typeof body.clientId === "string" ? body.clientId : null;
  const screenSig = typeof body.screenSig === "string" ? body.screenSig : null;

  const ip = extractClientIp(
    req.headers.get("x-forwarded-for"),
    req.headers.get("x-real-ip"),
    req.headers.get("cf-connecting-ip"),
  );
  const userAgent = req.headers.get("user-agent");

  const result = getSharedVisitorCounter().record({
    vid: cookieVid ?? bodyVid,
    hasExistingCookie: Boolean(cookieVid),
    ip,
    userAgent,
    screenSig,
  });

  const headers: Record<string, string> = { ...NO_STORE };
  if (result.shouldSetCookie) {
    const isHttps = req.headers.get("x-forwarded-proto") === "https" || req.url.startsWith("https://");
    headers["Set-Cookie"] = `${COOKIE_NAME}=${encodeURIComponent(result.vid)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${isHttps ? "; Secure" : ""}`;
  }

  return Response.json(
    {
      day: result.day,
      todayUnique: result.todayUnique,
      counted: result.counted,
      clientId: result.vid,
    },
    { status: 200, headers },
  );
}
