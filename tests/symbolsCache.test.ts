import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClickHouseSymbolTicker } from "../src/lib/clickhouse.ts";
import type { BulkFundingSnapshot } from "../src/lib/derivativesFeed.ts";
import {
  buildSymbolsSnapshot,
  getCachedSymbolsSnapshot,
  getSymbolsBaseAgeMs,
} from "../src/lib/symbolsFeed.ts";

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

  assert.equal(snap1.market, "um_futures");
  assert.equal(snap1.etag, 'W/"sym-um_futures-1700000000123-2"');
  const hitObj = JSON.parse(snap1.jsonHit) as {
    market: string;
    cache: string;
    symbols: ClickHouseSymbolTicker[];
    updatedAt: number;
  };
  const staleObj = JSON.parse(snap1.jsonStale) as {
    market: string;
    cache: string;
    symbols: ClickHouseSymbolTicker[];
    updatedAt: number;
  };

  assert.equal(hitObj.market, "um_futures");
  assert.equal(hitObj.cache, "HIT");
  assert.equal(staleObj.cache, "STALE");
  assert.equal(hitObj.updatedAt, 1_700_000_000_123);
  assert.equal(hitObj.symbols.length, 2);
  assert.equal(hitObj.symbols[0].symbol, "BTCUSDT");

  const snap2 = buildSymbolsSnapshot([...list, sampleTicker("SOLUSDT", 71)], 1_700_000_000_123);
  assert.notEqual(snap1.etag, snap2.etag);

  const snap3 = buildSymbolsSnapshot(list, 1_700_000_045_000);
  assert.notEqual(snap1.etag, snap3.etag);

  const snapSpot = buildSymbolsSnapshot(list, 1_700_000_000_123, 1_700_000_000_123, undefined, "spot");
  assert.equal(snapSpot.etag, 'W/"sym-spot-1700000000123-2"');
  assert.notEqual(snap1.etag, snapSpot.etag);
});

test("symbolsFeed: per-market cache slots and futures bulk funding enrichment", () => {
  const g = globalThis as typeof globalThis & {
    __jcSymbolsByMarket?: Map<string, {
      base: { updatedAt: number; rows: Array<{
        ticker: ClickHouseSymbolTicker;
        open24h: number;
        open1h: number;
        open4h: number;
        high24h: number;
        low24h: number;
        prevHi23h: number;
        prevLo23h: number;
        sma24h: number;
      }> } | null;
      baseInflight: null;
      snapshot: null;
      overlayKey: string;
      inflight: null;
    }>;
    __jcBulkFundingSnapshot?: BulkFundingSnapshot | null;
  };

  const now = Date.now();
  g.__jcBulkFundingSnapshot = {
    updatedAt: now,
    entries: new Map([
      [
        "BTCUSDT",
        {
          symbol: "BTCUSDT",
          fundingRatePct: -0.015,
          dailyFundingPct: -0.045,
          nextFundingTimeMs: now + 3_600_000,
          fundingIntervalHours: 8,
          markPrice: 60010,
          indexPrice: 60000,
          basisPct: 0.0167,
        },
      ],
    ]),
  };

  const makeBaseRow = (symbol: string, px: number, range24hPct: number) => ({
    ticker: { ...sampleTicker(symbol, px), range24hPct, isSqueeze: range24hPct > 0 && range24hPct <= 3.8 },
    open24h: px,
    open1h: px,
    open4h: px,
    high24h: px,
    low24h: px,
    prevHi23h: px,
    prevLo23h: px,
    sma24h: px,
  });

  g.__jcSymbolsByMarket = new Map([
    [
      "um_futures",
      {
        base: { updatedAt: now - 1_000, rows: [makeBaseRow("BTCUSDT", 60000, 2.5)] },
        baseInflight: null,
        snapshot: null,
        overlayKey: "",
        inflight: null,
      },
    ],
    [
      "spot",
      {
        base: { updatedAt: now - 5_000, rows: [makeBaseRow("BTCUSDT", 59990, 5.2)] },
        baseInflight: null,
        snapshot: null,
        overlayKey: "",
        inflight: null,
      },
    ],
  ]);

  const futSnap = getCachedSymbolsSnapshot("um_futures");
  const spotSnap = getCachedSymbolsSnapshot("spot");
  const alphaSnap = getCachedSymbolsSnapshot("alpha");

  assert.ok(futSnap);
  assert.ok(spotSnap);
  assert.equal(alphaSnap, null);
  assert.equal(futSnap.market, "um_futures");
  assert.equal(spotSnap.market, "spot");
  assert.notEqual(futSnap.etag, spotSnap.etag);

  // Funding enriched for um_futures, absent for spot
  assert.equal(futSnap.symbols[0].fundingRatePct, -0.015);
  assert.equal(futSnap.symbols[0].dailyFundingPct, -0.045);
  assert.equal(futSnap.symbols[0].basisPct, 0.0167);
  assert.equal(futSnap.symbols[0].isSqueeze, true);

  assert.equal(spotSnap.symbols[0].fundingRatePct, undefined);
  assert.equal(spotSnap.symbols[0].isSqueeze, false);

  assert.ok(getSymbolsBaseAgeMs(now, "um_futures") < getSymbolsBaseAgeMs(now, "spot"));
  assert.equal(getSymbolsBaseAgeMs(now, "alpha"), Number.POSITIVE_INFINITY);
});
