import type { Candle, KlineInterval } from "./indicators.ts";

export const FIBO_LOOKBACK_OPTIONS = ["auto", 50, 100, 150, 200] as const;
export type FiboLookbackSetting = (typeof FIBO_LOOKBACK_OPTIONS)[number];

export interface FiboAnchor {
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
  mode: "auto" | "manual";
}

export interface FiboLevel {
  ratio: number;
  label: string;
  price: number;
  isExtension: boolean;
  isGolden: boolean;
}

export interface FiboSet {
  anchor: FiboAnchor;
  direction: "up" | "down";
  levels: FiboLevel[];
}

export interface FiboZoneSummary {
  nearest: FiboLevel;
  distPct: number;
  goldenPrice: number | null;
  midPrice: number | null;
}

export type FiboBandKey =
  | "z0_236"
  | "z236_382"
  | "z382_500"
  | "z500_618"
  | "z618_786"
  | "z786_100"
  | "ext_0_1272"
  | "ext_1272_1618";

export interface FiboBand {
  key: FiboBandKey;
  fromRatio: number;
  toRatio: number;
  topPrice: number;
  bottomPrice: number;
  isGoldenPocket: boolean;
  isExtension: boolean;
}

const FIBO_BAND_SPECS: readonly [number, number, FiboBandKey, boolean, boolean][] = [
  [0, 0.236, "z0_236", false, false],
  [0.236, 0.382, "z236_382", false, false],
  [0.382, 0.5, "z382_500", false, false],
  [0.5, 0.618, "z500_618", true, false],
  [0.618, 0.786, "z618_786", false, false],
  [0.786, 1, "z786_100", false, false],
  [0, 1.272, "ext_0_1272", false, true],
  [1.272, 1.618, "ext_1272_1618", false, true],
];

const RETRACEMENT_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
const EXTENSION_RATIOS = [1.272, 1.618] as const;

/** Resolve auto/manual lookback window size (in bars) for swing High/Low Fibonacci detection. */
export function resolveFiboLookback(setting: FiboLookbackSetting, interval: KlineInterval): number {
  if (typeof setting === "number" && Number.isFinite(setting)) {
    return Math.max(20, Math.min(500, Math.round(setting)));
  }
  switch (interval) {
    case "5m":
      return 180;
    case "15m":
      return 150;
    case "1h":
      return 120;
    case "4h":
      return 100;
    case "1d":
      return 100;
  }
}

/**
 * Automatically detect the dominant Swing Low -> Swing High (uptrend) or Swing High -> Swing Low (downtrend)
 * over the trailing `lookback` candles.
 */
export function detectAutoFiboAnchor(candles: readonly Candle[], lookback = 120): FiboAnchor | null {
  const n = candles.length;
  if (n < 5) return null;
  const safeLookback = Number.isFinite(lookback) ? lookback : 120;
  const win = Math.max(5, Math.min(n, Math.trunc(safeLookback)));
  const startIdx = n - win;

  let hiIdx = -1;
  let loIdx = -1;
  let hi = -Infinity;
  let lo = Infinity;

  for (let i = startIdx; i < n; i++) {
    const c = candles[i];
    if (!Number.isFinite(c.high) || !Number.isFinite(c.low) || c.high < c.low) continue;
    if (c.high >= hi) {
      hi = c.high;
      hiIdx = i;
    }
    if (c.low <= lo) {
      lo = c.low;
      loIdx = i;
    }
  }

  if (hiIdx < 0 || loIdx < 0 || !Number.isFinite(hi) || !Number.isFinite(lo) || hi <= lo) {
    return null;
  }

  if (hiIdx === loIdx) {
    const bar = candles[hiIdx];
    const isBullBar = bar.close >= bar.open;
    return {
      startTime: bar.time,
      startPrice: isBullBar ? lo : hi,
      endTime: bar.time,
      endPrice: isBullBar ? hi : lo,
      mode: "auto",
    };
  }

  if (loIdx < hiIdx) {
    return {
      startTime: candles[loIdx].time,
      startPrice: lo,
      endTime: candles[hiIdx].time,
      endPrice: hi,
      mode: "auto",
    };
  }

  return {
    startTime: candles[hiIdx].time,
    startPrice: hi,
    endTime: candles[loIdx].time,
    endPrice: lo,
    mode: "auto",
  };
}

function formatFiboLabel(ratio: number): string {
  if (ratio === 0) return "0%";
  if (ratio === 1) return "100%";
  return `${(ratio * 100).toFixed(1)}%`;
}

/**
 * Compute full Fibonacci Retracement (0%..100%) and optional Extension (127.2%, 161.8%) price levels.
 * Convention: 0% rests at `endPrice` (the finished swing extreme) and 100% rests at `startPrice` (origin).
 */
export function buildFiboSet(
  anchor: FiboAnchor | null | undefined,
  opts: { includeExtensions?: boolean } = {},
): FiboSet | null {
  if (!anchor) return null;
  const { startTime, startPrice, endTime, endPrice, mode } = anchor;
  if (
    !Number.isFinite(startTime) || startTime <= 0
    || !Number.isFinite(endTime) || endTime <= 0
    || !Number.isFinite(startPrice) || startPrice <= 0
    || !Number.isFinite(endPrice) || endPrice <= 0
  ) {
    return null;
  }

  const range = Math.abs(endPrice - startPrice);
  if (range <= 0) return null;

  const direction: "up" | "down" = endPrice > startPrice ? "up" : "down";
  const levels: FiboLevel[] = [];

  for (const ratio of RETRACEMENT_RATIOS) {
    const price = direction === "up" ? endPrice - range * ratio : endPrice + range * ratio;
    if (!Number.isFinite(price) || price <= 0) continue;
    levels.push({
      ratio,
      label: formatFiboLabel(ratio),
      price,
      isExtension: false,
      isGolden: ratio === 0.618,
    });
  }

  if (opts.includeExtensions !== false) {
    for (const ratio of EXTENSION_RATIOS) {
      const extSpan = range * (ratio - 1);
      const price = direction === "up" ? endPrice + extSpan : endPrice - extSpan;
      if (!Number.isFinite(price) || price <= 0) continue;
      levels.push({
        ratio,
        label: formatFiboLabel(ratio),
        price,
        isExtension: true,
        isGolden: false,
      });
    }
  }

  return levels.length > 0
    ? {
        anchor: { startTime, startPrice, endTime, endPrice, mode },
        direction,
        levels,
      }
    : null;
}

/** Summarize key Fibonacci levels (`61.8%`, `50.0%`, and closest level to current price) for HUD display. */
export function summarizeFiboZone(fibo: FiboSet | null, currentPrice: number): FiboZoneSummary | null {
  if (!fibo || fibo.levels.length === 0 || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    return null;
  }

  let nearest = fibo.levels[0];
  let bestDiff = Math.abs(currentPrice - nearest.price);
  let goldenPrice: number | null = null;
  let midPrice: number | null = null;

  for (const lvl of fibo.levels) {
    if (lvl.isGolden) goldenPrice = lvl.price;
    if (lvl.ratio === 0.5) midPrice = lvl.price;
    const diff = Math.abs(currentPrice - lvl.price);
    if (diff < bestDiff) {
      bestDiff = diff;
      nearest = lvl;
    }
  }

  const distPct = ((currentPrice - nearest.price) / nearest.price) * 100;
  return { nearest, distPct, goldenPrice, midPrice };
}

/** Build adjacent non-overlapping horizontal price bands for Fibonacci zone shading. */
export function buildFiboBands(fibo: FiboSet | null | undefined): FiboBand[] {
  if (!fibo || fibo.levels.length < 2) return [];
  const byRatio = new Map<number, number>();
  for (const lvl of fibo.levels) {
    if (Number.isFinite(lvl.price) && lvl.price > 0) {
      byRatio.set(lvl.ratio, lvl.price);
    }
  }

  const bands: FiboBand[] = [];
  for (const [fromRatio, toRatio, key, isGoldenPocket, isExtension] of FIBO_BAND_SPECS) {
    const pA = byRatio.get(fromRatio);
    const pB = byRatio.get(toRatio);
    if (pA === undefined || pB === undefined) continue;
    const topPrice = Math.max(pA, pB);
    const bottomPrice = Math.min(pA, pB);
    if (topPrice <= bottomPrice) continue;
    bands.push({
      key,
      fromRatio,
      toRatio,
      topPrice,
      bottomPrice,
      isGoldenPocket,
      isExtension,
    });
  }
  return bands;
}
