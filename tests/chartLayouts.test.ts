import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHART_LAYOUT_GROUPS,
  DEFAULT_CHART_SYNC,
  ensureChartSlots,
  getChartLayoutPreset,
  MAX_CHART_SLOTS,
  POPULAR_CHART_COINS,
  swapChartSlots,
} from "../src/lib/chartLayouts.ts";

test("chartLayouts: every preset tiles cols * rows with 100% coverage and zero overlap", () => {
  const expectedCounts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16];
  assert.deepEqual(
    CHART_LAYOUT_GROUPS.map((g) => g.count),
    expectedCounts,
  );

  const seenIds = new Set<string>();
  for (const group of CHART_LAYOUT_GROUPS) {
    assert.ok(group.presets.length >= 1, `group ${group.count} must have at least 1 preset`);
    for (const preset of group.presets) {
      assert.equal(seenIds.has(preset.id), false, `duplicate preset id: ${preset.id}`);
      seenIds.add(preset.id);

      assert.equal(preset.count, group.count, `preset ${preset.id} count mismatch`);
      assert.equal(preset.cells.length, preset.count, `preset ${preset.id} cells.length mismatch`);
      assert.ok(Number.isInteger(preset.cols) && preset.cols >= 1, `preset ${preset.id} cols invalid`);
      assert.ok(Number.isInteger(preset.rows) && preset.rows >= 1, `preset ${preset.id} rows invalid`);
      assert.ok(preset.labelTh.trim().length > 0, `preset ${preset.id} missing Thai label`);

      const occupied = Array.from({ length: preset.rows }, () => Array<number>(preset.cols).fill(0));
      let coveredArea = 0;

      for (const cell of preset.cells) {
        assert.ok(Number.isInteger(cell.colStart) && cell.colStart >= 1, `${preset.id} colStart >= 1`);
        assert.ok(Number.isInteger(cell.colSpan) && cell.colSpan >= 1, `${preset.id} colSpan >= 1`);
        assert.ok(Number.isInteger(cell.rowStart) && cell.rowStart >= 1, `${preset.id} rowStart >= 1`);
        assert.ok(Number.isInteger(cell.rowSpan) && cell.rowSpan >= 1, `${preset.id} rowSpan >= 1`);
        assert.ok(
          cell.colStart + cell.colSpan - 1 <= preset.cols,
          `${preset.id} cell exceeds cols (${cell.colStart}+${cell.colSpan}-1 > ${preset.cols})`,
        );
        assert.ok(
          cell.rowStart + cell.rowSpan - 1 <= preset.rows,
          `${preset.id} cell exceeds rows (${cell.rowStart}+${cell.rowSpan}-1 > ${preset.rows})`,
        );

        for (let r = cell.rowStart - 1; r < cell.rowStart - 1 + cell.rowSpan; r++) {
          for (let c = cell.colStart - 1; c < cell.colStart - 1 + cell.colSpan; c++) {
            assert.equal(occupied[r][c], 0, `${preset.id} overlaps at row=${r + 1}, col=${c + 1}`);
            occupied[r][c] = 1;
            coveredArea++;
          }
        }
      }

      assert.equal(
        coveredArea,
        preset.cols * preset.rows,
        `${preset.id} covered area ${coveredArea} !== ${preset.cols * preset.rows}`,
      );
    }
  }

  const requiredIds = [
    "1",
    "2v", "2h",
    "3v", "3h", "3l", "3r", "3t", "3b",
    "2x2", "4h", "4v", "4l", "4r", "4t", "4b", "4tl", "4tr", "4bt",
    "5t", "5v", "5h", "5l", "5r", "5m", "5b",
    "3x2", "6v", "6h", "2x3", "6t", "6b",
    "7t", "7v", "7l",
    "4x2", "2x4", "8v", "8h",
    "3x3", "9m", "9v", "9h",
    "5x2", "10v", "10h",
    "4x3", "3x4", "12v",
    "7x2",
    "8x2", "4x4",
  ];
  for (const id of requiredIds) {
    assert.ok(seenIds.has(id), `missing required preset id: ${id}`);
  }
});

test("chartLayouts: getChartLayoutPreset resolves known IDs and falls back to 1", () => {
  assert.equal(getChartLayoutPreset("1").id, "1");
  assert.equal(getChartLayoutPreset("2x2").count, 4);
  assert.equal(getChartLayoutPreset(" 5t ").count, 5);
  assert.equal(getChartLayoutPreset("7t").cols, 12);
  assert.equal(getChartLayoutPreset("4x4").count, 16);
  assert.equal(getChartLayoutPreset(null).id, "1");
  assert.equal(getChartLayoutPreset(undefined).id, "1");
  assert.equal(getChartLayoutPreset("").id, "1");
  assert.equal(getChartLayoutPreset("unknown-grid").id, "1");
});

test("chartLayouts: DEFAULT_CHART_SYNC defaults", () => {
  assert.deepEqual(DEFAULT_CHART_SYNC, {
    symbol: false,
    interval: false,
    crosshair: true,
    time: false,
    dateRange: false,
  });
});

test("chartLayouts: ensureChartSlots seeds distinct popular coins, preserves existing slots, and clamps count", () => {
  const slots16 = ensureChartSlots([], 16, "solusdt", "4h");
  assert.equal(slots16.length, 16);
  assert.deepEqual(slots16[0], { id: 0, symbol: "SOLUSDT", interval: "4h" });
  const symbols16 = slots16.map((s) => s.symbol);
  assert.equal(new Set(symbols16).size, 16);
  for (const s of slots16) {
    assert.equal(s.interval, "4h");
    assert.ok(POPULAR_CHART_COINS.includes(s.symbol));
  }

  const grown = ensureChartSlots(
    [
      { id: 0, symbol: "ethusdt", interval: "15m" },
      { id: 1, symbol: "ADAUSDT", interval: "1d" },
    ],
    5,
    "BTCUSDT",
    "1h",
    ["ETHUSDT", "XRPUSDT", "ADAUSDT", "DOGEUSDT", "LINKUSDT"],
  );
  assert.equal(grown.length, 5);
  assert.deepEqual(grown[0], { id: 0, symbol: "ETHUSDT", interval: "15m" });
  assert.deepEqual(grown[1], { id: 1, symbol: "ADAUSDT", interval: "1d" });
  assert.deepEqual(
    grown.slice(2).map((s) => s.symbol),
    ["XRPUSDT", "DOGEUSDT", "LINKUSDT"],
  );
  assert.equal(new Set(grown.map((s) => s.id)).size, 5);

  const shrunk = ensureChartSlots(grown, 2, "BTCUSDT", "1h");
  assert.equal(shrunk.length, 2);
  assert.deepEqual(shrunk, [
    { id: 0, symbol: "ETHUSDT", interval: "15m" },
    { id: 1, symbol: "ADAUSDT", interval: "1d" },
  ]);

  assert.equal(ensureChartSlots([], 0, "BTCUSDT", "1h").length, 1);
  assert.equal(ensureChartSlots([], 99, "BTCUSDT", "1h").length, MAX_CHART_SLOTS);
});

test("chartLayouts: swapChartSlots swaps positions immutably keeping id/symbol/interval", () => {
  const slots = [
    { id: 0, symbol: "BTCUSDT", interval: "1h" as const },
    { id: 1, symbol: "ETHUSDT", interval: "15m" as const },
    { id: 2, symbol: "SOLUSDT", interval: "4h" as const },
  ];
  const snapshot = JSON.stringify(slots);
  const out = swapChartSlots(slots, 0, 2);
  assert.deepEqual(out.map((s) => s.id), [2, 1, 0]);
  assert.deepEqual(out[0], { id: 2, symbol: "SOLUSDT", interval: "4h" });
  assert.deepEqual(out[2], { id: 0, symbol: "BTCUSDT", interval: "1h" });
  assert.equal(JSON.stringify(slots), snapshot, "input must not be mutated");
  assert.notEqual(out, slots);
});

test("chartLayouts: swapChartSlots is a no-op for equal or invalid indexes", () => {
  const slots = [
    { id: 0, symbol: "BTCUSDT", interval: "1h" as const },
    { id: 1, symbol: "ETHUSDT", interval: "1h" as const },
  ];
  for (const [a, b] of [[0, 0], [-1, 1], [0, 2], [1.5, 0], [NaN, 0]] as const) {
    assert.deepEqual(swapChartSlots(slots, a, b), slots);
  }
  assert.deepEqual(swapChartSlots([], 0, 1), []);
});
