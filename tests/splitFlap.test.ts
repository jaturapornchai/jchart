import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareFormattedDecimals,
  flapTokens,
  graphemes,
  leadNumber,
  numericChars,
} from "../src/lib/splitFlap.ts";

test("splitFlap: numericChars aligns decimal points and preserves unchanged prefixes", () => {
  const segs = numericChars("60,123.4", "60,125.9");
  assert.deepEqual(segs, [
    { text: "60,12", flip: false, old: "" },
    { text: "5", flip: true, old: "3" },
    { text: ".", flip: false, old: "" },
    { text: "9", flip: true, old: "4" },
  ]);

  const grew = numericChars("99.5", "100.5");
  assert.deepEqual(grew, [
    { text: "1", flip: true, old: "" },
    { text: "0", flip: true, old: "9" },
    { text: "0", flip: true, old: "9" },
    { text: ".5", flip: false, old: "" },
  ]);
});

test("splitFlap: flapTokens separates numeric tokens, parentheses, and Thai grapheme words", () => {
  assert.equal(graphemes("ซื้อแรง").length, 5);

  const calm = flapTokens("+1.25%", "+1.25%");
  assert.equal(calm.length, 1);
  assert.equal(calm[0].kind, "num");
  if (calm[0].kind === "num") {
    assert.deepEqual(calm[0].chars, [{ text: "+1.25%", flip: false, old: "" }]);
  }

  const paren = flapTokens("-0.29 (-0.29%)", "-0.31 (-0.29%)");
  const numToks = paren.filter((t) => t.kind === "num");
  assert.equal(numToks.length, 2);
  if (numToks[0].kind === "num" && numToks[1].kind === "num") {
    assert.ok(numToks[0].chars.some((c) => c.flip));
    assert.ok(numToks[1].chars.every((c) => !c.flip));
  }

  assert.equal(leadNumber("59,758.7 USDT"), "59,758.7");
});

test("splitFlap: compareFormattedDecimals uses exact BigInt decimal math", () => {
  assert.equal(compareFormattedDecimals("59,758.7", "59,735.5"), -1);
  assert.equal(compareFormattedDecimals("+0.12%", "+0.25%"), 1);
  assert.equal(compareFormattedDecimals("-0.4%", "+0.1%"), 1);
  assert.equal(compareFormattedDecimals("0.0000123", "0.0000124"), 1);
  assert.equal(compareFormattedDecimals("0.00", "-0.00"), 0);
  assert.equal(compareFormattedDecimals("1,000.50", "1,000.50"), 0);
});
