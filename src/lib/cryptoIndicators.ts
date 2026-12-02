import type { Candle } from "./indicators.ts";

export type CvdCandle = Candle & { takerBuyVolume?: number };

export interface CvdPoint {
  time: number;
  delta: number;
  cvd: number;
  buyPct: number;
}

export interface CvdDivergence {
  time: number;
  startTime: number;
  kind: "bull" | "bear";
  labelTh: string;
}

export interface CvdOptions {
  pivotLeft?: number;
  pivotRight?: number;
  minBars?: number;
  maxBars?: number;
  minCvdDiff?: number;
}

export interface CvdResult {
  points: CvdPoint[];
  divergences: CvdDivergence[];
}

export interface VolumeProfileBin {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  buyVol: number;
  sellVol: number;
  totalVol: number;
}

export interface VolumeProfileResult {
  bins: VolumeProfileBin[];
  pocPrice: number;
  vahPrice: number;
  valPrice: number;
  maxVol: number;
}

export interface VolumeProfileOptions {
  bins?: number;
  valueAreaPct?: number;
}

export interface RiskPlanInput {
  side: "long" | "short";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  leverage: number;
  marginUsd: number;
}

export type RiskPlanReasonCode = "invalid_input" | "long_sl" | "long_tp" | "short_sl" | "short_tp" | "zero_risk";

export interface RiskPlanMetrics {
  valid: boolean;
  rr: number;
  stopPct: number;
  targetPct: number;
  estLiqPrice: number;
  estRiskUsd: number;
  estRewardUsd: number;
  roiTargetPct: number;
  liqBeforeSl?: boolean;
  /** Language-neutral code so the UI can localize the warning (reasonTh kept for Thai/legacy). */
  reasonCode?: RiskPlanReasonCode;
  reasonTh?: string;
}

const DEC_SCALE_DIGITS = 12;
const DEC_SCALE = 10n ** BigInt(DEC_SCALE_DIGITS);

/** Parse a finite number into a BigInt scaled by 10^12 without floating-point binary drift. */
function toScaledDecimal(value: number): bigint {
  const raw = value.toString().trim();
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match) {
    return BigInt(Math.round(value * Number(DEC_SCALE)));
  }
  const sign = match[1] === "-" ? -1n : 1n;
  const intPart = match[2];
  const fracPart = match[3] ?? "";
  const exp = match[4] ? Number.parseInt(match[4], 10) : 0;

  const digits = intPart + fracPart;
  const shift = DEC_SCALE_DIGITS + exp - fracPart.length;

  let scaled: bigint;
  if (shift >= 0) {
    scaled = BigInt(digits) * 10n ** BigInt(shift);
  } else {
    const cut = -shift;
    if (cut > digits.length) {
      scaled = 0n;
    } else if (cut === digits.length) {
      const lead = Number(digits[0] ?? "0");
      scaled = lead >= 5 ? 1n : 0n;
    } else {
      const head = digits.slice(0, digits.length - cut);
      const nextDigit = Number(digits[digits.length - cut] ?? "0");
      scaled = BigInt(head || "0") + (nextDigit >= 5 ? 1n : 0n);
    }
  }
  return sign * scaled;
}

/** Divide two scaled BigInts and return a number rounded cleanly to `dp` decimal places. */
function divScaled(numerator: bigint, denominator: bigint, dp: number): number {
  if (denominator === 0n) return 0;
  const factor = 10n ** BigInt(dp + 1);
  const raw = (numerator * factor) / denominator;
  const rounded = raw >= 0n ? (raw + 5n) / 10n : (raw - 5n) / 10n;
  return Number(rounded) / 10 ** dp;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function shouldIgnoreZeroTakerBuy(candles: readonly CvdCandle[]): boolean {
  let posVolBars = 0;
  for (const c of candles) {
    if (Number.isFinite(c.volume) && c.volume > 0) {
      posVolBars += 1;
    }
    if (typeof c.takerBuyVolume === "number" && Number.isFinite(c.takerBuyVolume) && c.takerBuyVolume > 0) {
      return false;
    }
  }
  return posVolBars >= 5;
}

function resolveBuySellVolume(
  c: CvdCandle,
  ignoreZeroTakerBuy = false,
): { buyVol: number; sellVol: number; delta: number; buyPct: number } {
  const vol = Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 0;
  if (vol <= 0) {
    return { buyVol: 0, sellVol: 0, delta: 0, buyPct: 50 };
  }

  if (
    typeof c.takerBuyVolume === "number"
    && Number.isFinite(c.takerBuyVolume)
    && !(ignoreZeroTakerBuy && c.takerBuyVolume === 0)
  ) {
    const buyVol = clamp(c.takerBuyVolume, 0, vol);
    const sellVol = vol - buyVol;
    const delta = clamp(2 * buyVol - vol, -vol, vol);
    const buyPct = clamp((buyVol / vol) * 100, 0, 100);
    return { buyVol, sellVol, delta, buyPct };
  }

  if (c.high > c.low && Number.isFinite(c.open) && Number.isFinite(c.close)) {
    const pressure = clamp((c.close - c.open) / (c.high - c.low), -1, 1);
    const delta = vol * pressure;
    const buyRatio = (1 + pressure) * 0.5;
    const buyVol = vol * buyRatio;
    const sellVol = vol - buyVol;
    return { buyVol, sellVol, delta, buyPct: clamp(buyRatio * 100, 0, 100) };
  }

  return { buyVol: vol * 0.5, sellVol: vol * 0.5, delta: 0, buyPct: 50 };
}

/**
 * Compute Cumulative Volume Delta (CVD) and detect Bullish/Bearish swing divergences.
 * Prefers `takerBuyVolume` when finite; otherwise falls back to proportional candle-body pressure.
 */
export function calcCvdSeries(
  candles: readonly CvdCandle[],
  opts: CvdOptions = {},
): CvdResult {
  const n = candles.length;
  const points: CvdPoint[] = new Array(n);
  const cumPosVol: number[] = new Array(n);
  const cumPosBars: number[] = new Array(n);
  const ignoreZeroTb = shouldIgnoreZeroTakerBuy(candles);
  let cvd = 0;
  let totalPosVol = 0;
  let posVolBars = 0;

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    if (Number.isFinite(c.volume) && c.volume > 0) {
      totalPosVol += c.volume;
      posVolBars += 1;
    }
    cumPosVol[i] = totalPosVol;
    cumPosBars[i] = posVolBars;
    const { delta, buyPct } = resolveBuySellVolume(c, ignoreZeroTb);
    cvd += delta;
    points[i] = {
      time: c.time,
      delta,
      cvd,
      buyPct,
    };
  }

  const fixedMinDiff = opts.minCvdDiff !== undefined ? Math.max(0, opts.minCvdDiff) : null;
  const minDiffAt = (idx: number): number => {
    if (fixedMinDiff !== null) return fixedMinDiff;
    const avg = cumPosBars[idx] > 0 ? cumPosVol[idx] / cumPosBars[idx] : 0;
    return Math.max(1e-9, avg * 0.05);
  };

  const lbL = Math.max(1, Math.trunc(opts.pivotLeft ?? 3));
  const lbR = Math.max(1, Math.trunc(opts.pivotRight ?? 3));
  const minBars = Math.max(1, Math.trunc(opts.minBars ?? 4));
  const maxBars = Math.max(minBars, Math.trunc(opts.maxBars ?? 60));

  const divergences: CvdDivergence[] = [];
  if (n < lbL + lbR + minBars + 1) {
    return { points, divergences };
  }

  const pivotLows: number[] = [];
  const pivotHighs: number[] = [];

  for (let i = lbL; i <= n - 1 - lbR; i++) {
    const curLow = candles[i].low;
    const curHigh = candles[i].high;
    if (!Number.isFinite(curLow) || !Number.isFinite(curHigh)) continue;

    let isLow = true;
    let isHigh = true;

    for (let j = i - lbL; j <= i + lbR; j++) {
      if (j === i) continue;
      const nbLow = candles[j].low;
      const nbHigh = candles[j].high;
      if (!Number.isFinite(nbLow) || curLow >= nbLow) isLow = false;
      if (!Number.isFinite(nbHigh) || curHigh <= nbHigh) isHigh = false;
      if (!isLow && !isHigh) break;
    }

    if (isLow) pivotLows.push(i);
    if (isHigh) pivotHighs.push(i);
  }

  for (let k = 1; k < pivotLows.length; k++) {
    const p1 = pivotLows[k - 1];
    const p2 = pivotLows[k];
    const span = p2 - p1;
    if (span < minBars || span > maxBars) continue;

    if (candles[p2].low < candles[p1].low && points[p2].cvd - points[p1].cvd > minDiffAt(p2)) {
      divergences.push({
        time: candles[p2].time,
        startTime: candles[p1].time,
        kind: "bull",
        labelTh: "สัญญาณกลับตัวขึ้น Bullish (CVD)",
      });
    }
  }

  for (let k = 1; k < pivotHighs.length; k++) {
    const p1 = pivotHighs[k - 1];
    const p2 = pivotHighs[k];
    const span = p2 - p1;
    if (span < minBars || span > maxBars) continue;

    if (candles[p2].high > candles[p1].high && points[p1].cvd - points[p2].cvd > minDiffAt(p2)) {
      divergences.push({
        time: candles[p2].time,
        startTime: candles[p1].time,
        kind: "bear",
        labelTh: "สัญญาณกลับตัวลง Bearish (CVD)",
      });
    }
  }

  divergences.sort((a, b) => a.time - b.time || a.startTime - b.startTime);
  return { points, divergences };
}

/**
 * Compute Visible-Range Volume Profile (bins, POC, Value Area High/Low) from a slice of candles.
 */
export function calcVolumeProfile(
  candles: readonly CvdCandle[],
  opts: VolumeProfileOptions = {},
): VolumeProfileResult {
  if (candles.length === 0) {
    return { bins: [], pocPrice: 0, vahPrice: 0, valPrice: 0, maxVol: 0 };
  }

  const rawBins = opts.bins !== undefined && Number.isFinite(opts.bins) ? opts.bins : 28;
  const rawVa = opts.valueAreaPct !== undefined && Number.isFinite(opts.valueAreaPct) ? opts.valueAreaPct : 0.7;
  const numBins = clamp(Math.trunc(rawBins), 4, 160);
  const valueAreaPct = clamp(rawVa, 0.1, 0.99);
  const ignoreZeroTb = shouldIgnoreZeroTakerBuy(candles);

  let minLow = Infinity;
  let maxHigh = -Infinity;
  for (const c of candles) {
    if (!Number.isFinite(c.low) || !Number.isFinite(c.high) || c.high < c.low) continue;
    if (c.low < minLow) minLow = c.low;
    if (c.high > maxHigh) maxHigh = c.high;
  }

  if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh)) {
    return { bins: [], pocPrice: 0, vahPrice: 0, valPrice: 0, maxVol: 0 };
  }

  if (maxHigh <= minLow) {
    let buyVol = 0;
    let sellVol = 0;
    for (const c of candles) {
      if (!Number.isFinite(c.low) || !Number.isFinite(c.high) || c.high < c.low) continue;
      const split = resolveBuySellVolume(c, ignoreZeroTb);
      buyVol += split.buyVol;
      sellVol += split.sellVol;
    }
    const totalVol = buyVol + sellVol;
    return {
      bins: [
        {
          priceLow: minLow,
          priceHigh: maxHigh,
          priceMid: minLow,
          buyVol,
          sellVol,
          totalVol,
        },
      ],
      pocPrice: minLow,
      vahPrice: minLow,
      valPrice: minLow,
      maxVol: totalVol,
    };
  }

  const step = (maxHigh - minLow) / numBins;
  const bins: VolumeProfileBin[] = new Array(numBins);
  for (let i = 0; i < numBins; i++) {
    const priceLow = minLow + i * step;
    const priceHigh = i === numBins - 1 ? maxHigh : minLow + (i + 1) * step;
    bins[i] = {
      priceLow,
      priceHigh,
      priceMid: (priceLow + priceHigh) * 0.5,
      buyVol: 0,
      sellVol: 0,
      totalVol: 0,
    };
  }

  for (const c of candles) {
    if (!Number.isFinite(c.low) || !Number.isFinite(c.high) || !Number.isFinite(c.close) || c.high < c.low) continue;
    const { buyVol, sellVol } = resolveBuySellVolume(c, ignoreZeroTb);
    if (buyVol + sellVol <= 0) continue;

    if (c.high <= c.low) {
      const idx = clamp(Math.floor((c.close - minLow) / step), 0, numBins - 1);
      bins[idx].buyVol += buyVol;
      bins[idx].sellVol += sellVol;
      bins[idx].totalVol += buyVol + sellVol;
      continue;
    }

    const startBin = clamp(Math.floor((c.low - minLow) / step), 0, numBins - 1);
    const endBin = clamp(Math.floor((c.high - minLow) / step), 0, numBins - 1);
    const span = c.high - c.low;

    if (startBin === endBin) {
      bins[startBin].buyVol += buyVol;
      bins[startBin].sellVol += sellVol;
      bins[startBin].totalVol += buyVol + sellVol;
      continue;
    }

    for (let b = startBin; b <= endBin; b++) {
      const overlap = Math.max(0, Math.min(c.high, bins[b].priceHigh) - Math.max(c.low, bins[b].priceLow));
      const weight = overlap / span;
      if (weight <= 0) continue;
      const bAdd = buyVol * weight;
      const sAdd = sellVol * weight;
      bins[b].buyVol += bAdd;
      bins[b].sellVol += sAdd;
      bins[b].totalVol += bAdd + sAdd;
    }
  }

  let pocIdx = 0;
  let maxVol = -1;
  let totalProfileVol = 0;
  for (let i = 0; i < numBins; i++) {
    const v = bins[i].totalVol;
    totalProfileVol += v;
    if (v > maxVol) {
      maxVol = v;
      pocIdx = i;
    }
  }

  if (totalProfileVol <= 0) {
    return {
      bins,
      pocPrice: (minLow + maxHigh) * 0.5,
      vahPrice: maxHigh,
      valPrice: minLow,
      maxVol: 0,
    };
  }

  const pocPrice = bins[pocIdx].priceMid;
  const targetVol = totalProfileVol * valueAreaPct;
  let lo = pocIdx;
  let hi = pocIdx;
  let acc = bins[pocIdx].totalVol;

  while (acc < targetVol && (lo > 0 || hi < numBins - 1)) {
    const canLeft = lo > 0;
    const canRight = hi < numBins - 1;
    const dnVol = canLeft ? bins[lo - 1].totalVol + (lo > 1 ? bins[lo - 2].totalVol : 0) : -1;
    const upVol = canRight ? bins[hi + 1].totalVol + (hi < numBins - 2 ? bins[hi + 2].totalVol : 0) : -1;
    if (!canLeft) {
      hi++;
      acc += bins[hi].totalVol;
    } else if (!canRight) {
      lo--;
      acc += bins[lo].totalVol;
    } else if (upVol > dnVol) {
      hi++;
      acc += bins[hi].totalVol;
    } else if (dnVol > upVol) {
      lo--;
      acc += bins[lo].totalVol;
    } else if (upVol === 0 && dnVol === 0) {
      hi++;
      acc += bins[hi].totalVol;
      if (acc < targetVol && lo > 0) {
        lo--;
        acc += bins[lo].totalVol;
      }
    } else if (hi - pocIdx <= pocIdx - lo) {
      hi++;
      acc += bins[hi].totalVol;
    } else {
      lo--;
      acc += bins[lo].totalVol;
    }
  }

  return {
    bins,
    pocPrice,
    vahPrice: bins[hi].priceHigh,
    valPrice: bins[lo].priceLow,
    maxVol: Math.max(0, maxVol),
  };
}

function invalidRiskPlan(reasonCode: RiskPlanReasonCode, reasonTh: string): RiskPlanMetrics {
  return {
    valid: false,
    rr: 0,
    stopPct: 0,
    targetPct: 0,
    estLiqPrice: 0,
    estRiskUsd: 0,
    estRewardUsd: 0,
    roiTargetPct: 0,
    reasonCode,
    reasonTh,
  };
}

/**
 * Compute Risk/Reward metrics, leverage-adjusted PnL, ROI%, and estimated isolated liquidation price
 * using scaled BigInt decimal arithmetic to avoid binary floating-point drift.
 */
export function calcRiskPlan(input: RiskPlanInput): RiskPlanMetrics {
  const { side, entry, stopLoss, takeProfit, leverage, marginUsd } = input;

  if (
    !Number.isFinite(entry) || entry <= 0
    || !Number.isFinite(stopLoss) || stopLoss <= 0
    || !Number.isFinite(takeProfit) || takeProfit <= 0
    || !Number.isFinite(leverage) || leverage <= 0
    || !Number.isFinite(marginUsd) || marginUsd <= 0
  ) {
    return invalidRiskPlan("invalid_input", "กรุณากรอกราคา เลเวอเรจ และมาร์จิ้นให้มากกว่า 0");
  }

  const entryD = toScaledDecimal(entry);
  const slD = toScaledDecimal(stopLoss);
  const tpD = toScaledDecimal(takeProfit);
  const levD = toScaledDecimal(leverage);
  const marginD = toScaledDecimal(marginUsd);

  if (entryD <= 0n || slD <= 0n || tpD <= 0n || levD <= 0n || marginD <= 0n) {
    return invalidRiskPlan("invalid_input", "กรุณากรอกราคา เลเวอเรจ และมาร์จิ้นให้มากกว่า 0");
  }

  if (side === "long") {
    if (slD >= entryD) {
      return invalidRiskPlan("long_sl", "สถานะ Long: จุดตัดขาดทุน (SL) ต้องต่ำกว่าราคาเข้า");
    }
    if (tpD <= entryD) {
      return invalidRiskPlan("long_tp", "สถานะ Long: จุดทำกำไร (TP) ต้องสูงกว่าราคาเข้า");
    }
  } else {
    if (slD <= entryD) {
      return invalidRiskPlan("short_sl", "สถานะ Short: จุดตัดขาดทุน (SL) ต้องสูงกว่าราคาเข้า");
    }
    if (tpD >= entryD) {
      return invalidRiskPlan("short_tp", "สถานะ Short: จุดทำกำไร (TP) ต้องต่ำกว่าราคาเข้า");
    }
  }

  const riskDistD = entryD > slD ? entryD - slD : slD - entryD;
  const rewardDistD = tpD > entryD ? tpD - entryD : entryD - tpD;

  if (riskDistD === 0n) {
    return invalidRiskPlan("zero_risk", "ระยะความเสี่ยงเป็น 0 ไม่สามารถคำนวณ R:R ได้");
  }

  const rr = divScaled(rewardDistD, riskDistD, 4);
  const stopPct = divScaled(riskDistD * 100n, entryD, 4);
  const targetPct = divScaled(rewardDistD * 100n, entryD, 4);

  const notionalD = (marginD * levD) / DEC_SCALE;
  const estRiskUsd = divScaled(notionalD * riskDistD, entryD * DEC_SCALE, 2);
  const estRewardUsd = divScaled(notionalD * rewardDistD, entryD * DEC_SCALE, 2);
  const roiTargetPct = divScaled(notionalD * rewardDistD * 100n, entryD * marginD, 2);

  // Isolated liquidation approximation: bound mmr by 0.5 / leverage so liq never flips past entry at >=200x
  const baseMmrD = toScaledDecimal(0.005);
  const invLevD = (DEC_SCALE * DEC_SCALE) / levD;
  const halfInvLevD = invLevD / 2n;
  const mmrD = baseMmrD < halfInvLevD ? baseMmrD : halfInvLevD;
  const liqFactorD =
    side === "long"
      ? DEC_SCALE - invLevD + mmrD
      : DEC_SCALE + invLevD - mmrD;

  const liqDp = entry >= 1 ? 6 : entry >= 0.001 ? 8 : Math.min(12, Math.max(8, Math.ceil(-Math.log10(entry)) + 4));
  const rawLiq = divScaled(entryD * liqFactorD, DEC_SCALE * DEC_SCALE, liqDp);
  const estLiqPrice = rawLiq > 0 ? rawLiq : Math.max(Number.MIN_VALUE, entry * 1e-4);
  const liqBeforeSl = side === "long" ? stopLoss <= estLiqPrice : stopLoss >= estLiqPrice;

  return {
    valid: true,
    rr,
    stopPct,
    targetPct,
    estLiqPrice,
    estRiskUsd,
    estRewardUsd,
    roiTargetPct,
    liqBeforeSl,
  };
}
