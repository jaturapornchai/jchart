import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candle } from "../src/lib/indicators.ts";
import { getKlineCacheTtl, KlineLruCache } from "../src/lib/klineCache.ts";

function makeCandles(count: number, startSec = 1_700_000_000, stepSec = 3600): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const p = 100 + i;
    out.push({
      time: startSec + i * stepSec,
      open: p,
      high: p + 1,
      low: p - 1,
      close: p + 0.5,
      volume: 1000 + i,
    });
  }
  return out;
}

test("klineCache: HIT, STALE, and MISS respect adaptive TTLs", () => {
  const cache = new KlineLruCache(16);
  const ttl1h = getKlineCacheTtl("1h", false);
  assert.equal(ttl1h.freshMs, 45_000);
  assert.equal(ttl1h.staleMs, 300_000);

  const histTtl = getKlineCacheTtl("15m", true);
  assert.equal(histTtl.freshMs, 1_800_000);

  const candles = makeCandles(100);
  const t0 = 10_000_000;
  cache.set("BTCUSDT", "1h", 300, null, candles, true, t0);

  const hit = cache.get("BTCUSDT", "1h", 300, null, t0 + 10_000);
  assert.equal(hit.status, "HIT");
  assert.equal(hit.candles.length, 100);

  const stale = cache.get("BTCUSDT", "1h", 300, null, t0 + 60_000);
  assert.equal(stale.status, "STALE");

  const miss = cache.get("BTCUSDT", "1h", 300, null, t0 + 350_000);
  assert.equal(miss.status, "MISS");
});

test("klineCache: serves sub-slice from larger fresh latest entry and evicts LRU", () => {
  const cache = new KlineLruCache(8);
  const t0 = 20_000_000;
  cache.set("ETHUSDT", "1h", 1500, null, makeCandles(300), true, t0);

  const sliced = cache.get("ETHUSDT", "1h", 60, null, t0 + 5_000);
  assert.equal(sliced.status, "SLICE");
  assert.equal(sliced.candles.length, 60);
  assert.equal(sliced.hasMore, true);

  for (let i = 0; i < 10; i++) {
    cache.set(`SYM${i}USDT`, "15m", 300, null, makeCandles(10), false, t0 + i);
  }
  const stats = cache.getStats();
  assert.equal(stats.size, 8);
  assert.equal(stats.hits >= 0, true);
  assert.equal(stats.sliceHits, 1);
  // Oldest un-touched ETHUSDT or SYM0USDT evicted cleanly
  assert.equal(cache.get("SYM0USDT", "15m", 300, null, t0 + 20).status, "MISS");
});
