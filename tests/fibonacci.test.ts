import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildFiboBands,
  buildFiboSet,
  detectAutoFiboAnchor,
  resolveFiboLookback,
  summarizeFiboZone,
} from "../src/lib/fibonacci.ts";
import type { Candle } from "../src/lib/indicators.ts";

function makeCandles(rows: [number, number][]): Candle[] {
  return rows.map(([lo, hi], idx) => ({
    time: 1796000000 + idx * 3600,
    open: (lo + hi) / 2,
    high: hi,
    low: lo,
    close: (lo + hi) / 2,
    volume: 100,
  }));
}

test("fibonacci: resolveFiboLookback and detectAutoFiboAnchor detect uptrend and downtrend swings", () => {
  assert.equal(resolveFiboLookback("auto", "5m"), 180);
  assert.equal(resolveFiboLookback("auto", "15m"), 150);
  assert.equal(resolveFiboLookback("auto", "1h"), 120);
  assert.equal(resolveFiboLookback("auto", "4h"), 100);
  assert.equal(resolveFiboLookback(100, "15m"), 100);

  assert.equal(detectAutoFiboAnchor(makeCandles([[10, 20], [11, 21]]), 10), null);

  // Uptrend swing: low at bar 1 (100), high at bar 4 (200)
  const upCandles = makeCandles([
    [120, 140],
    [100, 130],
    [115, 160],
    [140, 180],
    [150, 200],
    [165, 190],
  ]);
  const upAnchor = detectAutoFiboAnchor(upCandles, 10);
  assert.ok(upAnchor);
  assert.equal(upAnchor.startPrice, 100);
  assert.equal(upAnchor.endPrice, 200);
  assert.equal(upAnchor.startTime, upCandles[1].time);
  assert.equal(upAnchor.endTime, upCandles[4].time);

  // Downtrend swing: high at bar 1 (200), low at bar 4 (100)
  const dnCandles = makeCandles([
    [150, 180],
    [160, 200],
    [140, 175],
    [115, 150],
    [100, 130],
    [110, 135],
  ]);
  const dnAnchor = detectAutoFiboAnchor(dnCandles, 10);
  assert.ok(dnAnchor);
  assert.equal(dnAnchor.startPrice, 200);
  assert.equal(dnAnchor.endPrice, 100);
  assert.equal(dnAnchor.startTime, dnCandles[1].time);
  assert.equal(dnAnchor.endTime, dnCandles[4].time);
});

test("fibonacci: buildFiboSet computes exact retracement & extension levels and summarizes nearest zone", () => {
  const up = buildFiboSet({
    startTime: 1000,
    startPrice: 100,
    endTime: 2000,
    endPrice: 200,
    mode: "auto",
  });
  assert.ok(up);
  assert.equal(up.direction, "up");
  const byLabelUp = Object.fromEntries(up.levels.map((l) => [l.label, l.price]));
  assert.equal(byLabelUp["0%"], 200);
  assert.ok(Math.abs(byLabelUp["38.2%"] - 161.8) < 1e-9);
  assert.ok(Math.abs(byLabelUp["50.0%"] - 150) < 1e-9);
  assert.ok(Math.abs(byLabelUp["61.8%"] - 138.2) < 1e-9);
  assert.equal(byLabelUp["100%"], 100);
  assert.ok(Math.abs(byLabelUp["127.2%"] - 227.2) < 1e-9);
  assert.ok(Math.abs(byLabelUp["161.8%"] - 261.8) < 1e-9);

  const summary = summarizeFiboZone(up, 139);
  assert.ok(summary);
  assert.equal(summary.nearest.label, "61.8%");
  assert.ok(Math.abs((summary.goldenPrice ?? 0) - 138.2) < 1e-9);
  assert.ok(Math.abs((summary.midPrice ?? 0) - 150) < 1e-9);

  // Downtrend where 161.8% extension would go <= 0 gets filtered safely
  const dn = buildFiboSet({
    startTime: 1000,
    startPrice: 100,
    endTime: 2000,
    endPrice: 20,
    mode: "manual",
  });
  assert.ok(dn);
  assert.equal(dn.direction, "down");
  const byLabelDn = Object.fromEntries(dn.levels.map((l) => [l.label, l.price]));
  assert.equal(byLabelDn["0%"], 20);
  assert.equal(byLabelDn["50.0%"], 60);
  assert.ok(Math.abs(byLabelDn["61.8%"] - 69.44) < 1e-6);
  assert.equal(byLabelDn["100%"], 100);
  // range = 80 -> 127.2% = 20 - 80*0.272 = -1.76 (filtered out cleanly!)
  assert.equal(byLabelDn["127.2%"], undefined);
  assert.equal(byLabelDn["161.8%"], undefined);

  // Without extensions
  const noExt = buildFiboSet(up.anchor, { includeExtensions: false });
  assert.equal(noExt?.levels.length, 7);
});

test("fibonacci: buildFiboBands builds non-overlapping bands with golden pocket and extensions", () => {
  assert.deepEqual(buildFiboBands(null), []);

  const upWithExt = buildFiboSet({
    startTime: 1000,
    startPrice: 100,
    endTime: 2000,
    endPrice: 200,
    mode: "auto",
  });
  const bandsAll = buildFiboBands(upWithExt);
  assert.equal(bandsAll.length, 8);
  for (const band of bandsAll) {
    assert.ok(band.topPrice > band.bottomPrice);
  }
  const gp = bandsAll.find((b) => b.key === "z500_618");
  assert.ok(gp && gp.isGoldenPocket && !gp.isExtension);
  assert.ok(Math.abs((gp?.topPrice ?? 0) - 150) < 1e-9);
  assert.ok(Math.abs((gp?.bottomPrice ?? 0) - 138.2) < 1e-9);

  const extFirst = bandsAll.find((b) => b.key === "ext_0_1272");
  assert.ok(extFirst && extFirst.isExtension);
  assert.equal(extFirst?.bottomPrice, 200);
  assert.ok(Math.abs((extFirst?.topPrice ?? 0) - 227.2) < 1e-9);

  // Verify no vertical overlap among bands
  const sorted = [...bandsAll].sort((a, b) => a.bottomPrice - b.bottomPrice);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(sorted[i].bottomPrice >= sorted[i - 1].topPrice - 1e-9);
  }

  // Without extensions -> 6 retracement bands
  const upNoExt = buildFiboSet(upWithExt?.anchor, { includeExtensions: false });
  assert.equal(buildFiboBands(upNoExt).length, 6);

  // Downtrend anchor works cleanly with descending prices
  const dn = buildFiboSet({
    startTime: 1000,
    startPrice: 200,
    endTime: 2000,
    endPrice: 100,
    mode: "manual",
  });
  const dnBands = buildFiboBands(dn);
  assert.equal(dnBands.length, 8);
  const dnExt = dnBands.find((b) => b.key === "ext_0_1272");
  assert.equal(dnExt?.topPrice, 100);
  assert.ok(Math.abs((dnExt?.bottomPrice ?? 0) - 72.8) < 1e-9);
  for (const band of dnBands) {
    assert.ok(band.topPrice > band.bottomPrice);
  }
});

test("fibonacci: detectAutoFiboAnchor falls back to candle direction when highest high and lowest low share one engulfing bar", () => {
  const bullSpike: Candle[] = [
    { time: 1796000000, open: 120, high: 130, low: 110, close: 122, volume: 100 },
    { time: 1796003600, open: 122, high: 135, low: 112, close: 125, volume: 100 },
    { time: 1796007200, open: 102, high: 200, low: 90, close: 195, volume: 500 }, // single bullish bar holds both Hi & Lo
    { time: 1796010800, open: 170, high: 185, low: 150, close: 165, volume: 120 },
    { time: 1796014400, open: 165, high: 175, low: 155, close: 168, volume: 110 },
  ];
  const bullAnchor = detectAutoFiboAnchor(bullSpike, 10);
  assert.ok(bullAnchor);
  assert.equal(bullAnchor.startPrice, 90);
  assert.equal(bullAnchor.endPrice, 200);

  const bearSpike: Candle[] = [
    { time: 1796000000, open: 120, high: 130, low: 110, close: 122, volume: 100 },
    { time: 1796003600, open: 122, high: 135, low: 112, close: 125, volume: 100 },
    { time: 1796007200, open: 195, high: 200, low: 90, close: 100, volume: 500 }, // single bearish bar holds both Hi & Lo
    { time: 1796010800, open: 115, high: 135, low: 105, close: 120, volume: 120 },
    { time: 1796014400, open: 120, high: 132, low: 108, close: 125, volume: 110 },
  ];
  const bearAnchor = detectAutoFiboAnchor(bearSpike, 10);
  assert.ok(bearAnchor);
  assert.equal(bearAnchor.startPrice, 200);
  assert.equal(bearAnchor.endPrice, 90);
});

test("fibonacci: detectAutoFiboAnchor ignores NaN bars and NaN lookback", () => {
  const withNanStart: Candle[] = [
    { time: 1796000000, open: 100, high: NaN, low: NaN, close: 100, volume: 100 },
    { time: 1796003600, open: 100, high: 120, low: 95, close: 115, volume: 100 },
    { time: 1796007200, open: 115, high: 140, low: 110, close: 135, volume: 100 },
    { time: 1796010800, open: 135, high: 160, low: 130, close: 155, volume: 100 },
    { time: 1796014400, open: 155, high: 170, low: 150, close: 165, volume: 100 },
  ];
  const anchor = detectAutoFiboAnchor(withNanStart, 10);
  assert.ok(anchor);
  assert.equal(anchor.startPrice, 95);
  assert.equal(anchor.endPrice, 170);

  const nanLookback = detectAutoFiboAnchor(withNanStart, NaN);
  assert.ok(nanLookback);
});
