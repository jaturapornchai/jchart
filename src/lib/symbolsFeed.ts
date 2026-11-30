import {
  buildSymbols24hSql,
  getClickHouseConfig,
  parseClickHouseSymbols,
  queryClickHouseTsv,
  type ClickHouseSymbolTicker,
} from "./clickhouse.ts";

export const SYMBOLS_FRESH_TTL_MS = 45_000;
export const SYMBOLS_STALE_TTL_MS = 300_000;

export interface SymbolsSnapshot {
  updatedAt: number;
  source: "market_feed";
  symbols: ClickHouseSymbolTicker[];
}

const globalSymbolsStore = globalThis as typeof globalThis & {
  __jcSymbolsSnapshot?: SymbolsSnapshot | null;
  __jcSymbolsInflight?: Promise<SymbolsSnapshot> | null;
};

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
    const next: SymbolsSnapshot = { updatedAt: Date.now(), source: "market_feed", symbols };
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
