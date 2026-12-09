// Pure Quantitative Ensemble Price Forecast Engine & Walk-Forward Backtester.
// All model paths are computed in log-price space ln(close) so projected prices remain strictly positive.
// No DOM / network calls: safe for both browser and Node unit tests.

import {
  calcAtr,
  calcEma,
  calcRsi,
  INTERVAL_SECONDS,
  type Candle,
  type KlineInterval,
} from "./indicators.ts";

export const FORECAST_HORIZONS = [12, 24, 48, 72] as const;
export type ForecastHorizon = (typeof FORECAST_HORIZONS)[number];
export type ForecastModelKey = "lrc" | "holt" | "analog" | "regime";
export type ForecastDirection = "BULLISH" | "BEARISH" | "NEUTRAL";

export interface ForecastPoint {
  step: number;
  time: number;
  median: number;
  p10: number;
  p25: number;
  p75: number;
  p90: number;
  lrc: number;
  holt: number;
  analog: number | null;
  regime: number;
}

/** Language-neutral model detail so the UI can localize it (detailTh stays for Thai/legacy cache). */
export type ForecastModelDetail =
  | { kind: "analog"; matchCount: number; avgCorrPct: number }
  | { kind: "holt"; trendPctPerBar: number }
  | { kind: "lrc"; usedLength: number; r2: number; sigmaPct: number }
  | { kind: "regime"; mode: "rsiHigh" | "rsiLow" | "bull" | "bear" | "flat"; rsi: number };

export interface ForecastModelSummary {
  key: ForecastModelKey;
  nameTh: string;
  weightPct: number;
  targetPrice: number;
  changePct: number;
  available: boolean;
  detailTh: string;
  detail?: ForecastModelDetail;
}

export interface AnalogMatch {
  startTime: number;
  endTime: number;
  similarityPct: number;
  outcomePct: number;
}

export interface BacktestMetrics {
  sampleCount: number;
  directionHitRate: number;
  mapePct: number;
  naiveMapePct: number;
  bandCoverage80Pct: number;
  biasPct: number;
}

export interface ForecastResult {
  interval: KlineInterval;
  horizon: ForecastHorizon;
  anchorTime: number;
  anchorPrice: number;
  targetTime: number;
  targetPrice: number;
  expectedChangePct: number;
  direction: ForecastDirection;
  upperP90: number;
  lowerP10: number;
  upperP75: number;
  lowerP25: number;
  confidenceScore: number;
  points: ForecastPoint[];
  models: ForecastModelSummary[];
  topAnalogs: AnalogMatch[];
  backtest: BacktestMetrics | null;
  disclaimerTh: string;
}

const BASE_WEIGHTS: Record<ForecastModelKey, number> = {
  analog: 0.35,
  holt: 0.25,
  lrc: 0.25,
  regime: 0.15,
};

const ANALOG_WINDOW = 24;
const ANALOG_MIN_CORR = 0.35;
const ANALOG_MIN_GAP = 12;
const ANALOG_TOP_K = 15;
const ANALOG_MIN_MATCHES = 3;

const Z_90 = 1.2816;
const Z_75 = 0.6745;

const DISCLAIMER_TH =
  "การพยากรณ์นี้คำนวณจากแบบจำลองเชิงสถิติและคณิตศาสตร์บนข้อมูลราคาย้อนหลังเพื่อการศึกษาเท่านั้น ไม่ใช่คำแนะนำการลงทุน";

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function mean(arr: readonly number[]): number {
  if (arr.length === 0) return 0;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s / arr.length;
}

function stdDevSample(arr: readonly number[]): number {
  if (arr.length <= 1) return 0;
  const m = mean(arr);
  let acc = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - m;
    acc += d * d;
  }
  return Math.sqrt(acc / (arr.length - 1));
}

interface SeriesSlice {
  candles: readonly Candle[];
  endIdx: number; // inclusive
  logCloses: readonly number[];
  logReturns: readonly number[]; // length n-1, logReturns[i] = logCloses[i+1] - logCloses[i]
  closes: readonly number[];
}

function projectLrcLog(
  logCloses: readonly number[],
  endIdx: number,
  horizon: number,
  lrcLength = 150,
): { logPath: number[]; r2: number; stdDev: number; endLogMid: number; slopePerBar: number; usedLength: number } {
  const count = endIdx + 1;
  const targetLen = clamp(Math.trunc(lrcLength), 20, 300);
  const L = Math.min(targetLen, count);
  const startIdx = endIdx - L + 1;
  const anchorLog = logCloses[endIdx];

  if (L < 3) {
    return {
      logPath: Array.from({ length: horizon + 1 }, () => anchorLog),
      r2: 0,
      stdDev: 0.01,
      endLogMid: anchorLog,
      slopePerBar: 0,
      usedLength: L,
    };
  }

  let sumX = 0;
  let sumY = 0;
  let sumXSqr = 0;
  let sumXY = 0;
  for (let i = 0; i < L; i++) {
    const y = logCloses[startIdx + i];
    const x = i;
    sumX += x;
    sumY += y;
    sumXSqr += x * x;
    sumXY += x * y;
  }
  const denom = L * sumXSqr - sumX * sumX;
  const slope = denom === 0 ? 0 : (L * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / L;

  const avgY = sumY / L;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < L; i++) {
    const y = logCloses[startIdx + i];
    const yHat = intercept + slope * i;
    const dTot = y - avgY;
    const dRes = y - yHat;
    ssTot += dTot * dTot;
    ssRes += dRes * dRes;
  }
  const r2 = ssTot <= 1e-18 ? 0 : clamp(1 - ssRes / ssTot, 0, 1);
  const stdDev = Math.sqrt(ssRes / Math.max(1, L - 2));
  const endLogMid = intercept + slope * (L - 1);

  const logPath: number[] = new Array(horizon + 1);
  logPath[0] = anchorLog;
  let cum = 0;
  const damp = 0.96;
  const boundedSlope = clamp(slope, -0.05, 0.05);
  for (let h = 1; h <= horizon; h++) {
    cum += boundedSlope * damp ** h;
    logPath[h] = anchorLog + cum;
  }

  return { logPath, r2, stdDev, endLogMid, slopePerBar: boundedSlope, usedLength: L };
}

function projectHoltLog(
  logCloses: readonly number[],
  endIdx: number,
  horizon: number,
): { logPath: number[]; trendPerBar: number } {
  const count = endIdx + 1;
  const L = Math.min(240, count);
  const startIdx = endIdx - L + 1;
  const anchorLog = logCloses[endIdx];

  if (L < 4) {
    return {
      logPath: Array.from({ length: horizon + 1 }, () => anchorLog),
      trendPerBar: 0,
    };
  }

  const alpha = 0.25;
  const beta = 0.08;
  const phi = 0.92;

  let level = logCloses[startIdx];
  let trend = logCloses[startIdx + 1] - logCloses[startIdx];
  for (let i = 1; i < L; i++) {
    const val = logCloses[startIdx + i];
    const prevLevel = level;
    level = alpha * val + (1 - alpha) * (prevLevel + phi * trend);
    trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
  }

  const boundedTrend = clamp(trend, -0.05, 0.05);
  const logPath: number[] = new Array(horizon + 1);
  logPath[0] = anchorLog;
  let dampSum = 0;
  for (let h = 1; h <= horizon; h++) {
    dampSum += phi ** h;
    logPath[h] = anchorLog + dampSum * boundedTrend;
  }
  return { logPath, trendPerBar: boundedTrend };
}

function zNormalize(arr: readonly number[]): { vec: number[]; valid: boolean } {
  const n = arr.length;
  const m = mean(arr);
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const d = arr[i] - m;
    sumSq += d * d;
  }
  const sd = Math.sqrt(sumSq / n);
  if (!Number.isFinite(sd) || sd <= 1e-12) {
    return { vec: new Array(n).fill(0), valid: false };
  }
  const vec = new Array<number>(n);
  for (let i = 0; i < n; i++) vec[i] = (arr[i] - m) / sd;
  return { vec, valid: true };
}

function weightedQuantile(values: readonly number[], weights: readonly number[], q: number): number {
  const pairs = values
    .map((v, i) => ({ v, w: Math.max(0, weights[i] ?? 0) }))
    .filter((p) => Number.isFinite(p.v))
    .sort((a, b) => a.v - b.v);
  if (pairs.length === 0) return 0;
  let totalW = 0;
  for (const p of pairs) totalW += p.w;
  if (totalW <= 0) return pairs[Math.floor(pairs.length / 2)]?.v ?? 0;

  let cumBefore = 0;
  const mids: number[] = new Array(pairs.length);
  for (let i = 0; i < pairs.length; i++) {
    mids[i] = (cumBefore + 0.5 * pairs[i].w) / totalW;
    cumBefore += pairs[i].w;
  }
  if (q <= mids[0]) return pairs[0].v;
  if (q >= mids[pairs.length - 1]) return pairs[pairs.length - 1].v;

  for (let i = 1; i < pairs.length; i++) {
    if (q <= mids[i]) {
      const span = mids[i] - mids[i - 1];
      const frac = span > 0 ? (q - mids[i - 1]) / span : 0;
      return pairs[i - 1].v + frac * (pairs[i].v - pairs[i - 1].v);
    }
  }
  return pairs[pairs.length - 1].v;
}

interface AnalogResult {
  available: boolean;
  logPath: (number | null)[];
  p10Offsets: (number | null)[];
  p90Offsets: (number | null)[];
  matchCount: number;
  avgCorr: number;
  topAnalogs: AnalogMatch[];
}

function projectAnalogLog(slice: SeriesSlice, horizon: number): AnalogResult {
  const { candles, endIdx, logCloses, logReturns } = slice;
  const anchorLog = logCloses[endIdx];
  const nullPath = Array.from({ length: horizon + 1 }, (_, i) => (i === 0 ? anchorLog : null));

  // Need at least ANALOG_WINDOW returns ending at endIdx (which uses logReturns indices endIdx - W .. endIdx - 1)
  if (endIdx < ANALOG_WINDOW + horizon + ANALOG_WINDOW) {
    return {
      available: false,
      logPath: nullPath,
      p10Offsets: Array.from({ length: horizon + 1 }, () => null),
      p90Offsets: Array.from({ length: horizon + 1 }, () => null),
      matchCount: 0,
      avgCorr: 0,
      topAnalogs: [],
    };
  }

  const curStartRet = endIdx - ANALOG_WINDOW;
  const curWindow = logReturns.slice(curStartRet, endIdx);
  const curNorm = zNormalize(curWindow);
  if (!curNorm.valid) {
    return {
      available: false,
      logPath: nullPath,
      p10Offsets: Array.from({ length: horizon + 1 }, () => null),
      p90Offsets: Array.from({ length: horizon + 1 }, () => null),
      matchCount: 0,
      avgCorr: 0,
      topAnalogs: [],
    };
  }

  // Candidate window ends at candle index `candEnd` (so its returns span [candEnd - W, candEnd - 1]).
  // Must leave `horizon` future candles after `candEnd` without overlapping current window [curStartRet .. endIdx].
  const maxCandEnd = curStartRet - horizon;
  const candidates: { candEnd: number; corr: number }[] = [];

  for (let candEnd = ANALOG_WINDOW; candEnd <= maxCandEnd; candEnd++) {
    const rStart = candEnd - ANALOG_WINDOW;
    let sum = 0;
    for (let j = 0; j < ANALOG_WINDOW; j++) sum += logReturns[rStart + j];
    const m = sum / ANALOG_WINDOW;
    let sumSq = 0;
    let dot = 0;
    for (let j = 0; j < ANALOG_WINDOW; j++) {
      const d = logReturns[rStart + j] - m;
      sumSq += d * d;
      dot += d * curNorm.vec[j];
    }
    const sd = Math.sqrt(sumSq / ANALOG_WINDOW);
    if (!Number.isFinite(sd) || sd <= 1e-12) continue;
    const corr = dot / (ANALOG_WINDOW * sd);
    if (corr >= ANALOG_MIN_CORR) {
      candidates.push({ candEnd, corr });
    }
  }

  candidates.sort((a, b) => b.corr - a.corr);

  const selected: { candEnd: number; corr: number }[] = [];
  for (const c of candidates) {
    if (selected.every((s) => Math.abs(s.candEnd - c.candEnd) >= ANALOG_MIN_GAP)) {
      selected.push(c);
      if (selected.length >= ANALOG_TOP_K) break;
    }
  }

  if (selected.length < ANALOG_MIN_MATCHES) {
    return {
      available: false,
      logPath: nullPath,
      p10Offsets: Array.from({ length: horizon + 1 }, () => null),
      p90Offsets: Array.from({ length: horizon + 1 }, () => null),
      matchCount: selected.length,
      avgCorr: selected.length > 0 ? mean(selected.map((s) => s.corr)) : 0,
      topAnalogs: [],
    };
  }

  const weights = selected.map((s) => s.corr * s.corr);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const logPath: (number | null)[] = new Array(horizon + 1);
  const p10Offsets: (number | null)[] = new Array(horizon + 1);
  const p90Offsets: (number | null)[] = new Array(horizon + 1);
  logPath[0] = anchorLog;
  p10Offsets[0] = 0;
  p90Offsets[0] = 0;

  for (let h = 1; h <= horizon; h++) {
    const cumLogs: number[] = new Array(selected.length);
    let wMean = 0;
    for (let k = 0; k < selected.length; k++) {
      const ce = selected[k].candEnd;
      const dLog = logCloses[ce + h] - logCloses[ce];
      cumLogs[k] = dLog;
      wMean += dLog * weights[k];
    }
    wMean /= weightSum;
    logPath[h] = anchorLog + wMean;
    p10Offsets[h] = weightedQuantile(cumLogs, weights, 0.1);
    p90Offsets[h] = weightedQuantile(cumLogs, weights, 0.9);
  }

  const topAnalogs: AnalogMatch[] = selected.slice(0, 3).map((s) => {
    const startCandleIdx = Math.max(0, s.candEnd - ANALOG_WINDOW);
    const outcomePct = (Math.exp(logCloses[s.candEnd + horizon] - logCloses[s.candEnd]) - 1) * 100;
    return {
      startTime: candles[startCandleIdx].time,
      endTime: candles[s.candEnd].time,
      similarityPct: Math.round(clamp(s.corr, 0, 1) * 1000) / 10,
      outcomePct: Math.round(outcomePct * 100) / 100,
    };
  });

  return {
    available: true,
    logPath,
    p10Offsets,
    p90Offsets,
    matchCount: selected.length,
    avgCorr: mean(selected.map((s) => s.corr)),
    topAnalogs,
  };
}

function projectRegimeLog(
  slice: SeriesSlice,
  endLogMid: number,
  horizon: number,
): { logPath: number[]; labelTh: string; mode: "rsiHigh" | "rsiLow" | "bull" | "bear" | "flat"; rsi: number } {
  const { closes, logCloses, endIdx } = slice;
  const anchorLog = logCloses[endIdx];
  const subCloses = closes.slice(Math.max(0, endIdx - 119), endIdx + 1);

  const ema9Arr = calcEma(subCloses, 9);
  const ema21Arr = calcEma(subCloses, 21);
  const rsiArr = calcRsi(subCloses, 14);

  const lastEma9 = ema9Arr[ema9Arr.length - 1];
  const prevEma9 = ema9Arr[ema9Arr.length - 4] ?? ema9Arr[ema9Arr.length - 2];
  const lastEma21 = ema21Arr[ema21Arr.length - 1];
  const prevEma21 = ema21Arr[ema21Arr.length - 4] ?? ema21Arr[ema21Arr.length - 2];
  const lastRsi = rsiArr[rsiArr.length - 1] ?? 50;

  let momentumPerBar = 0;
  if (lastEma9 && prevEma9 && lastEma21 && prevEma21) {
    const e9Slope = Math.log(lastEma9 / prevEma9) / 3;
    const e21Slope = Math.log(lastEma21 / prevEma21) / 3;
    const crossSpread = Math.log(lastEma9 / lastEma21) * 0.08;
    momentumPerBar = clamp(0.55 * e9Slope + 0.35 * e21Slope + crossSpread, -0.025, 0.025);
  }

  // RSI overbought/oversold gentle mean-reversion pressure (aligned >= 70 / <= 30)
  let rsiPush = 0;
  if (lastRsi >= 70) rsiPush = -((lastRsi - 70) / 30) * 0.004;
  else if (lastRsi <= 30) rsiPush = ((30 - lastRsi) / 30) * 0.004;

  // Ornstein-Uhlenbeck pull toward LRC midline
  const ouLambda = Math.LN2 / 18;
  const gapToMid = clamp(endLogMid - anchorLog, -0.25, 0.25);

  const logPath: number[] = new Array(horizon + 1);
  logPath[0] = anchorLog;
  let curLog = anchorLog;

  for (let h = 1; h <= horizon; h++) {
    const momDecay = 0.90 ** h;
    const rsiDecay = 0.88 ** h;
    const ouStep = (endLogMid - curLog) * (1 - Math.exp(-ouLambda));
    const stepLog = clamp(momentumPerBar * momDecay + rsiPush * rsiDecay + ouStep * 0.35, -0.04, 0.04);
    curLog = clamp(curLog + stepLog, anchorLog - 0.65, anchorLog + 0.65);
    logPath[h] = curLog;
  }

  const regimeDir = momentumPerBar + rsiPush + gapToMid * 0.02;
  const emaDiffRel = lastEma9 && lastEma21 && lastEma21 > 0 ? (lastEma9 - lastEma21) / lastEma21 : 0;
  const emaCrossUp = emaDiffRel > 0.0002;
  const emaCrossDn = emaDiffRel < -0.0002;
  const emaTag = emaCrossUp ? "EMA9>EMA21" : emaCrossDn ? "EMA9<EMA21" : "EMA9≈EMA21";
  const labelTh =
    lastRsi >= 70
      ? `RSI ${lastRsi.toFixed(0)} สูง (แรงดึงย่อตัว)`
      : lastRsi <= 30
        ? `RSI ${lastRsi.toFixed(0)} ต่ำ (แรงดีดกลับ)`
        : regimeDir > 0.0005 || regimeDir < -0.0005
          ? `${emaTag} · RSI ${lastRsi.toFixed(0)}`
          : `สมดุล · RSI ${lastRsi.toFixed(0)}`;

  const mode =
    lastRsi >= 70
      ? "rsiHigh"
      : lastRsi <= 30
        ? "rsiLow"
        : Math.abs(regimeDir) > 0.0005 && emaCrossUp
          ? "bull"
          : Math.abs(regimeDir) > 0.0005 && emaCrossDn
            ? "bear"
            : "flat";
  return { logPath, labelTh, mode, rsi: Math.round(lastRsi) };
}

interface CoreProjection {
  points: ForecastPoint[];
  models: ForecastModelSummary[];
  topAnalogs: AnalogMatch[];
  confidenceScore: number;
  direction: ForecastDirection;
  expectedChangePct: number;
  targetPrice: number;
  upperP90: number;
  lowerP10: number;
  upperP75: number;
  lowerP25: number;
}

function computeCoreProjection(
  slice: SeriesSlice,
  interval: KlineInterval,
  horizon: ForecastHorizon,
  atrPercentAtEnd: number,
  lrcLength = 150,
): CoreProjection {
  const { candles, endIdx, logCloses } = slice;
  const anchorCandle = candles[endIdx];
  const anchorPrice = anchorCandle.close;
  const anchorTime = anchorCandle.time;
  const anchorLog = logCloses[endIdx];
  const stepSec = INTERVAL_SECONDS[interval];

  const lrc = projectLrcLog(logCloses, endIdx, horizon, lrcLength);
  const holt = projectHoltLog(logCloses, endIdx, horizon);
  const analog = projectAnalogLog(slice, horizon);
  const regime = projectRegimeLog(slice, lrc.endLogMid, horizon);

  // Normalize weights depending on analog availability
  const rawW: Record<ForecastModelKey, number> = {
    analog: analog.available ? BASE_WEIGHTS.analog : 0,
    holt: BASE_WEIGHTS.holt,
    lrc: BASE_WEIGHTS.lrc,
    regime: BASE_WEIGHTS.regime,
  };
  const totalW = rawW.analog + rawW.holt + rawW.lrc + rawW.regime;
  const normW: Record<ForecastModelKey, number> = {
    analog: rawW.analog / totalW,
    holt: rawW.holt / totalW,
    lrc: rawW.lrc / totalW,
    regime: rawW.regime / totalW,
  };

  const sigmaBar = clamp(atrPercentAtEnd, 0.001, 0.15);
  const points: ForecastPoint[] = new Array(horizon + 1);

  for (let h = 0; h <= horizon; h++) {
    const time = anchorTime + h * stepSec;
    const lrcLog = lrc.logPath[h];
    const holtLog = holt.logPath[h];
    const analogLog = analog.logPath[h];
    const regimeLog = regime.logPath[h];

    if (h === 0) {
      points[0] = {
        step: 0,
        time,
        median: anchorPrice,
        p10: anchorPrice,
        p25: anchorPrice,
        p75: anchorPrice,
        p90: anchorPrice,
        lrc: anchorPrice,
        holt: anchorPrice,
        analog: analog.available ? anchorPrice : null,
        regime: anchorPrice,
      };
      continue;
    }

    const activeLogs: number[] = [lrcLog, holtLog, regimeLog];
    if (analog.available && analogLog !== null) activeLogs.push(analogLog);

    const medLog =
      normW.lrc * lrcLog
      + normW.holt * holtLog
      + normW.regime * regimeLog
      + (analog.available && analogLog !== null ? normW.analog * analogLog : 0);

    const volCone = sigmaBar * Math.sqrt(h);
    const modelDispersion = stdDevSample(activeLogs);
    let analogHalfBand = 0;
    if (analog.available && analog.p10Offsets[h] !== null && analog.p90Offsets[h] !== null) {
      analogHalfBand = Math.max(0, (analog.p90Offsets[h]! - analog.p10Offsets[h]!) / (2 * Z_90));
    }

    const combinedSigma = Math.max(
      0.0005 * Math.sqrt(h),
      0.55 * volCone + 0.30 * modelDispersion + (analog.available ? 0.15 * analogHalfBand : 0.15 * volCone),
    );

    const median = Math.exp(medLog);
    const p10Raw = Math.exp(medLog - Z_90 * combinedSigma);
    const p25Raw = Math.exp(medLog - Z_75 * combinedSigma);
    const p75Raw = Math.exp(medLog + Z_75 * combinedSigma);
    const p90Raw = Math.exp(medLog + Z_90 * combinedSigma);

    const p25 = Math.min(median, Math.max(1e-12, p25Raw));
    const p10 = Math.min(p25, Math.max(1e-12, p10Raw));
    const p75 = Math.max(median, p75Raw);
    const p90 = Math.max(p75, p90Raw);

    points[h] = {
      step: h,
      time,
      median,
      p10,
      p25,
      p75,
      p90,
      lrc: Math.exp(lrcLog),
      holt: Math.exp(holtLog),
      analog: analog.available && analogLog !== null ? Math.exp(analogLog) : null,
      regime: Math.exp(regimeLog),
    };
  }

  const endPt = points[horizon];
  const expectedChangePct = ((endPt.median - anchorPrice) / anchorPrice) * 100;
  const direction: ForecastDirection =
    expectedChangePct >= 0.35 ? "BULLISH" : expectedChangePct <= -0.35 ? "BEARISH" : "NEUTRAL";

  const wKeys: ForecastModelKey[] = ["analog", "holt", "lrc", "regime"];
  const wPcts: Record<ForecastModelKey, number> = { analog: 0, holt: 0, lrc: 0, regime: 0 };
  const activeKeys = wKeys.filter((k) => normW[k] > 0);
  let assignedPct = 0;
  const remainders: { key: ForecastModelKey; rem: number }[] = [];
  for (const k of activeKeys) {
    const exact = normW[k] * 100;
    const floored = Math.floor(exact);
    wPcts[k] = floored;
    assignedPct += floored;
    remainders.push({ key: k, rem: exact - floored });
  }
  remainders.sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < 100 - assignedPct && i < remainders.length; i++) {
    wPcts[remainders[i].key] += 1;
  }

  const models: ForecastModelSummary[] = [
    {
      key: "analog",
      nameTh: "เทียบทรงกราฟในอดีต",
      weightPct: wPcts.analog,
      targetPrice: endPt.analog ?? endPt.median,
      changePct: analog.available && endPt.analog !== null ? ((endPt.analog - anchorPrice) / anchorPrice) * 100 : 0,
      available: analog.available,
      detail: { kind: "analog", matchCount: analog.available ? analog.matchCount : 0, avgCorrPct: analog.available ? Math.round(analog.avgCorr * 100) : 0 },
      detailTh: analog.available
        ? `พบ ${analog.matchCount} ช่วงคล้าย (เฉลี่ย ${(analog.avgCorr * 100).toFixed(0)}%)`
        : "ประวัติคล้ายไม่พอ (<3 ช่วง) กระจายน้ำหนักแล้ว",
    },
    {
      key: "holt",
      nameTh: "แนวโน้มลดแรงเหวี่ยง",
      weightPct: wPcts.holt,
      targetPrice: endPt.holt,
      changePct: ((endPt.holt - anchorPrice) / anchorPrice) * 100,
      available: true,
      detail: { kind: "holt", trendPctPerBar: holt.trendPerBar * 100 },
      detailTh: `ความชันถ่วงน้ำหนัก ${holt.trendPerBar >= 0 ? "+" : ""}${(holt.trendPerBar * 100).toFixed(2)}%/แท่ง`,
    },
    {
      key: "lrc",
      nameTh: "กรอบแนวโน้ม LRC",
      weightPct: wPcts.lrc,
      targetPrice: endPt.lrc,
      changePct: ((endPt.lrc - anchorPrice) / anchorPrice) * 100,
      available: true,
      detail: { kind: "lrc", usedLength: lrc.usedLength, r2: lrc.r2, sigmaPct: lrc.stdDev * 100 },
      detailTh: `L=${lrc.usedLength} · R² = ${lrc.r2.toFixed(2)} · σ = ${(lrc.stdDev * 100).toFixed(2)}%`,
    },
    {
      key: "regime",
      nameTh: "แรงส่งตามภาวะตลาด",
      weightPct: wPcts.regime,
      targetPrice: endPt.regime,
      changePct: ((endPt.regime - anchorPrice) / anchorPrice) * 100,
      available: true,
      detail: { kind: "regime", mode: regime.mode, rsi: regime.rsi },
      detailTh: regime.labelTh,
    },
  ];

  // Confidence score (0..100) from model consensus, fit quality (R² / analog similarity)
  const modelLogsEnd = [
    Math.log(endPt.lrc) - anchorLog,
    Math.log(endPt.holt) - anchorLog,
    Math.log(endPt.regime) - anchorLog,
  ];
  if (analog.available && endPt.analog !== null) {
    modelLogsEnd.push(Math.log(endPt.analog) - anchorLog);
  }
  const netSign = Math.sign(Math.log(endPt.median) - anchorLog);
  const agreeCount =
    netSign === 0
      ? modelLogsEnd.filter((d) => Math.abs(d) < 0.005).length
      : modelLogsEnd.filter((d) => Math.sign(d) === netSign).length;
  const consensusScore = (agreeCount / modelLogsEnd.length) * 45;
  const fitStrength = analog.available
    ? (0.5 * lrc.r2 + 0.5 * clamp(analog.avgCorr, 0, 1)) * 35
    : lrc.r2 * 35;
  const spreadPenalty = clamp((endPt.p90 - endPt.p10) / anchorPrice, 0, 0.5) * 20;
  const confidenceScore = Math.round(clamp(20 + consensusScore + fitStrength - spreadPenalty, 15, 95));

  return {
    points,
    models,
    topAnalogs: analog.topAnalogs,
    confidenceScore,
    direction,
    expectedChangePct,
    targetPrice: endPt.median,
    upperP90: endPt.p90,
    lowerP10: endPt.p10,
    upperP75: endPt.p75,
    lowerP25: endPt.p25,
  };
}

/**
 * Walk-Forward Backtest on historical slices using real subsequent candles (no leakage).
 */
export function runWalkForwardBacktest(
  candles: readonly Candle[],
  interval: KlineInterval,
  horizon: ForecastHorizon,
  precomputed?: { logCloses: number[]; logReturns: number[]; closes: number[]; atrPct: number[] },
  lrcLength = 150,
): BacktestMetrics | null {
  const n = candles.length;
  const resolvedLrc = clamp(Math.trunc(lrcLength), 20, 300);
  const minTrain = Math.max(120, resolvedLrc);
  if (n < minTrain + horizon + 4) return null;

  let logCloses: number[];
  let logReturns: number[];
  let closes: number[];
  let atrPct: number[];

  if (precomputed) {
    ({ logCloses, logReturns, closes, atrPct } = precomputed);
  } else {
    closes = candles.map((c) => c.close);
    if (closes.some((c) => !Number.isFinite(c) || c <= 0)) return null;
    logCloses = closes.map((c) => Math.log(c));
    logReturns = new Array(Math.max(0, n - 1));
    for (let i = 0; i < n - 1; i++) logReturns[i] = logCloses[i + 1] - logCloses[i];
    const atr = calcAtr(candles, 14);
    atrPct = candles.map((c, i) => ((atr[i] ?? (c.high - c.low)) / c.close));
  }

  const maxAnchor = n - 1 - horizon;
  const span = maxAnchor - minTrain;
  if (span < 0) return null;

  const targetSamples = 16;
  const step = Math.max(1, Math.floor(span / Math.max(1, targetSamples - 1)));
  const anchors: number[] = [];
  for (let idx = minTrain; idx <= maxAnchor; idx += step) {
    anchors.push(idx);
    if (anchors.length >= targetSamples) break;
  }
  if (anchors.length === 0) return null;

  let dirCorrect = 0;
  let apeSum = 0;
  let naiveApeSum = 0;
  let bandHits = 0;
  let biasSum = 0;

  for (const anchorIdx of anchors) {
    const core = computeCoreProjection(
      { candles, endIdx: anchorIdx, logCloses, logReturns, closes },
      interval,
      horizon,
      atrPct[anchorIdx] ?? 0.01,
      resolvedLrc,
    );
    const actualStart = closes[anchorIdx];
    const actualEnd = closes[anchorIdx + horizon];
    const actualMove = actualEnd - actualStart;
    const predMove = core.targetPrice - actualStart;

    if ((actualMove >= 0 && predMove >= 0) || (actualMove < 0 && predMove < 0)) {
      dirCorrect += 1;
    }
    const ape = Math.abs(core.targetPrice - actualEnd) / actualEnd;
    const naiveApe = Math.abs(actualStart - actualEnd) / actualEnd;
    apeSum += ape;
    naiveApeSum += naiveApe;
    if (actualEnd >= core.lowerP10 && actualEnd <= core.upperP90) {
      bandHits += 1;
    }
    biasSum += (core.targetPrice - actualEnd) / actualEnd;
  }

  const k = anchors.length;
  return {
    sampleCount: k,
    directionHitRate: Math.round((dirCorrect / k) * 1000) / 10,
    mapePct: Math.round((apeSum / k) * 10000) / 100,
    naiveMapePct: Math.round((naiveApeSum / k) * 10000) / 100,
    bandCoverage80Pct: Math.round((bandHits / k) * 1000) / 10,
    biasPct: Math.round((biasSum / k) * 10000) / 100,
  };
}

/**
 * Generate full Ensemble Price Forecast + Confidence Cone + Optional Walk-Forward Backtest.
 */
export function buildForecastResult(
  candles: readonly Candle[],
  interval: KlineInterval,
  horizon: ForecastHorizon,
  opts: { includeBacktest?: boolean; cachedBacktest?: BacktestMetrics | null; lrcLength?: number } = {},
): ForecastResult | null {
  if (candles.length < 30) return null;

  const lrcLength = clamp(Math.trunc(opts.lrcLength ?? 150), 20, 300);
  const n = candles.length;
  const endIdx = n - 1;
  const closes = candles.map((c) => c.close);
  if (closes.some((c) => !Number.isFinite(c) || c <= 0)) return null;
  const logCloses = closes.map((c) => Math.log(c));
  const logReturns = new Array<number>(Math.max(0, n - 1));
  for (let i = 0; i < n - 1; i++) logReturns[i] = logCloses[i + 1] - logCloses[i];

  const atr = calcAtr(candles, 14);
  const atrPct = candles.map((c, i) => (atr[i] ?? (c.high - c.low)) / c.close);

  const core = computeCoreProjection(
    { candles, endIdx, logCloses, logReturns, closes },
    interval,
    horizon,
    atrPct[endIdx] ?? 0.01,
    lrcLength,
  );

  const includeBacktest = opts.includeBacktest !== false;
  const backtest = includeBacktest
    ? runWalkForwardBacktest(candles, interval, horizon, { logCloses, logReturns, closes, atrPct }, lrcLength)
    : (opts.cachedBacktest ?? null);

  let finalConfidence = core.confidenceScore;
  if (backtest && backtest.sampleCount >= 5) {
    const dirBonus = ((backtest.directionHitRate - 50) / 50) * 15;
    const skillBonus =
      backtest.naiveMapePct > 0
        ? backtest.mapePct <= backtest.naiveMapePct
          ? 5
          : -5
        : backtest.mapePct === 0
          ? 0
          : -5;
    finalConfidence = Math.round(clamp(finalConfidence + dirBonus + skillBonus, 10, 95));
  }

  const anchorCandle = candles[endIdx];
  const endPoint = core.points[horizon];

  return {
    interval,
    horizon,
    anchorTime: anchorCandle.time,
    anchorPrice: anchorCandle.close,
    targetTime: endPoint.time,
    targetPrice: core.targetPrice,
    expectedChangePct: core.expectedChangePct,
    direction: core.direction,
    upperP90: core.upperP90,
    lowerP10: core.lowerP10,
    upperP75: core.upperP75,
    lowerP25: core.lowerP25,
    confidenceScore: finalConfidence,
    points: core.points,
    models: core.models,
    topAnalogs: core.topAnalogs,
    backtest,
    disclaimerTh: DISCLAIMER_TH,
  };
}
