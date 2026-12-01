import { KLINE_INTERVALS, type KlineInterval } from "./indicators.ts";

export interface ChartLayoutCell {
  colStart: number;
  colSpan: number;
  rowStart: number;
  rowSpan: number;
}

export interface ChartLayoutPreset {
  id: string;
  count: number;
  cols: number;
  rows: number;
  labelTh: string;
  cells: readonly ChartLayoutCell[];
}

export interface ChartLayoutGroup {
  count: number;
  presets: readonly ChartLayoutPreset[];
}

export interface ChartSyncOptions {
  symbol: boolean;
  interval: boolean;
  crosshair: boolean;
  time: boolean;
  dateRange: boolean;
}

export const DEFAULT_CHART_SYNC: Readonly<ChartSyncOptions> = {
  symbol: false,
  interval: false,
  crosshair: true,
  time: false,
  dateRange: false,
};

export interface ChartSlotState {
  id: number;
  symbol: string;
  interval: KlineInterval;
}

export const MAX_CHART_SLOTS = 16;

export const POPULAR_CHART_COINS: readonly string[] = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "BNBUSDT",
  "XRPUSDT",
  "DOGEUSDT",
  "SUIUSDT",
  "AVAXUSDT",
  "ADAUSDT",
  "LINKUSDT",
  "LTCUSDT",
  "ARBUSDT",
  "OPUSDT",
  "NEARUSDT",
  "APTUSDT",
  "WIFUSDT",
];

function c(colStart: number, colSpan: number, rowStart: number, rowSpan: number): ChartLayoutCell {
  return { colStart, colSpan, rowStart, rowSpan };
}

function makeGrid(cols: number, rows: number): ChartLayoutCell[] {
  const cells: ChartLayoutCell[] = [];
  for (let r = 1; r <= rows; r++) {
    for (let col = 1; col <= cols; col++) {
      cells.push(c(col, 1, r, 1));
    }
  }
  return cells;
}

export const CHART_LAYOUT_GROUPS: readonly ChartLayoutGroup[] = [
  {
    count: 1,
    presets: [
      { id: "1", count: 1, cols: 1, rows: 1, labelTh: "1 กราฟเต็มจอ", cells: makeGrid(1, 1) },
    ],
  },
  {
    count: 2,
    presets: [
      { id: "2v", count: 2, cols: 2, rows: 1, labelTh: "2 กราฟ ซ้าย-ขวา", cells: makeGrid(2, 1) },
      { id: "2h", count: 2, cols: 1, rows: 2, labelTh: "2 กราฟ บน-ล่าง", cells: makeGrid(1, 2) },
    ],
  },
  {
    count: 3,
    presets: [
      { id: "3v", count: 3, cols: 3, rows: 1, labelTh: "3 กราฟ เรียงแนวตั้ง", cells: makeGrid(3, 1) },
      { id: "3h", count: 3, cols: 1, rows: 3, labelTh: "3 กราฟ เรียงแนวนอน", cells: makeGrid(1, 3) },
      {
        id: "3l",
        count: 3,
        cols: 2,
        rows: 2,
        labelTh: "3 กราฟ ซ้ายใหญ่ + ขวา 2",
        cells: [c(1, 1, 1, 2), c(2, 1, 1, 1), c(2, 1, 2, 1)],
      },
      {
        id: "3r",
        count: 3,
        cols: 2,
        rows: 2,
        labelTh: "3 กราฟ ซ้าย 2 + ขวาใหญ่",
        cells: [c(1, 1, 1, 1), c(1, 1, 2, 1), c(2, 1, 1, 2)],
      },
      {
        id: "3t",
        count: 3,
        cols: 2,
        rows: 2,
        labelTh: "3 กราฟ บนใหญ่ + ล่าง 2",
        cells: [c(1, 2, 1, 1), c(1, 1, 2, 1), c(2, 1, 2, 1)],
      },
      {
        id: "3b",
        count: 3,
        cols: 2,
        rows: 2,
        labelTh: "3 กราฟ บน 2 + ล่างใหญ่",
        cells: [c(1, 1, 1, 1), c(2, 1, 1, 1), c(1, 2, 2, 1)],
      },
    ],
  },
  {
    count: 4,
    presets: [
      { id: "2x2", count: 4, cols: 2, rows: 2, labelTh: "4 กราฟ ตาราง 2×2", cells: makeGrid(2, 2) },
      { id: "4h", count: 4, cols: 1, rows: 4, labelTh: "4 กราฟ เรียงแนวนอน", cells: makeGrid(1, 4) },
      { id: "4v", count: 4, cols: 4, rows: 1, labelTh: "4 กราฟ เรียงแนวตั้ง", cells: makeGrid(4, 1) },
      {
        id: "4l",
        count: 4,
        cols: 2,
        rows: 3,
        labelTh: "4 กราฟ ซ้ายใหญ่ + ขวา 3",
        cells: [c(1, 1, 1, 3), c(2, 1, 1, 1), c(2, 1, 2, 1), c(2, 1, 3, 1)],
      },
      {
        id: "4r",
        count: 4,
        cols: 2,
        rows: 3,
        labelTh: "4 กราฟ ซ้าย 3 + ขวาใหญ่",
        cells: [c(1, 1, 1, 1), c(1, 1, 2, 1), c(1, 1, 3, 1), c(2, 1, 1, 3)],
      },
      {
        id: "4t",
        count: 4,
        cols: 3,
        rows: 2,
        labelTh: "4 กราฟ บนใหญ่ + ล่าง 3",
        cells: [c(1, 3, 1, 1), c(1, 1, 2, 1), c(2, 1, 2, 1), c(3, 1, 2, 1)],
      },
      {
        id: "4b",
        count: 4,
        cols: 3,
        rows: 2,
        labelTh: "4 กราฟ บน 3 + ล่างใหญ่",
        cells: [c(1, 1, 1, 1), c(2, 1, 1, 1), c(3, 1, 1, 1), c(1, 3, 2, 1)],
      },
      {
        id: "4tl",
        count: 4,
        cols: 4,
        rows: 2,
        labelTh: "4 กราฟ ซ้ายหลัก + ขวาบน 1 ขวาล่าง 2",
        cells: [c(1, 2, 1, 2), c(3, 2, 1, 1), c(3, 1, 2, 1), c(4, 1, 2, 1)],
      },
      {
        id: "4tr",
        count: 4,
        cols: 4,
        rows: 2,
        labelTh: "4 กราฟ ซ้ายบน 1 ซ้ายล่าง 2 + ขวาหลัก",
        cells: [c(1, 2, 1, 1), c(1, 1, 2, 1), c(2, 1, 2, 1), c(3, 2, 1, 2)],
      },
      {
        id: "4bt",
        count: 4,
        cols: 2,
        rows: 4,
        labelTh: "4 กราฟ บนหลัก + ล่าง 3",
        cells: [c(1, 2, 1, 2), c(1, 1, 3, 2), c(2, 1, 3, 1), c(2, 1, 4, 1)],
      },
    ],
  },
  {
    count: 5,
    presets: [
      {
        id: "5t",
        count: 5,
        cols: 6,
        rows: 2,
        labelTh: "5 กราฟ บน 2 + ล่าง 3",
        cells: [c(1, 3, 1, 1), c(4, 3, 1, 1), c(1, 2, 2, 1), c(3, 2, 2, 1), c(5, 2, 2, 1)],
      },
      { id: "5v", count: 5, cols: 5, rows: 1, labelTh: "5 กราฟ เรียงแนวตั้ง", cells: makeGrid(5, 1) },
      { id: "5h", count: 5, cols: 1, rows: 5, labelTh: "5 กราฟ เรียงแนวนอน", cells: makeGrid(1, 5) },
      {
        id: "5l",
        count: 5,
        cols: 2,
        rows: 6,
        labelTh: "5 กราฟ ซ้าย 2 + ขวา 3",
        cells: [c(1, 1, 1, 3), c(1, 1, 4, 3), c(2, 1, 1, 2), c(2, 1, 3, 2), c(2, 1, 5, 2)],
      },
      {
        id: "5r",
        count: 5,
        cols: 2,
        rows: 6,
        labelTh: "5 กราฟ ซ้าย 3 + ขวา 2",
        cells: [c(1, 1, 1, 2), c(1, 1, 3, 2), c(1, 1, 5, 2), c(2, 1, 1, 3), c(2, 1, 4, 3)],
      },
      {
        id: "5m",
        count: 5,
        cols: 4,
        rows: 2,
        labelTh: "5 กราฟ หลักซ้าย + ขวา 2×2",
        cells: [c(1, 2, 1, 2), c(3, 1, 1, 1), c(4, 1, 1, 1), c(3, 1, 2, 1), c(4, 1, 2, 1)],
      },
      {
        id: "5b",
        count: 5,
        cols: 6,
        rows: 2,
        labelTh: "5 กราฟ บน 3 + ล่าง 2",
        cells: [c(1, 2, 1, 1), c(3, 2, 1, 1), c(5, 2, 1, 1), c(1, 3, 2, 1), c(4, 3, 2, 1)],
      },
    ],
  },
  {
    count: 6,
    presets: [
      { id: "3x2", count: 6, cols: 3, rows: 2, labelTh: "6 กราฟ ตาราง 3×2", cells: makeGrid(3, 2) },
      { id: "6v", count: 6, cols: 6, rows: 1, labelTh: "6 กราฟ เรียงแนวตั้ง", cells: makeGrid(6, 1) },
      { id: "6h", count: 6, cols: 1, rows: 6, labelTh: "6 กราฟ เรียงแนวนอน", cells: makeGrid(1, 6) },
      { id: "2x3", count: 6, cols: 2, rows: 3, labelTh: "6 กราฟ ตาราง 2×3", cells: makeGrid(2, 3) },
      {
        id: "6t",
        count: 6,
        cols: 3,
        rows: 3,
        labelTh: "6 กราฟ หลัก 2×2 + รอบ 5",
        cells: [
          c(1, 2, 1, 2),
          c(3, 1, 1, 1),
          c(3, 1, 2, 1),
          c(1, 1, 3, 1),
          c(2, 1, 3, 1),
          c(3, 1, 3, 1),
        ],
      },
      {
        id: "6b",
        count: 6,
        cols: 4,
        rows: 2,
        labelTh: "6 กราฟ บน 2 + ล่าง 4",
        cells: [c(1, 2, 1, 1), c(3, 2, 1, 1), c(1, 1, 2, 1), c(2, 1, 2, 1), c(3, 1, 2, 1), c(4, 1, 2, 1)],
      },
    ],
  },
  {
    count: 7,
    presets: [
      {
        id: "7t",
        count: 7,
        cols: 12,
        rows: 2,
        labelTh: "7 กราฟ บน 3 + ล่าง 4",
        cells: [
          c(1, 4, 1, 1),
          c(5, 4, 1, 1),
          c(9, 4, 1, 1),
          c(1, 3, 2, 1),
          c(4, 3, 2, 1),
          c(7, 3, 2, 1),
          c(10, 3, 2, 1),
        ],
      },
      { id: "7v", count: 7, cols: 7, rows: 1, labelTh: "7 กราฟ เรียงแนวตั้ง", cells: makeGrid(7, 1) },
      {
        id: "7l",
        count: 7,
        cols: 4,
        rows: 3,
        labelTh: "7 กราฟ หลักซ้าย + ขวา 2×3",
        cells: [
          c(1, 2, 1, 3),
          c(3, 1, 1, 1),
          c(4, 1, 1, 1),
          c(3, 1, 2, 1),
          c(4, 1, 2, 1),
          c(3, 1, 3, 1),
          c(4, 1, 3, 1),
        ],
      },
    ],
  },
  {
    count: 8,
    presets: [
      { id: "4x2", count: 8, cols: 4, rows: 2, labelTh: "8 กราฟ ตาราง 4×2", cells: makeGrid(4, 2) },
      { id: "2x4", count: 8, cols: 2, rows: 4, labelTh: "8 กราฟ ตาราง 2×4", cells: makeGrid(2, 4) },
      { id: "8v", count: 8, cols: 8, rows: 1, labelTh: "8 กราฟ เรียงแนวตั้ง", cells: makeGrid(8, 1) },
      { id: "8h", count: 8, cols: 1, rows: 8, labelTh: "8 กราฟ เรียงแนวนอน", cells: makeGrid(1, 8) },
    ],
  },
  {
    count: 9,
    presets: [
      { id: "3x3", count: 9, cols: 3, rows: 3, labelTh: "9 กราฟ ตาราง 3×3", cells: makeGrid(3, 3) },
      {
        id: "9m",
        count: 9,
        cols: 4,
        rows: 3,
        labelTh: "9 กราฟ หลัก 2×2 + รอบ 8",
        cells: [
          c(1, 2, 1, 2),
          c(3, 1, 1, 1),
          c(4, 1, 1, 1),
          c(3, 1, 2, 1),
          c(4, 1, 2, 1),
          c(1, 1, 3, 1),
          c(2, 1, 3, 1),
          c(3, 1, 3, 1),
          c(4, 1, 3, 1),
        ],
      },
      { id: "9v", count: 9, cols: 9, rows: 1, labelTh: "9 กราฟ เรียงแนวตั้ง", cells: makeGrid(9, 1) },
      { id: "9h", count: 9, cols: 1, rows: 9, labelTh: "9 กราฟ เรียงแนวนอน", cells: makeGrid(1, 9) },
    ],
  },
  {
    count: 10,
    presets: [
      { id: "5x2", count: 10, cols: 5, rows: 2, labelTh: "10 กราฟ ตาราง 5×2", cells: makeGrid(5, 2) },
      { id: "10v", count: 10, cols: 10, rows: 1, labelTh: "10 กราฟ เรียงแนวตั้ง", cells: makeGrid(10, 1) },
      { id: "10h", count: 10, cols: 1, rows: 10, labelTh: "10 กราฟ เรียงแนวนอน", cells: makeGrid(1, 10) },
    ],
  },
  {
    count: 12,
    presets: [
      { id: "4x3", count: 12, cols: 4, rows: 3, labelTh: "12 กราฟ ตาราง 4×3", cells: makeGrid(4, 3) },
      { id: "3x4", count: 12, cols: 3, rows: 4, labelTh: "12 กราฟ ตาราง 3×4", cells: makeGrid(3, 4) },
      { id: "12v", count: 12, cols: 12, rows: 1, labelTh: "12 กราฟ เรียงแนวตั้ง", cells: makeGrid(12, 1) },
    ],
  },
  {
    count: 14,
    presets: [
      { id: "7x2", count: 14, cols: 7, rows: 2, labelTh: "14 กราฟ ตาราง 7×2", cells: makeGrid(7, 2) },
    ],
  },
  {
    count: 16,
    presets: [
      { id: "8x2", count: 16, cols: 8, rows: 2, labelTh: "16 กราฟ ตาราง 8×2", cells: makeGrid(8, 2) },
      { id: "4x4", count: 16, cols: 4, rows: 4, labelTh: "16 กราฟ ตาราง 4×4", cells: makeGrid(4, 4) },
    ],
  },
];

const PRESET_BY_ID = new Map<string, ChartLayoutPreset>();
for (const group of CHART_LAYOUT_GROUPS) {
  for (const preset of group.presets) {
    PRESET_BY_ID.set(preset.id, preset);
  }
}

const DEFAULT_LAYOUT_PRESET = PRESET_BY_ID.get("1")!;

/** Look up a chart layout preset by ID, falling back to single-chart ("1"). */
export function getChartLayoutPreset(id: string | null | undefined): ChartLayoutPreset {
  if (typeof id !== "string") return DEFAULT_LAYOUT_PRESET;
  return PRESET_BY_ID.get(id.trim()) ?? DEFAULT_LAYOUT_PRESET;
}

function cleanSlotSymbol(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toUpperCase();
  if (!/^[A-Z0-9_\u4e00-\u9fff]{2,24}$/.test(s)) return null;
  return s;
}

function isIntervalValid(raw: unknown): raw is KlineInterval {
  return typeof raw === "string" && (KLINE_INTERVALS as readonly string[]).includes(raw);
}

/** Ensure exactly `count` valid chart slots exist, seeding new slots with distinct popular pairs. */
export function ensureChartSlots(
  existing: readonly ChartSlotState[],
  count: number,
  fallbackSymbol: string,
  fallbackInterval: KlineInterval,
  defaultCoins?: readonly string[],
): ChartSlotState[] {
  const targetCount = Math.max(1, Math.min(MAX_CHART_SLOTS, Math.round(Number.isFinite(count) ? count : 1)));
  const safeSymbol = cleanSlotSymbol(fallbackSymbol) ?? "BTCUSDT";
  const safeInterval: KlineInterval = isIntervalValid(fallbackInterval) ? fallbackInterval : "1h";

  const result: ChartSlotState[] = [];
  const usedSymbols = new Set<string>();
  const usedIds = new Set<number>();

  const keepCount = Math.min(existing.length, targetCount);
  for (let i = 0; i < keepCount; i++) {
    const slot = existing[i];
    const sym = cleanSlotSymbol(slot?.symbol) ?? safeSymbol;
    const tf = isIntervalValid(slot?.interval) ? slot.interval : safeInterval;
    let id =
      typeof slot?.id === "number" && Number.isInteger(slot.id) && slot.id >= 0 && !usedIds.has(slot.id)
        ? slot.id
        : i;
    while (usedIds.has(id)) id++;
    usedIds.add(id);
    usedSymbols.add(sym);
    result.push({ id, symbol: sym, interval: tf });
  }

  const candidatePool: string[] = [];
  const poolSeen = new Set<string>();
  const pushCandidate = (raw: string) => {
    const norm = cleanSlotSymbol(raw);
    if (norm && !poolSeen.has(norm)) {
      poolSeen.add(norm);
      candidatePool.push(norm);
    }
  };
  if (defaultCoins) {
    for (const coin of defaultCoins) pushCandidate(coin);
  }
  for (const coin of POPULAR_CHART_COINS) pushCandidate(coin);

  let nextId = 0;
  for (let i = result.length; i < targetCount; i++) {
    while (usedIds.has(nextId)) nextId++;
    const id = nextId++;
    usedIds.add(id);

    let sym: string;
    if (i === 0) {
      sym = safeSymbol;
    } else {
      const pick = candidatePool.find((c) => !usedSymbols.has(c));
      sym = pick ?? safeSymbol;
    }
    usedSymbols.add(sym);
    result.push({ id, symbol: sym, interval: safeInterval });
  }

  return result;
}

/**
 * Immutable swap of two chart cells (drag-to-swap). Each slot keeps its own id/symbol/interval,
 * only the positions change. Invalid or identical indexes return an unchanged copy.
 */
export function swapChartSlots(slots: readonly ChartSlotState[], fromIdx: number, toIdx: number): ChartSlotState[] {
  const next = slots.map((slot) => ({ ...slot }));
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < next.length;
  if (!valid(fromIdx) || !valid(toIdx) || fromIdx === toIdx) return next;
  const tmp = next[fromIdx];
  next[fromIdx] = next[toIdx];
  next[toIdx] = tmp;
  return next;
}
