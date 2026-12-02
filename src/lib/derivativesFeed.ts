import { normalizeSymbol } from "./indicators.ts";
import { getSharedRedisCache } from "./redisCache.ts";
import { getCachedSymbolsSnapshot } from "./symbolsFeed.ts";

export interface BulkFundingEntry {
  symbol: string;
  fundingRatePct: number;
  dailyFundingPct: number;
  nextFundingTimeMs: number;
  fundingIntervalHours: number;
  markPrice: number;
  indexPrice: number;
  basisPct: number;
}

export interface BulkFundingSnapshot {
  updatedAt: number;
  entries: ReadonlyMap<string, BulkFundingEntry>;
}

export type OiSignalCode =
  | "long_buildup"
  | "short_squeeze"
  | "short_buildup"
  | "long_unwind"
  | "neutral";

export interface SymbolDerivatives {
  symbol: string;
  funding: BulkFundingEntry | null;
  oiContracts: number | null;
  oiUsd: number | null;
  oiChange1hPct: number | null;
  oiChange24hPct: number | null;
  oiSignal: OiSignalCode | null;
  oiSignalTh: string | null;
  globalLongPct: number | null;
  globalShortPct: number | null;
  globalLsRatio: number | null;
  topLongShortRatio: number | null;
  updatedAt: number;
}

export type MarketRegimeCode = "bull_strong" | "bull" | "caution" | "bear";

export interface MarketRegimeSnapshot {
  btcUp1h: boolean;
  btcAboveSma20: boolean;
  btcUnderSma200: boolean;
  breadthPct: number;
  upCount: number;
  totalCount: number;
  regimeCode: MarketRegimeCode;
  labelTh: string;
  allowLong: boolean;
  allowShort: boolean;
}

export interface OiHistPoint {
  timestampMs: number;
  sumOpenInterest: number;
  sumOpenInterestValue: number;
}

export interface LongShortPoint {
  timestampMs: number;
  longPct: number;
  shortPct: number;
  ratio: number;
}

export const BULK_FUNDING_FRESH_TTL_MS = 15_000;
export const BULK_FUNDING_STALE_TTL_MS = 180_000;
export const DERIVATIVES_SYMBOL_TTL_MS = 20_000;
export const DERIVATIVES_LRU_MAX = 120;
export const REDIS_BULK_FUNDING_KEY = "jc:deriv:bulk:v1";
export const REDIS_BULK_FUNDING_TTL_SEC = 180;
export const REDIS_SYMBOL_DERIVATIVES_TTL_SEC = 60;

export type DerivativesCacheTier = "L1" | "L2-REDIS" | "ORIGIN" | "BYPASS";

interface RedisBulkFundingPayload {
  updatedAt: number;
  entries: [string, BulkFundingEntry][];
}

function redisSymbolDerivativesKey(symbol: string): string {
  return `jc:deriv:sym:v1:${symbol}`;
}

const DEFAULT_PREMIUM_INDEX_URL = "https://fapi.binance.com/fapi/v1/premiumIndex";
const DEFAULT_FUNDING_INFO_URL = "https://fapi.binance.com/fapi/v1/fundingInfo";
const DEFAULT_FAPI_BASE_URL = "https://fapi.binance.com";

interface CachedSymbolEntry {
  updatedAt: number;
  data: SymbolDerivatives;
}

const globalDerivStore = globalThis as typeof globalThis & {
  __jcBulkFundingSnapshot?: BulkFundingSnapshot | null;
  __jcBulkFundingInflight?: Promise<ReadonlyMap<string, BulkFundingEntry>> | null;
  __jcSymbolDerivativesLru?: Map<string, CachedSymbolEntry>;
  __jcSymbolDerivativesInflight?: Map<string, Promise<SymbolDerivatives>>;
};

function getSymbolLru(): Map<string, CachedSymbolEntry> {
  if (!globalDerivStore.__jcSymbolDerivativesLru) {
    globalDerivStore.__jcSymbolDerivativesLru = new Map();
  }
  return globalDerivStore.__jcSymbolDerivativesLru;
}

function getSymbolInflight(): Map<string, Promise<SymbolDerivatives>> {
  if (!globalDerivStore.__jcSymbolDerivativesInflight) {
    globalDerivStore.__jcSymbolDerivativesInflight = new Map();
  }
  return globalDerivStore.__jcSymbolDerivativesInflight;
}

function normalizeFundingIntervalHours(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  return n === 1 || n === 4 || n === 8 ? n : 8;
}

/** Parse futures funding-interval metadata into a symbol -> intervalHours (1 | 4 | 8) map. */
export function parseFundingInfoPayload(raw: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const symbol = normalizeSymbol(typeof rec.symbol === "string" ? rec.symbol : "");
    if (!symbol) continue;
    out.set(symbol, normalizeFundingIntervalHours(rec.fundingIntervalHours));
  }
  return out;
}

/** Parse futures premium-index array + interval-hours map into normalized BulkFundingEntry records. */
export function parsePremiumIndexPayload(
  raw: unknown,
  intervalHoursMap?: ReadonlyMap<string, number>,
): Map<string, BulkFundingEntry> {
  const out = new Map<string, BulkFundingEntry>();
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const symbol = normalizeSymbol(typeof rec.symbol === "string" ? rec.symbol : "");
    if (!symbol) continue;

    if (rec.lastFundingRate === null || rec.lastFundingRate === undefined || rec.lastFundingRate === "") {
      continue;
    }
    const rawRate = Number(rec.lastFundingRate);
    if (!Number.isFinite(rawRate)) continue;

    const fundingIntervalHours = normalizeFundingIntervalHours(intervalHoursMap?.get(symbol));
    const fundingRatePct = rawRate * 100;
    const dailyFundingPct = fundingRatePct * (24 / fundingIntervalHours);

    const rawNextMs = Number(rec.nextFundingTime);
    const nextFundingTimeMs = Number.isFinite(rawNextMs) && rawNextMs > 0 ? Math.trunc(rawNextMs) : 0;

    const rawMark = Number(rec.markPrice);
    const markPrice = Number.isFinite(rawMark) && rawMark > 0 ? rawMark : 0;

    const rawIndex = Number(rec.indexPrice);
    const indexPrice = Number.isFinite(rawIndex) && rawIndex > 0 ? rawIndex : 0;

    const basisPct =
      markPrice > 0 && indexPrice > 0
        ? ((markPrice - indexPrice) / indexPrice) * 100
        : 0;

    out.set(symbol, {
      symbol,
      fundingRatePct,
      dailyFundingPct,
      nextFundingTimeMs,
      fundingIntervalHours,
      markPrice,
      indexPrice,
      basisPct,
    });
  }
  return out;
}

/** Parse futures open-interest snapshot `{ openInterest }` safely. */
export function parseOpenInterestPayload(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  if (rec.openInterest === null || rec.openInterest === undefined || rec.openInterest === "") {
    return null;
  }
  const oi = Number(rec.openInterest);
  return Number.isFinite(oi) && oi >= 0 ? oi : null;
}

/** Parse hourly open-interest history rows into chronologically ascending, deduplicated points. */
export function parseOpenInterestHistPayload(raw: unknown): OiHistPoint[] {
  if (!Array.isArray(raw)) return [];
  const byTs = new Map<number, OiHistPoint>();
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    if (rec.sumOpenInterest === null || rec.sumOpenInterest === undefined || String(rec.sumOpenInterest).trim() === "") continue;
    const sumOpenInterest = Number(rec.sumOpenInterest);
    const sumOpenInterestValue =
      rec.sumOpenInterestValue === null || rec.sumOpenInterestValue === undefined || String(rec.sumOpenInterestValue).trim() === ""
        ? 0
        : Number(rec.sumOpenInterestValue);
    const ts = Number(rec.timestamp);
    if (!Number.isFinite(sumOpenInterest) || sumOpenInterest <= 0 || !Number.isFinite(ts) || ts <= 0) continue;
    const timestampMs = Math.trunc(ts);
    byTs.set(timestampMs, {
      timestampMs,
      sumOpenInterest,
      sumOpenInterestValue:
        Number.isFinite(sumOpenInterestValue) && sumOpenInterestValue > 0 ? sumOpenInterestValue : 0,
    });
  }
  return Array.from(byTs.values()).sort((a, b) => a.timestampMs - b.timestampMs);
}

/** Parse long/short account or top-trader position ratio history rows (sorted ascending, deduped). */
export function parseLongShortRatioPayload(raw: unknown): LongShortPoint[] {
  if (!Array.isArray(raw)) return [];
  const hasScalar = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";
  const byTs = new Map<number, LongShortPoint>();
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const ratio = hasScalar(rec.longShortRatio) ? Number(rec.longShortRatio) : Number.NaN;
    const longAcc = hasScalar(rec.longAccount) ? Number(rec.longAccount) : Number.NaN;
    const shortAcc = hasScalar(rec.shortAccount) ? Number(rec.shortAccount) : Number.NaN;
    const ts = Number(rec.timestamp);
    if (!Number.isFinite(ts) || ts <= 0) continue;
    if (!Number.isFinite(ratio) && (!Number.isFinite(longAcc) || !Number.isFinite(shortAcc))) {
      continue;
    }
    const longPct = Number.isFinite(longAcc) && longAcc >= 0 ? longAcc * 100 : 0;
    const shortPct = Number.isFinite(shortAcc) && shortAcc >= 0 ? shortAcc * 100 : 0;
    const timestampMs = Math.trunc(ts);
    byTs.set(timestampMs, {
      timestampMs,
      longPct,
      shortPct,
      ratio: Number.isFinite(ratio) && ratio >= 0 ? ratio : 0,
    });
  }
  return Array.from(byTs.values()).sort((a, b) => a.timestampMs - b.timestampMs);
}

/**
 * Classify 1H Open Interest change combined with 1H price direction into Thai telemetry signal.
 */
export function classifyOiSignal(
  oiChangePct: number | null,
  priceChangePct: number | null,
): { oiSignal: OiSignalCode | null; oiSignalTh: string | null } {
  if (
    oiChangePct === null
    || priceChangePct === null
    || !Number.isFinite(oiChangePct)
    || !Number.isFinite(priceChangePct)
  ) {
    return { oiSignal: null, oiSignalTh: null };
  }
  if (Math.abs(oiChangePct) < 0.05) {
    return { oiSignal: "neutral", oiSignalTh: "OI ทรงตัว" };
  }
  if (oiChangePct > 0) {
    return priceChangePct >= 0
      ? { oiSignal: "long_buildup", oiSignalTh: "แรงซื้อดัน OI" }
      : { oiSignal: "short_buildup", oiSignalTh: "กด Short เปิดใหม่" };
  }
  return priceChangePct > 0
    ? { oiSignal: "short_squeeze", oiSignalTh: "Short Squeeze" }
    : { oiSignal: "long_unwind", oiSignalTh: "ปิดทำกำไร/ลด OI" };
}

/**
 * Derive 1H & 24H OI changes and signal classification from hourly OI history + optional 1H price delta.
 */
export function computeOiMetrics(
  hist: readonly OiHistPoint[],
  liveOiContracts: number | null,
  markPrice: number | null,
  priceChange1hPct: number | null,
): {
  oiContracts: number | null;
  oiUsd: number | null;
  oiChange1hPct: number | null;
  oiChange24hPct: number | null;
  oiSignal: OiSignalCode | null;
  oiSignalTh: string | null;
} {
  const latestHist = hist.length > 0 ? hist[hist.length - 1] : null;
  const oiContracts =
    liveOiContracts !== null && Number.isFinite(liveOiContracts) && liveOiContracts >= 0
      ? liveOiContracts
      : latestHist
        ? latestHist.sumOpenInterest
        : null;

  let oiUsd: number | null = null;
  if (oiContracts !== null && markPrice !== null && Number.isFinite(markPrice) && markPrice > 0) {
    oiUsd = oiContracts * markPrice;
  } else if (latestHist && latestHist.sumOpenInterestValue > 0) {
    oiUsd = latestHist.sumOpenInterestValue;
  }

  let oiChange1hPct: number | null = null;
  let derivedPrice1hPct: number | null = priceChange1hPct;
  if (hist.length >= 2) {
    const cur = hist[hist.length - 1];
    const prev1h = hist[hist.length - 2];
    const hasTs1h = cur.timestampMs > 0 && prev1h.timestampMs > 0;
    const dt1h = cur.timestampMs - prev1h.timestampMs;
    const validSpan1h = !hasTs1h || (dt1h >= 30 * 60_000 && dt1h <= 2 * 3600_000);
    if (validSpan1h && prev1h.sumOpenInterest > 0) {
      oiChange1hPct = ((cur.sumOpenInterest - prev1h.sumOpenInterest) / prev1h.sumOpenInterest) * 100;
    }
    if (
      validSpan1h
      && (derivedPrice1hPct === null || !Number.isFinite(derivedPrice1hPct))
      && cur.sumOpenInterestValue > 0
      && prev1h.sumOpenInterestValue > 0
      && cur.sumOpenInterest > 0
      && prev1h.sumOpenInterest > 0
    ) {
      const curPx = cur.sumOpenInterestValue / cur.sumOpenInterest;
      const prevPx = prev1h.sumOpenInterestValue / prev1h.sumOpenInterest;
      if (prevPx > 0) {
        derivedPrice1hPct = ((curPx - prevPx) / prevPx) * 100;
      }
    }
  }

  let oiChange24hPct: number | null = null;
  if (hist.length >= 25) {
    const cur = hist[hist.length - 1];
    let anchor24h: OiHistPoint | null = hist[hist.length - 25];
    if (cur.timestampMs > 0) {
      const targetTs = cur.timestampMs - 24 * 3600_000;
      let bestDist = Infinity;
      let bestPt: OiHistPoint | null = null;
      for (let i = 0; i < hist.length - 1; i++) {
        const pt = hist[i];
        if (pt.timestampMs <= 0) continue;
        const dt = cur.timestampMs - pt.timestampMs;
        if (dt >= 22 * 3600_000 && dt <= 26 * 3600_000) {
          const dist = Math.abs(pt.timestampMs - targetTs);
          if (dist < bestDist) {
            bestDist = dist;
            bestPt = pt;
          }
        }
      }
      anchor24h = bestPt;
    }
    if (anchor24h && anchor24h.sumOpenInterest > 0) {
      oiChange24hPct = ((cur.sumOpenInterest - anchor24h.sumOpenInterest) / anchor24h.sumOpenInterest) * 100;
    }
  }

  const { oiSignal, oiSignalTh } = classifyOiSignal(oiChange1hPct, derivedPrice1hPct);
  return {
    oiContracts,
    oiUsd,
    oiChange1hPct,
    oiChange24hPct,
    oiSignal,
    oiSignalTh,
  };
}

function calcEma(xs: readonly number[], period: number): number | null {
  if (xs.length < period || period <= 0) return null;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += xs[i];
  }
  let val = sum / period;
  for (let i = period; i < xs.length; i++) {
    val = xs[i] * k + val * (1 - k);
  }
  return Number.isFinite(val) ? val : null;
}

function calcMeanTail(xs: readonly number[], count: number): number | null {
  if (xs.length < count || count <= 0) return null;
  let sum = 0;
  for (let i = xs.length - count; i < xs.length; i++) {
    sum += xs[i];
  }
  const avg = sum / count;
  return Number.isFinite(avg) ? avg : null;
}

/**
 * Compute real-time Market Regime from BTC 1H closes, BTC 1D closes, and 24h market breadth.
 */
export function computeMarketRegime(
  btcHourlyCloses: readonly number[],
  btcDailyCloses: readonly number[],
  symbols: readonly { priceChangePercent?: number | null }[],
): MarketRegimeSnapshot {
  const hc = btcHourlyCloses.filter((n) => Number.isFinite(n) && n > 0);
  const dc = btcDailyCloses.filter((n) => Number.isFinite(n) && n > 0);

  let upCount = 0;
  let totalCount = 0;
  for (const s of symbols) {
    const chg = s.priceChangePercent;
    if (typeof chg === "number" && Number.isFinite(chg)) {
      totalCount++;
      if (chg > 0) upCount++;
    }
  }
  const breadth = totalCount > 0 ? upCount / totalCount : 0;
  const breadthPct = Math.round(breadth * 1000) / 10;

  let btcAboveSma20 = true;
  if (dc.length >= 20) {
    const sma20 = calcMeanTail(dc, 20);
    const lastD = dc[dc.length - 1];
    const lastH = hc.length > 0 ? hc[hc.length - 1] : null;
    btcAboveSma20 = sma20 !== null && lastD > sma20 && (lastH === null || lastH > sma20);
  } else if (hc.length >= 168) {
    const sma168 = calcMeanTail(hc, 168);
    btcAboveSma20 = sma168 !== null && hc[hc.length - 1] > sma168;
  }

  const sma200 = calcMeanTail(dc, 200);
  const btcUnderSma200 = sma200 !== null && dc[dc.length - 1] < sma200;

  if (hc.length === 0) {
    if (btcUnderSma200) {
      return {
        btcUp1h: false,
        btcAboveSma20,
        btcUnderSma200: true,
        breadthPct,
        upCount,
        totalCount,
        regimeCode: "caution",
        labelTh: `BTC ปิดรายวันต่ำกว่า SMA200 (ตลาดบวก ${Math.round(breadth * 100)}%) — พักเปิด SHORT ใหม่`,
        allowLong: false,
        allowShort: false,
      };
    }
    return {
      btcUp1h: false,
      btcAboveSma20,
      btcUnderSma200,
      breadthPct,
      upCount,
      totalCount,
      regimeCode: "bear",
      labelTh: "ขาลง/พักตัว (เน้นเปิด SHORT)",
      allowLong: false,
      allowShort: true,
    };
  }

  const e21 = calcEma(hc, 21);
  const e50 = calcEma(hc, 50);
  const lastH = hc[hc.length - 1];
  const upFast = e21 !== null && e50 !== null && lastH > e21 && e21 > e50;
  const btcUp1h = upFast && btcAboveSma20;

  const allowLong = btcUp1h && breadth >= 0.5;
  const allowShortRaw = !(upFast && breadth > 0.55);
  const allowShort = allowShortRaw && !btcUnderSma200;

  const pctStr = `${Math.round(breadth * 100)}%`;
  let regimeCode: MarketRegimeCode;
  let labelTh: string;

  if (allowLong && !allowShort) {
    regimeCode = "bull_strong";
    labelTh = btcUnderSma200
      ? `ตลาดขาขึ้น (BTC 1H EMA21>50 · ตลาดบวก ${pctStr}) — เปิด LONG / พักเปิด SHORT (ต่ำกว่า SMA200)`
      : `ตลาดขาขึ้นแข็งแกร่ง (BTC 1H EMA21>50 · ตลาดบวก ${pctStr}) — เปิด LONG / พักเปิด SHORT ใหม่`;
  } else if (allowLong) {
    regimeCode = "bull";
    labelTh = `ตลาดขาขึ้น (BTC 1H EMA21>50 · ตลาดบวก ${pctStr}) — เปิดได้ทั้ง LONG และ SHORT ตามเทรนด์`;
  } else if (!allowShortRaw || btcUnderSma200) {
    regimeCode = "caution";
    labelTh = btcUnderSma200
      ? `BTC ปิดรายวันต่ำกว่า SMA200 (ตลาดบวก ${pctStr}) — พักเปิด SHORT ใหม่`
      : `BTC 1H ขาขึ้นแต่ Daily ต่ำกว่า SMA20 (ตลาดบวก ${pctStr}) — พักเปิดทั้ง LONG และ SHORT ใหม่`;
  } else {
    regimeCode = "bear";
    const btcTh = upFast ? "BTC 1H ขาขึ้น" : "BTC 1H พักตัว/ขาลง";
    labelTh = `ตลาดขาลง/พักตัว (${btcTh} · ตลาดบวก ${pctStr}) — เปิด SHORT / งดเปิด LONG ใหม่`;
  }

  return {
    btcUp1h,
    btcAboveSma20,
    btcUnderSma200,
    breadthPct,
    upCount,
    totalCount,
    regimeCode,
    labelTh,
    allowLong,
    allowShort,
  };
}

/** Return the shared in-memory bulk funding map without network I/O (null if empty or expired past stale TTL). */
export function getCachedBulkFunding(): ReadonlyMap<string, BulkFundingEntry> | null {
  const snap = globalDerivStore.__jcBulkFundingSnapshot ?? null;
  if (!snap) return null;
  if (Date.now() - snap.updatedAt > BULK_FUNDING_STALE_TTL_MS) {
    return null;
  }
  return snap.entries;
}

/** Return the shared bulk funding snapshot metadata if present in memory. */
export function getCachedBulkFundingSnapshot(): BulkFundingSnapshot | null {
  return globalDerivStore.__jcBulkFundingSnapshot ?? null;
}

async function fetchJsonSafe(url: string, timeoutMs = 4_500): Promise<unknown> {
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return null;
  return res.json();
}

/**
 * Refresh bulk perpetual funding rates and interval metadata with single-flight coalescing.
 * Never throws; falls back to last cached map or empty map on upstream errors.
 */
export async function refreshBulkFunding(): Promise<ReadonlyMap<string, BulkFundingEntry>> {
  if (globalDerivStore.__jcBulkFundingInflight) {
    return globalDerivStore.__jcBulkFundingInflight;
  }

  const job = (async (): Promise<ReadonlyMap<string, BulkFundingEntry>> => {
    try {
      const premiumUrl = process.env.FUNDING_PREMIUM_URL?.trim() || DEFAULT_PREMIUM_INDEX_URL;
      const infoUrl = process.env.FUNDING_INFO_URL?.trim() || DEFAULT_FUNDING_INFO_URL;
      const [premiumRes, infoRes] = await Promise.allSettled([
        fetchJsonSafe(premiumUrl, 5_000),
        fetchJsonSafe(infoUrl, 5_000),
      ]);

      const infoRaw = infoRes.status === "fulfilled" ? infoRes.value : null;
      const premiumRaw = premiumRes.status === "fulfilled" ? premiumRes.value : null;

      const intervalMap = parseFundingInfoPayload(infoRaw);
      const parsed = parsePremiumIndexPayload(premiumRaw, intervalMap);
      if (parsed.size > 0) {
        const snapshot: BulkFundingSnapshot = { updatedAt: Date.now(), entries: parsed };
        globalDerivStore.__jcBulkFundingSnapshot = snapshot;
        void getSharedRedisCache()
          .setJson(
            REDIS_BULK_FUNDING_KEY,
            { updatedAt: snapshot.updatedAt, entries: Array.from(parsed.entries()) } satisfies RedisBulkFundingPayload,
            REDIS_BULK_FUNDING_TTL_SEC,
          )
          .catch(() => {});
        return parsed;
      }
      return globalDerivStore.__jcBulkFundingSnapshot?.entries ?? new Map();
    } catch {
      return globalDerivStore.__jcBulkFundingSnapshot?.entries ?? new Map();
    }
  })();

  globalDerivStore.__jcBulkFundingInflight = job;
  try {
    return await job;
  } finally {
    globalDerivStore.__jcBulkFundingInflight = null;
  }
}

/** Hydrate the in-memory bulk funding snapshot from Redis (null on miss/expired/invalid or when L1 already has one). */
async function hydrateBulkFundingFromRedis(now: number): Promise<BulkFundingSnapshot | null> {
  const payload = await getSharedRedisCache().getJson<RedisBulkFundingPayload>(REDIS_BULK_FUNDING_KEY);
  if (!payload || typeof payload.updatedAt !== "number" || !Array.isArray(payload.entries) || payload.entries.length === 0) {
    return null;
  }
  if (now - payload.updatedAt >= BULK_FUNDING_STALE_TTL_MS) return null;
  const snapshot: BulkFundingSnapshot = { updatedAt: payload.updatedAt, entries: new Map(payload.entries) };
  globalDerivStore.__jcBulkFundingSnapshot ??= snapshot;
  return globalDerivStore.__jcBulkFundingSnapshot;
}

/** Get bulk funding snapshot with SWR semantics (15s fresh, 180s stale) over L1 memory → L2 Redis → origin. */
export async function getBulkFundingSnapshot(
  opts: { force?: boolean } = {},
): Promise<{ snapshot: BulkFundingSnapshot; cacheStatus: "HIT" | "STALE" | "MISS"; tier: DerivativesCacheTier }> {
  const cached = globalDerivStore.__jcBulkFundingSnapshot ?? null;
  const now = Date.now();
  if (!opts.force && cached) {
    const age = Math.max(0, now - cached.updatedAt);
    if (age < BULK_FUNDING_FRESH_TTL_MS) {
      return { snapshot: cached, cacheStatus: "HIT", tier: "L1" };
    }
    if (age < BULK_FUNDING_STALE_TTL_MS) {
      void refreshBulkFunding().catch(() => {});
      return { snapshot: cached, cacheStatus: "STALE", tier: "L1" };
    }
  }

  if (!opts.force && !cached) {
    const l2 = await hydrateBulkFundingFromRedis(now);
    if (l2) {
      const age = Math.max(0, now - l2.updatedAt);
      if (age >= BULK_FUNDING_FRESH_TTL_MS) {
        void refreshBulkFunding().catch(() => {});
      }
      return { snapshot: l2, cacheStatus: age < BULK_FUNDING_FRESH_TTL_MS ? "HIT" : "STALE", tier: "L2-REDIS" };
    }
  }

  const entries = await refreshBulkFunding();
  const next = globalDerivStore.__jcBulkFundingSnapshot ?? { updatedAt: now, entries };
  return { snapshot: next, cacheStatus: "MISS", tier: opts.force ? "BYPASS" : "ORIGIN" };
}

function writeSymbolLru(symbol: string, entry: CachedSymbolEntry): void {
  const lru = getSymbolLru();
  if (lru.has(symbol)) {
    lru.delete(symbol);
  } else if (lru.size >= DERIVATIVES_LRU_MAX) {
    const oldest = lru.keys().next().value;
    if (oldest !== undefined) {
      lru.delete(oldest);
    }
  }
  lru.set(symbol, entry);
}

/**
 * Fetch per-symbol derivatives telemetry (Funding, OI, OI 1H/24H changes, Global L/S, Top L/S)
 * with a 20s 120-entry LRU cache and single-flight request coalescing.
 * Gracefully degrades missing upstream endpoints to null metrics without throwing.
 */
export async function getSymbolDerivatives(
  rawSymbol: string,
  opts: { force?: boolean; priceChange1hPct?: number | null } = {},
): Promise<SymbolDerivatives> {
  return (await getSymbolDerivativesWithTier(rawSymbol, opts)).data;
}

/** Same as `getSymbolDerivatives` but also reports which cache tier served the result (L1 → L2 Redis → origin). */
export async function getSymbolDerivativesWithTier(
  rawSymbol: string,
  opts: { force?: boolean; priceChange1hPct?: number | null } = {},
): Promise<{ data: SymbolDerivatives; tier: DerivativesCacheTier }> {
  const symbol = normalizeSymbol(rawSymbol);
  const now = Date.now();
  if (!symbol) {
    const empty: SymbolDerivatives = {
      symbol: rawSymbol.trim().toUpperCase(),
      funding: null,
      oiContracts: null,
      oiUsd: null,
      oiChange1hPct: null,
      oiChange24hPct: null,
      oiSignal: null,
      oiSignalTh: null,
      globalLongPct: null,
      globalShortPct: null,
      globalLsRatio: null,
      topLongShortRatio: null,
      updatedAt: now,
    };
    return { data: empty, tier: "ORIGIN" };
  }

  const lru = getSymbolLru();
  const cached = lru.get(symbol);
  if (!opts.force && cached && now - cached.updatedAt < DERIVATIVES_SYMBOL_TTL_MS) {
    writeSymbolLru(symbol, cached);
    return { data: cached.data, tier: "L1" };
  }

  const inflightMap = getSymbolInflight();
  const inflight = inflightMap.get(symbol);
  if (!opts.force && inflight) {
    return { data: await inflight, tier: "L1" };
  }

  if (!opts.force) {
    const redisEntry = await getSharedRedisCache().getJson<SymbolDerivatives>(redisSymbolDerivativesKey(symbol));
    if (redisEntry && redisEntry.symbol === symbol && typeof redisEntry.updatedAt === "number") {
      const redisAgeMs = Math.max(0, now - redisEntry.updatedAt);
      if (redisAgeMs < REDIS_SYMBOL_DERIVATIVES_TTL_SEC * 1000) {
        writeSymbolLru(symbol, { updatedAt: redisEntry.updatedAt, data: redisEntry });
        if (redisAgeMs >= DERIVATIVES_SYMBOL_TTL_MS && !inflightMap.has(symbol)) {
          void getSymbolDerivativesWithTier(symbol, { ...opts, force: true }).catch(() => {});
        }
        return { data: redisEntry, tier: "L2-REDIS" };
      }
    }
  }

  const job = (async (): Promise<SymbolDerivatives> => {
    const baseUrl = (process.env.FUTURES_DATA_BASE_URL?.trim() || DEFAULT_FAPI_BASE_URL).replace(/\/+$/, "");
    const qSym = encodeURIComponent(symbol);

    const [fundingRes, oiRes, oiHistRes, globalLsRes, topLsRes] = await Promise.allSettled([
      getBulkFundingSnapshot({ force: false }),
      fetchJsonSafe(`${baseUrl}/fapi/v1/openInterest?symbol=${qSym}`, 4_500),
      fetchJsonSafe(`${baseUrl}/futures/data/openInterestHist?symbol=${qSym}&period=1h&limit=25`, 4_500),
      fetchJsonSafe(`${baseUrl}/futures/data/globalLongShortAccountRatio?symbol=${qSym}&period=1h&limit=2`, 4_500),
      fetchJsonSafe(`${baseUrl}/futures/data/topLongShortPositionRatio?symbol=${qSym}&period=1h&limit=2`, 4_500),
    ]);

    const fundingEntry =
      fundingRes.status === "fulfilled"
        ? (fundingRes.value.snapshot.entries.get(symbol) ?? null)
        : (getCachedBulkFunding()?.get(symbol) ?? null);

    const liveOi = oiRes.status === "fulfilled" ? parseOpenInterestPayload(oiRes.value) : null;
    const oiHist = oiHistRes.status === "fulfilled" ? parseOpenInterestHistPayload(oiHistRes.value) : [];
    const globalLs = globalLsRes.status === "fulfilled" ? parseLongShortRatioPayload(globalLsRes.value) : [];
    const topLs = topLsRes.status === "fulfilled" ? parseLongShortRatioPayload(topLsRes.value) : [];

    const symSnap = getCachedSymbolsSnapshot();
    const matchedSym = symSnap?.symbols.find((s) => s.symbol === symbol);
    const priceChange1hPct = opts.priceChange1hPct ?? matchedSym?.change1hPct ?? null;
    const markPrice = fundingEntry && fundingEntry.markPrice > 0
      ? fundingEntry.markPrice
      : matchedSym && matchedSym.lastPrice > 0
        ? matchedSym.lastPrice
        : null;

    const oiMetrics = computeOiMetrics(oiHist, liveOi, markPrice, priceChange1hPct);
    const latestGlobal = globalLs.length > 0 ? globalLs[globalLs.length - 1] : null;
    const latestTop = topLs.length > 0 ? topLs[topLs.length - 1] : null;

    const result: SymbolDerivatives = {
      symbol,
      funding: fundingEntry,
      oiContracts: oiMetrics.oiContracts,
      oiUsd: oiMetrics.oiUsd,
      oiChange1hPct: oiMetrics.oiChange1hPct,
      oiChange24hPct: oiMetrics.oiChange24hPct,
      oiSignal: oiMetrics.oiSignal,
      oiSignalTh: oiMetrics.oiSignalTh,
      globalLongPct: latestGlobal ? latestGlobal.longPct : null,
      globalShortPct: latestGlobal ? latestGlobal.shortPct : null,
      globalLsRatio: latestGlobal ? latestGlobal.ratio : null,
      topLongShortRatio: latestTop ? latestTop.ratio : null,
      updatedAt: Date.now(),
    };

    writeSymbolLru(symbol, { updatedAt: result.updatedAt, data: result });
    void getSharedRedisCache()
      .setJson(redisSymbolDerivativesKey(symbol), result, REDIS_SYMBOL_DERIVATIVES_TTL_SEC)
      .catch(() => {});
    return result;
  })();

  inflightMap.set(symbol, job);
  try {
    return { data: await job, tier: opts.force ? "BYPASS" : "ORIGIN" };
  } finally {
    if (inflightMap.get(symbol) === job) {
      inflightMap.delete(symbol);
    }
  }
}
