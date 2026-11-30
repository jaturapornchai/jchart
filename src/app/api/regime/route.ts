import {
  buildOhlcvSql,
  calcLookbackDays,
  getClickHouseConfig,
  parseClickHouseCandles,
  queryClickHouseTsv,
} from "@/lib/clickhouse";
import { computeMarketRegime, type MarketRegimeSnapshot } from "@/lib/derivativesFeed";
import { applyLivePriceToCandles, getCachedLiveTickerSnapshot } from "@/lib/liveTickerOverlay";
import { getCachedSymbolsSnapshot, refreshSymbols } from "@/lib/symbolsFeed";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

const REGIME_FRESH_TTL_MS = 30_000;
const REGIME_STALE_TTL_MS = 300_000;

interface RegimeCacheEntry {
  updatedAt: number;
  regime: MarketRegimeSnapshot;
}

const globalRegimeStore = globalThis as typeof globalThis & {
  __jcRegimeCache?: RegimeCacheEntry | null;
  __jcRegimeInflight?: Promise<RegimeCacheEntry> | null;
};

async function computeAndCacheRegime(): Promise<RegimeCacheEntry> {
  if (globalRegimeStore.__jcRegimeInflight) {
    return globalRegimeStore.__jcRegimeInflight;
  }

  const job = (async (): Promise<RegimeCacheEntry> => {
    const cfg = getClickHouseConfig();
    const sql1h = buildOhlcvSql(cfg.database, "1h", { bounded: true });
    const sql1d = buildOhlcvSql(cfg.database, "1d", { bounded: true });

    const cachedSyms = getCachedSymbolsSnapshot();
    const [rows1h, rows1d, symSnap] = await Promise.all([
      queryClickHouseTsv(sql1h, {
        sym: "BTCUSDT",
        lim: 240,
        days: calcLookbackDays("1h", 240),
      }),
      queryClickHouseTsv(sql1d, {
        sym: "BTCUSDT",
        lim: 220,
        days: calcLookbackDays("1d", 220),
      }),
      cachedSyms ? Promise.resolve(cachedSyms) : refreshSymbols(false).catch(() => null),
    ]);

    const liveTick = getCachedLiveTickerSnapshot()?.ticks.get("BTCUSDT") ?? null;
    const candles1h = applyLivePriceToCandles(parseClickHouseCandles(rows1h), "1h", liveTick);
    const candles1d = applyLivePriceToCandles(parseClickHouseCandles(rows1d), "1d", liveTick);

    const btcHourlyCloses = candles1h.map((c) => c.close);
    const btcDailyCloses = candles1d.map((c) => c.close);
    const symbols = symSnap?.symbols ?? [];

    const regime = computeMarketRegime(btcHourlyCloses, btcDailyCloses, symbols);
    const entry: RegimeCacheEntry = {
      updatedAt: Date.now(),
      regime,
    };
    globalRegimeStore.__jcRegimeCache = entry;
    return entry;
  })();

  globalRegimeStore.__jcRegimeInflight = job;
  try {
    return await job;
  } finally {
    globalRegimeStore.__jcRegimeInflight = null;
  }
}

/**
 * GET /api/regime?fresh=1
 * Returns real-time market regime computed from BTC 1H/1D closes and 24h market breadth (30s cache).
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const fresh = sp.get("fresh") === "1";
  const now = Date.now();
  const cached = globalRegimeStore.__jcRegimeCache ?? null;

  if (!fresh && cached) {
    const ageMs = Math.max(0, now - cached.updatedAt);
    const ageSec = Math.round(ageMs / 1000);
    if (ageMs < REGIME_FRESH_TTL_MS) {
      return Response.json(
        { updatedAt: cached.updatedAt, cache: "HIT", ...cached.regime },
        {
          headers: {
            "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=60",
            "X-JChart-Cache": "HIT",
            "X-JChart-Cache-Age": String(ageSec),
          },
        },
      );
    }
    if (ageMs < REGIME_STALE_TTL_MS) {
      void computeAndCacheRegime().catch(() => {});
      return Response.json(
        { updatedAt: cached.updatedAt, cache: "STALE", ...cached.regime },
        {
          headers: {
            "Cache-Control": "public, max-age=10, s-maxage=30, stale-while-revalidate=60",
            "X-JChart-Cache": "STALE",
            "X-JChart-Cache-Age": String(ageSec),
          },
        },
      );
    }
  }

  try {
    const entry = await computeAndCacheRegime();
    return Response.json(
      { updatedAt: entry.updatedAt, cache: fresh ? "BYPASS" : "MISS", ...entry.regime },
      {
        headers: {
          "Cache-Control": fresh
            ? "no-store"
            : "public, max-age=15, s-maxage=30, stale-while-revalidate=60",
          "X-JChart-Cache": fresh ? "BYPASS" : "MISS",
          "X-JChart-Cache-Age": "0",
        },
      },
    );
  } catch {
    if (cached) {
      const ageSec = Math.round(Math.max(0, now - cached.updatedAt) / 1000);
      return Response.json(
        { updatedAt: cached.updatedAt, cache: "STALE", ...cached.regime },
        {
          headers: {
            "Cache-Control": "public, max-age=5, s-maxage=15, stale-while-revalidate=60",
            "X-JChart-Cache": "STALE",
            "X-JChart-Cache-Age": String(ageSec),
          },
        },
      );
    }
    return Response.json({ error: "regime_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
