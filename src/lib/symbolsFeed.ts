import {
  buildSymbols24hSql,
  getClickHouseConfig,
  parseClickHouseSymbols,
  queryClickHouseTsv,
  type ClickHouseSymbolTicker,
} from "./clickhouse.ts";

export const SYMBOLS_FRESH_TTL_MS = 45_000;
export const SYMBOLS_STALE_TTL_MS = 600_000;

export interface SymbolsSnapshot {
  updatedAt: number;
  source: "market_feed";
  symbols: ClickHouseSymbolTicker[];
  etag: string;
  jsonHit: string;
  jsonStale: string;
}

const globalSymbolsStore = globalThis as typeof globalThis & {
  __jcSymbolsSnapshot?: SymbolsSnapshot | null;
  __jcSymbolsInflight?: Promise<SymbolsSnapshot> | null;
};

/** Pre-serialize a market snapshot once so concurrent GET /api/symbols hits incur 0ms JSON serialization. */
export function buildSymbolsSnapshot(
  symbols: ClickHouseSymbolTicker[],
  updatedAt = Date.now(),
): SymbolsSnapshot {
  const safeTs = Math.max(0, Math.round(updatedAt));
  const etag = `W/"sym-${safeTs}-${symbols.length}"`;
  return {
    updatedAt: safeTs,
    source: "market_feed",
    symbols,
    etag,
    jsonHit: JSON.stringify({ updatedAt: safeTs, source: "market_feed", symbols, cache: "HIT" }),
    jsonStale: JSON.stringify({ updatedAt: safeTs, source: "market_feed", symbols, cache: "STALE" }),
  };
}

/** Return the shared in-memory market scanner snapshot, if populated. */
export function getCachedSymbolsSnapshot(): SymbolsSnapshot | null {
  return globalSymbolsStore.__jcSymbolsSnapshot ?? null;
}

/** Refresh all USDT Perpetual 24h market scan metrics with single-flight coalescing. */
export async function refreshSymbols(): Promise<SymbolsSnapshot> {
  if (globalSymbolsStore.__jcSymbolsInflight) {
    return globalSymbolsStore.__jcSymbolsInflight;
  }
  const job = (async () => {
    const cfg = getClickHouseConfig();
    const rows = await queryClickHouseTsv(buildSymbols24hSql(cfg.database), {}, 15_000);
    const symbols = parseClickHouseSymbols(rows);
    const next = buildSymbolsSnapshot(symbols, Date.now());
    globalSymbolsStore.__jcSymbolsSnapshot = next;
    return next;
  })();

  globalSymbolsStore.__jcSymbolsInflight = job;
  try {
    return await job;
  } finally {
    globalSymbolsStore.__jcSymbolsInflight = null;
  }
}
