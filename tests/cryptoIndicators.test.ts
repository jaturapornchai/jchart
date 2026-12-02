import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calcCvdSeries,
  calcRiskPlan,
  calcVolumeProfile,
  type CvdCandle,
} from "../src/lib/cryptoIndicators.ts";
import {
  evaluateAlerts,
  type PriceAlert,
} from "../src/lib/priceAlerts.ts";

function makeCandle(
  idx: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
  takerBuyVolume?: number,
): CvdCandle {
  return {
    time: 1_700_000_000 + idx * 3600,
    open,
    high,
    low,
    close,
    volume,
    ...(takerBuyVolume !== undefined ? { takerBuyVolume } : {}),
  };
}

test("calcCvdSeries: uses takerBuyVolume with clamping and falls back to candle-body pressure", () => {
  const candles: CvdCandle[] = [
    // takerBuy = 70 of 100 => delta = 40, buyPct = 70
    makeCandle(0, 100, 105, 99, 104, 100, 70),
    // takerBuy > volume => clamped to 100 => delta = 100, buyPct = 100
    makeCandle(1, 104, 106, 103, 105, 100, 150),
    // takerBuy < 0 => clamped to 0 => delta = -50, buyPct = 0
    makeCandle(2, 105, 106, 100, 101, 50, -10),
    // fallback: close-open = 4, high-low = 8 => pressure = 0.5 => delta = 50, buyPct = 75
    makeCandle(3, 100, 106, 98, 104, 100),
    // fallback flat candle (high === low) => delta = 0, buyPct = 50
    makeCandle(4, 104, 104, 104, 104, 80),
  ];

  const { points } = calcCvdSeries(candles);
  assert.equal(points.length, 5);
  assert.equal(points[0].delta, 40);
  assert.equal(points[0].cvd, 40);
  assert.equal(points[0].buyPct, 70);

  assert.equal(points[1].delta, 100);
  assert.equal(points[1].cvd, 140);
  assert.equal(points[1].buyPct, 100);

  assert.equal(points[2].delta, -50);
  assert.equal(points[2].cvd, 90);
  assert.equal(points[2].buyPct, 0);

  assert.equal(points[3].delta, 50);
  assert.equal(points[3].cvd, 140);
  assert.equal(points[3].buyPct, 75);

  assert.equal(points[4].delta, 0);
  assert.equal(points[4].cvd, 140);
  assert.equal(points[4].buyPct, 50);
});

test("calcCvdSeries: detects bullish and bearish CVD divergences", () => {
  // Build a clear Bullish Divergence: swing low 1 at i=4 (low=90, cvd=-100), swing low 2 at i=11 (low=85, cvd=+50)
  const bullCandles: CvdCandle[] = [
    makeCandle(0, 105, 106, 100, 101, 100, 40),
    makeCandle(1, 101, 102, 98, 99, 100, 40),
    makeCandle(2, 99, 100, 95, 96, 100, 40),
    makeCandle(3, 96, 97, 92, 93, 100, 30),
    makeCandle(4, 93, 94, 90, 92, 100, 30), // Pivot Low 1: low=90, cum delta negative
    makeCandle(5, 92, 96, 91, 95, 100, 80),
    makeCandle(6, 95, 99, 94, 98, 100, 85),
    makeCandle(7, 98, 101, 96, 97, 100, 75),
    makeCandle(8, 97, 98, 93, 94, 100, 65),
    makeCandle(9, 94, 95, 89, 90, 100, 65),
    makeCandle(10, 90, 91, 87, 88, 100, 60),
    makeCandle(11, 88, 92, 85, 91, 100, 85), // Pivot Low 2: lower low=85, higher CVD!
    makeCandle(12, 91, 95, 90, 94, 100, 70),
    makeCandle(13, 94, 97, 93, 96, 100, 70),
    makeCandle(14, 96, 99, 95, 98, 100, 70),
  ];

  const bullRes = calcCvdSeries(bullCandles, { pivotLeft: 3, pivotRight: 3, minBars: 4 });
  assert.ok(bullRes.divergences.some((d) => d.kind === "bull" && d.time === bullCandles[11].time));

  // Build a clear Bearish Divergence: swing high 1 at i=4 (high=110, cvd high), swing high 2 at i=11 (high=115, cvd lower)
  const bearCandles: CvdCandle[] = [
    makeCandle(0, 95, 98, 94, 97, 100, 70),
    makeCandle(1, 97, 101, 96, 100, 100, 70),
    makeCandle(2, 100, 105, 99, 104, 100, 75),
    makeCandle(3, 104, 108, 103, 107, 100, 80),
    makeCandle(4, 107, 110, 106, 108, 100, 80), // Pivot High 1: high=110
    makeCandle(5, 108, 109, 103, 104, 100, 20),
    makeCandle(6, 104, 105, 100, 101, 100, 20),
    makeCandle(7, 101, 104, 99, 103, 100, 30),
    makeCandle(8, 103, 107, 102, 106, 100, 35),
    makeCandle(9, 106, 111, 105, 110, 100, 35),
    makeCandle(10, 110, 113, 109, 112, 100, 40),
    makeCandle(11, 112, 115, 110, 111, 100, 25), // Pivot High 2: higher high=115, lower CVD!
    makeCandle(12, 111, 112, 106, 107, 100, 25),
    makeCandle(13, 107, 108, 103, 104, 100, 25),
    makeCandle(14, 104, 105, 100, 101, 100, 25),
  ];

  const bearRes = calcCvdSeries(bearCandles, { pivotLeft: 3, pivotRight: 3, minBars: 4 });
  assert.ok(bearRes.divergences.some((d) => d.kind === "bear" && d.time === bearCandles[11].time));
});

test("calcVolumeProfile: identifies POC in highest-volume bin and maintains VAH >= POC >= VAL", () => {
  const candles: CvdCandle[] = [
    makeCandle(0, 100, 102, 100, 101, 100, 60),
    makeCandle(1, 104, 106, 104, 105, 900, 550), // Heavy volume concentrated around 104..106
    makeCandle(2, 105, 106, 104, 105, 800, 480),
    makeCandle(3, 108, 110, 108, 109, 150, 70),
  ];

  const profile = calcVolumeProfile(candles, { bins: 10, valueAreaPct: 0.7 });
  assert.equal(profile.bins.length, 10);
  assert.ok(profile.maxVol > 0);
  assert.ok(profile.pocPrice >= 104 && profile.pocPrice <= 106);
  assert.ok(profile.vahPrice >= profile.pocPrice);
  assert.ok(profile.pocPrice >= profile.valPrice);

  const highestBin = profile.bins.reduce((best, b) => (b.totalVol > best.totalVol ? b : best), profile.bins[0]);
  assert.equal(profile.pocPrice, highestBin.priceMid);

  const empty = calcVolumeProfile([]);
  assert.equal(empty.bins.length, 0);
  assert.equal(empty.pocPrice, 0);

  const flat = calcVolumeProfile([makeCandle(0, 50, 50, 50, 50, 200)]);
  assert.equal(flat.pocPrice, 50);
  assert.equal(flat.vahPrice, 50);
  assert.equal(flat.valPrice, 50);
});

test("calcRiskPlan: calculates long/short R:R, ROI, liquidation price, and rejects invalid setups", () => {
  const longPlan = calcRiskPlan({
    side: "long",
    entry: 100,
    stopLoss: 95,
    takeProfit: 115,
    leverage: 10,
    marginUsd: 100,
  });
  assert.equal(longPlan.valid, true);
  assert.equal(longPlan.rr, 3);
  assert.equal(longPlan.stopPct, 5);
  assert.equal(longPlan.targetPct, 15);
  assert.equal(longPlan.estRiskUsd, 50);
  assert.equal(longPlan.estRewardUsd, 150);
  assert.equal(longPlan.roiTargetPct, 150);
  assert.equal(longPlan.estLiqPrice, 90.5);

  const shortPlan = calcRiskPlan({
    side: "short",
    entry: 200,
    stopLoss: 210,
    takeProfit: 180,
    leverage: 5,
    marginUsd: 400,
  });
  assert.equal(shortPlan.valid, true);
  assert.equal(shortPlan.rr, 2);
  assert.equal(shortPlan.stopPct, 5);
  assert.equal(shortPlan.targetPct, 10);
  assert.equal(shortPlan.estRiskUsd, 100);
  assert.equal(shortPlan.estRewardUsd, 200);
  assert.equal(shortPlan.roiTargetPct, 50);
  assert.equal(shortPlan.estLiqPrice, 239);

  // Decimal-safe subtraction check (0.3 - 0.1 = 0.2, 0.9 - 0.3 = 0.6 => rr = 3 exact)
  const decimalPlan = calcRiskPlan({
    side: "long",
    entry: 0.3,
    stopLoss: 0.1,
    takeProfit: 0.9,
    leverage: 2,
    marginUsd: 100,
  });
  assert.equal(decimalPlan.valid, true);
  assert.equal(decimalPlan.rr, 3);

  const badLong = calcRiskPlan({
    side: "long",
    entry: 100,
    stopLoss: 105,
    takeProfit: 120,
    leverage: 10,
    marginUsd: 100,
  });
  assert.equal(badLong.valid, false);
  assert.ok(badLong.reasonTh && badLong.reasonTh.length > 0);

  const badShort = calcRiskPlan({
    side: "short",
    entry: 100,
    stopLoss: 110,
    takeProfit: 105,
    leverage: 10,
    marginUsd: 100,
  });
  assert.equal(badShort.valid, false);
  assert.ok(badShort.reasonTh && badShort.reasonTh.length > 0);

  const nonPos = calcRiskPlan({
    side: "long",
    entry: 0,
    stopLoss: -5,
    takeProfit: 10,
    leverage: 10,
    marginUsd: 100,
  });
  assert.equal(nonPos.valid, false);
});

test("evaluateAlerts: triggers above/below once without double-triggering", () => {
  const alerts: PriceAlert[] = [
    {
      id: "a1",
      symbol: "BTCUSDT",
      targetPrice: 95000,
      condition: "above",
      note: "Breakout",
      createdAt: 1000,
      triggeredAt: null,
    },
    {
      id: "a2",
      symbol: "ETHUSDT",
      targetPrice: 3000,
      condition: "below",
      note: "Support",
      createdAt: 1000,
      triggeredAt: null,
    },
    {
      id: "a3",
      symbol: "SOLUSDT",
      targetPrice: 200,
      condition: "above",
      note: "Already hit",
      createdAt: 1000,
      triggeredAt: 2000,
    },
  ];

  const prices = new Map<string, number>([
    ["BTCUSDT", 95250],
    ["ETHUSDT", 2990],
    ["SOLUSDT", 250],
  ]);

  const pass1 = evaluateAlerts(alerts, prices, 5000);
  assert.equal(pass1.triggered.length, 2);
  assert.deepEqual(
    pass1.triggered.map((a) => a.id),
    ["a1", "a2"],
  );
  assert.equal(pass1.alerts[0].triggeredAt, 5000);
  assert.equal(pass1.alerts[1].triggeredAt, 5000);
  assert.equal(pass1.alerts[2].triggeredAt, 2000);
  // Original input array remains unmutated
  assert.equal(alerts[0].triggeredAt, null);

  // Re-evaluating with updated alerts must NOT double-trigger
  const pass2 = evaluateAlerts(pass1.alerts, prices, 6000);
  assert.equal(pass2.triggered.length, 0);
  assert.equal(pass2.alerts[0].triggeredAt, 5000);
});

test("calcRiskPlan: keeps high-leverage (>=200x) liquidation price strictly on losing side of entry", () => {
  for (const lev of [200, 250, 500]) {
    const longPlan = calcRiskPlan({
      side: "long",
      entry: 100,
      stopLoss: 99.9,
      takeProfit: 100.5,
      leverage: lev,
      marginUsd: 100,
    });
    assert.equal(longPlan.valid, true);
    assert.ok(longPlan.estLiqPrice > 0 && longPlan.estLiqPrice < 100, `expected long ${lev}x liq < 100, got ${longPlan.estLiqPrice}`);

    const shortPlan = calcRiskPlan({
      side: "short",
      entry: 100,
      stopLoss: 100.1,
      takeProfit: 99.5,
      leverage: lev,
      marginUsd: 100,
    });
    assert.equal(shortPlan.valid, true);
    assert.ok(shortPlan.estLiqPrice > 100, `expected short ${lev}x liq > 100, got ${shortPlan.estLiqPrice}`);
  }
});

test("calcCvdSeries: suppresses tiny floating-point / zero-volume noise divergences", () => {
  const noisyLow = (idx: number, low: number, deltaVol: number, bullBias: boolean): CvdCandle => {
    const vol = 1000;
    const buyVol = bullBias ? vol * 0.5 + deltaVol : vol * 0.5 - deltaVol;
    return makeCandle(idx, 100, 105, low, 100, vol, buyVol);
  };
  const candles: CvdCandle[] = [
    noisyLow(0, 100, 0, true),
    noisyLow(1, 98, 0, true),
    noisyLow(2, 95, 0, true),
    noisyLow(3, 93, 0, true),
    noisyLow(4, 90, 0, true),     // Pivot Low 1
    noisyLow(5, 96, 1e-10, true), // Tiny sub-threshold positive delta
    noisyLow(6, 98, 0, true),
    noisyLow(7, 97, 0, true),
    noisyLow(8, 94, 0, true),
    noisyLow(9, 91, 0, true),
    noisyLow(10, 89, 0, true),
    noisyLow(11, 86, 1e-10, true), // Pivot Low 2: lower low, cvd diff ~2e-10 << 50
    noisyLow(12, 91, 0, true),
    noisyLow(13, 95, 0, true),
    noisyLow(14, 97, 0, true),
  ];
  const res = calcCvdSeries(candles, { pivotLeft: 3, pivotRight: 3, minBars: 4 });
  assert.equal(res.divergences.length, 0);
});

test("cryptoIndicators: Round 2 ultra-small liq, liqBeforeSl, Alpha takerBuy fallback, VPVR 2-step & NaN safety, alert guard", () => {
  // 1. Ultra-small price 4e-9 preserves estLiqPrice < entry and avoids levD=0n crash
  const tiny = calcRiskPlan({ side: "long", entry: 4e-9, stopLoss: 3.8e-9, takeProfit: 4.6e-9, leverage: 5, marginUsd: 100 });
  assert.equal(tiny.valid, true);
  assert.ok(tiny.estLiqPrice > 0 && tiny.estLiqPrice < 4e-9, `expected <4e-9, got ${tiny.estLiqPrice}`);

  const tinyLev = calcRiskPlan({ side: "long", entry: 100, stopLoss: 90, takeProfit: 120, leverage: 1e-13, marginUsd: 100 });
  assert.equal(tinyLev.valid, false);

  const slPastLiq = calcRiskPlan({ side: "long", entry: 100, stopLoss: 80, takeProfit: 140, leverage: 20, marginUsd: 100 });
  assert.equal(slPastLiq.valid, true);
  assert.equal(slPastLiq.liqBeforeSl, true);

  // 2. All-zero takerBuyVolume (Alpha market pattern) falls back to candle-body pressure instead of 100% sell
  const alphaBars = Array.from({ length: 8 }, (_, i) => makeCandle(i, 100 + i, 102 + i, 99 + i, 101.5 + i, 1000, 0));
  const alphaCvd = calcCvdSeries(alphaBars);
  assert.ok(alphaCvd.points[alphaCvd.points.length - 1].cvd > 0);
  const alphaVp = calcVolumeProfile(alphaBars, { bins: NaN, valueAreaPct: 0.7 });
  assert.ok(alphaVp.bins.length >= 4);
  assert.ok(alphaVp.bins.some((b) => b.buyVol > b.sellVol));

  // 3. Zero-volume profile centers POC at range midpoint
  const zvVp = calcVolumeProfile([makeCandle(0, 100, 110, 90, 105, 0), makeCandle(1, 105, 110, 90, 100, 0)]);
  assert.equal(zvVp.pocPrice, 100);
  assert.equal(zvVp.maxVol, 0);

  // 4. Alerts reject non-positive / Infinity targetPrice
  const alRes = evaluateAlerts(
    [
      { id: "bad1", symbol: "BTCUSDT", targetPrice: -10, condition: "above", note: "", createdAt: 1, triggeredAt: null },
      { id: "bad2", symbol: "BTCUSDT", targetPrice: Infinity, condition: "below", note: "", createdAt: 1, triggeredAt: null },
    ],
    { BTCUSDT: 50000 },
  );
  assert.equal(alRes.triggered.length, 0);
});
