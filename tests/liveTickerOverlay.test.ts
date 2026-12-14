import assert from "node:assert/strict";
import { test } from "node:test";
import { parseClickHouseSymbolBases } from "../src/lib/clickhouse.ts";
import type { Candle } from "../src/lib/indicators.ts";
import {
  applyLivePriceToCandles,
  intervalToSec,
  parseLive24hPayload,
  parseLiveTickerPayload,
  patchClientSymbolsWithLivePrices,
  patchSymbolWithHybridLive,
} from "../src/lib/liveTickerOverlay.ts";

test("liveTickerOverlay: parseLiveTickerPayload & parseLive24hPayload keep valid USDT rows only", () => {
  const ticks = parseLiveTickerPayload(
    [
      { symbol: "btcusdt", price: "60123.5", time: 1796002100000 },
      { symbol: "ETHBUSD", price: "1650" },
      { symbol: "SOLUSDT", price: "-5" },
      { symbol: "BAD", price: "NaN" },
    ],
    1796002000000,
  );
  assert.equal(ticks.size, 1);
  assert.equal(ticks.get("BTCUSDT")?.price, 60123.5);
  assert.equal(ticks.get("BTCUSDT")?.timeMs, 1796002100000);

  const stats = parseLive24hPayload([
    {
      symbol: "BTCUSDT",
      lastPrice: "60150.2",
      openPrice: "59000",
      highPrice: "61000",
      lowPrice: "58500",
      priceChangePercent: "1.95",
      quoteVolume: "10500000000",
      count: "4100000",
      closeTime: 1796002200000,
    },
    { symbol: "XRPBTC", lastPrice: "0.000015" },
    { symbol: "ZEROUSDT", lastPrice: "0" },
  ]);
  assert.equal(stats.size, 1);
  const btc = stats.get("BTCUSDT")!;
  assert.equal(btc.lastPrice, 60150.2);
  assert.equal(btc.quoteVolume, 10500000000);
  assert.equal(btc.tradeCount, 4100000);
});

test("liveTickerOverlay: applyLivePriceToCandles overlays same bar, appends new bars, and ignores stale/gap ticks", () => {
  assert.equal(intervalToSec("5m"), 300);
  assert.equal(intervalToSec("15m"), 900);
  assert.equal(intervalToSec("1h"), 3600);
  assert.equal(intervalToSec("4h"), 14400);
  assert.equal(intervalToSec("1d"), 86400);

  const base: Candle[] = [
    { time: 1796000400, open: 60000, high: 60200, low: 59900, close: 60100, volume: 500 },
  ];

  // Same 15m bucket updates close & expands high/low without mutating base
  const updatedSame = applyLivePriceToCandles(base, "15m", {
    symbol: "BTCUSDT",
    price: 60350,
    timeMs: (1796000400 + 300) * 1000,
  });
  assert.equal(updatedSame.length, 1);
  assert.equal(updatedSame[0].close, 60350);
  assert.equal(updatedSame[0].high, 60350);
  assert.equal(updatedSame[0].low, 59900);
  assert.equal(base[0].close, 60100);

  // +2 buckets ahead appends a live bar anchored on previous close
  const appended = applyLivePriceToCandles(base, "15m", {
    symbol: "BTCUSDT",
    price: 59800,
    timeMs: (1796000400 + 1800) * 1000,
  });
  assert.equal(appended.length, 2);
  assert.equal(appended[1].time, 1796000400 + 1800);
  assert.equal(appended[1].open, 60100);
  assert.equal(appended[1].close, 59800);
  assert.equal(appended[1].high, 60100);
  assert.equal(appended[1].low, 59800);
  assert.equal(appended[1].volume, 0);

  // Stale tick (< last.time) and gap > 4 buckets leave series unchanged
  const stale = applyLivePriceToCandles(base, "15m", {
    symbol: "BTCUSDT",
    price: 59500,
    timeMs: (1796000400 - 900) * 1000,
  });
  assert.equal(stale, base);

  const hugeGap = applyLivePriceToCandles(base, "15m", {
    symbol: "BTCUSDT",
    price: 61000,
    timeMs: (1796000400 + 900 * 6) * 1000,
  });
  assert.equal(hugeGap, base);
});

test("liveTickerOverlay: patchSymbolWithHybridLive & patchClientSymbolsWithLivePrices preserve ratios & references", () => {
  const bases = parseClickHouseSymbolBases([
    ["SOLUSDT", "105", "100", "102", "101", "107", "99", "106", "99", "101", "40000000", "23200000", "100000"],
    ["BTCUSDT", "60000", "59000", "59500", "59200", "60500", "58500", "60300", "58500", "59400", "9000000000", "4680000000", "3500000"],
  ]);
  const btcBase = bases.find((b) => b.ticker.symbol === "BTCUSDT")!;
  const patched = patchSymbolWithHybridLive(btcBase, 61000, {
    symbol: "BTCUSDT",
    lastPrice: 60900,
    openPrice: 59100,
    highPrice: 61200,
    lowPrice: 58400,
    priceChangePercent: 3.04,
    quoteVolume: 10500000000,
    tradeCount: 4100000,
    closeTimeMs: 1796002200000,
  });

  assert.equal(patched.lastPrice, 61000);
  assert.equal(patched.quoteVolume, 10500000000);
  assert.equal(patched.tradeCount24h, 4100000);
  assert.ok(Math.abs(patched.priceChangePercent - ((61000 - 59100) / 59100) * 100) < 1e-6);
  assert.ok(Math.abs(patched.change1hPct - ((61000 - 59500) / 59500) * 100) < 1e-6);
  assert.ok(Math.abs(patched.range24hPct - ((61200 - 58400) / 58400) * 100) < 1e-6);
  assert.equal(patched.buyRatioPct, btcBase.ticker.buyRatioPct);
  assert.equal(patched.adviceCode, "strong_buy");

  const items = [
    { symbol: "BTCUSDT", lastPrice: 60000, priceChangePercent: 10, change1hPct: 0 },
    { symbol: "ETHUSDT", lastPrice: 1650, priceChangePercent: 2, change1hPct: 1 },
  ];
  const clientRes = patchClientSymbolsWithLivePrices(items, { BTCUSDT: 66000, ETHUSDT: 1650 });
  assert.equal(clientRes.changedCount, 1);
  assert.equal(clientRes.next[0].lastPrice, 66000);
  assert.ok(Math.abs(clientRes.next[0].priceChangePercent - 21) < 1e-6);
  assert.ok(Math.abs(clientRes.next[0].change1hPct - 10) < 1e-6);
  assert.equal(clientRes.next[1], items[1]);

  // Tight live24h range (< 3.8%) recomputes isSqueeze=true even if stale base had wide range
  const tightPatched = patchSymbolWithHybridLive(btcBase, 60100, {
    symbol: "BTCUSDT",
    lastPrice: 60100,
    openPrice: 60000,
    highPrice: 60600,
    lowPrice: 59800,
    priceChangePercent: 0.17,
    quoteVolume: 9000000000,
    tradeCount: 3500000,
    closeTimeMs: 1796002200000,
  });
  assert.ok(Math.abs(tightPatched.range24hPct - ((60600 - 59800) / 59800) * 100) < 1e-6);
  assert.equal(tightPatched.isSqueeze, true);
});
