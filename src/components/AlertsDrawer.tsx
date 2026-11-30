"use client";

import { useEffect, useState, type FormEvent } from "react";
import { coinFromSymbol, formatChartPrice } from "@/lib/indicators";
import { formatRelativeTimeTh } from "@/lib/workspaceState";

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
  const coin = coinFromSymbol(currentSymbol);
  const hasCurPrice = typeof currentPrice === "number" && Number.isFinite(currentPrice) && currentPrice > 0;
  const hasFibo = typeof fibo618Price === "number" && Number.isFinite(fibo618Price) && fibo618Price > 0;

  const [priceText, setPriceText] = useState(() => (hasCurPrice ? String(currentPrice) : ""));
  const [condition, setCondition] = useState<AlertCondition>("above");
  const [note, setNote] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setPriceText(hasCurPrice ? String(currentPrice) : "");
    setNote("");
    setErrorMsg(null);
  }, [currentSymbol]);

  const applyPresetPrice = (px: number, presetNote?: string) => {
    if (!Number.isFinite(px) || px <= 0) return;
    const rounded = Number(px.toFixed(Math.max(0, Math.min(8, precision + 2))));
    setPriceText(String(rounded));
    if (hasCurPrice) {
      setCondition(rounded >= currentPrice ? "above" : "below");
    }
    if (presetNote !== undefined) setNote(presetNote);
    setErrorMsg(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number(priceText.trim().replace(/,/g, ""));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setErrorMsg("กรุณากรอกราคาเป้าหมายที่มากกว่า 0");
      return;
    }
    onAdd({
      symbol: currentSymbol,
      targetPrice: parsed,
      condition,
      note: note.trim().slice(0, 60),
    });
    setNote("");
    setErrorMsg(null);
  };

  const activeAlerts = alerts.filter((a) => a.triggeredAt === null);
  const triggeredAlerts = alerts.filter((a) => a.triggeredAt !== null);

  return (
    <div className="jc-popover jc-alerts-drawer" role="dialog" aria-label="แจ้งเตือนราคา">
      <div className="jc-alerts-head">
        <span className="jc-alerts-title">แจ้งเตือนราคา ({coin})</span>
        <div className="jc-alerts-head-actions">
          <button
            type="button"
            className="btn btn-xs"
            onClick={onTestChime}
            title="ทดสอบเสียงแจ้งเตือน"
          >
            ทดสอบเสียง
          </button>
          <button
            type="button"
            className="btn btn-xs"
            onClick={onClose}
            aria-label="ปิดหน้าต่างแจ้งเตือนราคา"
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
            placeholder="ราคาเป้าหมาย"
            aria-label="ราคาเป้าหมาย"
            value={priceText}
            onChange={(e) => {
              setPriceText(e.target.value);
              setErrorMsg(null);
            }}
          />
          <div className="jc-lrc-seg jc-alerts-cond-seg" role="group" aria-label="เงื่อนไขการแจ้งเตือน">
            <button
              type="button"
              className={`jc-lrc-btn${condition === "above" ? " is-on" : ""}`}
              aria-pressed={condition === "above"}
              onClick={() => setCondition("above")}
            >
              ▲ ตัดขึ้น
            </button>
            <button
              type="button"
              className={`jc-lrc-btn${condition === "below" ? " is-on" : ""}`}
              aria-pressed={condition === "below"}
              onClick={() => setCondition("below")}
            >
              ▼ ตัดลง
            </button>
          </div>
        </div>

        {(hasCurPrice || hasFibo) && (
          <div className="jc-lrc-seg jc-alerts-preset-seg" role="group" aria-label="ราคาเป้าหมายด่วน">
            <span className="jc-lrc-lbl">ด่วน</span>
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
                onClick={() => applyPresetPrice(fibo618Price, "แนวรับ Fibo 0.618")}
                title={`ตั้งเป้าหมายที่แนว Fibo 0.618 (${formatChartPrice(fibo618Price, precision)})`}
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
            placeholder="หมายเหตุสั้นๆ (ถ้ามี)"
            aria-label="หมายเหตุการแจ้งเตือน"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button type="submit" className="btn btn-xs jc-alerts-add-btn">
            + เพิ่ม
          </button>
        </div>

        {errorMsg && (
          <div className="jc-alerts-err" role="alert">
            {errorMsg}
          </div>
        )}
      </form>

      <div className="jc-alerts-list-wrap">
        <div className="jc-alerts-subhead">
          <span>รายการที่รอ ({activeAlerts.length})</span>
          <button
            type="button"
            className="btn btn-xs"
            disabled={triggeredAlerts.length === 0}
            onClick={onClearTriggered}
          >
            ล้างที่แจ้งแล้ว ({triggeredAlerts.length})
          </button>
        </div>

        {alerts.length === 0 ? (
          <div className="jc-alerts-empty">ยังไม่มีรายการแจ้งเตือนราคา</div>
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
                  aria-label={`ลบแจ้งเตือน ${item.symbol}`}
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
                    <span className="jc-alert-time">แจ้งแล้ว · {formatRelativeTimeTh(item.triggeredAt)}</span>
                  )}
                </div>
                {item.note && <span className="jc-alert-note">{item.note}</span>}
                <button
                  type="button"
                  className="btn btn-xs jc-alert-del"
                  onClick={() => onDelete(item.id)}
                  aria-label={`ลบแจ้งเตือน ${item.symbol}`}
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
