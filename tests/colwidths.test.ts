import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizePercentages, redistributeColumnPercentages } from "../src/lib/colwidths.ts";

test("colwidths: normalizePercentages sums to exactly 100.00%", () => {
  const pcts = normalizePercentages([15, 14, 11, 12, 10, 12, 10, 16]);
  const sum = Math.round(pcts.reduce((a, b) => a + b, 0) * 100) / 100;
  assert.equal(sum, 100);
  assert.deepEqual(pcts, [15, 14, 11, 12, 10, 12, 10, 16]);

  const odd = normalizePercentages([1, 1, 1]);
  const oddSum = Math.round(odd.reduce((a, b) => a + b, 0) * 100) / 100;
  assert.equal(oddSum, 100);
});

test("colwidths: redistributeColumnPercentages respects minPcts and keeps total 100%", () => {
  const start = [20, 20, 20, 20, 20];
  const mins = [8, 8, 8, 8, 8];

  const grown = redistributeColumnPercentages(start, 0, 10, mins);
  const grownSum = Math.round(grown.reduce((a, b) => a + b, 0) * 100) / 100;
  assert.equal(grownSum, 100);
  assert.ok(grown[0] > 20);
  assert.ok(grown.every((v, i) => v >= mins[i] - 0.05));

  // Try shrinking beyond minimum -> clamped to min[0]
  const shrunk = redistributeColumnPercentages(start, 0, -50, mins);
  const shrunkSum = Math.round(shrunk.reduce((a, b) => a + b, 0) * 100) / 100;
  assert.equal(shrunkSum, 100);
  assert.ok(shrunk[0] >= mins[0] - 0.05);
});
