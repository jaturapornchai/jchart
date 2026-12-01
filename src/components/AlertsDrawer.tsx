"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "@/components/LanguageProvider";
import type { I18nKey } from "@/lib/i18n";
import { usePopoverClamp } from "@/components/usePopoverClamp";
import { coinFromSymbol, formatChartPrice } from "@/lib/indicators";

export type AlertCondition = "above" | "below";

export interface PriceAlertItem {
  id: string;
  symbol: string;
  targetPrice: number;
  condition: AlertCondition;
  note: string;
  createdAt?: number;
  triggeredAt: number | null;
}

export interface NewPriceAlertInput {
  symbol: string;
  targetPrice: number;
  condition: AlertCondition;
  note: string;
}

export interface AlertsDrawerProps {
  alerts: readonly PriceAlertItem[];
  currentSymbol: string;
  currentPrice: number | null;
  fibo618Price?: number | null;
  precision?: number;
  onAdd: (input: NewPriceAlertInput) => void;
  onDelete: (id: string) => void;
  onClearTriggered: () => void;
  onTestChime: () => void;
  onClose: () => void;
}

const PCT_PRESETS = [-0.03, -0.01, 0.01, 0.03] as const;

/** Relative "x minutes ago" text in the active UI locale (replaces the Thai-only helper). */
function formatRelativeTime(ts: number, intlLocale: string, now = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const rtf = new Intl.RelativeTimeFormat(intlLocale, { numeric: "auto" });
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return rtf.format(0, "second");
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return rtf.format(-diffMin, "minute");
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return rtf.format(-diffHr, "hour");
  return rtf.format(-Math.floor(diffHr / 24), "day");
}

/**
 * Controlled glassmorphic price alert drawer with quick Fibo/percentage target presets.
 */
export function AlertsDrawer({
  alerts,
  currentSymbol,
  currentPrice,
  fibo618Price,
  precision = 2,
  onAdd,
  onDelete,
  onClearTriggered,
  onTestChime,
  onClose,
}: AlertsDrawerProps) {
  const { t, intlLocale } = useI18n();
  const popRef = useRef<HTMLDivElement>(null);
  usePopoverClamp(popRef, intlLocale);
  const coin = coinFromSymbol(currentSymbol);
  const hasCurPrice = typeof currentPrice === "number" && Number.isFinite(currentPrice) && currentPrice > 0;
  const hasFibo = typeof fibo618Price === "number" && Number.isFinite(fibo618Price) && fibo618Price > 0;

  const [priceText, setPriceText] = useState(() => (hasCurPrice ? String(currentPrice) : ""));
  const [condition, setCondition] = useState<AlertCondition>("above");
  const [note, setNote] = useState("");
  const [errorKey, setErrorKey] = useState<I18nKey | null>(null);

  useEffect(() => {
    setPriceText(hasCurPrice ? String(currentPrice) : "");
    setNote("");
    setErrorKey(null);
  }, [currentSymbol]);

  const applyPresetPrice = (px: number, presetNote?: string) => {
    if (!Number.isFinite(px) || px <= 0) return;
    const rounded = Number(px.toFixed(Math.max(0, Math.min(8, precision + 2))));
    setPriceText(String(rounded));
    if (hasCurPrice) {
      setCondition(rounded >= currentPrice ? "above" : "below");
    }
    if (presetNote !== undefined) setNote(presetNote);
    setErrorKey(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number(priceText.trim().replace(/,/g, ""));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setErrorKey("al.errPositive");
      return;
    }
    onAdd({
      symbol: currentSymbol,
      targetPrice: parsed,
      condition,
      note: note.trim().slice(0, 60),
    });
    setNote("");
    setErrorKey(null);
  };

  const activeAlerts = alerts.filter((a) => a.triggeredAt === null);
  const triggeredAlerts = alerts.filter((a) => a.triggeredAt !== null);

  return (
    <div ref={popRef} className="jc-popover jc-alerts-drawer" role="dialog" aria-label={t("al.aria")}>
      <div className="jc-alerts-head">
        <span className="jc-alerts-title">{t("al.title", { coin })}</span>
        <div className="jc-alerts-head-actions">
          <button
            type="button"
            className="btn btn-xs"
            onClick={onTestChime}
            title={t("al.testSoundTitle")}
          >
            {t("al.testSound")}
          </button>
          <button
            type="button"
            className="btn btn-xs"
            onClick={onClose}
            aria-label={t("al.closeAria")}
          >
            ✕
          </button>
        </div>
      </div>

      <form className="jc-alerts-form" onSubmit={handleSubmit}>
        <div className="jc-alerts-row">
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            className="jc-input jc-alerts-px-input num"
            placeholder={t("al.targetPlaceholder")}
            aria-label={t("al.targetPlaceholder")}
            value={priceText}
            onChange={(e) => {
              setPriceText(e.target.value);
              setErrorKey(null);
            }}
          />
          <div className="jc-lrc-seg jc-alerts-cond-seg" role="group" aria-label={t("al.condGroup")}>
            <button
              type="button"
              className={`jc-lrc-btn${condition === "above" ? " is-on" : ""}`}
              aria-pressed={condition === "above"}
              onClick={() => setCondition("above")}
            >
              ▲ {t("al.crossUp")}
            </button>
            <button
              type="button"
              className={`jc-lrc-btn${condition === "below" ? " is-on" : ""}`}
              aria-pressed={condition === "below"}
              onClick={() => setCondition("below")}
            >
              ▼ {t("al.crossDown")}
            </button>
          </div>
        </div>

        {(hasCurPrice || hasFibo) && (
          <div className="jc-lrc-seg jc-alerts-preset-seg" role="group" aria-label={t("al.presetGroup")}>
            <span className="jc-lrc-lbl">{t("al.quick")}</span>
            {hasCurPrice &&
              PCT_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className="jc-lrc-btn"
                  onClick={() => applyPresetPrice(currentPrice * (1 + pct))}
                >
                  {pct > 0 ? `+${Math.round(pct * 100)}%` : `${Math.round(pct * 100)}%`}
                </button>
              ))}
            {hasFibo && (
              <button
                type="button"
                className="jc-lrc-btn is-reset"
                onClick={() => applyPresetPrice(fibo618Price, t("al.fiboSupport"))}
                title={t("al.fiboTitle", { price: formatChartPrice(fibo618Price, precision) })}
              >
                Fibo 0.618
              </button>
            )}
          </div>
        )}

        <div className="jc-alerts-row">
          <input
            type="text"
            maxLength={60}
            className="jc-input jc-alerts-note-input"
            placeholder={t("al.notePlaceholder")}
            aria-label={t("al.noteAria")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button type="submit" className="btn btn-xs jc-alerts-add-btn">
            + {t("al.add")}
          </button>
        </div>

        {errorKey && (
          <div className="jc-alerts-err" role="alert">
            {t(errorKey)}
          </div>
        )}
      </form>

      <div className="jc-alerts-list-wrap">
        <div className="jc-alerts-subhead">
          <span>{t("al.pending", { n: activeAlerts.length })}</span>
          <button
            type="button"
            className="btn btn-xs"
            disabled={triggeredAlerts.length === 0}
            onClick={onClearTriggered}
          >
            {t("al.clearTriggered", { n: triggeredAlerts.length })}
          </button>
        </div>

        {alerts.length === 0 ? (
          <div className="jc-alerts-empty">{t("al.empty")}</div>
        ) : (
          <div className="jc-alerts-list">
            {activeAlerts.map((item) => (
              <div key={item.id} className="jc-alert-item">
                <div className="jc-alert-main">
                  <span className="jc-alert-sym">{coinFromSymbol(item.symbol)}</span>
                  <span className={`jc-alert-cond ${item.condition === "above" ? "pos" : "neg"}`}>
                    {item.condition === "above" ? "▲ ≥" : "▼ ≤"}
                  </span>
                  <span className="jc-alert-px num">{formatChartPrice(item.targetPrice, precision)}</span>
                </div>
                {item.note && <span className="jc-alert-note">{item.note}</span>}
                <button
                  type="button"
                  className="btn btn-xs jc-alert-del"
                  onClick={() => onDelete(item.id)}
                  aria-label={t("al.deleteAria", { symbol: item.symbol })}
                >
                  ✕
                </button>
              </div>
            ))}

            {triggeredAlerts.map((item) => (
              <div key={item.id} className="jc-alert-item is-triggered">
                <div className="jc-alert-main">
                  <span className="jc-alert-sym">{coinFromSymbol(item.symbol)}</span>
                  <span className={`jc-alert-cond ${item.condition === "above" ? "pos" : "neg"}`}>
                    {item.condition === "above" ? "▲ ≥" : "▼ ≤"}
                  </span>
                  <span className="jc-alert-px num">{formatChartPrice(item.targetPrice, precision)}</span>
                  {item.triggeredAt !== null && (
                    <span className="jc-alert-time">{t("al.triggered", { time: formatRelativeTime(item.triggeredAt, intlLocale) })}</span>
                  )}
                </div>
                {item.note && <span className="jc-alert-note">{item.note}</span>}
                <button
                  type="button"
                  className="btn btn-xs jc-alert-del"
                  onClick={() => onDelete(item.id)}
                  aria-label={t("al.deleteAria", { symbol: item.symbol })}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
