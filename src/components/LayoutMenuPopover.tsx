"use client";

import { useEffect, useRef } from "react";
import { useI18n } from "@/components/LanguageProvider";
import { usePopoverClamp } from "@/components/usePopoverClamp";
import type { I18nKey } from "@/lib/i18n";
import {
  CHART_LAYOUT_GROUPS,
  type ChartLayoutPreset,
  type ChartSyncOptions,
} from "@/lib/chartLayouts";

interface SyncOptionMeta {
  key: keyof ChartSyncOptions;
  labelKey: I18nKey;
  tooltipKey: I18nKey;
}

const SYNC_OPTIONS: readonly SyncOptionMeta[] = [
  { key: "symbol", labelKey: "lm.syncSymbol", tooltipKey: "lm.syncSymbolTip" },
  { key: "interval", labelKey: "lm.syncInterval", tooltipKey: "lm.syncIntervalTip" },
  { key: "crosshair", labelKey: "lm.syncCrosshair", tooltipKey: "lm.syncCrosshairTip" },
  { key: "time", labelKey: "lm.syncTime", tooltipKey: "lm.syncTimeTip" },
  { key: "dateRange", labelKey: "lm.syncDateRange", tooltipKey: "lm.syncDateRangeTip" },
];

export interface LayoutPresetIconProps {
  preset: ChartLayoutPreset;
  size?: number;
}

/** Crisp vector layout thumbnail derived directly from grid tracks and cell spans. */
export function LayoutPresetIcon({ preset, size = 22 }: LayoutPresetIconProps) {
  const height = Math.max(12, Math.round((size * 18) / 24));
  const cols = Math.max(1, preset.cols);
  const rows = Math.max(1, preset.rows);
  const pad = 1;
  const innerW = 24 - pad * 2;
  const innerH = 18 - pad * 2;
  const gap = cols >= 6 || rows >= 5 ? 0.65 : 1.15;
  const cellW = (innerW - gap * (cols - 1)) / cols;
  const cellH = (innerH - gap * (rows - 1)) / rows;
  const rx = cols >= 6 || rows >= 5 ? 0.5 : 0.9;

  return (
    <svg
      className="jc-lmp-svg"
      viewBox="0 0 24 18"
      width={size}
      height={height}
      fill="none"
      aria-hidden="true"
    >
      {preset.cells.map((cell, idx) => {
        const x = Number((pad + (cell.colStart - 1) * (cellW + gap)).toFixed(2));
        const y = Number((pad + (cell.rowStart - 1) * (cellH + gap)).toFixed(2));
        const w = Number(Math.max(0.9, cell.colSpan * cellW + (cell.colSpan - 1) * gap).toFixed(2));
        const h = Number(Math.max(0.9, cell.rowSpan * cellH + (cell.rowSpan - 1) * gap).toFixed(2));
        return (
          <rect
            key={idx}
            x={x}
            y={y}
            width={w}
            height={h}
            rx={rx}
            className="jc-lmp-rect"
            stroke="currentColor"
            strokeWidth={1.35}
          />
        );
      })}
    </svg>
  );
}

/** Localized preset name: plain grids compose from lm.shape* keys; asymmetric presets use Thai labelTh only in th, else generic "Mixed". */
export function layoutPresetName(
  preset: ChartLayoutPreset,
  t: (key: I18nKey, vars?: Record<string, string | number>) => string,
  locale: string,
): string {
  const charts = t("lm.charts", { n: preset.count });
  const plain = preset.cells.every((c) => c.colSpan === 1 && c.rowSpan === 1);
  if (!plain) return locale === "th" ? preset.labelTh : `${charts} ${t("lm.shapeMixed")}`;
  const { cols, rows } = preset;
  let shape: string;
  if (cols === 1 && rows === 1) shape = t("lm.shapeFull");
  else if (cols === 2 && rows === 1) shape = t("lm.shapeLR");
  else if (cols === 1 && rows === 2) shape = t("lm.shapeTB");
  else if (rows === 1) shape = t("lm.shapeCols");
  else if (cols === 1) shape = t("lm.shapeRows");
  else shape = t("lm.shapeGrid", { cols, rows });
  return locale === "th" && cols === 1 && rows === 1 ? preset.labelTh : `${charts} ${shape}`;
}
export interface LayoutMenuPopoverProps {
  layoutId: string;
  sync: ChartSyncOptions;
  onSelectLayout: (id: string) => void;
  onToggleSync: (key: keyof ChartSyncOptions) => void;
  onClose: () => void;
}

/** Institutional glassmorphic popover for choosing 1–16 chart grid layouts and cross-pane sync modes. */
export function LayoutMenuPopover({
  layoutId,
  sync,
  onSelectLayout,
  onToggleSync,
  onClose,
}: LayoutMenuPopoverProps) {
  const { t, locale } = useI18n();

  const popRef = useRef<HTMLDivElement>(null);
  usePopoverClamp(popRef, locale);
  const presetLabel = (preset: ChartLayoutPreset): string => layoutPresetName(preset, t, locale);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      ref={popRef}
      className="jc-popover jc-lmp-pop"
      role="dialog"
      aria-label={t("lm.aria")}
    >
      <style>{`
        .jc-lmp-pop {
          width: min(390px, 94vw);
          padding: 10px;
          gap: 8px;
          z-index: 60;
        }
        .jc-lmp-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding-bottom: 6px;
          border-bottom: 1px solid var(--line);
        }
        .jc-lmp-title {
          font-size: 0.7813rem;
          font-weight: 700;
          letter-spacing: .01em;
          color: var(--text);
        }
        .jc-lmp-close {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 24px;
          height: 24px;
          border-radius: 6px;
          border: 1px solid var(--btn-line);
          background: var(--inset);
          color: var(--dim);
          font-size: 0.6875rem;
          line-height: 1;
          cursor: pointer;
          transition: color .15s, border-color .15s, background-color .15s;
        }
        .jc-lmp-close:hover {
          color: var(--text);
          border-color: var(--gold);
          background: var(--row-hover);
        }
        .jc-lmp-groups {
          max-height: 310px;
          overflow-y: auto;
          display: grid;
          gap: 6px;
          padding-right: 2px;
        }
        .jc-lmp-group {
          display: grid;
          grid-template-columns: 28px minmax(0, 1fr);
          align-items: start;
          gap: 8px;
          padding: 4px 2px;
          border-bottom: 1px dashed color-mix(in srgb, var(--line) 70%, transparent);
        }
        .jc-lmp-group:last-child {
          border-bottom: 0;
        }
        .jc-lmp-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          height: 24px;
          min-width: 26px;
          padding: 0 5px;
          border-radius: 6px;
          border: 1px solid var(--line-strong);
          background: var(--inset);
          color: var(--dim);
          font-family: var(--mono);
          font-size: 0.6875rem;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }
        .jc-lmp-group.is-current .jc-lmp-badge {
          color: var(--gold-hi);
          border-color: var(--gold-line);
          background: color-mix(in srgb, var(--gold) 12%, var(--inset));
        }
        .jc-lmp-presets {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
        }
        .jc-lmp-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 34px;
          height: 26px;
          padding: 0;
          border-radius: 6px;
          border: 1px solid var(--btn-line);
          background: var(--inset);
          color: var(--dim);
          cursor: pointer;
          transition: border-color .16s var(--ease), background-color .16s var(--ease), color .16s, transform .18s var(--spring), box-shadow .18s;
        }
        .jc-lmp-btn:hover {
          color: var(--text);
          border-color: var(--gold);
          background: var(--row-hover);
          transform: translateY(-1px);
        }
        .jc-lmp-btn:active {
          transform: scale(.96);
        }
        .jc-lmp-btn.is-active {
          color: var(--gold-hi);
          border-color: var(--gold);
          background: color-mix(in srgb, var(--gold) 18%, var(--inset));
          box-shadow: 0 0 0 1px color-mix(in srgb, var(--gold) 35%, transparent), 0 4px 12px -6px var(--gold);
        }
        [data-theme="light"] .jc-lmp-btn.is-active {
          color: var(--gold);
          background: color-mix(in srgb, var(--gold) 12%, var(--card));
        }
        .jc-lmp-svg {
          display: block;
          flex: none;
        }
        .jc-lmp-rect {
          fill: color-mix(in srgb, currentColor 18%, transparent);
          stroke: currentColor;
          stroke-width: 1.05;
        }
        .jc-lmp-btn.is-active .jc-lmp-rect {
          fill: color-mix(in srgb, currentColor 32%, transparent);
          stroke-width: 1.15;
        }
        .jc-lmp-divider {
          height: 1px;
          background: var(--line);
          margin: 2px 0;
        }
        .jc-lmp-sync {
          display: grid;
          gap: 4px;
        }
        .jc-lmp-sync-title {
          font-size: 0.6875rem;
          font-weight: 700;
          color: var(--dim);
          letter-spacing: .02em;
          padding: 0 2px 2px;
        }
        .jc-lmp-sync-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 5px;
        }
        .jc-lmp-switch {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          min-height: 28px;
          padding: 0 8px;
          border-radius: 7px;
          border: 1px solid var(--btn-line);
          background: var(--inset);
          color: var(--soft);
          font-size: 0.7188rem;
          font-weight: 600;
          cursor: pointer;
          text-align: left;
          transition: border-color .16s var(--ease), background-color .16s var(--ease), color .16s;
        }
        .jc-lmp-switch:hover {
          border-color: var(--gold-line);
          background: var(--row-hover);
          color: var(--text);
        }
        .jc-lmp-switch.is-on {
          border-color: var(--gold-line);
          background: color-mix(in srgb, var(--gold) 10%, var(--inset));
          color: var(--text);
        }
        .jc-lmp-switch-label {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .jc-lmp-switch-track {
          position: relative;
          flex: none;
          width: 28px;
          height: 16px;
          border-radius: 999px;
          border: 1px solid var(--btn-line);
          background: var(--card);
          transition: background-color .18s var(--ease), border-color .18s var(--ease);
        }
        .jc-lmp-switch.is-on .jc-lmp-switch-track {
          border-color: var(--gold);
          background: linear-gradient(135deg, var(--primary-a), var(--primary-b));
        }
        .jc-lmp-switch-thumb {
          position: absolute;
          top: 2px;
          left: 2px;
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: var(--dim);
          transition: transform .22s var(--spring), background-color .18s;
        }
        .jc-lmp-switch.is-on .jc-lmp-switch-thumb {
          transform: translateX(12px);
          background: var(--primary-ink);
        }
        @media (prefers-reduced-motion: reduce) {
          .jc-lmp-btn,
          .jc-lmp-switch,
          .jc-lmp-switch-track,
          .jc-lmp-switch-thumb {
            transition: none !important;
            transform: none !important;
          }
          .jc-lmp-switch.is-on .jc-lmp-switch-thumb {
            transform: translateX(12px) !important;
          }
        }
        :root[data-perf="eco"] .jc-lmp-btn,
        :root[data-perf="eco"] .jc-lmp-switch-thumb {
          transition-duration: .08s;
        }
      `}</style>

      <div className="jc-lmp-head">
        <span className="jc-lmp-title">{t("lm.title")}</span>
        <button
          type="button"
          className="jc-lmp-close"
          onClick={onClose}
          aria-label={t("lm.closeAria")}
          title={t("lm.closeTitle")}
        >
          ✕
        </button>
      </div>

      <div className="jc-lmp-groups" role="listbox" aria-label={t("lm.groupsAria")}>
        {CHART_LAYOUT_GROUPS.map((group) => {
          const hasActive = group.presets.some((p) => p.id === layoutId);
          return (
            <div
              key={group.count}
              className={`jc-lmp-group${hasActive ? " is-current" : ""}`}
            >
              <span className="jc-lmp-badge" title={t("lm.charts", { n: group.count })}>
                {group.count}
              </span>
              <div className="jc-lmp-presets">
                {group.presets.map((preset) => {
                  const active = preset.id === layoutId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`jc-lmp-btn${active ? " is-active" : ""}`}
                      onClick={() => onSelectLayout(preset.id)}
                      aria-pressed={active}
                      aria-label={presetLabel(preset)}
                      title={t("lm.presetTitle", { label: presetLabel(preset), n: preset.count })}
                    >
                      <LayoutPresetIcon preset={preset} size={22} />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="jc-lmp-divider" />

      <div className="jc-lmp-sync">
        <div className="jc-lmp-sync-title">{t("lm.syncTitle")}</div>
        <div className="jc-lmp-sync-grid">
          {SYNC_OPTIONS.map((item) => {
            const on = sync[item.key];
            return (
              <button
                key={item.key}
                type="button"
                role="switch"
                aria-checked={on}
                className={`jc-lmp-switch${on ? " is-on" : ""}`}
                onClick={() => onToggleSync(item.key)}
                title={t(item.tooltipKey)}
              >
                <span className="jc-lmp-switch-label">{t(item.labelKey)}</span>
                <span className="jc-lmp-switch-track" aria-hidden="true">
                  <span className="jc-lmp-switch-thumb" />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
