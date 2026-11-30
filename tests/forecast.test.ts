import assert from "node:assert/strict";
import { test } from "node:test";
import { buildForecastResult, runWalkForwardBacktest } from "../src/lib/forecast.ts";
import { INTERVAL_SECONDS, type Candle } from "../src/lib/indicators.ts";

function makeCandles(closes: number[], intervalSec = 3600, start = 1_700_000_000): Candle[] {
  return closes.map((close, i) => ({
    time: start + i * intervalSec,
    open: i === 0 ? close : closes[i - 1],
    high: close * 1.006,
    low: close * 0.994,
    close,
    volume: 1000 + (i % 7) * 50,
  }));
}

test("forecast: invariants (anchor, monotonic timestamps, strict positive bands p10<=p25<=median<=p75<=p90)", () => {
  const closes = Array.from({ length: 300 }, (_, i) => 50_000 * Math.exp(0.0012 * i + Math.sin(i * 0.25) * 0.015));
  const candles = makeCandles(closes, INTERVAL_SECONDS["1h"]);
  const last = candles[candles.length - 1];

  const fc = buildForecastResult(candles, "1h", 24);
  if (!fc) throw new Error("expected forecast");
  assert.equal(fc.points.length, 25);
  assert.equal(fc.points[0].step, 0);
  assert.equal(fc.points[0].time, last.time);
  assert.equal(fc.points[0].median, last.close);

  const points = fc.points;
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (i > 0) {
      assert.equal(pt.time - points[i - 1].time, INTERVAL_SECONDS["1h"]);
    }
    assert.ok(Number.isFinite(pt.median) && pt.median > 0);
    assert.ok(Number.isFinite(pt.p10) && pt.p10 > 0);
    assert.ok(Number.isFinite(pt.p90) && pt.p90 > 0);
    assert.ok(pt.p10 <= pt.p25 && pt.p25 <= pt.median && pt.median <= pt.p75 && pt.p75 <= pt.p90);
    assert.ok(Number.isFinite(pt.lrc) && pt.lrc > 0);
    assert.ok(Number.isFinite(pt.holt) && pt.holt > 0);
    assert.ok(Number.isFinite(pt.regime) && pt.regime > 0);
  }
});

test("forecast: clear uptrend predicts BULLISH above anchor, clear downtrend predicts BEARISH below anchor", () => {
  const upCloses = Array.from({ length: 180 }, (_, i) => 100 * Math.exp(0.004 * i));
  const fcUp = buildForecastResult(makeCandles(upCloses), "1h", 24);
  if (!fcUp) throw new Error("expected fcUp");
  assert.equal(fcUp.direction, "BULLISH");
  assert.ok(fcUp.targetPrice > fcUp.anchorPrice);

  const downCloses = Array.from({ length: 180 }, (_, i) => 200 * Math.exp(-0.004 * i));
  const fcDown = buildForecastResult(makeCandles(downCloses), "1h", 24);
  if (!fcDown) throw new Error("expected fcDown");
  assert.equal(fcDown.direction, "BEARISH");
  assert.ok(fcDown.targetPrice < fcDown.anchorPrice);
});

test("forecast: synthetic repeating pattern triggers Pattern Analog Matching with high similarity", () => {
  // Repeating 40-bar wave pattern so the final 24 bars match 3+ earlier cycles cleanly
  const period = 40;
  const closes: number[] = [];
  let px = 100;
  for (let i = 0; i < 420; i++) {
    const phase = i % period;
    const ret = Math.sin((phase / period) * Math.PI * 2) * 0.014 + 0.001;
    px *= Math.exp(ret);
    closes.push(px);
  }
  const fc = buildForecastResult(makeCandles(closes), "1h", 12);
  if (!fc) throw new Error("expected forecast");
  const analogModel = fc.models.find((m) => m.key === "analog");
  assert.ok(analogModel && analogModel.available, "expected Pattern Analog model to be available on repeating cycle");
  assert.ok(fc.topAnalogs.length >= 1);
  assert.ok(fc.topAnalogs[0].similarityPct > 80, `expected >80% similarity, got ${fc.topAnalogs[0].similarityPct}`);
});

test("forecast: short history (60 bars) gracefully redistributes weight when analog is unavailable", () => {
  const shortCloses = Array.from({ length: 60 }, (_, i) => 100 + i * 0.4 + Math.sin(i * 0.5) * 1.2);
  const fc = buildForecastResult(makeCandles(shortCloses), "15m", 12);
  if (!fc) throw new Error("expected forecast");
  const analogModel = fc.models.find((m) => m.key === "analog");
  assert.ok(analogModel);
  assert.equal(analogModel.available, false);
  assert.equal(analogModel.weightPct, 0);
  const totalWeight = fc.models.reduce((acc, m) => acc + m.weightPct, 0);
  assert.equal(totalWeight, 100);
  assert.equal(fc.backtest, null);
});

test("forecast: walk-forward backtest produces bounded real accuracy metrics", () => {
  const closes = Array.from({ length: 320 }, (_, i) => 100 * Math.exp(0.0008 * i + Math.sin(i * 0.22) * 0.02));
  const candles = makeCandles(closes, INTERVAL_SECONDS["1h"]);
  const bt = runWalkForwardBacktest(candles, "1h", 24);
  if (!bt) throw new Error("expected backtest");
  assert.ok(bt.sampleCount >= 5 && bt.sampleCount <= 16);
  assert.ok(bt.directionHitRate >= 0 && bt.directionHitRate <= 100);
  assert.ok(bt.bandCoverage80Pct >= 0 && bt.bandCoverage80Pct <= 100);
  assert.ok(bt.mapePct >= 0 && Number.isFinite(bt.mapePct));
  assert.ok(bt.naiveMapePct >= 0 && Number.isFinite(bt.naiveMapePct));
});

test("forecast: supports custom lrcLength (20 and 200) cleanly", () => {
  const closes = Array.from({ length: 320 }, (_, i) => 100 * Math.exp(0.001 * i + Math.sin(i * 0.2) * 0.02));
  const candles = makeCandles(closes, INTERVAL_SECONDS["1h"]);

  const fc20 = buildForecastResult(candles, "1h", 24, { lrcLength: 20 });
  if (!fc20) throw new Error("expected fc20");
  const m20 = fc20.models.find((m) => m.key === "lrc");
  assert.ok(m20 && m20.detailTh.includes("L=20"));

  const fc200 = buildForecastResult(candles, "1h", 24, { lrcLength: 200 });
  if (!fc200) throw new Error("expected fc200");
  const m200 = fc200.models.find((m) => m.key === "lrc");
  assert.ok(m200 && m200.detailTh.includes("L=200"));
  assert.ok(fc200.backtest && fc200.backtest.sampleCount > 0);
});
