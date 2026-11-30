import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clampDockSize,
  clampFloatRect,
  clampSideWidth,
  createDefaultWorkspaceState,
  DEFAULT_FAVORITES,
  DEFAULT_PANE_ORDER,
  detectDockZone,
  formatRelativeTimeTh,
  MAX_DOCK_H,
  MAX_RECENT_COINS,
  MAX_SIDE_WIDTH,
  MIN_DOCK_H,
  MIN_FLOAT_H,
  MIN_FLOAT_W,
  MIN_SIDE_WIDTH,
  movePaneInOrder,
  normalizeSymbol,
  parseWorkspaceState,
  recordRecentCoin,
  toggleFavoriteSymbol,
} from "../src/lib/workspaceState.ts";

test("workspaceState: normalizeSymbol cleans case and rejects malformed input", () => {
  assert.equal(normalizeSymbol(" btcusdt "), "BTCUSDT");
  assert.equal(normalizeSymbol("1000pepeusdt"), "1000PEPEUSDT");
  assert.equal(normalizeSymbol(""), null);
  assert.equal(normalizeSymbol("a"), null);
  assert.equal(normalizeSymbol("BTC/USDT"), null);
  assert.equal(normalizeSymbol(123), null);
});

test("workspaceState: parseWorkspaceState restores full valid payload including dock panels & showVolume", () => {
  const def = createDefaultWorkspaceState();
  assert.deepEqual(parseWorkspaceState(null), def);
  assert.deepEqual(parseWorkspaceState("{bad-json"), def);
  assert.deepEqual(parseWorkspaceState("[]"), def);
  assert.equal(def.showVolume, true);
  assert.equal(def.panels.forecast.dock, "right");
  assert.equal(def.panels.scanner.dock, "right");
  assert.equal(def.sideGroupMode, "tabs");
  assert.equal(def.activeSideTab, "scanner");
  assert.equal(def.sideSplitRatio, 0.48);

  const validJson = JSON.stringify({
    version: 1,
    symbol: "solusdt",
    interval: "4h",
    horizon: 48,
    lrcSetting: 200,
    showVolume: false,
    showForecast: false,
    showModels: true,
    showLrc: false,
    showBreakout: false,
    showEma921: false,
    showEma2050: true,
    showRsi: false,
    showRsiDiv: true,
    volumeMerged: true,
    rsiMerged: true,
    paneOrder: ["rsi", "price", "volume"],
    paneWeights: { price: 0.55, volume: 0.25, rsi: 0.20 },
    panels: {
      forecast: { open: true, dock: "left", size: 420, floatRect: { x: 50, y: 90, w: 410, h: 520 }, zIndex: 45 },
      scanner: { open: false, dock: "float", size: 300, floatRect: { x: 100, y: 120, w: 680, h: 420 }, zIndex: 48 },
    },
    sideGroupMode: "columns",
    activeSideTab: "forecast",
    sideSplitRatio: 0.62,
    scannerFilter: "fav",
    scannerQuery: "SOL",
    scannerSortBy: "adviceScore",
    scannerSortDir: "asc",
    quickMode: "recent",
    favorites: ["solusdt", "BTCUSDT", "SOLUSDT", "bad/pair"],
    recent: [{ symbol: "ethusdt", interval: "1d", visitedAt: 1700000000000, count: 3 }],
    chartView: { symbol: "SOLUSDT", interval: "4h", from: 1700000000, to: 1700086400 },
    updatedAt: 1700000000123,
  });

  const parsed = parseWorkspaceState(validJson);
  assert.equal(parsed.symbol, "SOLUSDT");
  assert.equal(parsed.interval, "4h");
  assert.equal(parsed.horizon, 48);
  assert.equal(parsed.lrcSetting, 200);
  assert.equal(parsed.showVolume, false);
  assert.equal(parsed.showForecast, false);
  assert.equal(parsed.showModels, true);
  assert.equal(parsed.showEma2050, true);
  assert.equal(parsed.volumeMerged, true);
  assert.equal(parsed.rsiMerged, true);
  assert.deepEqual(parsed.paneOrder, ["rsi", "price", "volume"]);
  assert.deepEqual(parsed.paneWeights, { price: 0.55, volume: 0.25, rsi: 0.2 });
  assert.equal(parsed.panels.forecast.dock, "left");
  assert.equal(parsed.panels.forecast.size, 420);
  assert.equal(parsed.panels.scanner.open, false);
  assert.equal(parsed.panels.scanner.dock, "float");
  assert.deepEqual(parsed.panels.scanner.floatRect, { x: 100, y: 120, w: 680, h: 420 });
  assert.equal(parsed.sideGroupMode, "columns");
  assert.equal(parsed.activeSideTab, "forecast");
  assert.equal(parsed.sideSplitRatio, 0.62);
  assert.equal(parsed.scannerFilter, "fav");
  assert.equal(parsed.scannerQuery, "SOL");
  assert.equal(parsed.scannerSortBy, "adviceScore");
  assert.equal(parsed.scannerSortDir, "asc");
  assert.equal(parsed.quickMode, "recent");
  assert.deepEqual(parsed.favorites, ["SOLUSDT", "BTCUSDT"]);
  assert.deepEqual(parsed.recent, [{ symbol: "ETHUSDT", interval: "1d", visitedAt: 1700000000000, count: 3 }]);
  assert.deepEqual(parsed.chartView, { symbol: "SOLUSDT", interval: "4h", from: 1700000000, to: 1700086400 });

  const invalidEnums = parseWorkspaceState(
    JSON.stringify({
      symbol: "bad!sym",
      interval: "3m",
      horizon: 999,
      lrcSetting: 777,
      showVolume: "yes",
      panels: {
        forecast: { open: "nope", dock: "diagonal", size: 10, zIndex: 9999 },
      },
      sideGroupMode: "grid",
      activeSideTab: "other",
      sideSplitRatio: 9,
      scannerSortBy: "unknownCol",
      chartView: { symbol: "BTCUSDT", interval: "1h", from: 200, to: 100 },
    }),
  );
  assert.equal(invalidEnums.symbol, "BTCUSDT");
  assert.equal(invalidEnums.interval, "1h");
  assert.equal(invalidEnums.horizon, 24);
  assert.equal(invalidEnums.lrcSetting, "auto");
  assert.equal(invalidEnums.showVolume, true);
  assert.equal(invalidEnums.panels.forecast.dock, "right");
  assert.equal(invalidEnums.panels.forecast.size, MIN_SIDE_WIDTH);
  assert.equal(invalidEnums.panels.forecast.zIndex, 40);
  assert.equal(invalidEnums.sideGroupMode, "tabs");
  assert.equal(invalidEnums.activeSideTab, "scanner");
  assert.equal(invalidEnums.sideSplitRatio, 0.78);
  assert.equal(invalidEnums.scannerSortBy, "quoteVolume");
  assert.equal(invalidEnums.chartView, null);
});

test("workspaceState: toggleFavoriteSymbol adds at front, removes cleanly, preserves order", () => {
  const afterAdd = toggleFavoriteSymbol(DEFAULT_FAVORITES, "pepeusdt");
  assert.equal(afterAdd[0], "PEPEUSDT");
  assert.equal(afterAdd.length, DEFAULT_FAVORITES.length + 1);

  const afterRemove = toggleFavoriteSymbol(afterAdd, "SOLUSDT");
  assert.equal(afterRemove.includes("SOLUSDT"), false);
  assert.equal(afterRemove[0], "PEPEUSDT");
});

test("workspaceState: recordRecentCoin increments visit count, moves to front, trims to max", () => {
  let rec = recordRecentCoin([], "btcusdt", "1h", 1000);
  rec = recordRecentCoin(rec, "solusdt", "4h", 2000);
  rec = recordRecentCoin(rec, "BTCUSDT", "1d", 3000);
  assert.equal(rec.length, 2);
  assert.deepEqual(rec[0], { symbol: "BTCUSDT", interval: "1d", visitedAt: 3000, count: 2 });
  assert.deepEqual(rec[1], { symbol: "SOLUSDT", interval: "4h", visitedAt: 2000, count: 1 });

  let many = rec;
  for (let i = 0; i < 25; i++) {
    many = recordRecentCoin(many, `COIN${i}USDT`, "15m", 4000 + i);
  }
  assert.equal(many.length, MAX_RECENT_COINS);
  assert.equal(many[0].symbol, "COIN24USDT");
});

test("workspaceState: clampDockSize, clampFloatRect, and detectDockZone", () => {
  assert.equal(clampSideWidth(100, 1440), MIN_SIDE_WIDTH);
  assert.equal(clampSideWidth(1500, 1440), MAX_SIDE_WIDTH);
  assert.equal(clampDockSize("bottom", 80, 1440, 900), MIN_DOCK_H);
  assert.equal(clampDockSize("top", 900, 1440, 900), MAX_DOCK_H);
  assert.equal(clampDockSize("left", 700, 900, 800), 540);

  const fr = clampFloatRect({ x: -50, y: 10, w: 100, h: 100 }, 1280, 720);
  assert.equal(fr.w, MIN_FLOAT_W);
  assert.equal(fr.h, MIN_FLOAT_H);
  assert.equal(fr.x, 8);
  assert.equal(fr.y, 48);

  const bounds = { left: 0, top: 100, width: 1000, height: 800 };
  assert.equal(detectDockZone(50, 400, bounds), "left");
  assert.equal(detectDockZone(220, 400, bounds), "left");
  assert.equal(detectDockZone(920, 400, bounds), "right");
  assert.equal(detectDockZone(780, 400, bounds), "right");
  assert.equal(detectDockZone(500, 160, bounds), "top");
  assert.equal(detectDockZone(500, 780, bounds), "bottom");
  assert.equal(detectDockZone(500, 450, bounds), "float");
});

test("workspaceState: movePaneInOrder swaps with adjacent visible pane", () => {
  assert.deepEqual(movePaneInOrder(DEFAULT_PANE_ORDER, ["price", "volume", "rsi"], "rsi", "up"), ["price", "rsi", "volume"]);
  assert.deepEqual(movePaneInOrder(DEFAULT_PANE_ORDER, ["price", "volume", "rsi"], "price", "down"), ["volume", "price", "rsi"]);
  // When middle pane ("volume") is hidden, moving "rsi" up swaps directly with "price"
  assert.deepEqual(movePaneInOrder(DEFAULT_PANE_ORDER, ["price", "rsi"], "rsi", "up"), ["rsi", "volume", "price"]);
  // Moving beyond boundary returns unchanged
  assert.deepEqual(movePaneInOrder(DEFAULT_PANE_ORDER, ["price", "rsi"], "price", "up"), ["price", "volume", "rsi"]);
});

test("workspaceState: formatRelativeTimeTh formats Thai intervals", () => {
  const now = 1_000_000_000;
  assert.equal(formatRelativeTimeTh(now - 20_000, now), "เมื่อกี้");
  assert.equal(formatRelativeTimeTh(now - 5 * 60_000, now), "5 นาทีที่แล้ว");
  assert.equal(formatRelativeTimeTh(now - 2 * 3_600_000, now), "2 ชม.ที่แล้ว");
  assert.equal(formatRelativeTimeTh(now - 3 * 86_400_000, now), "3 วันที่แล้ว");
});
