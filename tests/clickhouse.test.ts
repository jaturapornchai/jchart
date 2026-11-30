import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildOhlcvSql,
  buildSymbols24hSql,
  calcLookbackDays,
  computeTickerAdvice,
  parseBeforeTs,
  parseClickHouseCandles,
  parseClickHouseSymbols,
} from "../src/lib/clickhouse.ts";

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

test("clickhouse: SQL builders use um_futures 15m source and parameterized placeholders", () => {
  const sql15m = buildOhlcvSql("altcoin", "15m");
  assert.ok(sql15m.includes("altcoin.ohlcv"));
  assert.ok(sql15m.includes("market = 'um_futures'"));
  assert.ok(sql15m.includes("{sym:String}") && sql15m.includes("{lim:UInt32}") && sql15m.includes("{days:UInt32}"));

  const sql1h = buildOhlcvSql("altcoin", "1h");
  assert.ok(sql1h.includes("toStartOfHour(open_time)"));
  const sql4h = buildOhlcvSql("altcoin", "4h");
  assert.ok(sql4h.includes("toStartOfInterval(open_time, INTERVAL 4 HOUR)"));
  const sql1d = buildOhlcvSql("altcoin", "1d");
  assert.ok(sql1d.includes("toStartOfDay(open_time)"));

  const symSql = buildSymbols24hSql("altcoin");
  assert.ok(symSql.includes("altcoin.ohlcv") && symSql.includes("INTERVAL 24 HOUR"));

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
});
