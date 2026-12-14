import {
  coinFromSymbol,
  MARKET_TYPES,
  normalizeMarketType,
  normalizeSymbol,
  type Candle,
  type KlineInterval,
  type MarketType,
} from "./indicators.ts";

export interface ClickHouseConfig {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
}

export type TickerAdviceCode = "strong_buy" | "buy" | "hold" | "sell" | "strong_sell";

export interface TickerAdvice {
  adviceCode: TickerAdviceCode;
  adviceLabel: string;
  adviceScore: number;
  adviceReason: string;
}

export interface ClickHouseSymbolTicker {
  symbol: string;
  coin: string;
  lastPrice: number;
  priceChangePercent: number;
  change1hPct: number;
  range24hPct: number;
  quoteVolume: number;
  buyRatioPct: number;
  tradeCount24h: number;
  adviceCode: TickerAdviceCode;
  adviceLabel: string;
  adviceScore: number;
  adviceReason: string;
  fundingRatePct?: number | null;
  dailyFundingPct?: number | null;
  nextFundingTimeMs?: number | null;
  basisPct?: number | null;
  isSqueeze?: boolean;
}

const DB_NAME_RE = /^[A-Za-z0-9_]+$/;

export function getClickHouseConfig(): ClickHouseConfig {
  const host = (process.env.CLICKHOUSE_HOST || "127.0.0.1").trim();
  const port = (process.env.CLICKHOUSE_PORT || "8123").trim();
  const user = (process.env.CLICKHOUSE_USER || "default").trim();
  const password = process.env.CLICKHOUSE_PASSWORD ?? "";
  const dbRaw = (process.env.CLICKHOUSE_DATABASE || "altcoin").trim();
  const database = DB_NAME_RE.test(dbRaw) ? dbRaw : "altcoin";
  return { host, port, user, password, database };
}

/**
 * Parse `before` Unix-second cursor query param: null if omitted/empty, NaN if malformed, integer > 0 if valid.
 */
export function parseBeforeTs(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw.trim() === "") return null;
  const s = raw.trim();
  if (!/^\d+$/.test(s)) return Number.NaN;
  const n = Number.parseInt(s, 10);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 4_294_967_295) return Number.NaN;
  return n;
}

/**
 * Execute a ClickHouse HTTP query with server-side parameters (`{name:Type}` in SQL) and TSV output.
 */
export async function queryClickHouseTsv(
  sql: string,
  params: Record<string, string | number> = {},
  timeoutMs = 15_000,
): Promise<string[][]> {
  const cfg = getClickHouseConfig();
  const qs = new URLSearchParams({ default_format: "TabSeparated" });
  for (const [k, v] of Object.entries(params)) {
    qs.set(`param_${k}`, String(v));
  }

  const url = `http://${cfg.host}:${cfg.port}/?${qs.toString()}`;
  const res = await fetch(url, {
    method: "POST",
    body: sql,
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-ClickHouse-User": cfg.user,
      "X-ClickHouse-Key": cfg.password,
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`ClickHouse HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const text = await res.text();
  if (!text.trim()) return [];
  return text
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .map((line) => line.split("\t"));
}

export function calcLookbackDays(interval: KlineInterval, limit: number): number {
  const lim = Math.max(1, Math.trunc(limit));
  switch (interval) {
    case "5m":
      return Math.ceil((lim * 5) / 1440) + 3;
    case "15m":
      return Math.ceil((lim * 15) / 1440) + 5;
    case "1h":
      return Math.ceil((lim * 60) / 1440) + 7;
    case "4h":
      return Math.ceil((lim * 240) / 1440) + 10;
    case "1d":
      return lim + 14;
  }
}

function resolveAllowlistedMarket(market: MarketType | undefined): MarketType {
  const safe = normalizeMarketType(market);
  if (!safe || !(MARKET_TYPES as readonly string[]).includes(safe)) {
    throw new Error(`Invalid market: ${String(market)}`);
  }
  return safe;
}

export function buildOhlcvSql(
  database: string,
  interval: KlineInterval,
  opts: { hasBefore?: boolean; bounded?: boolean; market?: MarketType } = {},
): string {
  const db = DB_NAME_RE.test(database) ? database : "altcoin";
  const safeMarket = resolveAllowlistedMarket(opts.market);
  const hasBefore = Boolean(opts.hasBefore);
  const bounded = opts.bounded !== false;

  const upperClause = hasBefore ? "AND open_time < toDateTime({before:UInt32})" : "";
  const lowerAnchor = hasBefore ? "toDateTime({before:UInt32})" : "now()";
  const lowerClause = bounded ? `AND open_time >= ${lowerAnchor} - INTERVAL {days:UInt32} DAY` : "";

  if (interval === "5m") {
    return `
      SELECT ts, o, hi, lo, c, vol, tb_vol
      FROM (
        SELECT
          toUnixTimestamp(open_time) AS ts,
          toString(argMax(open, ingested_at)) AS o,
          toString(argMax(high, ingested_at)) AS hi,
          toString(argMax(low, ingested_at)) AS lo,
          toString(argMax(close, ingested_at)) AS c,
          toString(argMax(volume, ingested_at)) AS vol,
          toString(coalesce(argMax(taker_buy_base_volume, ingested_at), 0)) AS tb_vol
        FROM ${db}.ohlcv
        WHERE exchange = 'binance'
          AND market = '${safeMarket}'
          AND interval = '5m'
          AND symbol = {sym:String}
          ${upperClause}
          ${lowerClause}
        GROUP BY open_time
        ORDER BY open_time DESC
        LIMIT {lim:UInt32}
      )
      ORDER BY ts ASC
    `.trim();
  }

  if (interval === "15m") {
    return `
      SELECT ts, o, hi, lo, c, vol, tb_vol
      FROM (
        SELECT
          toUnixTimestamp(open_time) AS ts,
          toString(argMax(open, ingested_at)) AS o,
          toString(argMax(high, ingested_at)) AS hi,
          toString(argMax(low, ingested_at)) AS lo,
          toString(argMax(close, ingested_at)) AS c,
          toString(argMax(volume, ingested_at)) AS vol,
          toString(coalesce(argMax(taker_buy_base_volume, ingested_at), 0)) AS tb_vol
        FROM ${db}.ohlcv_15m
        WHERE exchange = 'binance'
          AND market = '${safeMarket}'
          AND symbol = {sym:String}
          ${upperClause}
          ${lowerClause}
        GROUP BY open_time
        ORDER BY open_time DESC
        LIMIT {lim:UInt32}
      )
      ORDER BY ts ASC
    `.trim();
  }

  const bucketExpr =
    interval === "1h"
      ? "toStartOfHour(open_time)"
      : interval === "4h"
        ? "toStartOfInterval(open_time, INTERVAL 4 HOUR)"
        : "toStartOfDay(open_time)";

  return `
    SELECT toUnixTimestamp(bucket) AS ts, o, hi, lo, c, vol, tb_vol
    FROM (
      SELECT
        ${bucketExpr} AS bucket,
        toString(argMin(o15, open_time)) AS o,
        toString(max(h15)) AS hi,
        toString(min(l15)) AS lo,
        toString(argMax(c15, open_time)) AS c,
        toString(sum(v15)) AS vol,
        toString(sum(tb15)) AS tb_vol
      FROM (
        SELECT
          open_time,
          argMax(open, ingested_at) AS o15,
          argMax(high, ingested_at) AS h15,
          argMax(low, ingested_at) AS l15,
          argMax(close, ingested_at) AS c15,
          argMax(volume, ingested_at) AS v15,
          coalesce(argMax(taker_buy_base_volume, ingested_at), 0) AS tb15
        FROM ${db}.ohlcv_15m
        WHERE exchange = 'binance'
          AND market = '${safeMarket}'
          AND symbol = {sym:String}
          ${upperClause}
          ${lowerClause}
        GROUP BY open_time
      )
      GROUP BY bucket
      ORDER BY bucket DESC
      LIMIT {lim:UInt32}
    )
    ORDER BY ts ASC
  `.trim();
}

export function buildSymbols24hSql(database: string, market: MarketType = "um_futures"): string {
  const db = DB_NAME_RE.test(database) ? database : "altcoin";
  const safeMarket = resolveAllowlistedMarket(market);
  return `
    SELECT
      symbol,
      toString(argMax(c15, open_time)) AS last_px,
      toString(argMin(o15, open_time)) AS open_24h,
      toString(argMinIf(o15, open_time, open_time >= max_t - INTERVAL 1 HOUR)) AS open_1h,
      toString(argMinIf(o15, open_time, open_time >= max_t - INTERVAL 4 HOUR)) AS open_4h,
      toString(max(h15)) AS high_24h,
      toString(min(l15)) AS low_24h,
      toString(maxIf(h15, open_time < max_t - INTERVAL 1 HOUR)) AS prev_hi_23h,
      toString(minIf(l15, open_time < max_t - INTERVAL 1 HOUR)) AS prev_lo_23h,
      toString(avg(c15)) AS sma_24h,
      toString(sum(qv15)) AS qv_24h,
      toString(sum(tb15)) AS tb_24h,
      toString(sum(tc15)) AS tc_24h
    FROM (
      SELECT
        *,
        max(open_time) OVER (PARTITION BY symbol) AS max_t
      FROM (
        SELECT
          symbol,
          open_time,
          argMax(open, ingested_at) AS o15,
          argMax(high, ingested_at) AS h15,
          argMax(low, ingested_at) AS l15,
          argMax(close, ingested_at) AS c15,
          coalesce(argMax(quote_volume, ingested_at), 0) AS qv15,
          coalesce(argMax(taker_buy_quote_volume, ingested_at), 0) AS tb15,
          coalesce(argMax(trade_count, ingested_at), 0) AS tc15
        FROM ${db}.ohlcv_15m
        WHERE exchange = 'binance'
          AND market = '${safeMarket}'
          AND interval = '15m'
          AND open_time >= now() - INTERVAL 24 HOUR
          AND endsWith(symbol, 'USDT')
        GROUP BY symbol, open_time
      )
    )
    GROUP BY symbol
    HAVING toFloat64(qv_24h) > 0 AND toFloat64(last_px) > 0 AND toFloat64(open_24h) > 0
    ORDER BY toFloat64(qv_24h) DESC
  `.trim();
}

export interface TickerAdviceInput {
  lastPrice: number;
  change1hPct: number;
  change4hPct: number;
  change24hPct: number;
  buyRatioPct: number;
  sma24h: number;
  prevHi23h: number;
  prevLo23h: number;
}

/**
 * Transparent rule-based technical signal score (-100 .. +100) for educational market scanning only.
 */
export function computeTickerAdvice(input: TickerAdviceInput): TickerAdvice {
  let score = 0;
  const reasons: string[] = [];

  if (input.sma24h > 0) {
    if (input.lastPrice > input.sma24h) {
      score += 20;
      reasons.push("ราคาเหนือเฉลี่ย 24h");
    } else if (input.lastPrice < input.sma24h) {
      score -= 20;
      reasons.push("ราคาต่ำกว่าเฉลี่ย 24h");
    }
  }

  if (input.change1hPct >= 0.8) {
    score += 20;
    reasons.push(`1H +${input.change1hPct.toFixed(1)}%`);
  } else if (input.change1hPct >= 0.2) {
    score += 10;
  } else if (input.change1hPct <= -0.8) {
    score -= 20;
    reasons.push(`1H ${input.change1hPct.toFixed(1)}%`);
  } else if (input.change1hPct <= -0.2) {
    score -= 10;
  }

  if (input.change4hPct >= 1.5) score += 15;
  else if (input.change4hPct >= 0.4) score += 8;
  else if (input.change4hPct <= -1.5) score -= 15;
  else if (input.change4hPct <= -0.4) score -= 8;

  if (input.change24hPct >= 3) score += 15;
  else if (input.change24hPct >= 0.8) score += 8;
  else if (input.change24hPct <= -3) score -= 15;
  else if (input.change24hPct <= -0.8) score -= 8;

  if (input.buyRatioPct >= 54) {
    score += 15;
    reasons.push(`ซื้อ ${input.buyRatioPct.toFixed(0)}%`);
  } else if (input.buyRatioPct >= 51.5) {
    score += 8;
  } else if (input.buyRatioPct <= 46) {
    score -= 15;
    reasons.push(`ขายนำ (ซื้อ ${input.buyRatioPct.toFixed(0)}%)`);
  } else if (input.buyRatioPct <= 48.5) {
    score -= 8;
  }

  if (input.prevHi23h > 0 && input.lastPrice > input.prevHi23h) {
    score += 15;
    reasons.push("Breakout 24h");
  } else if (input.prevLo23h > 0 && input.lastPrice < input.prevLo23h) {
    score -= 15;
    reasons.push("Breakdown 24h");
  }

  const adviceScore = Math.max(-100, Math.min(100, Math.round(score)));
  let adviceCode: TickerAdviceCode = "hold";
  let adviceLabel = "รอดู";
  if (adviceScore >= 55) {
    adviceCode = "strong_buy";
    adviceLabel = "ซื้อแรง";
  } else if (adviceScore >= 20) {
    adviceCode = "buy";
    adviceLabel = "น่าซื้อ";
  } else if (adviceScore <= -55) {
    adviceCode = "strong_sell";
    adviceLabel = "ขายแรง";
  } else if (adviceScore <= -20) {
    adviceCode = "sell";
    adviceLabel = "น่าขาย";
  }

  const detail = reasons.length > 0 ? reasons.join(" · ") : "แกว่งตัวในกรอบ";
  const adviceReason = `คะแนน ${adviceScore >= 0 ? "+" : ""}${adviceScore} (${detail}) — เพื่อการศึกษาเท่านั้น ไม่ใช่คำแนะนำการลงทุน`;
  return { adviceCode, adviceLabel, adviceScore, adviceReason };
}

/**
 * Parse ClickHouse TSV rows `[tsSec, open, high, low, close, volume(, takerBuyVolume)]` into ascending deduplicated Candle[].
 */
export function parseClickHouseCandles(rows: readonly (readonly string[])[]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const row of rows) {
    if (row.length < 6) continue;
    const rawTime = Number(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);

    if (
      !Number.isFinite(rawTime) || rawTime <= 0
      || !Number.isFinite(open) || open <= 0
      || !Number.isFinite(high) || high <= 0
      || !Number.isFinite(low) || low <= 0
      || !Number.isFinite(close) || close <= 0
      || !Number.isFinite(volume) || volume < 0
      || high < low
    ) {
      continue;
    }
    const time = Math.floor(rawTime);
    const candle: Candle = { time, open, high, low, close, volume };
    if (row.length >= 7) {
      const tb = Number(row[6]);
      if (Number.isFinite(tb) && tb >= 0) {
        candle.takerBuyVolume = tb;
      }
    }
    byTime.set(time, candle);
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export interface SymbolBaseMetrics {
  ticker: ClickHouseSymbolTicker;
  open24h: number;
  open1h: number;
  open4h: number;
  high24h: number;
  low24h: number;
  prevHi23h: number;
  prevLo23h: number;
  sma24h: number;
}

/**
 * Parse ClickHouse 24h symbol rows with base anchors for live-price overlay and sorted by quoteVolume desc.
 */
export function parseClickHouseSymbolBases(rows: readonly (readonly string[])[]): SymbolBaseMetrics[] {
  const out: SymbolBaseMetrics[] = [];
  for (const row of rows) {
    if (row.length < 4) continue;
    const symbol = normalizeSymbol(row[0]);
    if (!symbol) continue;

    const is13 = row.length >= 13;
    const is9 = !is13 && row.length >= 9;

    const lastPrice = Number(row[1]);
    const open24h = Number(row[2]);
    const open1h = is13 || is9 ? Number(row[3]) : 0;
    const open4h = is13 ? Number(row[4]) : 0;
    const high24h = is13 ? Number(row[5]) : is9 ? Number(row[4]) : 0;
    const low24h = is13 ? Number(row[6]) : is9 ? Number(row[5]) : 0;
    const prevHi23h = is13 ? Number(row[7]) : 0;
    const prevLo23h = is13 ? Number(row[8]) : 0;
    const sma24h = is13 ? Number(row[9]) : 0;
    const quoteVolume = Number(is13 ? row[10] : is9 ? row[6] : row[3]);
    const tb24h = Number(is13 ? row[11] : is9 ? row[7] : 0);
    const tc24h = Number(is13 ? row[12] : is9 ? row[8] : 0);

    if (
      !Number.isFinite(lastPrice) || lastPrice <= 0
      || !Number.isFinite(open24h) || open24h <= 0
      || !Number.isFinite(quoteVolume) || quoteVolume <= 0
    ) {
      continue;
    }

    const safeOpen1h = Number.isFinite(open1h) && open1h > 0 ? open1h : 0;
    const safeOpen4h = Number.isFinite(open4h) && open4h > 0 ? open4h : 0;
    const safeHi24 = Number.isFinite(high24h) && high24h > 0 ? high24h : 0;
    const safeLo24 = Number.isFinite(low24h) && low24h > 0 ? low24h : 0;
    const safePrevHi23 = Number.isFinite(prevHi23h) && prevHi23h > 0 ? prevHi23h : 0;
    const safePrevLo23 = Number.isFinite(prevLo23h) && prevLo23h > 0 ? prevLo23h : 0;
    const safeSma24 = Number.isFinite(sma24h) && sma24h > 0 ? sma24h : 0;

    const priceChangePercent = ((lastPrice - open24h) / open24h) * 100;
    const change1hPct = safeOpen1h > 0 ? ((lastPrice - safeOpen1h) / safeOpen1h) * 100 : 0;
    const change4hPct = safeOpen4h > 0 ? ((lastPrice - safeOpen4h) / safeOpen4h) * 100 : 0;
    const range24hPct =
      safeLo24 > 0 && safeHi24 >= safeLo24
        ? ((safeHi24 - safeLo24) / safeLo24) * 100
        : 0;
    const buyRatioPct =
      (is13 || is9) && Number.isFinite(tb24h) && tb24h > 0 && quoteVolume > 0
        ? Math.min(100, Math.max(0, (tb24h / quoteVolume) * 100))
        : 50;
    const tradeCount24h = Number.isFinite(tc24h) && tc24h >= 0 ? tc24h : 0;

    const advice = computeTickerAdvice({
      lastPrice,
      change1hPct,
      change4hPct,
      change24hPct: priceChangePercent,
      buyRatioPct,
      sma24h: safeSma24,
      prevHi23h: safePrevHi23,
      prevLo23h: safePrevLo23,
    });

    const isSqueeze = range24hPct > 0 && range24hPct <= 3.8;

    out.push({
      ticker: {
        symbol,
        coin: coinFromSymbol(symbol),
        lastPrice,
        priceChangePercent,
        change1hPct,
        range24hPct,
        quoteVolume,
        buyRatioPct,
        tradeCount24h,
        isSqueeze,
        ...advice,
      },
      open24h,
      open1h: safeOpen1h,
      open4h: safeOpen4h,
      high24h: safeHi24,
      low24h: safeLo24,
      prevHi23h: safePrevHi23,
      prevLo23h: safePrevLo23,
      sma24h: safeSma24,
    });
  }
  out.sort((a, b) => b.ticker.quoteVolume - a.ticker.quoteVolume);
  return out;
}

/**
 * Parse ClickHouse 24h symbol rows (supports legacy 4-col, 9-col, and full 13-col signal format).
 */
export function parseClickHouseSymbols(rows: readonly (readonly string[])[]): ClickHouseSymbolTicker[] {
  return parseClickHouseSymbolBases(rows).map((b) => b.ticker);
}
