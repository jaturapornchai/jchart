import type {
  IChartApiBase,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
  UTCTimestamp,
} from "lightweight-charts";
import { buildFiboBands, buildFiboSet, type FiboBandKey, type FiboSet } from "./fibonacci.ts";
import { formatChartPrice } from "./indicators.ts";
import { readDocumentFontScale } from "./fontScale.ts";

/** Theme-aware snapshot of everything the Fibonacci canvas layer needs in order to paint one frame. */
export interface FiboOverlayState {
  theme: "dark" | "light";
  visible: boolean;
  showBands: boolean;
  includeExtensions: boolean;
  precision: number;
  committed: FiboSet | null;
  drawMode: "idle" | "pickA" | "pickB";
  draftA: { time: number; price: number } | null;
}

/** Live pointer target pushed straight into the canvas layer — never through React state. */
export interface FiboHoverTarget {
  time: number;
  price: number;
  x: number;
  y: number;
}

type FiboAttachedParam = SeriesAttachedParameter<Time, SeriesType>;
type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

const TAU = Math.PI * 2;
/** Band reveal duration (ms) — slow enough to read as a deliberate reveal, short enough to feel instant. */
const BAND_FADE_MS = 220;
/** Exponential smoothing rate for the live pointer (higher = snappier). */
const SMOOTH_RATE = 24;
/** Marching-dash travel speed in media px/second. */
const DASH_SPEED = 26;
/** Halo breathing speed in radians/second. */
const PULSE_RATE = 2.6;
/** Minimum vertical gap (px) between two level badges before the lower one is dropped. */
const BADGE_MIN_GAP = 16;

/** Canvas label fonts follow the global A-/A+ scale (read at draw time, no CSS zoom). */
const scaledPx = (basePx: number): number => Math.round(basePx * readDocumentFontScale() * 10) / 10;
const fontUi = (): string => `600 ${scaledPx(11)}px "Noto Sans Thai", "Segoe UI", Sarabun, system-ui, sans-serif`;
const fontMono = (): string => `600 ${scaledPx(11)}px "JetBrains Mono", Consolas, "SFMono-Regular", Menlo, monospace`;
const fontNode = (): string => `700 ${scaledPx(9.5)}px "JetBrains Mono", Consolas, monospace`;

interface BandTint {
  /** `r, g, b` triple so alpha can be modulated per frame without re-parsing colours. */
  rgb: string;
  alpha: number;
}

interface GoldenPocketTint {
  rgb: string;
  rgbMid: string;
  alphaEdge: number;
  alphaMid: number;
  rimRgb: string;
  rimAlpha: number;
}

/**
 * Harmonic zone tints. Alphas sit in the 0.06–0.16 band on purpose: the shading has to read as a
 * depth cue behind the candles, never as a wash that softens wicks or gridlines.
 */
const BAND_TINTS: Record<"dark" | "light", Record<FiboBandKey, BandTint>> = {
  dark: {
    z0_236: { rgb: "56, 189, 248", alpha: 0.075 },
    z236_382: { rgb: "45, 212, 191", alpha: 0.085 },
    z382_500: { rgb: "129, 140, 248", alpha: 0.095 },
    z500_618: { rgb: "247, 198, 49", alpha: 0.16 },
    z618_786: { rgb: "167, 139, 250", alpha: 0.095 },
    z786_100: { rgb: "148, 163, 184", alpha: 0.07 },
    ext_0_1272: { rgb: "52, 211, 153", alpha: 0.085 },
    ext_1272_1618: { rgb: "244, 114, 182", alpha: 0.08 },
  },
  light: {
    z0_236: { rgb: "2, 132, 199", alpha: 0.07 },
    z236_382: { rgb: "13, 148, 136", alpha: 0.075 },
    z382_500: { rgb: "79, 70, 229", alpha: 0.08 },
    z500_618: { rgb: "180, 122, 10", alpha: 0.14 },
    z618_786: { rgb: "109, 40, 217", alpha: 0.08 },
    z786_100: { rgb: "71, 85, 105", alpha: 0.06 },
    ext_0_1272: { rgb: "5, 150, 105", alpha: 0.075 },
    ext_1272_1618: { rgb: "190, 24, 93", alpha: 0.07 },
  },
};

/** The 50%–61.8% Golden Pocket gets a gradient + specular rim so the eye lands on it first. */
const GOLDEN_POCKET: Record<"dark" | "light", GoldenPocketTint> = {
  dark: {
    rgb: "247, 198, 49",
    rgbMid: "255, 226, 138",
    alphaEdge: 0.08,
    alphaMid: 0.16,
    rimRgb: "255, 226, 138",
    rimAlpha: 0.32,
  },
  light: {
    rgb: "180, 122, 10",
    rgbMid: "0, 71, 171",
    alphaEdge: 0.07,
    alphaMid: 0.13,
    rimRgb: "180, 122, 10",
    rimAlpha: 0.3,
  },
};

interface OverlayColors {
  gold: string;
  aim: string;
  edge: string;
  retrace: string;
  mid: string;
  ext: string;
  vector: string;
  reticle: string;
  halo: string;
  badgeBg: string;
  badgeRim: string;
  badgeText: string;
  goldBadgeBg: string;
  goldBadgeRim: string;
  goldBadgeText: string;
  nodeCore: string;
}

const OVERLAY_COLORS: Record<"dark" | "light", OverlayColors> = {
  dark: {
    gold: "#f7c631",
    aim: "rgba(247, 198, 49, 0.58)",
    edge: "rgba(148, 163, 184, 0.72)",
    retrace: "rgba(56, 189, 248, 0.66)",
    mid: "rgba(167, 139, 250, 0.74)",
    ext: "rgba(45, 212, 191, 0.68)",
    vector: "rgba(247, 198, 49, 0.74)",
    reticle: "#ffe28a",
    halo: "255, 226, 138",
    badgeBg: "rgba(5, 11, 24, 0.86)",
    badgeRim: "rgba(148, 163, 184, 0.34)",
    badgeText: "#dde7fb",
    goldBadgeBg: "rgba(42, 31, 6, 0.9)",
    goldBadgeRim: "rgba(247, 198, 49, 0.6)",
    goldBadgeText: "#ffe28a",
    nodeCore: "#030812",
  },
  light: {
    gold: "#0047ab",
    aim: "rgba(0, 71, 171, 0.52)",
    edge: "rgba(71, 85, 105, 0.7)",
    retrace: "rgba(2, 132, 199, 0.66)",
    mid: "rgba(109, 40, 217, 0.7)",
    ext: "rgba(13, 148, 136, 0.68)",
    vector: "rgba(0, 71, 171, 0.7)",
    reticle: "#0047ab",
    halo: "0, 71, 171",
    badgeBg: "rgba(255, 255, 255, 0.92)",
    badgeRim: "rgba(71, 85, 105, 0.3)",
    badgeText: "#13233b",
    goldBadgeBg: "rgba(255, 248, 230, 0.95)",
    goldBadgeRim: "rgba(180, 122, 10, 0.62)",
    goldBadgeText: "#7a4e05",
    nodeCore: "#ffffff",
  },
};

let reducedMotionQuery: MediaQueryList | null | undefined;

/** Honour `prefers-reduced-motion: reduce` by collapsing every easing/marching animation to its end state. */
function prefersReducedMotion(): boolean {
  if (reducedMotionQuery === undefined) {
    reducedMotionQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
  }
  return reducedMotionQuery?.matches === true;
}

/** Cheap identity of a committed set so a re-render with the same anchor does not restart the reveal. */
function setSignature(set: FiboSet | null): string {
  if (!set) return "-";
  const a = set.anchor;
  return `${a.mode}|${a.startTime}|${a.startPrice}|${a.endTime}|${a.endPrice}|${set.levels.length}`;
}

function sameDraft(
  a: { time: number; price: number } | null,
  b: { time: number; price: number } | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.time === b.time && a.price === b.price;
}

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

interface PillStyle {
  bg: string;
  rim: string;
  fg: string;
  font: string;
}

/**
 * Rounded translucent badge. `anchorX` is the left edge for `align: "left"` and the right edge for
 * `align: "right"`, so level badges can hug the price scale without measuring twice.
 */
function drawPill(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  centerY: number,
  text: string,
  style: PillStyle,
  align: "left" | "right",
  bounds: { width: number; height: number },
): void {
  ctx.font = style.font;
  const fs = readDocumentFontScale();
  const padX = Math.round(7 * fs);
  const h = Math.round(17 * fs);
  const w = Math.ceil(ctx.measureText(text).width) + padX * 2;
  let x = align === "right" ? anchorX - w : anchorX;
  x = Math.max(2, Math.min(x, bounds.width - w - 2));
  const y = Math.max(2, Math.min(centerY - h / 2, bounds.height - h - 2));

  roundRectPath(ctx, x, y, w, h, 5);
  ctx.fillStyle = style.bg;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = style.rim;
  ctx.stroke();

  ctx.fillStyle = style.fg;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + h / 2 + 0.5);
}

/** Smoothed pointer position — the value actually painted, lagging the raw target by one exponential step. */
interface SmoothPointer {
  price: number;
  x: number;
  y: number;
}

const DEFAULT_STATE: FiboOverlayState = {
  theme: "dark",
  visible: false,
  showBands: true,
  includeExtensions: true,
  precision: 2,
  committed: null,
  drawMode: "idle",
  draftA: null,
};

/** Ease-out so the band reveal decelerates into place instead of snapping at full alpha. */
function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) ** 3;
}

class FiboBackgroundRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly owner: FiboOverlayPrimitive) {}

  draw(target: RenderTarget): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      this.owner.paintBands(ctx, mediaSize.width, mediaSize.height);
    });
  }
}

class FiboForegroundRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly owner: FiboOverlayPrimitive) {}

  draw(target: RenderTarget): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      this.owner.paintForeground(ctx, mediaSize.width, mediaSize.height);
    });
  }
}

/**
 * Canvas layer for the Fibonacci zones: translucent harmonic bands behind the candles plus the live
 * A->B drawing HUD. Pointer updates arrive through `setHoverTarget` and are smoothed on a private
 * `requestAnimationFrame` loop, so dragging the cursor never triggers a React render.
 */
export class FiboOverlayPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private seriesApi: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;

  /** Force a repaint (e.g. after the global font scale changed). */
  redraw(): void {
    this.requestUpdate?.();
  }

  private state: FiboOverlayState = DEFAULT_STATE;
  private pointALabel = "Point A (100%)";
  private pointBLabel = "Point B (0%)";
  private hover: FiboHoverTarget | null = null;
  private smooth: SmoothPointer | null = null;

  private rafId: number | null = null;
  private lastFrameAt = 0;
  /** Committed-band reveal progress, 0..1. */
  private bandFade = 0;
  private dashOffset = 0;
  private pulsePhase = 0;

  private readonly views: readonly IPrimitivePaneView[];

  constructor() {
    const bg = new FiboBackgroundRenderer(this);
    const fg = new FiboForegroundRenderer(this);
    this.views = [
      {
        zOrder: () => "bottom",
        renderer: () => (this.hasBandsToPaint() ? bg : null),
      },
      {
        zOrder: () => "top",
        renderer: () => (this.hasForegroundToPaint() ? fg : null),
      },
    ];
  }

  // --- lifecycle ---------------------------------------------------------

  attached(param: FiboAttachedParam): void {
    this.chart = param.chart;
    this.seriesApi = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.stopAnimation();
    this.chart = null;
    this.seriesApi = null;
    this.requestUpdate = null;
    this.hover = null;
    this.smooth = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  // --- public API -------------------------------------------------------

  /** Localized anchor-pill captions (set from the UI layer; re-pushed on language change). */
  setLabels(pointA: string, pointB: string): void {
    if (this.pointALabel === pointA && this.pointBLabel === pointB) return;
    this.pointALabel = pointA;
    this.pointBLabel = pointB;
    this.requestUpdate?.();
  }

  setState(next: FiboOverlayState): void {
    const prev = this.state;
    const changed =
      prev.theme !== next.theme
      || prev.visible !== next.visible
      || prev.showBands !== next.showBands
      || prev.includeExtensions !== next.includeExtensions
      || prev.precision !== next.precision
      || prev.drawMode !== next.drawMode
      || !sameDraft(prev.draftA, next.draftA)
      || setSignature(prev.committed) !== setSignature(next.committed);
    if (!changed) return;

    const wasRevealed = this.committedBandsActive(prev);
    this.state = next;

    if (prev.drawMode !== next.drawMode) {
      // A fresh pick must not inherit the previous cursor's easing tail.
      this.smooth = null;
      this.dashOffset = 0;
    }

    const nowRevealed = this.committedBandsActive(next);
    if (nowRevealed && !wasRevealed) {
      this.bandFade = prefersReducedMotion() ? 1 : 0;
    } else if (!nowRevealed) {
      this.bandFade = 0;
    }

    this.ensureAnimation();
    this.requestUpdate?.();
  }

  setHoverTarget(target: FiboHoverTarget | null): void {
    this.hover = target;
    if (!target) {
      this.smooth = null;
    } else if (this.smooth === null || prefersReducedMotion()) {
      this.smooth = { price: target.price, x: target.x, y: target.y };
    }
    this.ensureAnimation();
    // While the RAF loop runs it already drives a redraw every frame.
    if (this.rafId === null) this.requestUpdate?.();
  }

  // --- animation --------------------------------------------------------

  private needsAnimation(): boolean {
    if (prefersReducedMotion()) return false;
    if (this.state.drawMode !== "idle") return true;
    return this.bandFade < 1 && this.committedBandsActive(this.state);
  }

  private ensureAnimation(): void {
    if (this.rafId !== null || typeof window === "undefined") return;
    if (!this.needsAnimation()) return;
    this.lastFrameAt = 0;
    this.rafId = window.requestAnimationFrame(this.frame);
  }

  private stopAnimation(): void {
    if (this.rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
    this.lastFrameAt = 0;
  }

  private readonly frame = (now: number): void => {
    this.rafId = null;
    const dt = this.lastFrameAt > 0 ? Math.min(0.064, (now - this.lastFrameAt) / 1000) : 1 / 60;
    this.lastFrameAt = now;

    if (this.bandFade < 1 && this.committedBandsActive(this.state)) {
      this.bandFade = Math.min(1, this.bandFade + (dt * 1000) / BAND_FADE_MS);
    }

    const h = this.hover;
    const sm = this.smooth;
    if (h && sm) {
      const k = 1 - Math.exp(-dt * SMOOTH_RATE);
      sm.price += (h.price - sm.price) * k;
      sm.x += (h.x - sm.x) * k;
      sm.y += (h.y - sm.y) * k;
    }

    this.dashOffset = (this.dashOffset + dt * DASH_SPEED) % 512;
    this.pulsePhase = (this.pulsePhase + dt * PULSE_RATE) % TAU;

    this.requestUpdate?.();

    if (this.needsAnimation()) {
      this.rafId = window.requestAnimationFrame(this.frame);
    } else {
      this.lastFrameAt = 0;
    }
  };

  // --- derived state ----------------------------------------------------

  private committedBandsActive(s: FiboOverlayState): boolean {
    return s.showBands && s.visible && s.committed !== null;
  }

  /** `true` while the cursor is defining the B anchor and a full live set can be derived. */
  private isLivePreview(): boolean {
    const s = this.state;
    return s.drawMode === "pickB" && s.draftA !== null && this.hover !== null;
  }

  /** The set to paint this frame: the smoothly interpolated live preview, else the committed one. */
  private activeSet(): FiboSet | null {
    const s = this.state;
    if (s.drawMode === "pickB" && s.draftA && this.hover) {
      return buildFiboSet(
        {
          startTime: s.draftA.time,
          startPrice: s.draftA.price,
          endTime: this.hover.time,
          endPrice: this.smooth?.price ?? this.hover.price,
          mode: "manual",
        },
        { includeExtensions: s.includeExtensions },
      );
    }
    if (s.visible && s.committed) return s.committed;
    return null;
  }

  private hasBandsToPaint(): boolean {
    if (!this.state.showBands || this.seriesApi === null) return false;
    return this.isLivePreview() || this.committedBandsActive(this.state);
  }

  private hasForegroundToPaint(): boolean {
    const s = this.state;
    if (this.seriesApi === null) return false;
    if (s.drawMode === "pickA") return this.hover !== null;
    if (s.drawMode === "pickB") return s.draftA !== null && this.hover !== null;
    return s.visible && s.committed?.anchor.mode === "manual";
  }

  // --- painting ---------------------------------------------------------

  /** Background layer: translucent harmonic zone shading, Golden Pocket lit with a soft gradient. */
  paintBands(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const series = this.seriesApi;
    if (!series || !this.state.showBands) return;
    const set = this.activeSet();
    if (!set) return;

    // The live preview already tracks the cursor, so only the committed reveal is faded in.
    const reveal = this.isLivePreview() ? 1 : easeOutCubic(this.bandFade);
    if (reveal <= 0.01) return;

    const bands = buildFiboBands(set);
    if (bands.length === 0) return;

    const tints = BAND_TINTS[this.state.theme];
    const pocket = GOLDEN_POCKET[this.state.theme];

    for (const band of bands) {
      if (!this.state.includeExtensions && band.isExtension) continue;
      const cTop = series.priceToCoordinate(band.topPrice);
      const cBottom = series.priceToCoordinate(band.bottomPrice);
      if (cTop === null || cBottom === null) continue;

      const rawTop = Math.min(cTop, cBottom);
      const rawBottom = Math.max(cTop, cBottom);
      if (rawBottom <= 0 || rawTop >= height) continue;
      const yTop = Math.max(0, rawTop);
      const yBottom = Math.min(height, rawBottom);
      const h = yBottom - yTop;
      if (h <= 0.5) continue;

      if (band.isGoldenPocket) {
        const grad = ctx.createLinearGradient(0, yTop, 0, yBottom);
        grad.addColorStop(0, `rgba(${pocket.rgb}, ${pocket.alphaEdge * reveal})`);
        grad.addColorStop(0.5, `rgba(${pocket.rgbMid}, ${pocket.alphaMid * reveal})`);
        grad.addColorStop(1, `rgba(${pocket.rgb}, ${pocket.alphaEdge * reveal})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, yTop, width, h);

        // Hairline specular rims, drawn only where the true edge is actually on screen.
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(${pocket.rimRgb}, ${pocket.rimAlpha * reveal})`;
        ctx.beginPath();
        if (rawTop >= 0) {
          ctx.moveTo(0, yTop + 0.5);
          ctx.lineTo(width, yTop + 0.5);
        }
        if (rawBottom <= height) {
          ctx.moveTo(0, yBottom - 0.5);
          ctx.lineTo(width, yBottom - 0.5);
        }
        ctx.stroke();
        continue;
      }

      const tint = tints[band.key];
      ctx.fillStyle = `rgba(${tint.rgb}, ${tint.alpha * reveal})`;
      ctx.fillRect(0, yTop, width, h);
    }
  }

  /** Foreground layer: the live A/B drawing HUD, plus crisp endpoints for a committed manual anchor. */
  paintForeground(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const s = this.state;
    if (s.drawMode === "pickA") {
      this.paintPickA(ctx, width, height);
      return;
    }
    if (s.drawMode === "pickB") {
      this.paintPickB(ctx, width, height);
      return;
    }
    this.paintCommittedAnchors(ctx, width, height);
  }

  private paintPickA(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const sm = this.smooth;
    if (!sm) return;
    const c = OVERLAY_COLORS[this.state.theme];
    const bounds = { width, height };

    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.lineDashOffset = -this.dashOffset;
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.aim;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(sm.y) + 0.5);
    ctx.lineTo(width, Math.round(sm.y) + 0.5);
    ctx.stroke();
    ctx.restore();

    this.paintReticle(ctx, sm.x, sm.y, c);

    drawPill(
      ctx,
      sm.x + 14,
      sm.y - 19,
      `${this.pointALabel} · ${formatChartPrice(sm.price, this.state.precision)}`,
      { bg: c.goldBadgeBg, rim: c.goldBadgeRim, fg: c.goldBadgeText, font: fontUi() },
      "left",
      bounds,
    );
  }

  private paintPickB(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const s = this.state;
    const series = this.seriesApi;
    const sm = this.smooth;
    if (!series || !sm || !s.draftA) return;

    const c = OVERLAY_COLORS[s.theme];
    const bounds = { width, height };
    const live = this.activeSet();

    if (live) {
      const placed: { y: number; text: string; gold: boolean }[] = [];
      for (const lvl of live.levels) {
        const cy = series.priceToCoordinate(lvl.price);
        if (cy === null) continue;
        const y = cy;
        if (y < -2 || y > height + 2) continue;

        let stroke = c.retrace;
        let lineWidth = 1;
        let dash: number[] = [4, 4];
        if (lvl.isGolden) {
          stroke = c.gold;
          lineWidth = 2;
          dash = [];
        } else if (lvl.isExtension) {
          stroke = c.ext;
          dash = [2, 5];
        } else if (lvl.ratio === 0 || lvl.ratio === 1) {
          stroke = c.edge;
          dash = [];
        } else if (lvl.ratio === 0.5) {
          stroke = c.mid;
        }

        ctx.save();
        ctx.setLineDash(dash);
        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = stroke;
        ctx.beginPath();
        const snapped = lineWidth === 1 ? Math.round(y) + 0.5 : y;
        ctx.moveTo(0, snapped);
        ctx.lineTo(width, snapped);
        ctx.stroke();
        ctx.restore();

        placed.push({
          y,
          text: `${lvl.label}${lvl.isGolden ? " ★" : ""} · ${formatChartPrice(lvl.price, s.precision)}`,
          gold: lvl.isGolden,
        });
      }

      // Right-aligned badges, top to bottom; a crowded level yields to the one above it unless it is the Golden ratio.
      placed.sort((a, b) => a.y - b.y);
      let lastBadgeY = Number.NEGATIVE_INFINITY;
      for (const badge of placed) {
        if (!badge.gold && badge.y - lastBadgeY < BADGE_MIN_GAP * readDocumentFontScale()) continue;
        lastBadgeY = badge.y;
        drawPill(
          ctx,
          width - 6,
          badge.y,
          badge.text,
          badge.gold
            ? { bg: c.goldBadgeBg, rim: c.goldBadgeRim, fg: c.goldBadgeText, font: fontMono() }
            : { bg: c.badgeBg, rim: c.badgeRim, fg: c.badgeText, font: fontMono() },
          "right",
          bounds,
        );
      }
    }

    const ax = this.chart?.timeScale().timeToCoordinate(s.draftA.time as UTCTimestamp) ?? null;
    const ay = series.priceToCoordinate(s.draftA.price);

    if (ax !== null && ay !== null) {
      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -this.dashOffset;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = c.vector;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(sm.x, sm.y);
      ctx.stroke();
      ctx.restore();

      this.paintAnchorNode(ctx, ax, ay, "A", c, true);
    }
    this.paintAnchorNode(ctx, sm.x, sm.y, "B", c, true);

    drawPill(
      ctx,
      sm.x + 14,
      sm.y - 19,
      `${this.pointBLabel} · ${formatChartPrice(sm.price, s.precision)}`,
      { bg: c.goldBadgeBg, rim: c.goldBadgeRim, fg: c.goldBadgeText, font: fontUi() },
      "left",
      bounds,
    );
  }

  private paintCommittedAnchors(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const s = this.state;
    const series = this.seriesApi;
    const anchor = s.committed?.anchor;
    if (!series || !anchor || anchor.mode !== "manual") return;
    const c = OVERLAY_COLORS[s.theme];
    const ts = this.chart?.timeScale();
    if (!ts) return;

    const points: [number, number, string][] = [];
    const ax = ts.timeToCoordinate(anchor.startTime as UTCTimestamp);
    const ay = series.priceToCoordinate(anchor.startPrice);
    if (ax !== null && ay !== null) points.push([ax, ay, "A"]);
    const bx = ts.timeToCoordinate(anchor.endTime as UTCTimestamp);
    const by = series.priceToCoordinate(anchor.endPrice);
    if (bx !== null && by !== null) points.push([bx, by, "B"]);

    for (const [x, y, label] of points) {
      if (x < -12 || x > width + 12 || y < -12 || y > height + 12) continue;
      this.paintAnchorNode(ctx, x, y, label, c, false);
    }
  }

  /** Breathing halo + precision reticle that marks exactly where the next click will land. */
  private paintReticle(ctx: CanvasRenderingContext2D, x: number, y: number, c: OverlayColors): void {
    const breath = prefersReducedMotion() ? 0.5 : 0.5 + 0.5 * Math.sin(this.pulsePhase);

    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(${c.halo}, ${0.30 - 0.18 * breath})`;
    ctx.beginPath();
    ctx.arc(x, y, 10 + breath * 5, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = `rgba(${c.halo}, 0.62)`;
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = c.reticle;
    ctx.beginPath();
    ctx.moveTo(x - 9, y);
    ctx.lineTo(x - 2.5, y);
    ctx.moveTo(x + 2.5, y);
    ctx.lineTo(x + 9, y);
    ctx.moveTo(x, y - 9);
    ctx.lineTo(x, y - 2.5);
    ctx.moveTo(x, y + 2.5);
    ctx.lineTo(x, y + 9);
    ctx.stroke();
    ctx.restore();
  }

  private paintAnchorNode(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    label: string,
    c: OverlayColors,
    glow: boolean,
  ): void {
    const breath = glow && !prefersReducedMotion() ? 0.5 + 0.5 * Math.sin(this.pulsePhase) : 0.5;

    ctx.save();
    if (glow) {
      ctx.fillStyle = `rgba(${c.halo}, ${0.20 - 0.12 * breath})`;
      ctx.beginPath();
      ctx.arc(x, y, 12 + breath * 4, 0, TAU);
      ctx.fill();
    }

    ctx.fillStyle = c.gold;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, TAU);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(${c.halo}, 0.85)`;
    ctx.stroke();

    ctx.font = fontNode();
    ctx.fillStyle = c.nodeCore;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x, y + 0.5);
    ctx.restore();
  }
}
