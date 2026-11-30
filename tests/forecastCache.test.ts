import assert from "node:assert/strict";
import { test } from "node:test";
import { ForecastLruCache, parseForecastHorizon, parseLrcLengthParam } from "../src/lib/forecastCache.ts";
import type { Candle } from "../src/lib/indicators.ts";

function makeCandles(count: number, startTs = 1_700_000_000, step = 3600): Candle[] {
  const out: Candle[] = [];
  let px = 50_000;
  for (let i = 0; i < count; i++) {
    px = px * (1 + Math.sin(i / 7) * 0.004 + 0.0005);
    out.push({
      time: startTs + i * step,
      open: px * 0.999,
      high: px * 1.005,
      low: px * 0.995,
      close: px,
      volume: 1000 + i * 3,
    });
  }
  return out;
}

test("forecastCache: COMPUTED then HIT, and reuses closed-bar backtest when live bar close changes", () => {
  const cache = new ForecastLruCache(16);
  const candles = makeCandles(240);

  const first = cache.getOrCompute("BTCUSDT", "1h", candles, 24, 150);
  assert.equal(first.cache, "COMPUTED");
  assert.ok(first.forecast && first.forecast.backtest);

  const second = cache.getOrCompute("BTCUSDT", "1h", candles, 24, 150);
  assert.equal(second.cache, "HIT");
  assert.deepEqual(second.forecast, first.forecast);

  // Live tick updates last candle close only -> forecast recomputes while backtest metrics stay memoized
  const ticked = candles.map((c, idx) => (idx === candles.length - 1 ? { ...c, close: c.close * 1.008 } : c));
  const third = cache.getOrCompute("BTCUSDT", "1h", ticked, 24, 150);
  assert.equal(third.cache, "COMPUTED");
  assert.ok(third.forecast);
  assert.deepEqual(third.forecast!.backtest, first.forecast!.backtest);
  assert.equal(cache.getStats().backtestSize, 1);
  assert.equal(cache.getStats().size, 2);
});

test("forecastCache: evicts oldest entries at max capacity and validates query params", () => {
  const cache = new ForecastLruCache(8);
  for (let i = 0; i < 12; i++) {
    const c = makeCandles(160, 1_700_000_000 + i * 3600);
    cache.getOrCompute(`SYM${i}USDT`, "1h", c, 24, 150);
  }
  assert.equal(cache.getStats().size, 8);
  assert.equal(parseForecastHorizon("48"), 48);
  assert.equal(parseForecastHorizon("999"), 24);
  assert.equal(parseLrcLengthParam("auto", "1h"), 150);
  assert.equal(parseLrcLengthParam("200", "1h"), 200);
  assert.equal(parseLrcLengthParam("999", "4h"), 200);
});
