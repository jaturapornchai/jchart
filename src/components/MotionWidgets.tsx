"use client";

import { useEffect, useMemo, useRef, type CSSProperties } from "react";

/* JChart — Luxury Motion Graphics kit.
   Pure React + inline SVG + CSS (zero extra dependency). Every animation is defined in
   globals.css so `@media (prefers-reduced-motion: reduce)` can switch all of it off at once. */

export type MotionTone = "up" | "down" | "flat";

export function toneFromDirection(direction: "BULLISH" | "BEARISH" | "NEUTRAL"): MotionTone {
  return direction === "BULLISH" ? "up" : direction === "BEARISH" ? "down" : "flat";
}

function prefersReduced(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isEcoPerf(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.dataset.perf === "eco";
}

function clampPct(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, v));
}

/* ---------- Animated brand emblem (orbital + halo pulse) ---------- */
export function BrandEmblem() {
  return (
    <span className="jc-emblem" aria-hidden="true">
      <svg viewBox="0 0 48 48" focusable="false">
        <circle className="jc-emb-halo" cx="24" cy="24" r="21.5" />
        <circle className="jc-emb-ring" cx="24" cy="24" r="17.5" />
        <circle className="jc-emb-arc" cx="24" cy="24" r="17.5" />
        <g className="jc-emb-orbit">
          <circle className="jc-emb-sat" cx="24" cy="6.5" r="2" />
        </g>
        <text className="jc-emb-txt" x="24" y="25.5" textAnchor="middle">JC</text>
      </svg>
    </span>
  );
}

/* ---------- Live link telemetry heartbeat (connection ornament, not price data) ---------- */
export function LiveTelemetry({ tone = "flat" }: { tone?: MotionTone }) {
  return (
    <span className={`jc-telemetry tone-${tone}`} aria-hidden="true">
      <svg viewBox="0 0 48 14" preserveAspectRatio="none" focusable="false">
        <g className="jc-tele-scroll">
          <path d="M0 7 H5 l2-4 2 8 2-6 2 2 H24 l2-4 2 8 2-6 2 2 H48" />
          <path d="M48 7 H53 l2-4 2 8 2-6 2 2 H72 l2-4 2 8 2-6 2 2 H96" />
        </g>
      </svg>
    </span>
  );
}

/* ---------- Smooth number motion + directional tick flash ---------- */
export function AnimatedPrice({
  value,
  format,
  className,
  flashClassName,
  duration = 420,
}: {
  value: number;
  format: (v: number) => string;
  className?: string;
  flashClassName?: string;
  duration?: number;
}) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const fromRef = useRef(value);
  const rafRef = useRef(0);
  const flashTimerRef = useRef(0);
  const formatRef = useRef(format);
  formatRef.current = format;
  const initialText = useRef(format(value));

  useEffect(() => {
    const txt = textRef.current;
    const wrap = wrapRef.current;
    if (!txt || !wrap) return;
    const from = fromRef.current;
    const to = value;

    const settle = () => {
      txt.textContent = formatRef.current(to);
      fromRef.current = to;
    };

    if (!Number.isFinite(to) || !Number.isFinite(from) || from === to) {
      settle();
      return;
    }

    wrap.classList.remove("is-up", "is-down");
    const dir = to > from ? "is-up" : "is-down";
    // restart the flash keyframes even when the direction repeats
    void wrap.offsetWidth;
    wrap.classList.add(dir);
    window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => wrap.classList.remove("is-up", "is-down"), 900);

    if (prefersReduced() || isEcoPerf()) {
      settle();
      return;
    }

    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      txt.textContent = formatRef.current(from + (to - from) * eased);
      if (k < 1) rafRef.current = window.requestAnimationFrame(step);
      else fromRef.current = to;
    };
    window.cancelAnimationFrame(rafRef.current);
    rafRef.current = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafRef.current);
  }, [value, duration]);

  useEffect(() => () => {
    window.clearTimeout(flashTimerRef.current);
    window.cancelAnimationFrame(rafRef.current);
  }, []);

  return (
    <span ref={wrapRef} className={`jc-flash${flashClassName ? ` ${flashClassName}` : ""}`}>
      <span ref={textRef} className={className}>
        {initialText.current}
      </span>
    </span>
  );
}

/* ---------- Animated radial confidence ring ---------- */
const RING_R = 30;
const RING_C = 2 * Math.PI * RING_R;

export function ConfidenceRing({
  score,
  tone,
  caption,
}: {
  score: number;
  tone: MotionTone;
  caption: string;
}) {
  const pct = clampPct(score);
  return (
    <div className={`fc-ring tone-${tone}`} role="img" aria-label={`${caption} ${Math.round(pct)} จาก 100`}>
      <svg viewBox="0 0 76 76" focusable="false">
        <circle className="fc-ring-track" cx="38" cy="38" r={RING_R} />
        <circle
          className="fc-ring-glow"
          cx="38"
          cy="38"
          r={RING_R}
          strokeDasharray={RING_C}
          strokeDashoffset={RING_C * (1 - pct / 100)}
        />
        <circle
          className="fc-ring-fill"
          cx="38"
          cy="38"
          r={RING_R}
          strokeDasharray={RING_C}
          strokeDashoffset={RING_C * (1 - pct / 100)}
        />
      </svg>
      <span className="fc-ring-mid">
        <AnimatedPrice
          value={Math.round(pct)}
          format={(v) => String(Math.round(v))}
          className="num"
          flashClassName="is-small"
          duration={360}
        />
        <small>/100</small>
      </span>
      <span className="fc-ring-cap">{caption}</span>
    </div>
  );
}

/* ---------- Forecast median sparkline (real forecast path, animated draw-in) ---------- */
export function ForecastSpark({
  values,
  tone,
}: {
  values: readonly number[];
  tone: MotionTone;
}) {
  const path = useMemo(() => {
    const pts = values.filter((v) => Number.isFinite(v));
    if (pts.length < 2) return "";
    const lo = Math.min(...pts);
    const hi = Math.max(...pts);
    const span = hi - lo || 1;
    return pts
      .map((v, i) => {
        const x = (i / (pts.length - 1)) * 100;
        const y = 21 - ((v - lo) / span) * 18;
        return `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
      })
      .join(" ");
  }, [values]);

  if (!path) return null;
  const last = values[values.length - 1];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const dotY = 21 - ((last - lo) / (hi - lo || 1)) * 18;

  return (
    <span className={`fc-spark tone-${tone}`} aria-hidden="true">
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" focusable="false">
        <path key={path} className="fc-spark-line" d={path} />
      </svg>
      <span className="fc-spark-dot" style={{ top: `${(dotY / 24) * 100}%` }} />
    </span>
  );
}

/* ---------- Animated price range spectrum (P10 ← ปัจจุบัน → เป้ากลาง → P90) ---------- */
export function PriceSpectrum({
  p10,
  p25,
  median,
  p75,
  p90,
  current,
  tone,
  format,
}: {
  p10: number;
  p25: number;
  median: number;
  p75: number;
  p90: number;
  current: number;
  tone: MotionTone;
  format: (v: number) => string;
}) {
  const span = p90 - p10;
  const at = (v: number) => (span > 0 ? clampPct(((v - p10) / span) * 100) : 50);
  const innerL = at(p25);
  const innerR = at(p75);

  return (
    <div className={`spx tone-${tone}`}>
      <div
        className="spx-track"
        role="img"
        aria-label={`กรอบราคา P10 ${format(p10)} ถึง P90 ${format(p90)} · ราคาปัจจุบัน ${format(current)} · เป้ากลาง ${format(median)}`}
      >
        <span className="spx-inner" style={{ left: `${innerL}%`, width: `${Math.max(1, innerR - innerL)}%` }} />
        <span className="spx-sweep" />
        <span className="spx-mid" style={{ left: `${at(median)}%` }} />
        <span className="spx-now" style={{ left: `${at(current)}%` }}>
          <i />
        </span>
      </div>
      <div className="spx-foot">
        <span className="spx-f neg">
          P10 <b className="mono">{format(p10)}</b>
        </span>
        <span className="spx-f">
          ปัจจุบัน <b className="mono">{format(current)}</b>
        </span>
        <span className="spx-f gold">
          เป้ากลาง <b className="mono">{format(median)}</b>
        </span>
        <span className="spx-f pos">
          P90 <b className="mono">{format(p90)}</b>
        </span>
      </div>
    </div>
  );
}

/* ---------- Animated model weight bar ---------- */
export function WeightBar({ pct, maxPct, index }: { pct: number; maxPct: number; index: number }) {
  const w = maxPct > 0 ? clampPct((pct / maxPct) * 100) : 0;
  return (
    <span className="wbar" aria-hidden="true">
      <span className="wbar-fill" style={{ "--w": `${w}%`, "--i": index } as CSSProperties} />
    </span>
  );
}

/* ---------- Animated backtest accuracy gauge ---------- */
export function AccuracyGauge({
  pct,
  markerPct,
  tone,
  index,
}: {
  pct: number;
  markerPct?: number;
  tone: MotionTone;
  index: number;
}) {
  return (
    <span className={`gauge tone-${tone}`} aria-hidden="true">
      <span className="gauge-fill" style={{ "--w": `${clampPct(pct)}%`, "--i": index } as CSSProperties} />
      {markerPct !== undefined && <span className="gauge-mark" style={{ left: `${clampPct(markerPct)}%` }} />}
    </span>
  );
}

/* ---------- Radar sweep loading overlay (chart) ---------- */
export function RadarSweep() {
  return (
    <span className="radar" aria-hidden="true">
      <span className="radar-grid" />
      <span className="radar-arm" />
      <span className="radar-core" />
    </span>
  );
}

/* ---------- Shimmering skeleton rows (scanner) ---------- */
export function ShimmerRows({ count = 10 }: { count?: number }) {
  return (
    <div className="shm" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="shm-row" style={{ "--i": i } as CSSProperties} />
      ))}
    </div>
  );
}
