import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyOiSignal,
  computeMarketRegime,
  computeOiMetrics,
  parseFundingInfoPayload,
  parseLongShortRatioPayload,
  parseOpenInterestHistPayload,
  parseOpenInterestPayload,
  parsePremiumIndexPayload,
} from "../src/lib/derivativesFeed.ts";

test("derivativesFeed: parseFundingInfoPayload & parsePremiumIndexPayload handle 1h/4h/8h intervals and basisPct", () => {
  const intervalMap = parseFundingInfoPayload([
    { symbol: "btcusdt", fundingIntervalHours: 8 },
    { symbol: "solusdt", fundingIntervalHours: 4 },
    { symbol: "pepeusdt", fundingIntervalHours: 1 },
    { symbol: "oddusdt", fundingIntervalHours: 3 }, // unsupported interval falls back to 8
    { symbol: "ETHBUSD", fundingIntervalHours: 4 }, // non-USDT ignored
  ]);

  assert.equal(intervalMap.get("BTCUSDT"), 8);
  assert.equal(intervalMap.get("SOLUSDT"), 4);
  assert.equal(intervalMap.get("PEPEUSDT"), 1);
  assert.equal(intervalMap.get("ODDUSDT"), 8);
  assert.equal(intervalMap.has("ETHBUSD"), false);

  const parsed = parsePremiumIndexPayload(
    [
      {
        symbol: "BTCUSDT",
        lastFundingRate: "0.0001",
        nextFundingTime: 1796006400000,
        markPrice: "90450",
        indexPrice: "90000",
      },
      {
        symbol: "SOLUSDT",
        lastFundingRate: "-0.0002",
        nextFundingTime: 1796006400000,
        markPrice: "199",
        indexPrice: "200",
      },
      {
        symbol: "PEPEUSDT",
        lastFundingRate: "0.0001",
        nextFundingTime: 1796006400000,
        markPrice: "0.000010",
        indexPrice: "0.000010",
      },
      {
        symbol: "UNLISTEDUSDT",
        lastFundingRate: "0.0003",
        nextFundingTime: 1796006400000,
        markPrice: "10",
        indexPrice: "10",
      },
      {
        symbol: "BADUSDT",
        lastFundingRate: null,
      },
    ],
    intervalMap,
  );

  assert.equal(parsed.size, 4);

  const btc = parsed.get("BTCUSDT")!;
  assert.equal(btc.fundingIntervalHours, 8);
  assert.ok(Math.abs(btc.fundingRatePct - 0.01) < 1e-9);
  assert.ok(Math.abs(btc.dailyFundingPct - 0.03) < 1e-9);
  assert.ok(Math.abs(btc.basisPct - 0.5) < 1e-9);

  const sol = parsed.get("SOLUSDT")!;
  assert.equal(sol.fundingIntervalHours, 4);
  assert.ok(Math.abs(sol.fundingRatePct - -0.02) < 1e-9);
  assert.ok(Math.abs(sol.dailyFundingPct - -0.12) < 1e-9);
  assert.ok(Math.abs(sol.basisPct - -0.5) < 1e-9);

  const pepe = parsed.get("PEPEUSDT")!;
  assert.equal(pepe.fundingIntervalHours, 1);
  assert.ok(Math.abs(pepe.fundingRatePct - 0.01) < 1e-9);
  assert.ok(Math.abs(pepe.dailyFundingPct - 0.24) < 1e-9);
  assert.equal(pepe.basisPct, 0);

  const unlisted = parsed.get("UNLISTEDUSDT")!;
  assert.equal(unlisted.fundingIntervalHours, 8);
  assert.ok(Math.abs(unlisted.dailyFundingPct - 0.09) < 1e-9);
});

test("derivativesFeed: OI changes, L/S parsers, and Thai OI signal classification", () => {
  assert.equal(parseOpenInterestPayload({ openInterest: "12345.5" }), 12345.5);
  assert.equal(parseOpenInterestPayload({ openInterest: "" }), null);

  const ls = parseLongShortRatioPayload([
    { timestamp: 2000, longAccount: "0.62", shortAccount: "0.38", longShortRatio: "1.6316" },
    { timestamp: 1000, longAccount: "0.55", shortAccount: "0.45", longShortRatio: "1.2222" },
  ]);
  assert.equal(ls.length, 2);
  assert.equal(ls[1].timestampMs, 2000);
  assert.ok(Math.abs(ls[1].longPct - 62) < 1e-9);
  assert.ok(Math.abs(ls[1].shortPct - 38) < 1e-9);
  assert.ok(Math.abs(ls[1].ratio - 1.6316) < 1e-9);

  // Build 25 hourly OI points from 1000 -> 1200 (last step +20% OI)
  const histRaw = Array.from({ length: 25 }, (_, i) => ({
    timestamp: 1796000000000 + i * 3600_000,
    sumOpenInterest: i === 24 ? "1200" : "1000",
    sumOpenInterestValue: i === 24 ? "72000000" : "58000000",
  }));
  const hist = parseOpenInterestHistPayload(histRaw);
  assert.equal(hist.length, 25);

  const metricsBull = computeOiMetrics(hist, 1250, 60000, 2.5);
  assert.equal(metricsBull.oiContracts, 1250);
  assert.equal(metricsBull.oiUsd, 1250 * 60000);
  assert.ok(Math.abs((metricsBull.oiChange1hPct ?? 0) - 20) < 1e-9);
  assert.ok(Math.abs((metricsBull.oiChange24hPct ?? 0) - 20) < 1e-9);
  assert.equal(metricsBull.oiSignal, "long_buildup");
  assert.equal(metricsBull.oiSignalTh, "แรงซื้อดัน OI");

  assert.deepEqual(classifyOiSignal(-3.2, 1.8), {
    oiSignal: "short_squeeze",
    oiSignalTh: "Short Squeeze",
  });
  assert.deepEqual(classifyOiSignal(4.1, -1.5), {
    oiSignal: "short_buildup",
    oiSignalTh: "กด Short เปิดใหม่",
  });
  assert.deepEqual(classifyOiSignal(-2.4, -1.2), {
    oiSignal: "long_unwind",
    oiSignalTh: "ปิดทำกำไร/ลด OI",
  });
  assert.deepEqual(classifyOiSignal(0.01, 0.5), {
    oiSignal: "neutral",
    oiSignalTh: "OI ทรงตัว",
  });
  assert.deepEqual(classifyOiSignal(null, 1), {
    oiSignal: null,
    oiSignalTh: null,
  });
});

test("derivativesFeed: computeMarketRegime covers bull_strong, bull, caution, and bear states", () => {
  const uptrendHourly = Array.from({ length: 60 }, (_, i) => 50000 + i * 100);
  const downtrendHourly = Array.from({ length: 60 }, (_, i) => 60000 - i * 100);
  const aboveSma20Daily = Array.from({ length: 205 }, (_, i) => 45000 + i * 50);
  const belowSma20Daily = [
    ...Array.from({ length: 19 }, () => 62000),
    55000, // latest daily close < SMA20 (~61650), and hourly last (55900) < SMA20
  ];
  const underSma200Daily = [
    ...Array.from({ length: 199 }, () => 80000),
    50000, // latest daily close < SMA200 (~79850) & < SMA20
  ];

  const makeBreadth = (up: number, total: number) =>
    Array.from({ length: total }, (_, i) => ({
      priceChangePercent: i < up ? 2.5 : -1.5,
    }));

  // 1. bull_strong: BTC up 1H + above daily SMA20 + breadth > 55% (pauses shorts)
  const bullStrong = computeMarketRegime(uptrendHourly, aboveSma20Daily, makeBreadth(7, 10));
  assert.equal(bullStrong.regimeCode, "bull_strong");
  assert.equal(bullStrong.btcUp1h, true);
  assert.equal(bullStrong.btcAboveSma20, true);
  assert.equal(bullStrong.btcUnderSma200, false);
  assert.equal(bullStrong.allowLong, true);
  assert.equal(bullStrong.allowShort, false);
  assert.equal(bullStrong.breadthPct, 70);

  // 2. bull: BTC up 1H + above daily SMA20 + breadth 50%..55% (allows both long & short)
  const bull = computeMarketRegime(uptrendHourly, aboveSma20Daily, makeBreadth(52, 100));
  assert.equal(bull.regimeCode, "bull");
  assert.equal(bull.allowLong, true);
  assert.equal(bull.allowShort, true);
  assert.equal(bull.breadthPct, 52);

  // 3. caution (a): BTC 1H strong + breadth > 55%, but daily close < SMA20 -> pauses both
  const cautionSma20 = computeMarketRegime(uptrendHourly, belowSma20Daily, makeBreadth(8, 10));
  assert.equal(cautionSma20.regimeCode, "caution");
  assert.equal(cautionSma20.btcAboveSma20, false);
  assert.equal(cautionSma20.allowLong, false);
  assert.equal(cautionSma20.allowShort, false);

  // 3. caution (b): BTC under 200D SMA -> short pause
  const caution200 = computeMarketRegime(downtrendHourly, underSma200Daily, makeBreadth(3, 10));
  assert.equal(caution200.regimeCode, "caution");
  assert.equal(caution200.btcUnderSma200, true);
  assert.equal(caution200.allowLong, false);
  assert.equal(caution200.allowShort, false);

  // 4. bear: BTC 1H downtrend + not under 200D SMA -> short allowed, long blocked
  const bear = computeMarketRegime(downtrendHourly, aboveSma20Daily, makeBreadth(2, 10));
  assert.equal(bear.regimeCode, "bear");
  assert.equal(bear.btcUp1h, false);
  assert.equal(bear.allowLong, false);
  assert.equal(bear.allowShort, true);
  assert.equal(bear.breadthPct, 20);
});

test("derivativesFeed: computeOiMetrics anchors 24h change to length-25 when >25 hourly points exist", () => {
  // 30 hourly points: indices 0..4 = 500 OI (older than 24h), indices 5..28 = 1000 OI, index 29 = 1150 OI
  const histRaw = Array.from({ length: 30 }, (_, i) => ({
    timestamp: 1796000000000 + i * 3600_000,
    sumOpenInterest: i < 5 ? "500" : i === 29 ? "1150" : "1000",
    sumOpenInterestValue: i < 5 ? "25000000" : i === 29 ? "57500000" : "50000000",
  }));
  const hist = parseOpenInterestHistPayload(histRaw);
  assert.equal(hist.length, 30);

  const metrics = computeOiMetrics(hist, 1150, 50000, 1.0);
  // 24h anchor is hist[5] (1000) -> +15%, NOT hist[0] (500 -> +130%)
  assert.ok(Math.abs((metrics.oiChange24hPct ?? 0) - 15) < 1e-9, `expected +15%, got ${metrics.oiChange24hPct}`);
});

test("derivativesFeed: Round 2 unsorted timestamps, null L/S coercion, gap guard, and SMA200 caution when hc empty", () => {
  // Unsorted timestamps with invalid ts=0 row get cleaned & sorted ascending
  const oi = parseOpenInterestHistPayload([
    { timestamp: 0, sumOpenInterest: "100" },
    { timestamp: 1796007200000, sumOpenInterest: "300", sumOpenInterestValue: "3000" },
    { timestamp: 1796003600000, sumOpenInterest: "200", sumOpenInterestValue: "2000" },
  ]);
  assert.deepEqual(
    oi.map((p) => [p.timestampMs, p.sumOpenInterest]),
    [
      [1796003600000, 200],
      [1796007200000, 300],
    ],
  );
  // Null/empty L/S ratios are skipped instead of coerced to 0%
  const ls = parseLongShortRatioPayload([
    { timestamp: 1796000000000, longShortRatio: null, longAccount: null, shortAccount: null },
  ]);
  assert.equal(ls.length, 0);

  // 6h-gap OI does not report a 1H change; 24 rows (23h) do not report a 24H change
  const gapped = computeOiMetrics(
    [
      { timestampMs: 1796000000000, sumOpenInterest: 1000, sumOpenInterestValue: 1000000 },
      { timestampMs: 1796021600000, sumOpenInterest: 1500, sumOpenInterestValue: 1500000 },
    ],
    null,
    null,
    null,
  );
  assert.equal(gapped.oiChange1hPct, null);
  assert.equal(gapped.oiChange24hPct, null);

  // Empty 1H closes with BTC < daily SMA200 still blocks SHORTs
  const underSma200 = [...Array.from({ length: 199 }, () => 100000), 50000];
  const reg = computeMarketRegime([], underSma200, [{ priceChangePercent: -2 }]);
  assert.equal(reg.btcUnderSma200, true);
  assert.equal(reg.regimeCode, "caution");
  assert.equal(reg.allowShort, false);
});
