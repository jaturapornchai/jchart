import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClickHouseSymbolTicker } from "../src/lib/clickhouse.ts";
import { buildSymbolsSnapshot } from "../src/lib/symbolsFeed.ts";

function sampleTicker(symbol: string, lastPrice: number): ClickHouseSymbolTicker {
  return {
    symbol,
    coin: symbol.replace(/USDT$/, ""),
    lastPrice,
    priceChangePercent: 2.5,
    change1hPct: 0.4,
    range24hPct: 5.1,
    quoteVolume: 1_500_000_000,
    buyRatioPct: 52.3,
    tradeCount24h: 120_000,
    adviceCode: "buy",
    adviceLabel: "น่าซื้อ",
    adviceScore: 45,
    adviceReason: "1H +0.4%",
  };
}

test("symbolsFeed: buildSymbolsSnapshot pre-serializes HIT/STALE payloads and builds unique weak ETag", () => {
  const list = [sampleTicker("BTCUSDT", 60000), sampleTicker("ETHUSDT", 1650)];
  const snap1 = buildSymbolsSnapshot(list, 1_700_000_000_123);

  assert.equal(snap1.etag, 'W/"sym-1700000000123-2"');
  const hitObj = JSON.parse(snap1.jsonHit) as { cache: string; symbols: ClickHouseSymbolTicker[]; updatedAt: number };
  const staleObj = JSON.parse(snap1.jsonStale) as { cache: string; symbols: ClickHouseSymbolTicker[]; updatedAt: number };

  assert.equal(hitObj.cache, "HIT");
  assert.equal(staleObj.cache, "STALE");
  assert.equal(hitObj.updatedAt, 1_700_000_000_123);
  assert.equal(hitObj.symbols.length, 2);
  assert.equal(hitObj.symbols[0].symbol, "BTCUSDT");

  const snap2 = buildSymbolsSnapshot([...list, sampleTicker("SOLUSDT", 71)], 1_700_000_000_123);
  assert.notEqual(snap1.etag, snap2.etag);

  const snap3 = buildSymbolsSnapshot(list, 1_700_000_045_000);
  assert.notEqual(snap1.etag, snap3.etag);
});
