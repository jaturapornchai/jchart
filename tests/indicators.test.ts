import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bkkCrosshairTime,
  bkkTickLabel,
  calcAtr,
  calcEma,
  calcLinRegChannel,
  calcPricePrecision,
  calcRsi,
  calcSma,
  clampLimit,
  coinFromSymbol,
  detectBreakouts,
  detectRsiDivergences,
  formatChartPrice,
  formatHorizonDurationTh,
  formatVolume,
  INTERVAL_SECONDS,
  normalizeSymbol,
  parseBinanceKlines,
  parseInterval,
  resolveLrcLength,
  toUsdtSymbol,
  type Candle,
} from "../src/lib/indicators.ts";

test("indicators: SMA, EMA, and Wilder ATR(14)", () => {
  const closes = [10, 12, 14, 16, 18, 20];
  assert.deepEqual(calcSma(closes, 3), [null, null, 12, 14, 16, 18]);
  assert.deepEqual(calcEma(closes, 3), [null, null, 12, 14, 16, 18]);

  const atrCandles: Candle[] = Array.from({ length: 10 }, (_, i) => ({
    time: 1_700_000_000 + i * 3600,
    open: 100,
    high: 103,
    low: 99,
    close: 101,
    volume: 1000,
  }));
  const atr = calcAtr(atrCandles, 4);
  assert.equal(atr[0], null);
  assert.equal(atr[2], null);
  assert.equal(atr[3], 4);
  assert.equal(atr[9], 4);
});

test("indicators: Wilder RSI(14) matches TradingView ta.rma smoothing", () => {
  const closes = [
    44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08,
    45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64,
  ];
  const rsi = calcRsi(closes, 14);
  for (let i = 0; i < 14; i++) assert.equal(rsi[i], null);
  assert.ok(rsi[14] !== null && Math.abs(rsi[14] - 70.464) < 0.05);
  assert.equal(calcRsi([1, 2, 3, 4, 5], 3)[3], 100);
  assert.equal(calcRsi([5, 5, 5, 5, 5], 3)[3], 50);
  assert.equal(calcRsi([5, 4, 3, 2, 1], 3)[3], 0);
});

test("indicators: precision, intervals (5m/15m/1h/4h/1d), duration label, and klines sanitization", () => {
  assert.deepEqual(calcPricePrecision([60570.8, 60657.1]), { precision: 2, minMove: 0.01 });
  assert.deepEqual(calcPricePrecision([0.004895, 0.004912]), { precision: 6, minMove: 0.000001 });
  assert.equal(formatChartPrice(60570.8, 2), "60,570.80");
  assert.equal(formatVolume(1_520_000_000), "1.52B");

  assert.equal(normalizeSymbol("btcusdt"), "BTCUSDT");
  assert.equal(normalizeSymbol("BTC/USDT"), null);
  assert.equal(toUsdtSymbol("sol"), "SOLUSDT");
  assert.equal(coinFromSymbol("SOLUSDT"), "SOL");

  assert.equal(parseInterval(null), "1h");
  assert.equal(parseInterval("5m"), "5m");
  assert.equal(parseInterval("15m"), "15m");
  assert.equal(parseInterval("4H"), "4h");
  assert.equal(parseInterval("1d"), "1d");
  assert.equal(parseInterval("3m"), null);

  assert.equal(INTERVAL_SECONDS["5m"], 300);
  assert.equal(INTERVAL_SECONDS["15m"], 900);
  assert.equal(INTERVAL_SECONDS["1h"], 3600);
  assert.equal(formatHorizonDurationTh("5m", 6), "30 นาที");
  assert.equal(formatHorizonDurationTh("5m", 12), "1 ชม.");
  assert.equal(formatHorizonDurationTh("15m", 24), "6 ชม.");
  assert.equal(formatHorizonDurationTh("1h", 24), "24 ชม.");
  assert.equal(formatHorizonDurationTh("1d", 12), "12 วัน");

  assert.equal(clampLimit("10"), 60);
  assert.equal(clampLimit("9999"), 3000);

  const raw = [
    [1700000900000, "10.5", "11.0", "10.0", "10.8", "500"],
    [1700000000000, "10.0", "10.6", "9.9", "10.5", "300"],
    [1700000900000, "10.5", "11.2", "10.0", "11.1", "650"],
    [1700001800000, "bad", "12.0", "10.0", "11.0", "100"],
    [1700002700000, "11.0", "9.0", "12.0", "10.0", "100"],
  ];
  assert.deepEqual(parseBinanceKlines(raw), [
    { time: 1700000000, open: 10, high: 10.6, low: 9.9, close: 10.5, volume: 300 },
    { time: 1700000900, open: 10.5, high: 11.2, low: 10, close: 11.1, volume: 650 },
  ]);

  const sec = Math.floor(Date.parse("2026-11-26T06:45:00Z") / 1000);
  assert.equal(bkkCrosshairTime(sec), "26 พ.ย. 13:45");
  assert.equal(bkkTickLabel(sec, false), "13:45");
  assert.equal(bkkTickLabel(sec, true), "26 พ.ย.");
});

test("indicators: detectRsiDivergences and calcLinRegChannel", () => {
  const mkCandles = (lows: number[], highs: number[]): Candle[] =>
    lows.map((low, i) => ({
      time: 1_700_000_000 + i * 900,
      open: (low + highs[i]) / 2,
      high: highs[i],
      low,
      close: (low + highs[i]) / 2,
      volume: 100,
    }));

  const lows = new Array(30).fill(100);
  const highs = new Array(30).fill(104);
  const rsi: (number | null)[] = new Array(30).fill(50);
  lows[8] = 95; rsi[8] = 24;
  lows[18] = 90; rsi[18] = 32;
  const divs = detectRsiDivergences(mkCandles(lows, highs), rsi, { pivotLeft: 3, pivotRight: 3, includeHidden: false });
  assert.equal(divs.length, 1);
  assert.equal(divs[0].kind, "bull");

  const linear = Array.from({ length: 120 }, (_, i) => 100 + 0.5 * i).map((close, i) => ({
    time: 1_700_000_000 + i * 900,
    open: close,
    high: close * 1.002,
    low: close * 0.998,
    close,
    volume: 1000,
  }));
  const chLin = calcLinRegChannel(linear, 100, 2.0, 2.0);
  assert.ok(chLin !== null);
  assert.ok(Math.abs(chLin.r2 - 1.0) < 1e-9);

  assert.equal(resolveLrcLength("auto", "5m"), 200);
  assert.equal(resolveLrcLength("auto", "15m"), 200);
  assert.equal(resolveLrcLength("auto", "1h"), 150);
  assert.equal(resolveLrcLength("auto", "4h"), 200);
  assert.equal(resolveLrcLength("auto", "1d"), 150);
  assert.equal(resolveLrcLength(20, "1h"), 20);
  assert.equal(resolveLrcLength(300, "15m"), 300);
});

test("indicators: detectBreakouts identifies breakout/breakdown with strong volume and cooldown", () => {
  const base: Candle[] = Array.from({ length: 35 }, (_, i) => ({
    time: 1_700_000_000 + i * 3600,
    open: 100,
    high: 102,
    low: 98,
    close: 100,
    volume: 1000,
  }));
  // Bar 20: strong breakout above 102 with 2.0x volume
  base[20] = { ...base[20], close: 104, high: 104.5, volume: 2000 };
  // Bar 21: immediately above prior 20-bar high (within cooldown < 6) -> suppressed
  base[21] = { ...base[21], close: 105, high: 105.5, volume: 2200 };
  // Bar 29: breakdown below 98 with normal volume 1.0x
  base[29] = { ...base[29], close: 96, low: 95.5, volume: 1000 };

  const res = detectBreakouts(base, { lookback: 20, minGap: 6, strongVolRatio: 1.5 });
  assert.equal(res.upper[19], null);
  assert.equal(res.upper[20], 102);
  assert.equal(res.lower[20], 98);
  assert.equal(res.signals.length, 2);

  assert.equal(res.signals[0].kind, "breakout");
  assert.equal(res.signals[0].index, 20);
  assert.equal(res.signals[0].strong, true);
  assert.equal(res.signals[0].label, "BO+");

  assert.equal(res.signals[1].kind, "breakdown");
  assert.equal(res.signals[1].index, 29);
  assert.equal(res.signals[1].strong, false);
  assert.equal(res.signals[1].label, "BD");
});

test("indicators: calcLinRegChannel returns signed pearsonR (positive uptrend, negative downtrend, zero flat)", () => {
  const upCandles: Candle[] = Array.from({ length: 25 }, (_, i) => ({
    time: 1_700_000_000 + i * 3600,
    open: 100 + i * 2,
    high: 101 + i * 2,
    low: 99 + i * 2,
    close: 100 + i * 2 + (i % 2 === 0 ? 0.2 : -0.2),
    volume: 100,
  }));
  const upLrc = calcLinRegChannel(upCandles, 20);
  assert.ok(upLrc);
  assert.ok(upLrc.pearsonR > 0.9, `expected positive pearsonR on uptrend, got ${upLrc.pearsonR}`);
  assert.ok(Math.abs(upLrc.r2 - upLrc.pearsonR * upLrc.pearsonR) < 1e-12);

  const downCandles: Candle[] = Array.from({ length: 25 }, (_, i) => ({
    time: 1_700_000_000 + i * 3600,
    open: 200 - i * 2,
    high: 201 - i * 2,
    low: 199 - i * 2,
    close: 200 - i * 2 + (i % 2 === 0 ? 0.2 : -0.2),
    volume: 100,
  }));
  const dnLrc = calcLinRegChannel(downCandles, 20);
  assert.ok(dnLrc);
  assert.ok(dnLrc.pearsonR < -0.9, `expected negative pearsonR on downtrend, got ${dnLrc.pearsonR}`);
  assert.ok(Math.abs(dnLrc.r2 - dnLrc.pearsonR * dnLrc.pearsonR) < 1e-12);

  const flatCandles: Candle[] = Array.from({ length: 25 }, (_, i) => ({
    time: 1_700_000_000 + i * 3600,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 100,
  }));
  const flatLrc = calcLinRegChannel(flatCandles, 20);
  assert.ok(flatLrc);
  assert.equal(flatLrc.pearsonR, 0);
  assert.equal(flatLrc.r2, 0);
});

test("indicators: detectBreakouts strictly enforces minGap even after 1-bar dip below resistance", () => {
  const candles: Candle[] = Array.from({ length: 35 }, (_, i) => ({
    time: 1_700_000_000 + i * 3600,
    open: 100,
    high: 102,
    low: 98,
    close: 100,
    volume: 1000,
  }));
  candles[20] = { ...candles[20], close: 103, high: 103.5, volume: 1500 }; // Breakout #1
  candles[21] = { ...candles[21], close: 101, high: 103.5, low: 99 };    // Chop 1 bar inside range (prevWasBo=false)
  candles[22] = { ...candles[22], close: 104, high: 104.5, volume: 1500 }; // Only 2 bars after #1 -> must be suppressed
  candles[26] = { ...candles[26], close: 106, high: 106.5, volume: 1800 }; // Exactly minGap=6 after #1 -> triggers

  const res = detectBreakouts(candles, { lookback: 20, minGap: 6, strongVolRatio: 1.5 });
  const boIndices = res.signals.filter((s) => s.kind === "breakout").map((s) => s.index);
  assert.deepEqual(boIndices, [20, 26]);
});

test("indicators: Round 2 NaN/zero-volume/null takerBuy safety", () => {
  // calcSma recovers from leading NaN and does not suffer 1e16 subtraction drift
  const smaNan = calcSma([NaN, 10, 20, 30, 40], 2);
  assert.deepEqual(smaNan, [null, null, 15, 25, 35]);
  const smaDrift = calcSma([1e16, 1, 1, 1, 1], 2);
  assert.equal(smaDrift[4], 1);

  // calcRsi rejects NaN inputs cleanly rather than injecting zero-change bars
  const rsiNan = calcRsi([100, 102, 104, NaN, 106, 108, 110, 112], 3);
  assert.equal(rsiNan[3], null);
  assert.equal(rsiNan[4], null);

  // Zero-volume candle must never emit strong BO+
  const zeroVolBars: Candle[] = Array.from({ length: 12 }, (_, i) => ({
    time: 1_700_000_000 + i * 3600,
    open: 100,
    high: i === 10 ? 108 : 102,
    low: 98,
    close: i === 10 ? 107 : 100,
    volume: 0,
  }));
  const zvBo = detectBreakouts(zeroVolBars, { lookback: 5, minGap: 6, strongVolRatio: 1 });
  assert.ok(zvBo.signals.length >= 1);
  assert.equal(zvBo.signals[0].strong, false);
  assert.equal(zvBo.signals[0].label, "BO");

  // parseBinanceKlines keeps missing/null/empty takerBuyVolume as undefined instead of 0
  const parsed = parseBinanceKlines([
    [1700000000000, "100", "110", "95", "108", "1000", 1700003599999, "105000", 50, null, "0", "0"],
    [1700003600000, "108", "112", "105", "110", "500", 1700007199999, "55000", 25, "", "0", "0"],
  ]);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].takerBuyVolume, undefined);
  assert.equal(parsed[1].takerBuyVolume, undefined);

  // NaN params never crash formatChartPrice or calcLinRegChannel
  assert.equal(formatChartPrice(1500, NaN), "1,500.00");
  assert.equal(calcLinRegChannel(zeroVolBars, NaN), null);
});

test("indicators: Round 3 calcAtr NaN recovery, detectRsiDivergences NaN safety, and 999.999 comma rounding", () => {
  // calcAtr recovers after a NaN candle without poisoning trailing bars
  const atrCandles: Candle[] = Array.from({ length: 15 }, (_, i) => ({
    time: 1_700_000_000 + i * 3600,
    open: 100,
    high: i === 4 ? NaN : 110,
    low: i === 4 ? NaN : 90,
    close: 100,
    volume: 100,
  }));
  const atr = calcAtr(atrCandles, 3);
  assert.equal(atr[4], null);
  assert.equal(atr[5], null);
  assert.equal(atr[6], null);
  assert.equal(atr[7], 20); // re-seeded cleanly from bars 5, 6, 7

  // detectRsiDivergences skips NaN prices/options cleanly
  assert.deepEqual(
    detectRsiDivergences(
      atrCandles,
      atrCandles.map(() => 50),
      { pivotLeft: NaN, pivotRight: NaN },
    ),
    [],
  );

  // formatChartPrice(999.999, 2) applies comma grouping consistently with >= 1000
  assert.equal(formatChartPrice(999.999, 2), "1,000.00");
  assert.equal(formatChartPrice(999.994, 2), "999.99");
});
