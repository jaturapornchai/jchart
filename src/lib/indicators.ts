// Pure TradingView indicator math, auto price-precision, and Binance klines validation/sanitization.
// Chart coordinates use JS numbers (required by lightweight-charts Canvas).

export const KLINE_INTERVALS = ["5m", "15m", "1h", "4h", "1d"] as const;
export type KlineInterval = (typeof KLINE_INTERVALS)[number];

export const MARKET_TYPES = ["um_futures", "spot", "alpha"] as const;
export type MarketType = (typeof MARKET_TYPES)[number];

/** Normalize market type against allowlist; missing/empty defaults to "um_futures", unknown returns null. */
export function normalizeMarketType(raw: unknown): MarketType | null {
  if (raw === null || raw === undefined) return "um_futures";
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "") return "um_futures";
  return (MARKET_TYPES as readonly string[]).includes(trimmed) ? (trimmed as MarketType) : null;
}

export const LRC_LENGTH_OPTIONS = ["auto", 20, 50, 100, 150, 200, 300] as const;
export type LrcLengthSetting = (typeof LRC_LENGTH_OPTIONS)[number];

const AUTO_LRC_BY_TF: Record<KlineInterval, number> = {
  "5m": 200,
  "15m": 200,
  "1h": 150,
  "4h": 200,
  "1d": 150,
};

/** Resolve LRC channel length from user setting ("auto" uses empirically best length per timeframe). */
export function resolveLrcLength(setting: LrcLengthSetting, interval: KlineInterval): number {
  if (setting === "auto") return AUTO_LRC_BY_TF[interval];
  return setting;
}

export const INTERVAL_SECONDS: Record<KlineInterval, number> = {
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
};

export interface Candle {
  time: number;     // Unix seconds UTC (strictly ascending)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  takerBuyVolume?: number;
}

export type RsiDivKind = "bull" | "bear" | "h_bull" | "h_bear";

export interface RsiDivergence {
  kind: RsiDivKind;
  startIndex: number;
  endIndex: number;
  startTime: number;
  endTime: number;
  startPrice: number;
  endPrice: number;
  startRsi: number;
  endRsi: number;
  label: string;
  labelTh: string;
}

export interface RsiDivOptions {
  pivotLeft?: number;
  pivotRight?: number;
  minBars?: number;
  maxBars?: number;
  minRsiDiff?: number;
  includeHidden?: boolean;
}

export interface LinRegChannel {
  length: number;
  upperMult: number;
  lowerMult: number;
  startIndex: number;
  endIndex: number;
  startTime: number;
  endTime: number;
  startMid: number;
  endMid: number;
  startUpper: number;
  endUpper: number;
  startLower: number;
  endLower: number;
  stdDev: number;
  slopeTv: number;
  pearsonR: number;
  r2: number;
}

const SYMBOL_RE = /^[A-Z0-9\u4e00-\u9fff][A-Z0-9_\u4e00-\u9fff]{0,23}USDT$/;
const BKK_OFFSET_S = 7 * 3600;
const MONTHS_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const p2 = (n: number) => String(n).padStart(2, "0");

/** Strict API validation: uppercase `[A-Z0-9\u4e00-\u9fff][A-Z0-9_\u4e00-\u9fff]{0,23}USDT`, null if invalid. */
export function normalizeSymbol(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toUpperCase();
  return SYMBOL_RE.test(s) ? s : null;
}

/** UI helper: "SOL" -> "SOLUSDT", "BTCUSDT" -> "BTCUSDT", invalid -> null. */
export function toUsdtSymbol(coinOrSymbol: string | null | undefined): string | null {
  if (typeof coinOrSymbol !== "string") return null;
  const s = coinOrSymbol.trim().toUpperCase();
  if (!s) return null;
  const sym = s.endsWith("USDT") ? s : `${s}USDT`;
  return SYMBOL_RE.test(sym) ? sym : null;
}

/** "SOLUSDT" -> "SOL", "BTC" -> "BTC". */
export function coinFromSymbol(symbol: string): string {
  const s = symbol.trim().toUpperCase();
  return s.endsWith("USDT") && s.length > 4 ? s.slice(0, -4) : s;
}

/** Whitelist interval; missing/empty defaults to "1h", unknown returns null (400). */
export function parseInterval(raw: string | null | undefined): KlineInterval | null {
  if (raw === null || raw === undefined || raw.trim() === "") return "1h";
  const v = raw.trim().toLowerCase();
  return (KLINE_INTERVALS as readonly string[]).includes(v) ? (v as KlineInterval) : null;
}

/** Clamp candle limit into [60, 3000], default 1500 (paginated across Binance 1500-bar pages). */
export function clampLimit(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw.trim() === "") return 1500;
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(n)) return 1500;
  return Math.min(3000, Math.max(60, n));
}

/**
 * Sanitize raw Binance `/fapi/v1/klines` JSON rows into deduplicated, strictly ascending Unix-second candles.
 * Drops malformed / non-finite / non-positive price rows safely without throwing.
 */
export function parseBinanceKlines(raw: unknown): Candle[] {
  if (!Array.isArray(raw)) return [];
  const byTime = new Map<number, Candle>();
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue;
    if (row[0] === null || row[5] === null || String(row[5]).trim() === "") continue;
    const tMs = typeof row[0] === "number" ? row[0] : Number(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    if (
      !Number.isFinite(tMs) || tMs <= 0
      || !Number.isFinite(open) || open <= 0
      || !Number.isFinite(high) || high <= 0
      || !Number.isFinite(low) || low <= 0
      || !Number.isFinite(close) || close <= 0
      || !Number.isFinite(volume) || volume < 0
      || high < low
    ) {
      continue;
    }
    const time = Math.floor(tMs / 1000);
    const candle: Candle = { time, open, high, low, close, volume };
    if (row.length >= 10 && row[9] !== null && row[9] !== undefined && String(row[9]).trim() !== "") {
      const tb = Number(row[9]);
      if (Number.isFinite(tb) && tb >= 0) {
        candle.takerBuyVolume = tb;
      }
    }
    byTime.set(time, candle);
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

/** Simple Moving Average (SMA). First `period - 1` slots are null. */
export function calcSma(values: readonly number[], period: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (!Number.isFinite(period)) return out;
  const p = Math.trunc(period);
  if (p < 1 || n < p) return out;
  for (let i = p - 1; i < n; i++) {
    let sum = 0;
    let valid = true;
    for (let j = i - p + 1; j <= i; j++) {
      const v = values[j];
      if (!Number.isFinite(v)) {
        valid = false;
        break;
      }
      sum += v;
    }
    if (valid) out[i] = sum / p;
  }
  return out;
}

/** Exponential Moving Average (TradingView standard: seeded by SMA of first `period` closes, k = 2/(p+1)). */
export function calcEma(values: readonly number[], period: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (!Number.isFinite(period)) return out;
  const p = Math.trunc(period);
  if (p < 1 || n < p) return out;
  let sum = 0;
  for (let i = 0; i < p; i++) {
    if (!Number.isFinite(values[i])) return out;
    sum += values[i];
  }
  let ema = sum / p;
  out[p - 1] = ema;
  const k = 2 / (p + 1);
  for (let i = p; i < n; i++) {
    if (!Number.isFinite(values[i])) return out;
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/** Relative Strength Index (Wilder smoothing / TradingView `ta.rma`). First `period` slots are null. */
export function calcRsi(values: readonly number[], period = 14): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (!Number.isFinite(period)) return out;
  const p = Math.trunc(period);
  if (p < 1 || n <= p) return out;
  const toRsi = (g: number, l: number) => (l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l));

  let seeded = false;
  let avgGain = 0;
  let avgLoss = 0;

  for (let i = p; i < n; i++) {
    if (!seeded) {
      let gainSum = 0;
      let lossSum = 0;
      let validSeed = Number.isFinite(values[i - p]);
      if (validSeed) {
        for (let j = i - p + 1; j <= i; j++) {
          const prev = values[j - 1];
          const cur = values[j];
          if (!Number.isFinite(cur) || !Number.isFinite(prev)) {
            validSeed = false;
            break;
          }
          const d = cur - prev;
          if (d > 0) gainSum += d;
          else if (d < 0) lossSum -= d;
        }
      }
      if (validSeed) {
        avgGain = gainSum / p;
        avgLoss = lossSum / p;
        out[i] = toRsi(avgGain, avgLoss);
        seeded = true;
      }
      continue;
    }

    const cur = values[i];
    const prev = values[i - 1];
    if (!Number.isFinite(cur) || !Number.isFinite(prev)) {
      seeded = false;
      continue;
    }
    const d = cur - prev;
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    avgGain = (avgGain * (p - 1) + g) / p;
    avgLoss = (avgLoss * (p - 1) + l) / p;
    out[i] = toRsi(avgGain, avgLoss);
  }
  return out;
}

/** Wilder's Average True Range (ATR). First `period - 1` slots are null. */
export function calcAtr(candles: readonly Candle[], period = 14): (number | null)[] {
  const n = candles.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (!Number.isFinite(period)) return out;
  const p = Math.trunc(period);
  if (p < 1 || n < p) return out;

  const tr: (number | null)[] = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    if (!Number.isFinite(c.high) || !Number.isFinite(c.low) || c.high < c.low) {
      continue;
    }
    if (i === 0) {
      tr[i] = c.high - c.low;
    } else {
      const prevClose = candles[i - 1].close;
      if (!Number.isFinite(prevClose)) continue;
      tr[i] = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
    }
  }

  let seeded = false;
  let atr = 0;
  for (let i = p - 1; i < n; i++) {
    if (!seeded) {
      let sum = 0;
      let valid = true;
      for (let j = i - p + 1; j <= i; j++) {
        const v = tr[j];
        if (v === null || !Number.isFinite(v)) {
          valid = false;
          break;
        }
        sum += v;
      }
      if (valid) {
        atr = sum / p;
        out[i] = atr;
        seeded = true;
      }
      continue;
    }

    const curTr = tr[i];
    if (curTr === null || !Number.isFinite(curTr)) {
      seeded = false;
      continue;
    }
    atr = (atr * (p - 1) + curTr) / p;
    out[i] = atr;
  }
  return out;
}

/**
 * Detect Regular & Hidden RSI Divergences using standard TradingView pivot logic.
 */
export function detectRsiDivergences(
  candles: readonly Candle[],
  rsi: readonly (number | null)[],
  opts: RsiDivOptions = {},
): RsiDivergence[] {
  const n = Math.min(candles.length, rsi.length);
  const rawLbL = opts.pivotLeft !== undefined && Number.isFinite(opts.pivotLeft) ? opts.pivotLeft : 5;
  const rawLbR = opts.pivotRight !== undefined && Number.isFinite(opts.pivotRight) ? opts.pivotRight : 5;
  const rawMinBars = opts.minBars !== undefined && Number.isFinite(opts.minBars) ? opts.minBars : 5;
  const rawMaxBars = opts.maxBars !== undefined && Number.isFinite(opts.maxBars) ? opts.maxBars : 60;
  const rawMinDiff = opts.minRsiDiff !== undefined && Number.isFinite(opts.minRsiDiff) ? opts.minRsiDiff : 1.5;

  const lbL = Math.max(1, Math.trunc(rawLbL));
  const lbR = Math.max(1, Math.trunc(rawLbR));
  const minBars = Math.max(1, Math.trunc(rawMinBars));
  const maxBars = Math.max(minBars, Math.trunc(rawMaxBars));
  const minRsiDiff = Math.max(0, rawMinDiff);
  const includeHidden = opts.includeHidden !== false;

  if (n < lbL + lbR + minBars + 1) return [];

  const pivotLows: number[] = [];
  const pivotHighs: number[] = [];

  for (let i = lbL; i <= n - 1 - lbR; i++) {
    const v = rsi[i];
    if (v === null || !Number.isFinite(v)) continue;

    let isLow = true;
    let isHigh = true;

    for (let j = i - lbL; j <= i + lbR; j++) {
      if (j === i) continue;
      const u = rsi[j];
      if (u === null || !Number.isFinite(u)) {
        isLow = false;
        isHigh = false;
        break;
      }
      if (v >= u) isLow = false;
      if (v <= u) isHigh = false;
      if (!isLow && !isHigh) break;
    }

    if (isLow) pivotLows.push(i);
    if (isHigh) pivotHighs.push(i);
  }

  const out: RsiDivergence[] = [];

  for (let k = 1; k < pivotLows.length; k++) {
    const p1 = pivotLows[k - 1];
    const p2 = pivotLows[k];
    const span = p2 - p1;
    if (span < minBars || span > maxBars) continue;
    const r1 = rsi[p1]!;
    const r2 = rsi[p2]!;
    const px1 = candles[p1].low;
    const px2 = candles[p2].low;
    if (!Number.isFinite(px1) || !Number.isFinite(px2)) continue;

    if (px2 < px1 && r2 - r1 >= minRsiDiff) {
      out.push({
        kind: "bull",
        startIndex: p1,
        endIndex: p2,
        startTime: candles[p1].time,
        endTime: candles[p2].time,
        startPrice: px1,
        endPrice: px2,
        startRsi: r1,
        endRsi: r2,
        label: "Bull",
        labelTh: "สัญญาณกลับตัวขึ้น (RSI)",
      });
    } else if (includeHidden && px2 > px1 && r1 - r2 >= minRsiDiff) {
      out.push({
        kind: "h_bull",
        startIndex: p1,
        endIndex: p2,
        startTime: candles[p1].time,
        endTime: candles[p2].time,
        startPrice: px1,
        endPrice: px2,
        startRsi: r1,
        endRsi: r2,
        label: "H.Bull",
        labelTh: "สัญญาณขาขึ้นไปต่อ (RSI)",
      });
    }
  }

  for (let k = 1; k < pivotHighs.length; k++) {
    const p1 = pivotHighs[k - 1];
    const p2 = pivotHighs[k];
    const span = p2 - p1;
    if (span < minBars || span > maxBars) continue;
    const r1 = rsi[p1]!;
    const r2 = rsi[p2]!;
    const px1 = candles[p1].high;
    const px2 = candles[p2].high;
    if (!Number.isFinite(px1) || !Number.isFinite(px2)) continue;

    if (px2 > px1 && r1 - r2 >= minRsiDiff) {
      out.push({
        kind: "bear",
        startIndex: p1,
        endIndex: p2,
        startTime: candles[p1].time,
        endTime: candles[p2].time,
        startPrice: px1,
        endPrice: px2,
        startRsi: r1,
        endRsi: r2,
        label: "Bear",
        labelTh: "สัญญาณกลับตัวลง (RSI)",
      });
    } else if (includeHidden && px2 < px1 && r2 - r1 >= minRsiDiff) {
      out.push({
        kind: "h_bear",
        startIndex: p1,
        endIndex: p2,
        startTime: candles[p1].time,
        endTime: candles[p2].time,
        startPrice: px1,
        endPrice: px2,
        startRsi: r1,
        endRsi: r2,
        label: "H.Bear",
        labelTh: "สัญญาณขาลงไปต่อ (RSI)",
      });
    }
  }

  return out.sort((a, b) => a.endTime - b.endTime || a.startTime - b.startTime);
}

/**
 * Exact TradingView Built-in Linear Regression Channel (Pine Script v5 `calcSlope` + `calcDev`).
 * Computes over the latest `length` bars (`source = close`), using sample divisor `length - 1`.
 */
export function calcLinRegChannel(
  candles: readonly Candle[],
  length = 100,
  upperMult = 2.0,
  lowerMult = 2.0,
): LinRegChannel | null {
  if (!Number.isFinite(length)) return null;
  const L = Math.trunc(length);
  if (L <= 1 || candles.length < L) return null;
  const endIndex = candles.length - 1;
  const startIndex = candles.length - L;

  let sumX = 0;
  let sumY = 0;
  let sumXSqr = 0;
  let sumXY = 0;
  for (let i = 0; i < L; i++) {
    const val = candles[endIndex - i].close;
    if (!Number.isFinite(val)) return null;
    const per = i + 1;
    sumX += per;
    sumY += val;
    sumXSqr += per * per;
    sumXY += val * per;
  }
  const denom = L * sumXSqr - sumX * sumX;
  if (denom === 0) return null;
  const slope = (L * sumXY - sumX * sumY) / denom;
  const average = sumY / L;
  const intercept = average - (slope * sumX) / L + slope;

  const periods = L - 1;
  const daY = intercept + slope * (periods / 2);
  let stdAcc = 0;
  let dsxx = 0;
  let dsyy = 0;
  let dsxy = 0;
  let valLine = intercept;
  for (let j = 0; j < L; j++) {
    const price = candles[endIndex - j].close;
    const dxt = price - average;
    const dyt = valLine - daY;
    const diff = price - valLine;
    stdAcc += diff * diff;
    dsxx += dxt * dxt;
    dsyy += dyt * dyt;
    dsxy += dxt * dyt;
    valLine += slope;
  }
  const stdDev = Math.sqrt(stdAcc / periods);
  const rawMag = dsxx <= 0 || dsyy <= 0 ? 0 : Math.min(1, Math.max(-1, dsxy / Math.sqrt(dsxx * dsyy)));
  // slope is computed backwards in time (j = 0 at endIndex, j = L-1 at startIndex),
  // so slope < 0 means an uptrend (positive time-vs-price correlation) and slope > 0 means a downtrend.
  const pearsonR = slope === 0 ? 0 : slope < 0 ? Math.abs(rawMag) : -Math.abs(rawMag);
  const endMid = intercept;
  const startMid = intercept + slope * periods;

  return {
    length: L,
    upperMult,
    lowerMult,
    startIndex,
    endIndex,
    startTime: candles[startIndex].time,
    endTime: candles[endIndex].time,
    startMid,
    endMid,
    startUpper: startMid + upperMult * stdDev,
    endUpper: endMid + upperMult * stdDev,
    startLower: startMid - lowerMult * stdDev,
    endLower: endMid - lowerMult * stdDev,
    stdDev,
    slopeTv: slope,
    pearsonR,
    r2: pearsonR * pearsonR,
  };
}

function observedDecimals(v: number): number {
  const s = v.toFixed(8).replace(/0+$/, "");
  const dot = s.indexOf(".");
  return dot < 0 ? 0 : s.length - dot - 1;
}

/**
 * Automatic price precision & minMove for lightweight-charts axis/crosshair.
 */
export function calcPricePrecision(prices: readonly number[]): { precision: number; minMove: number } {
  const valid = prices.filter((v) => Number.isFinite(v) && v > 0);
  if (valid.length === 0) return { precision: 2, minMove: 0.01 };
  const ref = valid[valid.length - 1];
  let floor = 2;
  if (ref < 0.0001) floor = 8;
  else if (ref < 0.001) floor = 7;
  else if (ref < 0.01) floor = 6;
  else if (ref < 0.1) floor = 5;
  else if (ref < 10) floor = 4;
  else if (ref < 100) floor = 3;
  else floor = 2;

  let maxObs = 0;
  const start = Math.max(0, valid.length - 60);
  for (let i = start; i < valid.length; i++) {
    const d = observedDecimals(valid[i]);
    if (d > maxObs) maxObs = d;
  }
  const precision = Math.min(8, Math.max(floor, maxObs));
  const minMove = Number((10 ** -precision).toFixed(precision));
  return { precision, minMove };
}

/** Format chart price with adaptive grouping (commas for >= 1000) and exact decimal places. */
export function formatChartPrice(v: number | null | undefined, precision: number): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "-";
  const p = Number.isFinite(precision) ? Math.min(8, Math.max(0, Math.trunc(precision))) : 2;
  const factor = 10 ** p;
  const roundedAbs = Math.round(Math.abs(v) * factor) / factor;
  if (roundedAbs >= 1000) {
    return v.toLocaleString("en-US", { minimumFractionDigits: p, maximumFractionDigits: p });
  }
  return v.toFixed(p);
}

/** Compact volume formatter (K / M / B). */
export function formatVolume(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "-";
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return v.toFixed(2);
}

/** Parse a display price string ("0.092885", "89,450.20") into a finite positive number for Canvas price lines. */
export function parseChartPrice(s: string | null | undefined): number | null {
  if (!s) return null;
  const cleaned = s.trim().replace(/,/g, "");
  if (!cleaned || cleaned === "-") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Extract entry price (left of "→") from a formatted "entry → mark" cell string. */
export function extractEntryPrice(rangeStr: string | null | undefined): number | null {
  if (!rangeStr) return null;
  const i = rangeStr.indexOf("→");
  return parseChartPrice(i >= 0 ? rangeStr.slice(0, i) : rangeStr);
}

/** Format Unix seconds as Thai time (Asia/Bangkok = UTC+7) for crosshair tooltip: "26 พ.ย. 13:45". */
export function bkkCrosshairTime(unixSec: number): string {
  const d = new Date((unixSec + BKK_OFFSET_S) * 1000);
  return `${d.getUTCDate()} ${MONTHS_TH[d.getUTCMonth()]} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

/** Format Unix seconds for the bottom time axis in Asia/Bangkok (UTC+7). */
export function bkkTickLabel(unixSec: number, isDayOrAbove: boolean): string {
  const d = new Date((unixSec + BKK_OFFSET_S) * 1000);
  if (isDayOrAbove) return `${d.getUTCDate()} ${MONTHS_TH[d.getUTCMonth()]}`;
  return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

/** Human-readable Thai duration for a forecast horizon of `bars` candles at `interval`. */
export function formatHorizonDurationTh(interval: KlineInterval, bars: number): string {
  const totalMinutes = Math.round((INTERVAL_SECONDS[interval] * bars) / 60);
  if (totalMinutes < 60) return `${totalMinutes} นาที`;
  if (totalMinutes <= 1440) {
    const hrs = totalMinutes / 60;
    return `${Number.isInteger(hrs) ? hrs : hrs.toFixed(1)} ชม.`;
  }
  const days = totalMinutes / 1440;
  return `${Number.isInteger(days) ? days : days.toFixed(1)} วัน`;
}

export type BreakoutKind = "breakout" | "breakdown";

export interface BreakoutSignal {
  kind: BreakoutKind;
  index: number;
  time: number;
  price: number;
  level: number;
  volRatio: number;
  strong: boolean;
  label: string;
  labelTh: string;
}

export interface BreakoutResult {
  lookback: number;
  upper: (number | null)[];
  lower: (number | null)[];
  signals: BreakoutSignal[];
}

export interface BreakoutOptions {
  lookback?: number;
  minGap?: number;
  strongVolRatio?: number;
}

/**
 * Zero-lookahead Donchian Breakout / Breakdown detector with volume confirmation and cooldown.
 */
export function detectBreakouts(candles: readonly Candle[], opts: BreakoutOptions = {}): BreakoutResult {
  const n = candles.length;
  const lookback = Math.max(5, Math.trunc(opts.lookback ?? 20));
  const minGap = Math.max(1, Math.trunc(opts.minGap ?? 6));
  const strongVolRatio = Math.max(1, opts.strongVolRatio ?? 1.5);

  const upper: (number | null)[] = new Array(n).fill(null);
  const lower: (number | null)[] = new Array(n).fill(null);
  const signals: BreakoutSignal[] = [];

  if (n <= lookback) {
    return { lookback, upper, lower, signals };
  }

  let lastBoIdx = -Infinity;
  let lastBdIdx = -Infinity;
  let prevWasBo = false;
  let prevWasBd = false;

  for (let i = lookback; i < n; i++) {
    let prevHigh = -Infinity;
    let prevLow = Infinity;
    let volSum = 0;
    let hasFiniteRange = true;
    for (let j = i - lookback; j < i; j++) {
      const c = candles[j];
      if (!Number.isFinite(c.high) || !Number.isFinite(c.low) || c.high < c.low) {
        hasFiniteRange = false;
        break;
      }
      if (c.high > prevHigh) prevHigh = c.high;
      if (c.low < prevLow) prevLow = c.low;
      if (Number.isFinite(c.volume) && c.volume > 0) volSum += c.volume;
    }

    const cur = candles[i];
    if (!hasFiniteRange || !Number.isFinite(prevHigh) || !Number.isFinite(prevLow) || !Number.isFinite(cur.close)) {
      prevWasBo = false;
      prevWasBd = false;
      continue;
    }

    upper[i] = prevHigh;
    lower[i] = prevLow;

    const avgVol = volSum / lookback;
    const curVol = Number.isFinite(cur.volume) && cur.volume > 0 ? cur.volume : 0;
    const volRatio = avgVol > 0 ? curVol / avgVol : 0;
    const strong = curVol > 0 && avgVol > 0 && volRatio >= strongVolRatio;

    const isBo = cur.close > prevHigh;
    const isBd = cur.close < prevLow;

    if (isBo && !prevWasBo && i - lastBoIdx >= minGap) {
      signals.push({
        kind: "breakout",
        index: i,
        time: cur.time,
        price: cur.close,
        level: prevHigh,
        volRatio,
        strong,
        label: strong ? "BO+" : "BO",
        labelTh: strong ? "ทะลุแนวต้านแรง (วอลุ่มสูง)" : "ทะลุแนวต้าน",
      });
      lastBoIdx = i;
    } else if (isBd && !prevWasBd && i - lastBdIdx >= minGap) {
      signals.push({
        kind: "breakdown",
        index: i,
        time: cur.time,
        price: cur.close,
        level: prevLow,
        volRatio,
        strong,
        label: strong ? "BD+" : "BD",
        labelTh: strong ? "หลุดแนวรับแรง (วอลุ่มสูง)" : "หลุดแนวรับ",
      });
      lastBdIdx = i;
    }

    prevWasBo = isBo;
    prevWasBd = isBd;
  }

  return { lookback, upper, lower, signals };
}
