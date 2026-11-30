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

test("indicators: precision, intervals (15m/1h/4h/1d), duration label, and klines sanitization", () => {
  assert.deepEqual(calcPricePrecision([60570.8, 60657.1]), { precision: 2, minMove: 0.01 });
  assert.deepEqual(calcPricePrecision([0.004895, 0.004912]), { precision: 6, minMove: 0.000001 });
  assert.equal(formatChartPrice(60570.8, 2), "60,570.80");
  assert.equal(formatVolume(1_520_000_000), "1.52B");

  assert.equal(normalizeSymbol("btcusdt"), "BTCUSDT");
  assert.equal(normalizeSymbol("BTC/USDT"), null);
  assert.equal(toUsdtSymbol("sol"), "SOLUSDT");
  assert.equal(coinFromSymbol("SOLUSDT"), "SOL");

  assert.equal(parseInterval(null), "1h");
  assert.equal(parseInterval("5m"), null);
  assert.equal(parseInterval("15m"), "15m");
  assert.equal(parseInterval("4H"), "4h");
  assert.equal(parseInterval("1d"), "1d");
  assert.equal(parseInterval("3m"), null);

  assert.equal(INTERVAL_SECONDS["15m"], 900);
  assert.equal(INTERVAL_SECONDS["1h"], 3600);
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
