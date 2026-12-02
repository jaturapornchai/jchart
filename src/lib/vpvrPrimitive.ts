import type {
  IChartApiBase,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import {
  calcVolumeProfile,
  type CvdCandle,
  type VolumeProfileResult,
} from "./cryptoIndicators.ts";
import { readDocumentFontScale } from "./fontScale.ts";
import { formatChartPrice } from "./indicators.ts";

export interface VpvrState {
  theme: "dark" | "light";
  visible: boolean;
  candles: readonly CvdCandle[];
  precision: number;
}

type AttachedParam = SeriesAttachedParameter<Time, SeriesType>;
type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

interface VpvrColors {
  vaBg: string;
  vaRim: string;
  buyInVa: string;
  buyOutVa: string;
  sellInVa: string;
  sellOutVa: string;
  pocLine: string;
  pocGlow: string;
  pocPillBg: string;
  pocPillRim: string;
  pocPillText: string;
}

const VPVR_COLORS: Record<"dark" | "light", VpvrColors> = {
  dark: {
    vaBg: "rgba(247, 198, 49, 0.045)",
    vaRim: "rgba(247, 198, 49, 0.22)",
    buyInVa: "rgba(38, 214, 135, 0.44)",
    buyOutVa: "rgba(38, 214, 135, 0.20)",
    sellInVa: "rgba(242, 85, 107, 0.44)",
    sellOutVa: "rgba(242, 85, 107, 0.20)",
    pocLine: "#f7c631",
    pocGlow: "rgba(247, 198, 49, 0.26)",
    pocPillBg: "rgba(11, 22, 40, 0.90)",
    pocPillRim: "rgba(247, 198, 49, 0.65)",
    pocPillText: "#ffe28a",
  },
  light: {
    vaBg: "rgba(0, 71, 171, 0.045)",
    vaRim: "rgba(0, 71, 171, 0.22)",
    buyInVa: "rgba(16, 185, 129, 0.40)",
    buyOutVa: "rgba(16, 185, 129, 0.18)",
    sellInVa: "rgba(225, 29, 72, 0.38)",
    sellOutVa: "rgba(225, 29, 72, 0.17)",
    pocLine: "#0047ab",
    pocGlow: "rgba(0, 71, 171, 0.18)",
    pocPillBg: "rgba(251, 253, 255, 0.94)",
    pocPillRim: "rgba(0, 71, 171, 0.52)",
    pocPillText: "#0047ab",
  },
};

let reducedMotionQuery: MediaQueryList | null | undefined;

function prefersReducedMotion(): boolean {
  if (reducedMotionQuery === undefined) {
    reducedMotionQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
  }
  return reducedMotionQuery?.matches === true;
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

interface ProfileCacheEntry {
  from: number;
  to: number;
  len: number;
  lastClose: number;
  lastVolume: number;
  lastHigh: number;
  lastLow: number;
  lastTakerBuyVolume: number | undefined;
  firstTime: number;
  lastTime: number;
  result: VolumeProfileResult;
}

class VpvrPaneRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly owner: VpvrPrimitive) {}

  draw(target: RenderTarget): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      this.owner.paint(ctx, mediaSize.width, mediaSize.height);
    });
  }
}

const DEFAULT_STATE: VpvrState = {
  theme: "dark",
  visible: false,
  candles: [],
  precision: 2,
};

/**
 * Visible-Range Volume Profile (VPVR) canvas primitive anchored to the right edge of the price pane.
 * Caches profile bins by visible logical range + tail close for 60 FPS pan/zoom.
 */
export class VpvrPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApiBase<Time> | null = null;
  private seriesApi: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private state: VpvrState = DEFAULT_STATE;
  private cache: ProfileCacheEntry | null = null;
  private readonly views: readonly IPrimitivePaneView[];

  constructor() {
    const renderer = new VpvrPaneRenderer(this);
    this.views = [
      {
        zOrder: () => "bottom",
        renderer: () => (this.shouldPaint() ? renderer : null),
      },
    ];
  }

  attached(param: AttachedParam): void {
    this.chart = param.chart;
    this.seriesApi = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.seriesApi = null;
    this.requestUpdate = null;
    this.cache = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  redraw(): void {
    this.requestUpdate?.();
  }

  setState(next: VpvrState): void {
    const prev = this.state;
    const prevFirst = prev.candles[0];
    const nextFirst = next.candles[0];
    const prevLast = prev.candles[prev.candles.length - 1];
    const nextLast = next.candles[next.candles.length - 1];
    const sameCandles =
      prev.candles === next.candles
      || (prev.candles.length === next.candles.length
        && prevFirst?.time === nextFirst?.time
        && prevLast?.time === nextLast?.time
        && prevLast?.close === nextLast?.close
        && prevLast?.high === nextLast?.high
        && prevLast?.low === nextLast?.low
        && prevLast?.volume === nextLast?.volume
        && prevLast?.takerBuyVolume === nextLast?.takerBuyVolume);

    if (
      prev.theme === next.theme
      && prev.visible === next.visible
      && prev.precision === next.precision
      && sameCandles
    ) {
      return;
    }

    if (!sameCandles) {
      this.cache = null;
    }
    this.state = next;
    this.requestUpdate?.();
  }

  private shouldPaint(): boolean {
    return (
      this.state.visible
      && this.state.candles.length > 0
      && this.seriesApi !== null
      && this.chart !== null
    );
  }

  private getVisibleProfile(): VolumeProfileResult | null {
    const candles = this.state.candles;
    const len = candles.length;
    if (len === 0 || !this.chart) return null;

    const logical = this.chart.timeScale().getVisibleLogicalRange();
    const from = logical ? Math.max(0, Math.floor(logical.from)) : 0;
    const to = logical ? Math.min(len - 1, Math.ceil(logical.to)) : len - 1;
    if (to < from) return null;

    const firstTime = candles[0]?.time ?? 0;
    const lastCandle = candles[len - 1];
    const lastTime = lastCandle?.time ?? 0;
    const lastClose = lastCandle?.close ?? 0;
    const lastVolume = lastCandle?.volume ?? 0;
    const lastHigh = lastCandle?.high ?? 0;
    const lastLow = lastCandle?.low ?? 0;
    const lastTakerBuyVolume = lastCandle?.takerBuyVolume;

    if (
      this.cache
      && this.cache.from === from
      && this.cache.to === to
      && this.cache.len === len
      && this.cache.lastClose === lastClose
      && this.cache.lastVolume === lastVolume
      && this.cache.lastHigh === lastHigh
      && this.cache.lastLow === lastLow
      && this.cache.lastTakerBuyVolume === lastTakerBuyVolume
      && this.cache.firstTime === firstTime
      && this.cache.lastTime === lastTime
    ) {
      return this.cache.result;
    }

    const slice = candles.slice(from, to + 1);
    const result = calcVolumeProfile(slice, { bins: 28, valueAreaPct: 0.7 });
    this.cache = {
      from,
      to,
      len,
      lastClose,
      lastVolume,
      lastHigh,
      lastLow,
      lastTakerBuyVolume,
      firstTime,
      lastTime,
      result,
    };
    return result;
  }

  paint(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    if (!this.shouldPaint() || !this.seriesApi) return;
    const profile = this.getVisibleProfile();
    if (!profile || profile.bins.length === 0 || profile.maxVol <= 0) return;

    const series = this.seriesApi;
    const c = VPVR_COLORS[this.state.theme];
    const maxBarWidth = Math.min(130, Math.max(36, Math.round(width * 0.18)));

    // 1. Value Area subtle background shading (VAL .. VAH)
    const yVah = series.priceToCoordinate(profile.vahPrice);
    const yVal = series.priceToCoordinate(profile.valPrice);
    if (yVah !== null && yVal !== null) {
      const vaTop = Math.max(0, Math.min(yVah, yVal));
      const vaBottom = Math.min(height, Math.max(yVah, yVal));
      if (vaBottom > vaTop) {
        ctx.fillStyle = c.vaBg;
        ctx.fillRect(0, vaTop, width, vaBottom - vaTop);

        ctx.save();
        ctx.strokeStyle = c.vaRim;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        if (vaTop > 0 && vaTop < height) {
          const sy = Math.round(vaTop) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(width, sy);
        }
        if (vaBottom > 0 && vaBottom < height) {
          const sy = Math.round(vaBottom) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(width, sy);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2. Right-anchored horizontal volume histogram bars (buy emerald + sell crimson)
    const rightEdge = width - 2;
    for (const bin of profile.bins) {
      if (bin.totalVol <= 0) continue;
      const cTop = series.priceToCoordinate(bin.priceHigh);
      const cBottom = series.priceToCoordinate(bin.priceLow);
      if (cTop === null || cBottom === null) continue;

      const rawTop = Math.min(cTop, cBottom);
      const rawBottom = Math.max(cTop, cBottom);
      if (rawBottom < 0 || rawTop > height) continue;

      const yTop = Math.max(0, rawTop);
      const barH = Math.max(1.5, Math.min(height, rawBottom) - yTop - 1);
      if (barH <= 0) continue;

      const totalW = Math.max(1, (bin.totalVol / profile.maxVol) * maxBarWidth);
      const buyRatio = bin.totalVol > 0 ? bin.buyVol / bin.totalVol : 0.5;
      const buyW = totalW * buyRatio;
      const sellW = Math.max(0, totalW - buyW);
      const inVa = bin.priceMid >= profile.valPrice && bin.priceMid <= profile.vahPrice;

      if (sellW > 0.25) {
        ctx.fillStyle = inVa ? c.sellInVa : c.sellOutVa;
        ctx.fillRect(rightEdge - sellW, yTop, sellW, barH);
      }
      if (buyW > 0.25) {
        ctx.fillStyle = inVa ? c.buyInVa : c.buyOutVa;
        ctx.fillRect(rightEdge - totalW, yTop, buyW, barH);
      }
    }

    // 3. Glowing POC hairline across the chart + compact glass pill
    const yPoc = series.priceToCoordinate(profile.pocPrice);
    if (yPoc !== null && yPoc >= -2 && yPoc <= height + 2) {
      const snappedY = Math.round(yPoc) + 0.5;

      ctx.save();
      if (!prefersReducedMotion()) {
        ctx.strokeStyle = c.pocGlow;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, snappedY);
        ctx.lineTo(width, snappedY);
        ctx.stroke();
      }
      ctx.strokeStyle = c.pocLine;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, snappedY);
      ctx.lineTo(width, snappedY);
      ctx.stroke();
      ctx.restore();

      const label = `POC ${formatChartPrice(profile.pocPrice, this.state.precision)}`;
      const fontScale = readDocumentFontScale();
      const fontPx = Math.round(10.5 * fontScale * 10) / 10;
      ctx.font = `600 ${fontPx}px "JetBrains Mono", Consolas, "SFMono-Regular", Menlo, monospace`;
      const padX = Math.round(7 * fontScale);
      const pillH = Math.round(17 * fontScale);
      const pillW = Math.ceil(ctx.measureText(label).width) + padX * 2;
      const pillX = Math.max(4, width - pillW - 6);
      const pillY = Math.max(4, Math.min(yPoc - pillH / 2, height - pillH - 4));

      roundRectPath(ctx, pillX, pillY, pillW, pillH, 5);
      ctx.fillStyle = c.pocPillBg;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = c.pocPillRim;
      ctx.stroke();

      ctx.fillStyle = c.pocPillText;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, pillX + padX, pillY + pillH / 2 + 0.5);
    }
  }
}
