"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  REPLAY_SPEEDS,
  calcReplayStats,
  type ReplayPaperState,
  type ReplaySpeed,
} from "@/lib/barReplay";
import { formatChartPrice } from "@/lib/indicators";
import { useI18n } from "@/components/LanguageProvider";

const REPLAY_BAR_POS_KEY = "jc_replay_bar_pos_v1";

function clampReplayBarPos(x: number, y: number, w: number, h: number): { x: number; y: number } {
  if (typeof window === "undefined") return { x: Math.round(x), y: Math.round(y) };
  const safeW = Math.max(260, w);
  const safeH = Math.max(44, h);
  const maxX = Math.max(8, window.innerWidth - safeW - 8);
  const maxY = Math.max(8, window.innerHeight - safeH - 8);
  return {
    x: Math.round(Math.max(8, Math.min(maxX, x))),
    y: Math.round(Math.max(8, Math.min(maxY, y))),
  };
}

function formatUsd(value: number, locale: string): string {
  return value.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatSignedUsd(value: number, locale: string): string {
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}$${formatUsd(Math.abs(value), locale)}`;
}

export interface ReplayBarProps {
  mode: "pick" | "ready";
  playing: boolean;
  speed: ReplaySpeed;
  currentIndex: number;
  totalBars: number;
  currentTimeLabel: string;
  currentPrice: number | null;
  precision: number;
  paper: ReplayPaperState;
  onPickCut: () => void;
  onStepBack: () => void;
  onTogglePlay: () => void;
  onStepForward: () => void;
  onSpeedChange: (s: ReplaySpeed) => void;
  onScrub: (idx: number) => void;
  onBuy: () => void;
  onSell: () => void;
  onClosePosition: () => void;
  onResetPaper: () => void;
  onExit: () => void;
}

/**
 * Freely draggable glassmorphic Bar Replay & Paper Trading control dock.
 * Double-click the grip/header to reset to bottom-center.
 */
export function ReplayBar({
  mode,
  playing,
  speed,
  currentIndex,
  totalBars,
  currentTimeLabel,
  currentPrice,
  precision,
  paper,
  onPickCut,
  onStepBack,
  onTogglePlay,
  onStepForward,
  onSpeedChange,
  onScrub,
  onBuy,
  onSell,
  onClosePosition,
  onResetPaper,
  onExit,
}: ReplayBarProps) {
  const { t, intlLocale } = useI18n();
  const barRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const isFloating = pos !== null;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(REPLAY_BAR_POS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object") return;
      const p = parsed as { x?: unknown; y?: unknown };
      if (typeof p.x === "number" && Number.isFinite(p.x) && typeof p.y === "number" && Number.isFinite(p.y)) {
        const rect = barRef.current?.getBoundingClientRect();
        setPos(clampReplayBarPos(p.x, p.y, rect?.width ?? 680, rect?.height ?? 84));
      }
    } catch {
      /* ignore malformed storage */
    }
  }, []);

  useEffect(() => {
    if (!isFloating) return;
    const onResize = () => {
      const rect = barRef.current?.getBoundingClientRect();
      setPos((prev) => (prev ? clampReplayBarPos(prev.x, prev.y, rect?.width ?? 680, rect?.height ?? 84) : null));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [isFloating]);

  const onDragPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as HTMLElement | null)?.closest("button, input, a")) return;
    const el = barRef.current;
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

    let latest = clampReplayBarPos(startLeft, startTop, width, height);
    setDragging(true);
    setPos(latest);

    const onMove = (ev: PointerEvent) => {
      latest = clampReplayBarPos(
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
        window.localStorage.setItem(REPLAY_BAR_POS_KEY, JSON.stringify(latest));
      } catch {
        /* ignore storage errors */
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }, []);

  const onDragDoubleClick = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement | null)?.closest("button, input, a")) return;
    setPos(null);
    try {
      window.localStorage.removeItem(REPLAY_BAR_POS_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const maxIndex = Math.max(0, totalBars - 1);
  const clampedIndex = Math.max(0, Math.min(maxIndex, currentIndex));
  const atStart = clampedIndex <= 0;
  const atEnd = totalBars === 0 || clampedIndex >= maxIndex;
  const isPickMode = mode === "pick";

  const stats = calcReplayStats(paper, currentPrice);
  const activePos = paper.position;
  const unrealizedTone = stats.unrealizedPnlUsd > 0 ? "pos" : stats.unrealizedPnlUsd < 0 ? "neg" : "";
  const equityTone = stats.equityUsd > paper.initialBalanceUsd
    ? "pos"
    : stats.equityUsd < paper.initialBalanceUsd
      ? "neg"
      : "";

  return (
    <div
      ref={barRef}
      className={`jc-popover jc-replay-bar${isFloating ? " is-floating" : ""}${dragging ? " is-dragging" : ""}${isPickMode ? " is-pick" : ""}`}
      style={
        pos
          ? {
              position: "fixed",
              left: `${pos.x}px`,
              top: `${pos.y}px`,
              right: "auto",
              bottom: "auto",
              transform: "none",
              zIndex: 75,
            }
          : undefined
      }
      role="region"
      aria-label={t("rp.aria")}
    >
      {/* Row 1: Grip + Status + Transport + Speed + Exit */}
      <div
        className="jc-replay-head"
        onPointerDown={onDragPointerDown}
        onDoubleClick={onDragDoubleClick}
        title={t("rp.dragTitle")}
      >
        <div className="jc-replay-status-group">
          <span className="jc-replay-grip" aria-hidden="true">
            ⋮⋮
          </span>
          <span className={`jc-replay-badge${isPickMode ? " is-pick" : ""}`}>
            {isPickMode ? (
              t("rp.pickCut")
            ) : (
              <>
                <span className="jc-replay-time num">{currentTimeLabel || "-"}</span>
                {currentPrice !== null && (
                  <>
                    <span className="jc-replay-sep" aria-hidden="true">
                      ·
                    </span>
                    <span className="jc-replay-price mono">
                      {formatChartPrice(currentPrice, precision)}
                    </span>
                  </>
                )}
              </>
            )}
          </span>
          <button
            type="button"
            className={`btn btn-xs jc-replay-btn jc-replay-cut-btn${isPickMode ? " is-on" : ""}`}
            onClick={onPickCut}
            aria-pressed={isPickMode}
            title={t("rp.movePointTitle")}
          >
            ✂️ {t("rp.movePoint")}
          </button>
        </div>

        <div className="jc-replay-transport" role="group" aria-label={t("rp.transportAria")}>
          <button
            type="button"
            className="btn btn-xs jc-replay-btn jc-replay-step-btn"
            onClick={onStepBack}
            disabled={isPickMode || atStart}
            aria-label={t("rp.stepBack")}
            title={t("rp.stepBack")}
          >
            ⏮
          </button>
          <button
            type="button"
            className={`btn btn-xs jc-replay-btn jc-replay-play-btn${playing ? " is-playing" : ""}`}
            onClick={onTogglePlay}
            disabled={isPickMode || (!playing && atEnd)}
            aria-pressed={playing}
          >
            {playing ? `⏸ ${t("rp.pause")}` : `▶ ${t("rp.play")}`}
          </button>
          <button
            type="button"
            className="btn btn-xs jc-replay-btn jc-replay-step-btn"
            onClick={onStepForward}
            disabled={isPickMode || atEnd}
            aria-label={t("rp.stepForward")}
            title={t("rp.stepForward")}
          >
            ⏭
          </button>
        </div>

        <div className="jc-lrc-seg jc-replay-speed-seg" role="group" aria-label={t("rp.speedAria")}>
          {REPLAY_SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={`jc-lrc-btn jc-replay-speed-btn${speed === s ? " is-on" : ""}`}
              aria-pressed={speed === s}
              onClick={() => onSpeedChange(s)}
            >
              {s}x
            </button>
          ))}
        </div>

        <button
          type="button"
          className="btn btn-xs jc-replay-btn jc-replay-exit-btn"
          onClick={onExit}
          title={t("rp.exitTitle")}
        >
          {t("rp.exit")}
        </button>
      </div>

      {/* Row 2: Range Scrubber + Inline Paper Trade Simulator */}
      <div className="jc-replay-subrow">
        <div className="jc-replay-scrub-wrap">
          <input
            type="range"
            className="jc-replay-scrubber"
            min={0}
            max={maxIndex}
            step={1}
            value={clampedIndex}
            disabled={isPickMode || totalBars <= 1}
            onChange={(e) => onScrub(Number(e.target.value))}
            aria-label={t("rp.sliderAria")}
          />
          <span className="jc-replay-bar-count num">
            {t("rp.bar", { i: totalBars > 0 ? clampedIndex + 1 : 0, n: totalBars })}
          </span>
        </div>

        <div className="jc-replay-paper" role="group" aria-label={t("rp.paperAria")}>
          {activePos ? (
            <button
              type="button"
              className={`btn btn-xs jc-replay-btn jc-replay-close-btn ${unrealizedTone}`}
              onClick={onClosePosition}
              disabled={isPickMode || currentPrice === null}
              title={t("rp.posTitle", {
                side: activePos.side.toUpperCase(),
                price: formatChartPrice(activePos.entryPrice, precision),
                lev: activePos.leverage,
              })}
            >
              {t("rp.closePos", { pnl: formatSignedUsd(stats.unrealizedPnlUsd, intlLocale) })}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-xs jc-replay-btn jc-replay-buy-btn"
                onClick={onBuy}
                disabled={isPickMode || currentPrice === null}
              >
                {t("rp.buy")}
              </button>
              <button
                type="button"
                className="btn btn-xs jc-replay-btn jc-replay-sell-btn"
                onClick={onSell}
                disabled={isPickMode || currentPrice === null}
              >
                {t("rp.sell")}
              </button>
            </>
          )}

          <span className="jc-replay-equity num" title={t("rp.equityTitle", {
              pnl: formatSignedUsd(stats.realizedPnlUsd, intlLocale),
              wins: stats.winCount,
              losses: stats.lossCount,
            })}>
            {t("rp.portfolio")} <strong className={equityTone}>${formatUsd(stats.equityUsd, intlLocale)}</strong> · Win{" "}
            <span>{Math.round(stats.winRatePct)}%</span>
          </span>

          <button
            type="button"
            className="btn btn-xs jc-replay-btn jc-replay-reset-btn"
            onClick={onResetPaper}
            aria-label={t("rp.resetPaper")}
            title={t("rp.resetPaper")}
          >
            ↺
          </button>
        </div>
      </div>
    </div>
  );
}
