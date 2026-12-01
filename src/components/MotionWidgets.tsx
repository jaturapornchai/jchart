"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useI18n } from "@/components/LanguageProvider";
import {
  compareFormattedDecimals,
  flapTokens,
  graphemes,
  leadNumber,
  type FlapToken,
} from "@/lib/splitFlap";

/* JChart — Luxury Motion Graphics kit.
   Pure React + inline SVG + CSS (zero extra dependency). Every animation is defined in
   globals.css so `@media (prefers-reduced-motion: reduce)` and `:root[data-perf="eco"]`
   can switch all of it off at once — no runtime media query, so SSR stays deterministic. */

export type MotionTone = "up" | "down" | "flat";

export function toneFromDirection(direction: "BULLISH" | "BEARISH" | "NEUTRAL"): MotionTone {
  return direction === "BULLISH" ? "up" : direction === "BEARISH" ? "down" : "flat";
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

/* ---------- Airport split-flap (Solari board) character motion ---------- */

const FLAP_STAGGER_MS = 55; // unhurried left-to-right cascade so the eye can follow each digit
const FLAP_STAGGER_MAX_MS = 550; // cap so even a long label settles well before the next tick
const FLAP_3D_MAX = 16; // longer words fold flat so a nowrap cell keeps its ellipsis

type FlapDir = -1 | 0 | 1;

function FlapOverlays({ old, text }: { old: string; text: string }) {
  return (
    <>
      <span className="fl fl-stay" aria-hidden="true">{old}</span>
      <span className="fl fl-out" aria-hidden="true">{old}</span>
      <span className="fl fl-in" aria-hidden="true">{text}</span>
    </>
  );
}

interface FlapState {
  value: string;
  resetKey: string | undefined;
  toks: FlapToken[];
  dir: FlapDir;
  gen: number;
}

/**
 * Airport split-flap board: when `value` changes, only the characters that actually differ fold
 * on a centre hinge, left to right; unchanged characters stay perfectly still.
 * `resetKey` marks a brand-new context (another coin, another horizon) — that render lands every
 * character calmly with `dir: 0`, so switching coins never fakes an up/down flip.
 * `compact` (11px table cells, coin pills) folds on the exact same centre hinge, only with a
 * tighter slot (see `.sf-compact .flap` in globals.css).
 * Once the last flap has finished, a single timer settles the tokens back to plain text while
 * keeping `gen` — the outer `<span className="sf ...">` is never remounted, so every `.flap`
 * retires with zero jitter and no tile can stay stuck on screen.
 */
export function SplitFlap({
  value,
  direction,
  compact,
  resetKey,
  className,
}: {
  value: string;
  direction?: -1 | 0 | 1;
  compact?: boolean;
  resetKey?: string;
  className?: string;
}) {
  const [st, setSt] = useState<FlapState>(() => ({
    value,
    resetKey,
    toks: flapTokens(value, value),
    dir: 0,
    gen: 0,
  }));

  let cur = st;
  if (st.resetKey !== resetKey) {
    cur = { value, resetKey, toks: flapTokens(value, value), dir: 0, gen: st.gen + 1 };
  } else if (st.value !== value) {
    cur = {
      value,
      resetKey,
      toks: flapTokens(st.value, value),
      dir: direction ?? compareFormattedDecimals(leadNumber(st.value), leadNumber(value)),
      gen: st.gen + 1,
    };
  }
  // adjust state while rendering (React's documented pattern) so the first paint of the new value already flips
  if (cur !== st) setSt(cur);

  let k = 0;
  let hasFlips = false;
  let maxDelay = 0;
  const delay = () => {
    const d = Math.min(k++ * FLAP_STAGGER_MS, FLAP_STAGGER_MAX_MS);
    hasFlips = true;
    if (d > maxDelay) maxDelay = d;
    return { "--d": `${d}ms` } as CSSProperties;
  };
  const tone = cur.dir > 0 ? "up" : cur.dir < 0 ? "down" : "new";

  const nodes = cur.toks.map((t, i) => {
    if (t.kind === "space") return t.text;
    if (t.kind === "num") {
      return (
        <span key={i} className="sf-num">
          {t.chars.map((c, j) => {
            if (!c.flip) return c.text;
            return (
              <span key={j} className="flap sf-ch" style={delay()}>
                {c.text}
                <FlapOverlays old={c.old} text={c.text} />
              </span>
            );
          })}
        </span>
      );
    }
    if (!t.flip) return t.text;
    const flat = graphemes(t.text).length > FLAP_3D_MAX;
    return (
      <span key={i} className={flat ? "flap flap-word flap-flat" : "flap flap-word"} style={delay()}>
        {t.text}
        {!flat && <FlapOverlays old={t.old} text={t.text} />}
      </span>
    );
  });

  const gen = cur.gen;
  useEffect(() => {
    if (!hasFlips) return;
    // the longest CSS animation on a flap is flapTile (1.7s); retire every tile just after it
    const timer = setTimeout(() => {
      setSt((prev) =>
        prev.gen === gen ? { ...prev, toks: flapTokens(prev.value, prev.value), dir: 0 } : prev,
      );
    }, maxDelay + 1800);
    return () => clearTimeout(timer);
  }, [hasFlips, maxDelay, gen]);

  return (
    <span
      key={cur.gen}
      className={`sf sf-${tone}${compact ? " sf-compact" : ""}${className ? ` ${className}` : ""}`}
    >
      {nodes}
    </span>
  );
}

/* ---------- Split-flap number motion + directional tile tint ---------- */
export function AnimatedPrice({
  value,
  format,
  className,
  flashClassName,
  compact,
  resetKey,
}: {
  value: number;
  format: (v: number) => string;
  className?: string;
  flashClassName?: string;
  /** accepted for call-site compatibility; the tile tint timing now lives entirely in CSS */
  duration?: number;
  compact?: boolean;
  resetKey?: string;
}) {
  const [st, setSt] = useState<{ value: number; resetKey: string | undefined; dir: FlapDir; gen: number }>(
    () => ({ value, resetKey, dir: 0, gen: 0 }),
  );

  let cur = st;
  if (st.resetKey !== resetKey) {
    cur = { value, resetKey, dir: 0, gen: st.gen + 1 };
  } else if (st.value !== value) {
    const moved = Number.isFinite(value) && Number.isFinite(st.value) && value !== st.value;
    cur = { value, resetKey, dir: moved ? (value > st.value ? 1 : -1) : 0, gen: st.gen + 1 };
  }
  if (cur !== st) setSt(cur);

  const { dir } = cur;

  // The outer box never lights up: no .is-up / .is-down class, no forced reflow, no timer.
  // A flash/sweep rectangle sitting on top of the tiles muddied the crisp Solari glyphs —
  // the directional colour now lives on the tiles themselves (.sf-up / .sf-down in globals.css).
  return (
    <span className={`jc-flash${flashClassName ? ` ${flashClassName}` : ""}`}>
      <SplitFlap value={format(value)} direction={dir} compact={compact} resetKey={resetKey} className={className} />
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
  const { t } = useI18n();
  const pct = clampPct(score);
  return (
    <div className={`fc-ring tone-${tone}`} role="img" aria-label={t("mw.ringAria", { caption, pct: Math.round(pct) })}>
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
  const { t } = useI18n();
  const span = p90 - p10;
  const at = (v: number) => (span > 0 ? clampPct(((v - p10) / span) * 100) : 50);
  const innerL = at(p25);
  const innerR = at(p75);

  return (
    <div className={`spx tone-${tone}`}>
      <div
        className="spx-track"
        role="img"
        aria-label={t("mw.spectrumAria", { p10: format(p10), p90: format(p90), current: format(current), median: format(median) })}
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
          {t("mw.current")} <b className="mono">{format(current)}</b>
        </span>
        <span className="spx-f gold">
          {t("hud.median")} <b className="mono">{format(median)}</b>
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
