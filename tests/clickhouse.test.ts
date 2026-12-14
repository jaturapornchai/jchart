import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildOhlcvSql,
  buildSymbols24hSql,
  calcLookbackDays,
  computeTickerAdvice,
  parseBeforeTs,
  parseClickHouseCandles,
  parseClickHouseSymbolBases,
  parseClickHouseSymbols,
} from "../src/lib/clickhouse.ts";
import { normalizeMarketType, normalizeSymbol, type MarketType } from "../src/lib/indicators.ts";

test("clickhouse: parseClickHouseCandles deduplicates, drops bad rows, and sorts ascending", () => {
  const rows = [
    ["1795990500.000", "59285.1", "59526.2", "59270.1", "59463", "1285.587"],
    ["1795989600", "59480", "59556", "59159.8", "59285.1", "1722.951"],
    ["1795990500", "59285.1", "59530.0", "59270.1", "59470", "1300"],
    ["bad", "10", "11", "9", "10", "50"],
    ["1795991400", "10", "9", "12", "10", "50"], // high < low dropped
  ];
  assert.deepEqual(parseClickHouseCandles(rows), [
    { time: 1795989600, open: 59480, high: 59556, low: 59159.8, close: 59285.1, volume: 1722.951 },
    { time: 1795990500, open: 59285.1, high: 59530, low: 59270.1, close: 59470, volume: 1300 },
  ]);
});

test("clickhouse: parseClickHouseSymbols computes 24h change and sorts by quoteVolume desc", () => {
  const rows = [
    ["ETHUSDT", "1639.24", "1644.77", "5622377461.26"],
    ["BTCUSDT", "59463", "59342.4", "9096686928.51"],
    ["INVALID", "10", "10", "999999"],
    ["ZEROUSDT", "0", "10", "1000"],
  ];
  const parsed = parseClickHouseSymbols(rows);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].symbol, "BTCUSDT");
  assert.equal(parsed[0].coin, "BTC");
  assert.ok(parsed[0].priceChangePercent > 0);
  assert.equal(parsed[1].symbol, "ETHUSDT");
  assert.ok(parsed[1].priceChangePercent < 0);
});

test("clickhouse: SQL builders use um_futures ohlcv_15m & 5m source, argMax by ingested_at, and parameterized placeholders", () => {
  const sql5m = buildOhlcvSql("altcoin", "5m");
  assert.ok(sql5m.includes("altcoin.ohlcv") && !sql5m.includes("altcoin.ohlcv_15m"));
  assert.ok(sql5m.includes("exchange = 'binance'") && sql5m.includes("market = 'um_futures'") && sql5m.includes("interval = '5m'"));
  assert.ok(sql5m.includes("argMax(close, ingested_at)"));

  const sql15m = buildOhlcvSql("altcoin", "15m");
  assert.ok(sql15m.includes("altcoin.ohlcv_15m"));
  assert.ok(sql15m.includes("exchange = 'binance'") && sql15m.includes("market = 'um_futures'"));
  assert.ok(!sql15m.includes("interval = '15m'"));
  assert.ok(sql15m.includes("{sym:String}") && sql15m.includes("{lim:UInt32}") && sql15m.includes("{days:UInt32}"));
  assert.ok(sql15m.includes("argMax(close, ingested_at)"));
  assert.ok(!sql15m.includes("any(close)") && !sql15m.includes("any(open)"));

  const sql1h = buildOhlcvSql("altcoin", "1h");
  assert.ok(sql1h.includes("altcoin.ohlcv_15m") && sql1h.includes("exchange = 'binance'"));
  assert.ok(!sql1h.includes("interval = '15m'"));
  assert.ok(sql1h.includes("toStartOfHour(open_time)"));
  assert.ok(sql1h.includes("argMax(close, ingested_at)"));
  assert.ok(!sql1h.includes("any(close)") && !sql1h.includes("any(open)"));
  const sql4h = buildOhlcvSql("altcoin", "4h");
  assert.ok(sql4h.includes("toStartOfInterval(open_time, INTERVAL 4 HOUR)"));
  const sql1d = buildOhlcvSql("altcoin", "1d");
  assert.ok(sql1d.includes("toStartOfDay(open_time)"));

  const symSql = buildSymbols24hSql("altcoin");
  assert.ok(symSql.includes("altcoin.ohlcv_15m") && symSql.includes("exchange = 'binance'") && symSql.includes("interval = '15m'"));
  assert.ok(!symSql.includes("interval = '5m'") && symSql.includes("INTERVAL 24 HOUR"));
  assert.ok(symSql.includes("argMax(close, ingested_at)") && symSql.includes("argMax(quote_volume, ingested_at)"));
  assert.ok(!symSql.includes("any(close)") && !symSql.includes("any(open)"));

  assert.ok(calcLookbackDays("5m", 1500) >= 8);
  assert.ok(calcLookbackDays("15m", 1500) >= 20);
  assert.ok(calcLookbackDays("1h", 1500) >= 69);
  assert.ok(calcLookbackDays("4h", 1500) >= 260);
  assert.ok(calcLookbackDays("1d", 1500) >= 1514);
});

test("clickhouse: parseBeforeTs, cursor SQL modes, and enriched 9-col symbols", () => {
  assert.equal(parseBeforeTs(null), null);
  assert.equal(parseBeforeTs(""), null);
  assert.equal(parseBeforeTs("1795000000"), 1795000000);
  assert.ok(Number.isNaN(parseBeforeTs("abc")));
  assert.ok(Number.isNaN(parseBeforeTs("-10")));

  const beforeBounded = buildOhlcvSql("altcoin", "1h", { hasBefore: true, bounded: true });
  assert.ok(beforeBounded.includes("open_time < toDateTime({before:UInt32})"));
  assert.ok(beforeBounded.includes("toDateTime({before:UInt32}) - INTERVAL {days:UInt32} DAY"));

  const beforeUnbounded = buildOhlcvSql("altcoin", "15m", { hasBefore: true, bounded: false });
  assert.ok(beforeUnbounded.includes("open_time < toDateTime({before:UInt32})"));
  assert.ok(!beforeUnbounded.includes("INTERVAL {days:UInt32} DAY"));

  const enriched = parseClickHouseSymbols([
    ["BTCUSDT", "59500", "59000", "59200", "60500", "58000", "9000000000", "4680000000", "3500000"],
  ]);
  assert.equal(enriched.length, 1);
  assert.ok(Math.abs(enriched[0].change1hPct - ((59500 - 59200) / 59200) * 100) < 1e-6);
  assert.ok(Math.abs(enriched[0].range24hPct - ((60500 - 58000) / 58000) * 100) < 1e-6);
  assert.ok(Math.abs(enriched[0].buyRatioPct - 52) < 1e-6);
  assert.equal(enriched[0].tradeCount24h, 3500000);

  // 13-col signal parsing + computeTickerAdvice (strong_buy, strong_sell, hold)
  const bullAdv = computeTickerAdvice({
    lastPrice: 110,
    change1hPct: 1.5,
    change4hPct: 3.0,
    change24hPct: 6.0,
    buyRatioPct: 58,
    sma24h: 102,
    prevHi23h: 108,
    prevLo23h: 95,
  });
  assert.equal(bullAdv.adviceCode, "strong_buy");
  assert.equal(bullAdv.adviceLabel, "ซื้อแรง");
  assert.ok(bullAdv.adviceScore >= 55);
  assert.ok(bullAdv.adviceReason.includes("Breakout 24h"));

  const bearAdv = computeTickerAdvice({
    lastPrice: 88,
    change1hPct: -1.4,
    change4hPct: -2.8,
    change24hPct: -5.5,
    buyRatioPct: 42,
    sma24h: 96,
    prevHi23h: 102,
    prevLo23h: 90,
  });
  assert.equal(bearAdv.adviceCode, "strong_sell");
  assert.equal(bearAdv.adviceLabel, "ขายแรง");
  assert.ok(bearAdv.adviceScore <= -55);
  assert.ok(bearAdv.adviceReason.includes("Breakdown 24h"));

  const holdAdv = computeTickerAdvice({
    lastPrice: 100,
    change1hPct: -0.3,
    change4hPct: 0.1,
    change24hPct: 0.2,
    buyRatioPct: 50,
    sma24h: 100,
    prevHi23h: 105,
    prevLo23h: 95,
  });
  assert.equal(holdAdv.adviceCode, "hold");
  assert.equal(holdAdv.adviceLabel, "รอดู");

  const full13 = parseClickHouseSymbols([
    ["SOLUSDT", "110", "103", "108", "106", "112", "98", "108", "98", "102", "50000000", "29000000", "120000"],
  ]);
  assert.equal(full13.length, 1);
  assert.equal(full13[0].adviceCode, "strong_buy");
  assert.equal(full13[0].adviceLabel, "ซื้อแรง");

  const bases = parseClickHouseSymbolBases([
    ["SOLUSDT", "110", "103", "108", "106", "112", "98", "108", "98", "102", "50000000", "29000000", "120000"],
  ]);
  assert.equal(bases.length, 1);
  assert.equal(bases[0].open24h, 103);
  assert.equal(bases[0].open1h, 108);
  assert.equal(bases[0].high24h, 112);
  assert.equal(bases[0].low24h, 98);
});

test("clickhouse: 7-col takerBuyVolume candles, market allowlist, ALPHA symbols, and isSqueeze", () => {
  const rows7 = [
    ["1795989600", "100", "105", "99", "104", "500", "310.25"],
    ["1795990500", "104", "106", "103", "105", "400", "0"],
    ["1795991400", "105", "107", "104", "106", "300", "-5"], // negative tb_vol ignored safely
  ];
  assert.deepEqual(parseClickHouseCandles(rows7), [
    { time: 1795989600, open: 100, high: 105, low: 99, close: 104, volume: 500, takerBuyVolume: 310.25 },
    { time: 1795990500, open: 104, high: 106, low: 103, close: 105, volume: 400, takerBuyVolume: 0 },
    { time: 1795991400, open: 105, high: 107, low: 104, close: 106, volume: 300 },
  ]);

  assert.equal(normalizeMarketType(undefined), "um_futures");
  assert.equal(normalizeMarketType("SPOT"), "spot");
  assert.equal(normalizeMarketType("alpha"), "alpha");
  assert.equal(normalizeMarketType("options"), null);

  const spot15m = buildOhlcvSql("altcoin", "15m", { market: "spot" });
  assert.ok(spot15m.includes("market = 'spot'"));
  assert.ok(spot15m.includes("taker_buy_base_volume") && spot15m.includes("tb_vol"));

  const alpha1h = buildOhlcvSql("altcoin", "1h", { market: "alpha" });
  assert.ok(alpha1h.includes("market = 'alpha'"));
  assert.ok(alpha1h.includes("sum(tb15)") && alpha1h.includes("tb_vol"));

  assert.throws(() => buildOhlcvSql("altcoin", "1h", { market: "options" as MarketType }));
  assert.throws(() => buildSymbols24hSql("altcoin", "cm_futures" as MarketType));

  const symAlpha = buildSymbols24hSql("altcoin", "alpha");
  assert.ok(symAlpha.includes("market = 'alpha'"));

  assert.equal(normalizeSymbol("alpha_162usdt"), "ALPHA_162USDT");
  assert.equal(normalizeSymbol("_USDT"), null);

  const parsedSyms = parseClickHouseSymbols([
    ["ALPHA_162USDT", "1.02", "1.00", "1.01", "1.01", "1.03", "1.00", "1.02", "1.00", "1.01", "9000000", "5000000", "12000"],
    ["BTCUSDT", "60000", "59000", "59500", "59200", "63000", "58000", "62000", "58000", "59500", "100000000", "52000000", "90000"],
  ]);
  assert.equal(parsedSyms.length, 2);
  const btc = parsedSyms.find((s) => s.symbol === "BTCUSDT")!;
  const alpha = parsedSyms.find((s) => s.symbol === "ALPHA_162USDT")!;
  assert.equal(alpha.coin, "ALPHA_162");
  assert.equal(alpha.isSqueeze, true); // (1.03 - 1.00) / 1.00 * 100 = 3.0% <= 3.8%
  assert.equal(btc.isSqueeze, false); // (63000 - 58000) / 58000 * 100 = 8.62% > 3.8%
});

test("clickhouse: Round 2 parseBeforeTs UInt32 guard, flat hold advice, and Alpha tb24h=0 fallback", () => {
  // Reject > UInt32 max (e.g. millisecond timestamps) with NaN so API returns 400
  assert.ok(Number.isNaN(parseBeforeTs("1796000000000")));
  assert.equal(parseBeforeTs("4294967295"), 4294967295);

  // Completely flat coin scores 0 ("hold"), not +20 ("buy")
  const flatAdvice = computeTickerAdvice({
    lastPrice: 100,
    change1hPct: 0,
    change4hPct: 0,
    change24hPct: 0,
    buyRatioPct: 50,
    sma24h: 100,
    prevHi23h: 105,
    prevLo23h: 95,
  });
  assert.equal(flatAdvice.adviceScore, 0);
  assert.equal(flatAdvice.adviceCode, "hold");

  // tb_24h = 0 (missing taker buy data on Alpha) falls back to 50% neutral instead of 0% sell penalty
  const alphaZeroTb = parseClickHouseSymbolBases([
    ["ALPHA_999USDT", "1.0", "1.0", "1.0", "1.0", "1.02", "0.98", "1.02", "0.98", "1.0", "5000000", "0", "1000"],
  ]);
  assert.equal(alphaZeroTb.length, 1);
  assert.equal(alphaZeroTb[0].ticker.buyRatioPct, 50);
  assert.equal(alphaZeroTb[0].ticker.adviceCode, "hold");
});
