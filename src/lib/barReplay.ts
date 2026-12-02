// Pure Bar Replay speed helpers and scaled BigInt decimal Paper Trading engine.
// All USD, balance, margin, and PnL math uses scaled BigInt arithmetic (Iron Rule #20).

export const REPLAY_SPEEDS = [0.5, 1, 2, 5, 10] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

export function replayIntervalMs(speed: ReplaySpeed): number {
  return Math.round(1000 / speed);
}

export interface LogicalRangeLike {
  from: number;
  to: number;
}

/**
 * คำนวณช่วง visible logical range ระหว่าง Bar Replay ให้กราฟเลื่อนซ้ายตามแท่งใหม่
 * - Play / Step +1 (delta 1..3): ขยับขอบขวาตามแท่งใหม่ รักษา span เดิม
 * - Step -1 (delta -1..-3): เลื่อนกลับ หรือ re-frame ถ้าแท่งหลุดจอ
 * - scrub กระโดดไกล / ครั้งแรก: จัดเฟรมให้แท่งปัจจุบันอยู่ใกล้ขอบขวาเว้น rightPad
 */
export function calcReplayVisibleRange(
  prevRange: LogicalRangeLike | null,
  prevIdx: number | null,
  nextIdx: number,
): LogicalRangeLike | null {
  if (!prevRange || !Number.isFinite(prevRange.from) || !Number.isFinite(prevRange.to) || !Number.isFinite(nextIdx)) {
    return null;
  }
  const span = Math.max(20, prevRange.to - prevRange.from);
  const rightPad = Math.max(6, Math.min(16, Math.round(span * 0.14)));
  const frame = (): LogicalRangeLike => ({ from: nextIdx + rightPad - span, to: nextIdx + rightPad });
  if (prevIdx === null) {
    if (nextIdx > prevRange.to - rightPad || nextIdx < prevRange.from + 4) return frame();
    return prevRange;
  }
  const delta = nextIdx - prevIdx;
  if (delta === 0) {
    return prevRange;
  }
  if (delta > 0 && delta <= 3) {
    if (nextIdx < prevRange.from + 4) return frame();
    const nextTo = Math.max(prevRange.to + delta, nextIdx + rightPad);
    return { from: nextTo - span, to: nextTo };
  }
  if (delta < 0 && delta >= -3) {
    const from = prevRange.from + delta;
    const to = prevRange.to + delta;
    if (nextIdx < from + 4 || nextIdx > to - 2) return frame();
    return { from, to };
  }
  return frame();
}

export interface ReplayPosition {
  side: "long" | "short";
  entryPrice: number;
  entryTime: number;
  marginUsd: number;
  leverage: number;
}

export interface ReplayTrade {
  id: string;
  side: "long" | "short";
  entryPrice: number;
  exitPrice: number;
  entryTime: number;
  exitTime: number;
  marginUsd: number;
  leverage: number;
  pnlUsd: number;
  pnlPct: number;
}

export interface ReplayPaperState {
  initialBalanceUsd: number;
  balanceUsd: number;
  position: ReplayPosition | null;
  trades: ReplayTrade[];
}

export interface ReplayPaperStats {
  equityUsd: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  unrealizedPct: number;
  winCount: number;
  lossCount: number;
  winRatePct: number;
}

const USD_DECIMALS = 6;
const PRICE_DECIMALS = 12;
const LEV_DECIMALS = 4;
const PCT_DECIMALS = 4;

const LEV_SCALE = 10n ** BigInt(LEV_DECIMALS);
const PCT_SCALE = 10n ** BigInt(PCT_DECIMALS);

/** Convert a finite JS number to a scaled BigInt via decimal string parsing (no binary float ops). */
function toScaled(value: number, decimals: number): bigint {
  if (!Number.isFinite(value)) return 0n;
  const neg = value < 0;
  const abs = Math.abs(value);
  // Avoid exponential notation for values >= 1e20
  if (abs >= 1e20) return 0n;
  const str = abs.toFixed(decimals);
  const dot = str.indexOf(".");
  const intPart = dot === -1 ? str : str.slice(0, dot);
  const fracPart = dot === -1 ? "" : str.slice(dot + 1).padEnd(decimals, "0").slice(0, decimals);
  const raw = BigInt(`${intPart}${fracPart}`);
  return neg && raw !== 0n ? -raw : raw;
}

/** Convert a scaled BigInt back to a clean decimal JS number. */
function fromScaled(scaled: bigint, decimals: number): number {
  if (scaled === 0n) return 0;
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  const str = abs.toString().padStart(decimals + 1, "0");
  const split = str.length - decimals;
  const intPart = str.slice(0, split);
  const fracPart = str.slice(split).replace(/0+$/, "");
  const out = fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
  return Number(neg ? `-${out}` : out);
}

/** Integer division rounded half-away-from-zero. */
function divRoundHalfUp(num: bigint, den: bigint): bigint {
  if (den === 0n) return 0n;
  let n = num;
  let d = den;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const neg = n < 0n;
  const absN = neg ? -n : n;
  const q = absN / d;
  const r = absN % d;
  const rounded = r * 2n >= d ? q + 1n : q;
  return neg && rounded !== 0n ? -rounded : rounded;
}

function computePositionPnlScaled(
  pos: ReplayPosition,
  exitPrice: number,
): { pnlScaled: bigint; pnlPctScaled: bigint } {
  const entryScaled = toScaled(pos.entryPrice, PRICE_DECIMALS);
  const exitScaled = toScaled(exitPrice, PRICE_DECIMALS);
  if (entryScaled <= 0n || exitScaled <= 0n) {
    return { pnlScaled: 0n, pnlPctScaled: 0n };
  }
  const marginScaled = toScaled(pos.marginUsd, USD_DECIMALS);
  const levScaled = toScaled(pos.leverage, LEV_DECIMALS);
  if (marginScaled <= 0n || levScaled <= 0n) {
    return { pnlScaled: 0n, pnlPctScaled: 0n };
  }

  const priceDiff = pos.side === "long" ? exitScaled - entryScaled : entryScaled - exitScaled;
  const pnlScaled = divRoundHalfUp(marginScaled * levScaled * priceDiff, LEV_SCALE * entryScaled);
  const pnlPctScaled = divRoundHalfUp(100n * PCT_SCALE * levScaled * priceDiff, LEV_SCALE * entryScaled);
  return { pnlScaled, pnlPctScaled };
}

export function createInitialReplayPaper(initialBalanceUsd = 10_000): ReplayPaperState {
  const valid =
    Number.isFinite(initialBalanceUsd) && initialBalanceUsd > 0 && toScaled(initialBalanceUsd, USD_DECIMALS) > 0n
      ? initialBalanceUsd
      : 10_000;
  const cleanBalance = fromScaled(toScaled(valid, USD_DECIMALS), USD_DECIMALS);
  return {
    initialBalanceUsd: cleanBalance,
    balanceUsd: cleanBalance,
    position: null,
    trades: [],
  };
}

export function closeReplayPosition(
  state: ReplayPaperState,
  price: number,
  time: number,
): ReplayPaperState {
  if (!state.position) return state;
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(time) || toScaled(price, PRICE_DECIMALS) <= 0n) {
    return state;
  }

  const pos = state.position;
  const { pnlScaled, pnlPctScaled } = computePositionPnlScaled(pos, price);
  const balScaled = toScaled(state.balanceUsd, USD_DECIMALS);
  const marginScaled = toScaled(pos.marginUsd, USD_DECIMALS);
  const settledScaled = balScaled + marginScaled + pnlScaled;
  const clampedBalance = settledScaled < 0n ? 0n : settledScaled;
  // Conservation invariant: realized loss cannot exceed total equity (bal + margin)
  const effectivePnlScaled = settledScaled < 0n ? -(balScaled + marginScaled) : pnlScaled;
  const effectivePctScaled =
    settledScaled < 0n && marginScaled > 0n
      ? divRoundHalfUp(effectivePnlScaled * 100n * PCT_SCALE, marginScaled)
      : pnlPctScaled;

  const trade: ReplayTrade = {
    id: `rp-${state.trades.length + 1}-${pos.entryTime}-${time}`,
    side: pos.side,
    entryPrice: pos.entryPrice,
    exitPrice: price,
    entryTime: pos.entryTime,
    exitTime: time,
    marginUsd: pos.marginUsd,
    leverage: pos.leverage,
    pnlUsd: fromScaled(effectivePnlScaled, USD_DECIMALS),
    pnlPct: fromScaled(effectivePctScaled, PCT_DECIMALS),
  };

  return {
    initialBalanceUsd: state.initialBalanceUsd,
    balanceUsd: fromScaled(clampedBalance, USD_DECIMALS),
    position: null,
    trades: [...state.trades, trade],
  };
}

export function openReplayPosition(
  state: ReplayPaperState,
  side: "long" | "short",
  price: number,
  time: number,
  marginUsd: number,
  leverage: number,
): ReplayPaperState {
  if (
    !Number.isFinite(price) || price <= 0
    || !Number.isFinite(time)
    || !Number.isFinite(marginUsd) || marginUsd <= 0
    || !Number.isFinite(leverage) || leverage <= 0
  ) {
    return state;
  }

  const priceScaled = toScaled(price, PRICE_DECIMALS);
  const marginScaled = toScaled(marginUsd, USD_DECIMALS);
  const levScaled = toScaled(leverage, LEV_DECIMALS);
  if (priceScaled <= 0n || marginScaled <= 0n || levScaled <= 0n) {
    return state;
  }

  // Atomic check before settling any existing position so an unaffordable flip never destroys the open trade.
  if (state.position) {
    const { pnlScaled } = computePositionPnlScaled(state.position, price);
    const balScaled = toScaled(state.balanceUsd, USD_DECIMALS);
    const lockedScaled = toScaled(state.position.marginUsd, USD_DECIMALS);
    const projectedAvailScaled = balScaled + lockedScaled + pnlScaled;
    if (projectedAvailScaled <= 0n || marginScaled > projectedAvailScaled) {
      return state;
    }
  } else {
    const availScaled = toScaled(state.balanceUsd, USD_DECIMALS);
    if (availScaled <= 0n || marginScaled > availScaled) {
      return state;
    }
  }

  const settled = state.position ? closeReplayPosition(state, price, time) : state;

  const availScaled = toScaled(settled.balanceUsd, USD_DECIMALS);
  if (availScaled <= 0n || marginScaled > availScaled) {
    return state;
  }

  const nextBalanceScaled = availScaled - marginScaled;

  return {
    initialBalanceUsd: settled.initialBalanceUsd,
    balanceUsd: fromScaled(nextBalanceScaled, USD_DECIMALS),
    position: {
      side,
      entryPrice: price,
      entryTime: time,
      marginUsd: fromScaled(marginScaled, USD_DECIMALS),
      leverage,
    },
    trades: settled.trades,
  };
}

export function calcReplayUnrealized(
  position: ReplayPosition | null,
  currentPrice: number | null,
): { pnlUsd: number; pnlPct: number } {
  if (!position || currentPrice === null || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    return { pnlUsd: 0, pnlPct: 0 };
  }
  const { pnlScaled, pnlPctScaled } = computePositionPnlScaled(position, currentPrice);
  return {
    pnlUsd: fromScaled(pnlScaled, USD_DECIMALS),
    pnlPct: fromScaled(pnlPctScaled, PCT_DECIMALS),
  };
}

export function calcReplayStats(
  state: ReplayPaperState,
  currentPrice: number | null,
): ReplayPaperStats {
  let realizedScaled = 0n;
  let winCount = 0;
  let lossCount = 0;

  for (const t of state.trades) {
    const tPnlScaled = toScaled(t.pnlUsd, USD_DECIMALS);
    realizedScaled += tPnlScaled;
    if (tPnlScaled > 0n) winCount += 1;
    else if (tPnlScaled < 0n) lossCount += 1;
  }

  const unrealized = calcReplayUnrealized(state.position, currentPrice);
  const unrealizedScaled = toScaled(unrealized.pnlUsd, USD_DECIMALS);
  const balScaled = toScaled(state.balanceUsd, USD_DECIMALS);
  const lockedScaled = state.position ? toScaled(state.position.marginUsd, USD_DECIMALS) : 0n;
  const rawEquityScaled = balScaled + lockedScaled + unrealizedScaled;
  const equityScaled = rawEquityScaled < 0n ? 0n : rawEquityScaled;

  const totalTrades = state.trades.length;
  const winRateScaled = totalTrades > 0
    ? divRoundHalfUp(BigInt(winCount) * 100n * PCT_SCALE, BigInt(totalTrades))
    : 0n;

  return {
    equityUsd: fromScaled(equityScaled, USD_DECIMALS),
    realizedPnlUsd: fromScaled(realizedScaled, USD_DECIMALS),
    unrealizedPnlUsd: unrealized.pnlUsd,
    unrealizedPct: unrealized.pnlPct,
    winCount,
    lossCount,
    winRatePct: fromScaled(winRateScaled, PCT_DECIMALS),
  };
}
