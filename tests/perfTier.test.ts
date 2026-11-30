import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyHardwareTier, evaluateFpsAdjustment, PERF_PROFILES, type FpsEvalState } from "../src/lib/perfTier.ts";

test("perfTier: classifyHardwareTier adapts to device cores, RAM, reduced-motion, and save-data", () => {
  assert.equal(classifyHardwareTier({ cores: 16, memoryGb: 32 }), "high");
  assert.equal(classifyHardwareTier({ cores: 8 }), "high");
  assert.equal(classifyHardwareTier({ cores: 6, memoryGb: 8 }), "balanced");
  assert.equal(classifyHardwareTier({ cores: 4, memoryGb: 8 }), "balanced");
  assert.equal(classifyHardwareTier({ cores: 8, memoryGb: 4 }), "balanced");
  assert.equal(classifyHardwareTier({ cores: 2, memoryGb: 8 }), "eco");
  assert.equal(classifyHardwareTier({ cores: 8, memoryGb: 2 }), "eco");
  assert.equal(classifyHardwareTier({ cores: 16, memoryGb: 32, reducedMotion: true }), "eco");
  assert.equal(classifyHardwareTier({ cores: 16, memoryGb: 32, saveData: true }), "eco");
  assert.equal(classifyHardwareTier({}), "balanced");
});

test("perfTier: evaluateFpsAdjustment applies hysteresis and respects hardware ceiling", () => {
  let state: FpsEvalState = { current: "high", ceiling: "high", lowStreak: 0, highStreak: 0 };

  // Single slow sample does not immediately downgrade
  state = evaluateFpsAdjustment(state, { fps: 28, slowFrames: 7 });
  assert.equal(state.current, "high");
  assert.equal(state.lowStreak, 1);

  // Second consecutive slow sample steps down to balanced
  state = evaluateFpsAdjustment(state, { fps: 30, slowFrames: 4 });
  assert.equal(state.current, "balanced");
  assert.equal(state.lowStreak, 0);

  // Two more slow samples step down to eco
  state = evaluateFpsAdjustment(state, { fps: 24, slowFrames: 8 });
  state = evaluateFpsAdjustment(state, { fps: 25, slowFrames: 9 });
  assert.equal(state.current, "eco");

  // Three consecutive smooth 60fps samples recover step-by-step
  state = evaluateFpsAdjustment(state, { fps: 60, slowFrames: 0 });
  state = evaluateFpsAdjustment(state, { fps: 59, slowFrames: 0 });
  assert.equal(state.current, "eco");
  state = evaluateFpsAdjustment(state, { fps: 60, slowFrames: 0 });
  assert.equal(state.current, "balanced");

  // Recover above ceiling is blocked
  const capped: FpsEvalState = { current: "balanced", ceiling: "balanced", lowStreak: 0, highStreak: 2 };
  const afterCapped = evaluateFpsAdjustment(capped, { fps: 60, slowFrames: 0 });
  assert.equal(afterCapped.current, "balanced");

  // Verify Thai labels exist for every profile
  assert.ok(PERF_PROFILES.high.labelTh.length > 0);
  assert.ok(PERF_PROFILES.balanced.labelTh.length > 0);
  assert.ok(PERF_PROFILES.eco.labelTh.length > 0);
});
