import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import { calcRiskPlan, type RiskPlanInput } from "./cryptoIndicators.ts";
import { formatChartPrice } from "./indicators.ts";
import { readDocumentFontScale } from "./fontScale.ts";

export type RiskHandleKind = "entry" | "sl" | "tp";

export interface RiskPlannerState {
  theme: "dark" | "light";
  visible: boolean;
  plan: RiskPlanInput | null;
  precision: number;
}

type AttachedParam = SeriesAttachedParameter<Time, SeriesType>;
type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/** Canvas label font follows the global A-/A+ scale (read at draw time, no CSS zoom). */
const fontMono = (): string =>
  `600 ${Math.round(10.5 * readDocumentFontScale() * 10) / 10}px "JetBrains Mono", Consolas, "SFMono-Regular", Menlo, monospace`;
const PILL_HEIGHT = 19;

interface RiskColors {
  profitZone: string;
  riskZone: string;
  entryLine: string;
  tpLine: string;
  slLine: string;
  liqLine: string;
  entryPillBg: string;
  entryPillRim: string;
  entryPillText: string;
  tpPillBg: string;
  tpPillRim: string;
  tpPillText: string;
  slPillBg: string;
  slPillRim: string;
  slPillText: string;
  liqPillBg: string;
  liqPillRim: string;
  liqPillText: string;
}

const RISK_COLORS: Record<"dark" | "light", RiskColors> = {
  dark: {
    profitZone: "rgba(38, 214, 135, 0.11)",
    riskZone: "rgba(242, 85, 107, 0.11)",
    entryLine: "#f7c631",
    tpLine: "#26d687",
    slLine: "#f2556b",
    liqLine: "rgba(251, 146, 60, 0.72)",
    entryPillBg: "rgba(42, 31, 6, 0.92)",
    entryPillRim: "rgba(247, 198, 49, 0.72)",
    entryPillText: "#ffe28a",
    tpPillBg: "rgba(6, 36, 26, 0.92)",
    tpPillRim: "rgba(38, 214, 135, 0.72)",
    tpPillText: "#7ef5be",
    slPillBg: "rgba(44, 10, 18, 0.92)",
    slPillRim: "rgba(242, 85, 107, 0.72)",
    slPillText: "#ff9dab",
    liqPillBg: "rgba(38, 20, 6, 0.88)",
    liqPillRim: "rgba(251, 146, 60, 0.58)",
    liqPillText: "#fdba74",
  },
  light: {
    profitZone: "rgba(16, 185, 129, 0.10)",
    riskZone: "rgba(225, 29, 72, 0.09)",
    entryLine: "#0047ab",
    tpLine: "#059669",
    slLine: "#e11d48",
    liqLine: "rgba(217, 119, 6, 0.72)",
    entryPillBg: "rgba(239, 246, 255, 0.96)",
    entryPillRim: "rgba(0, 71, 171, 0.65)",
    entryPillText: "#0047ab",
    tpPillBg: "rgba(236, 253, 245, 0.96)",
    tpPillRim: "rgba(5, 150, 105, 0.65)",
    tpPillText: "#047857",
    slPillBg: "rgba(255, 241, 242, 0.96)",
    slPillRim: "rgba(225, 29, 72, 0.65)",
    slPillText: "#be123c",
    liqPillBg: "rgba(255, 247, 237, 0.94)",
    liqPillRim: "rgba(217, 119, 6, 0.55)",
    liqPillText: "#b45309",
  },
};

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function drawHandlePill(
  ctx: CanvasRenderingContext2D,
  rightX: number,
  centerY: number,
  text: string,
  bg: string,
  rim: string,
  fg: string,
  bounds: { width: number; height: number },
  showGrip: boolean,
): void {
  ctx.font = fontMono();
  const padLeft = showGrip ? 13 : 7;
  const padRight = 8;
  const w = Math.ceil(ctx.measureText(text).width) + padLeft + padRight;
  const h = Math.round(PILL_HEIGHT * readDocumentFontScale());
  const x = Math.max(4, Math.min(rightX - w, bounds.width - w - 4));
  const y = Math.max(2, Math.min(centerY - h / 2, bounds.height - h - 2));

  roundRectPath(ctx, x, y, w, h, 5);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = rim;
  ctx.stroke();

  if (showGrip) {
    ctx.fillStyle = fg;
    ctx.globalAlpha = 0.6;
    const gx = x + 5;
    for (let row = -1; row <= 1; row++) {
      ctx.fillRect(gx, y + h / 2 + row * 3 - 0.5, 1.5, 1.5);
      ctx.fillRect(gx + 3, y + h / 2 + row * 3 - 0.5, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = fg;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padLeft, y + h / 2 + 0.5);
}

function samePlan(a: RiskPlanInput | null, b: RiskPlanInput | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.side === b.side
    && a.entry === b.entry
    && a.stopLoss === b.stopLoss
    && a.takeProfit === b.takeProfit
    && a.leverage === b.leverage
    && a.marginUsd === b.marginUsd
  );
}

class RiskPlannerRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly owner: RiskPlannerPrimitive) {}

  draw(target: RenderTarget): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      this.owner.paint(ctx, mediaSize.width, mediaSize.height);
    });
  }
}

const DEFAULT_STATE: RiskPlannerState = {
  theme: "dark",
  visible: false,
  plan: null,
  precision: 2,
};

/**
 * Interactive Risk/Reward Position Planner canvas overlay.
 * Renders profit/risk zones, solid Entry line, dashed SL/TP/Est.Liq lines, and draggable handle pills.
 */
export class RiskPlannerPrimitive implements ISeriesPrimitive<Time> {
  private seriesApi: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;

  /** Force a repaint (e.g. after the global font scale changed). */
  redraw(): void {
    this.requestUpdate?.();
  }
  private state: RiskPlannerState = DEFAULT_STATE;
  private readonly views: readonly IPrimitivePaneView[];

  constructor() {
    const renderer = new RiskPlannerRenderer(this);
    this.views = [
      {
        zOrder: () => "top",
        renderer: () => (this.shouldPaint() ? renderer : null),
      },
    ];
  }

  attached(param: AttachedParam): void {
    this.seriesApi = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.seriesApi = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  setState(next: RiskPlannerState): void {
    const prev = this.state;
    if (
      prev.theme === next.theme
      && prev.visible === next.visible
      && prev.precision === next.precision
      && samePlan(prev.plan, next.plan)
    ) {
      return;
    }
    this.state = next;
    this.requestUpdate?.();
  }

  /** Hit-test media Y coordinate against Entry / SL / TP lines for direct drag interaction. */
  hitTestHandle(y: number, tolerancePx = 10): RiskHandleKind | null {
    if (!this.shouldPaint() || !this.seriesApi || !this.state.plan || !Number.isFinite(y)) {
      return null;
    }
    const plan = this.state.plan;
    const candidates: { kind: RiskHandleKind; price: number }[] = [
      { kind: "tp", price: plan.takeProfit },
      { kind: "entry", price: plan.entry },
      { kind: "sl", price: plan.stopLoss },
    ];

    let bestKind: RiskHandleKind | null = null;
    let bestDist = Math.max(1, tolerancePx);

    for (const item of candidates) {
      const cy = this.seriesApi.priceToCoordinate(item.price);
      if (cy === null) continue;
      const dist = Math.abs(y - cy);
      if (dist <= bestDist) {
        bestDist = dist;
        bestKind = item.kind;
      }
    }
    return bestKind;
  }

  private shouldPaint(): boolean {
    return this.state.visible && this.state.plan !== null && this.seriesApi !== null;
  }

  paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const plan = this.state.plan;
    const series = this.seriesApi;
    if (!this.state.visible || !plan || !series) return;

    const yEntry = series.priceToCoordinate(plan.entry);
    const yTp = series.priceToCoordinate(plan.takeProfit);
    const ySl = series.priceToCoordinate(plan.stopLoss);
    if (yEntry === null && yTp === null && ySl === null) return;

    const c = RISK_COLORS[this.state.theme];
    const metrics = calcRiskPlan(plan);
    const precision = this.state.precision;
    const bounds = { width, height };

    // 1. Profit Zone (entry .. tp) & Risk Zone (entry .. sl) — only shade when plan geometry is valid
    if (metrics.valid && yEntry !== null && yTp !== null) {
      const top = Math.max(0, Math.min(yEntry, yTp));
      const bottom = Math.min(height, Math.max(yEntry, yTp));
      if (bottom > top) {
        ctx.fillStyle = c.profitZone;
        ctx.fillRect(0, top, width, bottom - top);
      }
    }
    if (metrics.valid && yEntry !== null && ySl !== null) {
      const top = Math.max(0, Math.min(yEntry, ySl));
      const bottom = Math.min(height, Math.max(yEntry, ySl));
      if (bottom > top) {
        ctx.fillStyle = c.riskZone;
        ctx.fillRect(0, top, width, bottom - top);
      }
    }

    // 2. Estimated Liquidation dashed line (drawn first so Entry/SL/TP stay dominant)
    if (metrics.valid && metrics.estLiqPrice > 0) {
      const yLiq = series.priceToCoordinate(metrics.estLiqPrice);
      if (yLiq !== null && yLiq >= -2 && yLiq <= height + 2) {
        const sy = Math.round(yLiq) + 0.5;
        ctx.save();
        ctx.setLineDash([2, 4]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = c.liqLine;
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(width, sy);
        ctx.stroke();
        ctx.restore();

        const minGapPx = Math.round(22 * readDocumentFontScale());
        const tooCloseToSl = ySl !== null && Math.abs(yLiq - ySl) < minGapPx;
        if (!tooCloseToSl) {
          drawHandlePill(
            ctx,
            width - 8,
            yLiq,
            `LIQ ${formatChartPrice(metrics.estLiqPrice, precision)}`,
            c.liqPillBg,
            c.liqPillRim,
            c.liqPillText,
            bounds,
            false,
          );
        }
      }
    }

    // 3. Dashed TP line & pill
    if (yTp !== null && yTp >= -2 && yTp <= height + 2) {
      const sy = Math.round(yTp) + 0.5;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = c.tpLine;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
      ctx.stroke();
      ctx.restore();

      const tpText = metrics.valid
        ? `TP +${metrics.targetPct.toFixed(1)}% · R:R 1:${metrics.rr.toFixed(1)}`
        : `TP ${formatChartPrice(plan.takeProfit, precision)}`;
      drawHandlePill(ctx, width - 8, yTp, tpText, c.tpPillBg, c.tpPillRim, c.tpPillText, bounds, true);
    }

    // 4. Dashed SL line & pill
    if (ySl !== null && ySl >= -2 && ySl <= height + 2) {
      const sy = Math.round(ySl) + 0.5;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = c.slLine;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
      ctx.stroke();
      ctx.restore();

      const slText = metrics.valid
        ? `SL -${metrics.stopPct.toFixed(1)}%`
        : `SL ${formatChartPrice(plan.stopLoss, precision)}`;
      drawHandlePill(ctx, width - 8, ySl, slText, c.slPillBg, c.slPillRim, c.slPillText, bounds, true);
    }

    // 5. Solid Entry line & pill
    if (yEntry !== null && yEntry >= -2 && yEntry <= height + 2) {
      const sy = Math.round(yEntry) + 0.5;
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = c.entryLine;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
      ctx.stroke();
      ctx.restore();

      drawHandlePill(
        ctx,
        width - 8,
        yEntry,
        `ENTRY · ${formatChartPrice(plan.entry, precision)}`,
        c.entryPillBg,
        c.entryPillRim,
        c.entryPillText,
        bounds,
        true,
      );
    }
  }
}
