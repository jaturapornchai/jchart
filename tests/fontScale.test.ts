import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_STEPS,
  formatFontScalePct,
  normalizeFontScale,
  readDocumentFontScale,
  stepFontScale,
} from "../src/lib/fontScale.ts";

test("fontScale: steps and default", () => {
  assert.deepEqual([...FONT_SCALE_STEPS], [0.85, 0.92, 1, 1.08, 1.16, 1.24, 1.32]);
  assert.equal(DEFAULT_FONT_SCALE, 1);
});

test("fontScale: normalize parses number/string and falls back to 1", () => {
  assert.equal(normalizeFontScale(1.16), 1.16);
  assert.equal(normalizeFontScale("1.24"), 1.24);
  assert.equal(normalizeFontScale("abc"), 1);
  assert.equal(normalizeFontScale(""), 1);
  assert.equal(normalizeFontScale(null), 1);
  assert.equal(normalizeFontScale(undefined), 1);
  assert.equal(normalizeFontScale(NaN), 1);
  assert.equal(normalizeFontScale(Infinity), 1);
  assert.equal(normalizeFontScale({}), 1);
});

test("fontScale: normalize clamps to [0.85, 1.32]", () => {
  assert.equal(normalizeFontScale(0.1), 0.85);
  assert.equal(normalizeFontScale(-5), 0.85);
  assert.equal(normalizeFontScale(9), 1.32);
});

test("fontScale: normalize snaps to nearest step", () => {
  assert.equal(normalizeFontScale(0.99), 1);
  assert.equal(normalizeFontScale(1.05), 1.08);
  assert.equal(normalizeFontScale(1.2), 1.16);
  assert.equal(normalizeFontScale(0.88), 0.85);
});

test("fontScale: stepFontScale moves one step and clamps at boundaries", () => {
  assert.equal(stepFontScale(1, 1), 1.08);
  assert.equal(stepFontScale(1, -1), 0.92);
  assert.equal(stepFontScale(0.85, -1), 0.85);
  assert.equal(stepFontScale(1.32, 1), 1.32);
  assert.equal(stepFontScale(1.24, 1), 1.32);
  assert.equal(stepFontScale(0.92, -1), 0.85);
  assert.equal(stepFontScale(NaN, 1), 1.08);
});

test("fontScale: formatFontScalePct", () => {
  assert.equal(formatFontScalePct(1), "100%");
  assert.equal(formatFontScalePct(1.08), "108%");
  assert.equal(formatFontScalePct(0.85), "85%");
  assert.equal(formatFontScalePct(1.32), "132%");
  assert.equal(formatFontScalePct(99), "132%");
});

test("fontScale: readDocumentFontScale returns 1 during SSR (no document)", () => {
  assert.equal(typeof document, "undefined");
  assert.equal(readDocumentFontScale(), 1);
});
