"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatChartPrice } from "@/lib/indicators";
import type { RiskPlanReasonCode } from "@/lib/cryptoIndicators";
import type { I18nKey } from "@/lib/i18n";
import { useI18n } from "@/components/LanguageProvider";

const RISK_POP_POS_KEY = "jc_risk_pop_pos_v1";

function clampRiskPopPos(x: number, y: number, w: number, h: number): { x: number; y: number } {
  if (typeof window === "undefined") return { x: Math.round(x), y: Math.round(y) };
  const maxX = Math.max(8, window.innerWidth - Math.max(240, w) - 8);
  const maxY = Math.max(8, window.innerHeight - Math.max(200, h) - 8);
  return {
    x: Math.round(Math.max(8, Math.min(maxX, x))),
    y: Math.round(Math.max(8, Math.min(maxY, y))),
  };
}

export interface RiskPlanState {
  side: "long" | "short";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  leverage: number;
  marginUsd: number;
}

export interface RiskPlanMetrics {
  valid: boolean;
  rr: number;
  stopPct: number;
  targetPct: number;
  estLiqPrice: number;
  estRiskUsd: number;
  estRewardUsd: number;
  roiTargetPct: number;
  reasonCode?: RiskPlanReasonCode;
  reasonTh?: string;
}

export interface RiskPlannerPopoverProps {
  plan: RiskPlanState;
  metrics: RiskPlanMetrics;
  precision: number;
  onChange: (next: RiskPlanState) => void;
  onApplyRR: (rr: number) => void;
  onReset: () => void;
  onClose: () => void;
}

const LEVERAGE_OPTIONS = [5, 10, 20, 50] as const;
const RR_OPTIONS = [1.5, 2, 3] as const;

function NumericField({
  id,
  label,
  value,
  step = "any",
  min = 0,
  onCommit,
}: {
  id: string;
  label: string;
  value: number;
  step?: string;
  min?: number;
  onCommit: (next: number) => void;
}) {
  const formatted = Number.isFinite(value) && value > 0 ? String(value) : "";
  const [draft, setDraft] = useState(formatted);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(formatted);
  }, [formatted, editing]);

  return (
    <label className="jc-risk-field" htmlFor={id}>
      <span className="jc-risk-field-lbl">{label}</span>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        className="jc-input jc-risk-input num"
        value={editing ? draft : formatted}
        onFocus={() => {
          setEditing(true);
          setDraft(formatted);
        }}
        onBlur={() => setEditing(false)}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const num = Number(raw);
          if (raw.trim() !== "" && Number.isFinite(num) && num > 0) {
            onCommit(num);
          }
        }}
      />
    </label>
  );
}

/**
 * Interactive glassmorphic Risk & R:R planner popover synced with chart lines.
 */
export function RiskPlannerPopover({
  plan,
  metrics,
  precision,
  onChange,
  onApplyRR,
  onReset,
  onClose,
}: RiskPlannerPopoverProps) {
  const { t } = useI18n();
  const valid = metrics.valid;
  const rrTone = !valid ? "" : metrics.rr >= 2 ? "pos" : metrics.rr >= 1.5 ? "gold" : "neg";

  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  // Restore saved free-floating position once mounted & clamp to viewport
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(RISK_POP_POS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object") return;
      const p = parsed as { x?: unknown; y?: unknown };
      if (typeof p.x === "number" && Number.isFinite(p.x) && typeof p.y === "number" && Number.isFinite(p.y)) {
        const rect = popRef.current?.getBoundingClientRect();
        setPos(clampRiskPopPos(p.x, p.y, rect?.width ?? 336, rect?.height ?? 340));
      }
    } catch {
      /* ignore malformed storage */
    }
  }, []);

  useEffect(() => {
    if (!pos) return;
    const onResize = () => {
      const rect = popRef.current?.getBoundingClientRect();
      setPos((prev) => (prev ? clampRiskPopPos(prev.x, prev.y, rect?.width ?? 336, rect?.height ?? 340) : null));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [pos !== null]);

  const onHeadPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as HTMLElement | null)?.closest("button, input, a")) return;
    const el = popRef.current;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();

    const rect = el.getBoundingClientRect();
    const startPointerX = e.clientX;
    const startPointerY = e.clientY;
    const startLeft = rect.left;
    const startTop = rect.top;
    const width = rect.width;
    const height = rect.height;

    let latest = clampRiskPopPos(startLeft, startTop, width, height);
    setDragging(true);
    setPos(latest);

    const onMove = (ev: PointerEvent) => {
      latest = clampRiskPopPos(
        startLeft + (ev.clientX - startPointerX),
        startTop + (ev.clientY - startPointerY),
        width,
        height,
      );
      setPos(latest);
    };

    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      setDragging(false);
      try {
        window.localStorage.setItem(RISK_POP_POS_KEY, JSON.stringify(latest));
      } catch {
        /* ignore storage errors */
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }, []);

  const onHeadDoubleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement | null)?.closest("button, input, a")) return;
    setPos(null);
    try {
      window.localStorage.removeItem(RISK_POP_POS_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  return (
    <div
      ref={popRef}
      className={`jc-popover jc-risk-pop${pos ? " is-floating" : ""}${dragging ? " is-dragging" : ""}`}
      style={
        pos
          ? { position: "fixed", left: `${pos.x}px`, top: `${pos.y}px`, right: "auto", bottom: "auto", zIndex: 70 }
          : undefined
      }
      role="dialog"
      aria-label={t("rk.aria")}
    >
      <div
        className="jc-risk-head"
        onPointerDown={onHeadPointerDown}
        onDoubleClick={onHeadDoubleClick}
        title={t("rk.dragTitle")}
      >
        <span className="jc-risk-title-wrap">
          <svg className="jc-risk-grip" viewBox="0 0 10 14" width="10" height="14" aria-hidden="true">
            <circle cx="2.5" cy="2.5" r="1.2" />
            <circle cx="7.5" cy="2.5" r="1.2" />
            <circle cx="2.5" cy="7" r="1.2" />
            <circle cx="7.5" cy="7" r="1.2" />
            <circle cx="2.5" cy="11.5" r="1.2" />
            <circle cx="7.5" cy="11.5" r="1.2" />
          </svg>
          <span className="jc-risk-title">{t("rk.title")}</span>
        </span>
        <div className="jc-risk-head-actions">
          <button type="button" className="btn btn-xs" onClick={onReset} title={t("rk.resetTitle")}>
            {t("common.reset")}
          </button>
          <button type="button" className="btn btn-xs" onClick={onClose} aria-label={t("rk.closeAria")}>
            ✕
          </button>
        </div>
      </div>

      <div className="jc-risk-controls">
        <div className="jc-lrc-seg jc-risk-side-seg" role="group" aria-label={t("rk.sideGroup")}>
          <button
            type="button"
            className={`jc-lrc-btn jc-risk-side-btn is-long${plan.side === "long" ? " is-on" : ""}`}
            aria-pressed={plan.side === "long"}
            onClick={() => onChange({ ...plan, side: "long" })}
          >
            LONG
          </button>
          <button
            type="button"
            className={`jc-lrc-btn jc-risk-side-btn is-short${plan.side === "short" ? " is-on" : ""}`}
            aria-pressed={plan.side === "short"}
            onClick={() => onChange({ ...plan, side: "short" })}
          >
            SHORT
          </button>
        </div>

        <div className="jc-lrc-seg jc-risk-lev-seg" role="group" aria-label={t("rk.levGroup")}>
          <span className="jc-lrc-lbl">Lev</span>
          {LEVERAGE_OPTIONS.map((lev) => (
            <button
              key={lev}
              type="button"
              className={`jc-lrc-btn${plan.leverage === lev ? " is-on" : ""}`}
              aria-pressed={plan.leverage === lev}
              onClick={() => onChange({ ...plan, leverage: lev })}
            >
              {lev}x
            </button>
          ))}
        </div>
      </div>

      <div className="jc-risk-inputs">
        <NumericField
          id="jc-rp-entry"
          label={t("rk.entry")}
          value={plan.entry}
          onCommit={(entry) => onChange({ ...plan, entry })}
        />
        <NumericField
          id="jc-rp-margin"
          label={t("rk.margin")}
          value={plan.marginUsd}
          step="10"
          min={1}
          onCommit={(marginUsd) => onChange({ ...plan, marginUsd })}
        />
        <NumericField
          id="jc-rp-sl"
          label={t("rk.sl")}
          value={plan.stopLoss}
          onCommit={(stopLoss) => onChange({ ...plan, stopLoss })}
        />
        <NumericField
          id="jc-rp-tp"
          label={t("rk.tp")}
          value={plan.takeProfit}
          onCommit={(takeProfit) => onChange({ ...plan, takeProfit })}
        />
      </div>

      <div className="jc-risk-rr-row">
        <span className="jc-risk-rr-lbl">{t("rk.rrQuick")}</span>
        <div className="jc-lrc-seg jc-risk-rr-seg" role="group" aria-label={t("rk.rrGroup")}>
          {RR_OPTIONS.map((rr) => {
            const active = valid && Math.abs(metrics.rr - rr) < 0.05;
            return (
              <button
                key={rr}
                type="button"
                className={`jc-lrc-btn${active ? " is-on" : ""}`}
                onClick={() => onApplyRR(rr)}
              >
                1:{rr}
              </button>
            );
          })}
        </div>
      </div>

      {!valid && (metrics.reasonCode || metrics.reasonTh) && (
        <div className="jc-risk-warn" role="alert">
          {metrics.reasonCode ? t(`rk.err.${metrics.reasonCode}` as I18nKey) : metrics.reasonTh}
        </div>
      )}

      <div className="jc-risk-metrics">
        <div className="jc-risk-metric">
          <span className="jc-risk-mk">R:R</span>
          <span className={`jc-risk-mv num ${rrTone}`}>
            {valid ? `1 : ${metrics.rr.toFixed(2)}` : "-"}
          </span>
        </div>
        <div className="jc-risk-metric">
          <span className="jc-risk-mk">SL%</span>
          <span className="jc-risk-mv num neg">
            {valid ? `-${Math.abs(metrics.stopPct).toFixed(2)}%` : "-"}
          </span>
        </div>
        <div className="jc-risk-metric">
          <span className="jc-risk-mk">TP%</span>
          <span className="jc-risk-mv num pos">
            {valid ? `+${Math.abs(metrics.targetPct).toFixed(2)}%` : "-"}
          </span>
        </div>
        <div className="jc-risk-metric" title={t("rk.liqTitle")}>
          <span className="jc-risk-mk">{t("rk.liq")}</span>
          <span className="jc-risk-mv num gold">
            {valid && metrics.estLiqPrice > 0 ? formatChartPrice(metrics.estLiqPrice, precision) : "-"}
          </span>
        </div>
        <div className="jc-risk-metric">
          <span className="jc-risk-mk">{t("rk.risk")}</span>
          <span className="jc-risk-mv num neg">
            {valid ? `-$${metrics.estRiskUsd.toFixed(2)}` : "-"}
          </span>
        </div>
        <div className="jc-risk-metric">
          <span className="jc-risk-mk">{t("rk.reward")}</span>
          <span className="jc-risk-mv num pos">
            {valid ? `+$${metrics.estRewardUsd.toFixed(2)}` : "-"}
          </span>
        </div>
      </div>

      <div className="jc-risk-foot">
        {t("rk.hint")}{" "}
        <span className="num">{valid ? `${metrics.roiTargetPct >= 0 ? "+" : ""}${metrics.roiTargetPct.toFixed(1)}%` : "-"}</span>
      </div>
    </div>
  );
}
