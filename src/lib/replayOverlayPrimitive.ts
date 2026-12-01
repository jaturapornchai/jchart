import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import { readDocumentFontScale } from "./fontScale.ts";

export interface ReplayOverlayState {
  theme: "dark" | "light";
  picking: boolean;
}

export interface ReplayOverlayHover {
  x: number;
  timeLabel: string;
}

type ReplayAttachedParam = SeriesAttachedParameter<Time, SeriesType>;
type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/** Canvas label font follows the global A-/A+ scale (read at draw time, no CSS zoom). */
const fontPill = (): string =>
  `600 ${Math.round(11 * readDocumentFontScale() * 10) / 10}px "Noto Sans Thai", "Segoe UI", Sarabun, system-ui, sans-serif`;

interface ReplayPalette {
  curtainStart: string;
  curtainEnd: string;
  edgeGlow: string;
  cutLine: string;
  pillBg: string;
  pillRim: string;
  pillText: string;
  pillHighlight: string;
}

const PALETTES: Record<"dark" | "light", ReplayPalette> = {
  dark: {
    curtainStart: "rgba(3, 8, 18, 0.58)",
    curtainEnd: "rgba(3, 8, 18, 0.76)",
    edgeGlow: "rgba(247, 198, 49, 0.16)",
    cutLine: "#f7c631",
    pillBg: "rgba(10, 19, 36, 0.90)",
    pillRim: "rgba(247, 198, 49, 0.58)",
    pillText: "#ffe28a",
    pillHighlight: "rgba(255, 255, 255, 0.10)",
  },
  light: {
    curtainStart: "rgba(237, 242, 250, 0.68)",
    curtainEnd: "rgba(223, 231, 243, 0.84)",
    edgeGlow: "rgba(0, 71, 171, 0.12)",
    cutLine: "#0047ab",
    pillBg: "rgba(255, 255, 255, 0.94)",
    pillRim: "rgba(0, 71, 171, 0.45)",
    pillText: "#0047ab",
    pillHighlight: "rgba(255, 255, 255, 0.90)",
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

class ReplayOverlayRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly owner: ReplayOverlayPrimitive) {}

  draw(target: RenderTarget): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      this.owner.paint(ctx, mediaSize.width, mediaSize.height);
    });
  }
}

/**
 * Imperative canvas primitive for Bar Replay cut-point selection.
 * Hover updates go straight to the canvas layer via `setHover` with zero React re-renders.
 */
export class ReplayOverlayPrimitive implements ISeriesPrimitive<Time> {
  private requestUpdate: (() => void) | null = null;

  /** Force a repaint (e.g. after the global font scale changed). */
  redraw(): void {
    this.requestUpdate?.();
  }
  private state: ReplayOverlayState = { theme: "dark", picking: false };
  private pickHint = "Click to cut the chart";
  private hover: ReplayOverlayHover | null = null;

  private readonly rendererInstance = new ReplayOverlayRenderer(this);
  private readonly views: readonly IPrimitivePaneView[];

  constructor() {
    this.views = [
      {
        zOrder: () => "top",
        renderer: () => (this.state.picking && this.hover ? this.rendererInstance : null),
      },
    ];
  }

  attached(param: ReplayAttachedParam): void {
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.requestUpdate = null;
    this.hover = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  /** Localized hint shown in the cut-point pill (set from the UI layer). */
  setPickHint(text: string): void {
    if (this.pickHint === text) return;
    this.pickHint = text;
    this.requestUpdate?.();
  }

  setState(next: ReplayOverlayState): void {
    if (this.state.theme === next.theme && this.state.picking === next.picking) return;
    this.state = next;
    if (!next.picking) {
      this.hover = null;
    }
    this.requestUpdate?.();
  }

  setHover(hover: ReplayOverlayHover | null): void {
    if (hover === null && this.hover === null) return;
    if (
      hover !== null
      && this.hover !== null
      && hover.x === this.hover.x
      && hover.timeLabel === this.hover.timeLabel
    ) {
      return;
    }
    this.hover = hover;
    if (this.state.picking) {
      this.requestUpdate?.();
    }
  }

  paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    if (!this.state.picking || !this.hover) return;
    if (width <= 0 || height <= 0) return;

    const pal = PALETTES[this.state.theme];
    const x = Math.max(0, Math.min(width, this.hover.x));
    const lineX = Math.max(0.5, Math.min(width - 0.5, Math.round(x) + 0.5));

    ctx.save();

    // 1. Translucent curtain shading future bars [hover.x .. width]
    const curtainW = Math.max(0, width - x);
    if (curtainW > 0) {
      const grad = ctx.createLinearGradient(x, 0, width, 0);
      grad.addColorStop(0, pal.curtainStart);
      grad.addColorStop(1, pal.curtainEnd);
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, curtainW, height);

      const glowW = Math.min(22, curtainW);
      if (glowW > 1) {
        const edgeGrad = ctx.createLinearGradient(x, 0, x + glowW, 0);
        edgeGrad.addColorStop(0, pal.edgeGlow);
        edgeGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = edgeGrad;
        ctx.fillRect(x, 0, glowW, height);
      }
    }

    // 2. Vertical dashed cut line at hover.x
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = pal.cutLine;
    ctx.beginPath();
    ctx.moveTo(lineX, 0);
    ctx.lineTo(lineX, height);
    ctx.stroke();

    // 3. Compact glass top pill
    const label = this.hover.timeLabel
      ? `✂️ ${this.pickHint} · ${this.hover.timeLabel}`
      : `✂️ ${this.pickHint}`;
    ctx.setLineDash([]);
    ctx.font = fontPill();
    const fs = readDocumentFontScale();
    const padX = Math.round(10 * fs);
    const pillH = Math.round(24 * fs);
    const pillW = Math.ceil(ctx.measureText(label).width) + padX * 2;
    const pillX = Math.max(8, Math.min(width - pillW - 8, x - pillW / 2));
    const pillY = 10;

    roundRectPath(ctx, pillX, pillY, pillW, pillH, 7);
    ctx.fillStyle = pal.pillBg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.pillRim;
    ctx.stroke();

    // Specular inner rim along the top of the glass pill
    ctx.beginPath();
    ctx.moveTo(pillX + 6, pillY + 1);
    ctx.lineTo(pillX + pillW - 6, pillY + 1);
    ctx.strokeStyle = pal.pillHighlight;
    ctx.stroke();

    ctx.fillStyle = pal.pillText;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, pillX + padX, pillY + pillH / 2 + 0.5);

    ctx.restore();
  }
}
