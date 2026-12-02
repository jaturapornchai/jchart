import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REPLAY_SPEEDS,
  calcReplayVisibleRange,
  calcReplayStats,
  calcReplayUnrealized,
  closeReplayPosition,
  createInitialReplayPaper,
  openReplayPosition,
  replayIntervalMs,
} from "../src/lib/barReplay.ts";

test("barReplay: replayIntervalMs maps all supported speeds accurately", () => {
  assert.deepEqual([...REPLAY_SPEEDS], [0.5, 1, 2, 5, 10]);
  assert.equal(replayIntervalMs(0.5), 2000);
  assert.equal(replayIntervalMs(1), 1000);
  assert.equal(replayIntervalMs(2), 500);
  assert.equal(replayIntervalMs(5), 200);
  assert.equal(replayIntervalMs(10), 100);
});

test("barReplay: Long and Short open/close scaled BigInt PnL avoids binary float drift", () => {
  let state = createInitialReplayPaper(10_000);
  assert.equal(state.initialBalanceUsd, 10_000);
  assert.equal(state.balanceUsd, 10_000);
  assert.equal(state.position, null);
  assert.deepEqual(state.trades, []);

  // Open Long: $1,000 margin, 10x leverage, entry 100 -> balance becomes $9,000
  state = openReplayPosition(state, "long", 100, 1796000000, 1000, 10);
  assert.ok(state.position);
  assert.equal(state.balanceUsd, 9000);

  // Close Long at 110 (+10% move * 10x = +$1,000, +100% ROE)
  state = closeReplayPosition(state, 110, 1796003600);
  assert.equal(state.position, null);
  assert.equal(state.balanceUsd, 11_000);
  assert.equal(state.trades.length, 1);
  assert.equal(state.trades[0].pnlUsd, 1000);
  assert.equal(state.trades[0].pnlPct, 100);

  // Open Short: $2,000 margin, 5x leverage, entry 200 -> balance becomes $9,000
  state = openReplayPosition(state, "short", 200, 1796007200, 2000, 5);
  assert.equal(state.balanceUsd, 9000);

  // Close Short at 180 (+10% drop * 5x = +$1,000, +50% ROE)
  state = closeReplayPosition(state, 180, 1796010800);
  assert.equal(state.position, null);
  assert.equal(state.balanceUsd, 12_000);
  assert.equal(state.trades[1].pnlUsd, 1000);
  assert.equal(state.trades[1].pnlPct, 50);

  // Fractional BigInt precision check (0.1 + 0.2 === 0.3 without float drift)
  let frac = createInitialReplayPaper(100);
  frac = openReplayPosition(frac, "long", 10, 1000, 10, 1);
  frac = closeReplayPosition(frac, 10.1, 2000); // +0.1 USD
  frac = openReplayPosition(frac, "long", 10, 3000, 10, 1);
  frac = closeReplayPosition(frac, 10.2, 4000); // +0.2 USD
  assert.equal(frac.trades[0].pnlUsd, 0.1);
  assert.equal(frac.trades[1].pnlUsd, 0.2);
  assert.equal(frac.balanceUsd, 100.3);
  const fracStats = calcReplayStats(frac, 10.2);
  assert.equal(fracStats.realizedPnlUsd, 0.3);
  assert.equal(fracStats.equityUsd, 100.3);
});

test("barReplay: unrealized PnL, auto-flipping positions, balance guard, and calcReplayStats", () => {
  let state = createInitialReplayPaper(5000);

  // Insufficient balance check leaves state unchanged
  const rejected = openReplayPosition(state, "long", 100, 1000, 6000, 5);
  assert.equal(rejected.position, null);
  assert.equal(rejected.balanceUsd, 5000);

  // Open Long $1,000 @ 100, 5x
  state = openReplayPosition(state, "long", 100, 1000, 1000, 5);
  assert.equal(state.balanceUsd, 4000);

  // Unrealized at 95 (-5% * 5x = -25% = -$250)
  const unreal = calcReplayUnrealized(state.position, 95);
  assert.equal(unreal.pnlUsd, -250);
  assert.equal(unreal.pnlPct, -25);

  const midStats = calcReplayStats(state, 95);
  assert.equal(midStats.equityUsd, 4750);
  assert.equal(midStats.unrealizedPnlUsd, -250);
  assert.equal(midStats.unrealizedPct, -25);
  assert.equal(midStats.winCount, 0);
  assert.equal(midStats.lossCount, 0);

  // Auto-flip to Short at price 95 with $1,000 margin, 10x
  // Long settles at -$250 -> balance becomes 4750, then deducts $1,000 -> 3750
  state = openReplayPosition(state, "short", 95, 2000, 1000, 10);
  assert.equal(state.trades.length, 1);
  assert.equal(state.trades[0].side, "long");
  assert.equal(state.trades[0].pnlUsd, -250);
  assert.equal(state.balanceUsd, 3750);
  assert.ok(state.position);
  assert.equal(state.position.side, "short");
  assert.equal(state.position.entryPrice, 95);

  // Short moves in favor to 85.5 (+10% drop * 10x = +$1,000, +100% ROE)
  const flippedStats = calcReplayStats(state, 85.5);
  assert.equal(flippedStats.realizedPnlUsd, -250);
  assert.equal(flippedStats.unrealizedPnlUsd, 1000);
  assert.equal(flippedStats.unrealizedPct, 100);
  assert.equal(flippedStats.equityUsd, 5750);
  assert.equal(flippedStats.lossCount, 1);
  assert.equal(flippedStats.winCount, 0);
  assert.equal(flippedStats.winRatePct, 0);

  // Close Short at 85.5 -> 1 win, 1 loss => 50% win rate
  state = closeReplayPosition(state, 85.5, 3000);
  const finalStats = calcReplayStats(state, 85.5);
  assert.equal(finalStats.equityUsd, 5750);
  assert.equal(finalStats.realizedPnlUsd, 750);
  assert.equal(finalStats.unrealizedPnlUsd, 0);
  assert.equal(finalStats.winCount, 1);
  assert.equal(finalStats.lossCount, 1);
  assert.equal(finalStats.winRatePct, 50);
});

test("barReplay: calcReplayVisibleRange returns null for missing/invalid range", () => {
  assert.equal(calcReplayVisibleRange(null, 10, 11), null);
  assert.equal(calcReplayVisibleRange({ from: NaN, to: 50 }, 10, 11), null);
  assert.equal(calcReplayVisibleRange({ from: 0, to: Infinity }, 10, 11), null);
});

test("barReplay: Play (+1) auto-scrolls the window left, keeping span", () => {
  // span 100 → rightPad 14. prevTo 114, nextIdx 101 → max(115, 115) = 115
  const r = calcReplayVisibleRange({ from: 14, to: 114 }, 100, 101)!;
  assert.deepEqual(r, { from: 15, to: 115 });
  assert.equal(r.to - r.from, 100);
  // ขอบขวายังอยู่ไกลกว่า nextIdx+pad → ยังขยับตาม delta เสมอ
  const r2 = calcReplayVisibleRange({ from: 0, to: 200 }, 50, 51)!;
  assert.deepEqual(r2, { from: 1, to: 201 });
});

test("barReplay: Play right-edge clamping pulls the edge back to nextIdx + rightPad", () => {
  // prevTo ใกล้แท่งมาก → nextIdx + rightPad ชนะ
  const r = calcReplayVisibleRange({ from: 0, to: 100 }, 99, 102)!;
  assert.equal(r.to, 102 + 14);
  assert.equal(r.to - r.from, 100);
});

test("barReplay: Step back (-1) shifts window, or re-frames when bar leaves it", () => {
  const shifted = calcReplayVisibleRange({ from: 0, to: 100 }, 50, 49)!;
  assert.deepEqual(shifted, { from: -1, to: 99 });
  // แท่งที่ถอยไปอยู่ซ้ายสุดของจอ (< from + 4) → re-frame
  const reframed = calcReplayVisibleRange({ from: 48, to: 148 }, 50, 49)!;
  assert.deepEqual(reframed, { from: 49 + 14 - 100, to: 49 + 14 });
});

test("barReplay: scrub jump frames the current bar near the right edge", () => {
  const r = calcReplayVisibleRange({ from: 0, to: 100 }, 80, 30)!;
  assert.deepEqual(r, { from: 30 + 14 - 100, to: 30 + 14 });
  const small = calcReplayVisibleRange({ from: 0, to: 10 }, 5, 60)!;
  // span ต่ำสุด 20, rightPad = max(6, min(16, round(2.8)=3)) = 6
  assert.deepEqual(small, { from: 60 + 6 - 20, to: 60 + 6 });
});

test("barReplay: first apply (no prevIdx) keeps range if bar visible, else frames", () => {
  const keep = { from: 0, to: 100 };
  assert.equal(calcReplayVisibleRange(keep, null, 50), keep);
  assert.deepEqual(calcReplayVisibleRange(keep, null, 99), { from: 99 + 14 - 100, to: 99 + 14 });
  assert.deepEqual(calcReplayVisibleRange(keep, null, 2), { from: 2 + 14 - 100, to: 2 + 14 });
});

test("barReplay: Round 2 bankruptcy conservation, atomic flip, underflow guards, and delta=0 viewport", () => {
  // 1. Bankruptcy clamp preserves initialBalance + realizedPnl === equity
  let bankrupt = createInitialReplayPaper(10_000);
  bankrupt = openReplayPosition(bankrupt, "short", 100, 1000, 10_000, 10);
  bankrupt = closeReplayPosition(bankrupt, 300, 2000);
  const bStats = calcReplayStats(bankrupt, 300);
  assert.equal(bStats.equityUsd, 0);
  assert.equal(bStats.realizedPnlUsd, -10_000);
  assert.equal(bankrupt.initialBalanceUsd + bStats.realizedPnlUsd, bStats.equityUsd);

  // 2. Unaffordable flip keeps existing position untouched
  let flip = createInitialReplayPaper(10_000);
  flip = openReplayPosition(flip, "long", 100, 1000, 5_000, 1);
  const failedFlip = openReplayPosition(flip, "short", 105, 2000, 20_000, 2);
  assert.equal(failedFlip.trades.length, 0);
  assert.equal(failedFlip.position?.side, "long");

  // 3. Underflow price (1e-13) and huge leverage (1e20) rejected cleanly
  const base = createInitialReplayPaper(10_000);
  assert.equal(openReplayPosition(base, "long", 1e-13, 1000, 1000, 10).position, null);
  assert.equal(openReplayPosition(base, "long", 100, 1000, 1000, 1e20).position, null);

  // 4. delta === 0 keeps prevRange intact; off-screen delta=+1 re-frames
  const rSame = calcReplayVisibleRange({ from: 20, to: 120 }, 80, 80);
  assert.deepEqual(rSame, { from: 20, to: 120 });
  const rOff = calcReplayVisibleRange({ from: 500, to: 600 }, 50, 51)!;
  assert.ok(rOff.from <= 51 && rOff.to >= 51);
});
