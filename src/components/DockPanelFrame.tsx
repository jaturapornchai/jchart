"use client";

import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from "react";
import { useI18n } from "@/components/LanguageProvider";
import type { I18nKey } from "@/lib/i18n";
import {
  clampFloatRect,
  detectDockZone,
  type DockPanelLayout,
  type DockPosition,
  type FloatRect,
  type PanelId,
} from "@/lib/workspaceState";

interface DockPanelFrameProps {
  id: PanelId;
  title: string;
  badge?: string;
  layout: DockPanelLayout;
  workspaceRef: RefObject<HTMLDivElement | null>;
  onChangeDock: (id: PanelId, dock: DockPosition, floatRect?: FloatRect) => void;
  onUpdateFloatRect: (id: PanelId, rect: FloatRect) => void;
  onBringToFront: (id: PanelId) => void;
  onClose: (id: PanelId) => void;
  onDragZoneChange: (zone: DockPosition | null, draggingId: PanelId | null) => void;
  headerExtra?: ReactNode;
  children: ReactNode;
}

const DOCK_BUTTONS: { pos: DockPosition; glyph: string; titleKey: I18nKey }[] = [
  { pos: "left", glyph: "◧", titleKey: "dock.left" },
  { pos: "right", glyph: "◨", titleKey: "dock.right" },
  { pos: "top", glyph: "⬒", titleKey: "dock.top" },
  { pos: "bottom", glyph: "⬓", titleKey: "dock.bottom" },
  { pos: "float", glyph: "❐", titleKey: "dock.float" },
];

export function DockPanelFrame({
  id,
  title,
  badge,
  layout,
  workspaceRef,
  onChangeDock,
  onUpdateFloatRect,
  onBringToFront,
  onClose,
  onDragZoneChange,
  headerExtra,
  children,
}: DockPanelFrameProps) {
  const { t } = useI18n();
  const isFloat = layout.dock === "float";

  const frameStyle: CSSProperties = isFloat
    ? {
        left: `${layout.floatRect.x}px`,
        top: `${layout.floatRect.y}px`,
        width: `${layout.floatRect.w}px`,
        height: `${layout.floatRect.h}px`,
        zIndex: layout.zIndex,
      }
    : {};

  const handleHeaderMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    onBringToFront(id);

    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = layout.floatRect;
    let dragged = false;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";

    const getZone = (ev: globalThis.MouseEvent): DockPosition => {
      const ws = workspaceRef.current;
      if (!ws) return "float";
      const r = ws.getBoundingClientRect();
      return detectDockZone(ev.clientX, ev.clientY, {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
      });
    };

    let rafId: number | null = null;
    let lastClientX = startX;
    let lastClientY = startY;

    const flushMove = () => {
      rafId = null;
      const dx = lastClientX - startX;
      const dy = lastClientY - startY;
      if (!dragged && Math.hypot(dx, dy) < 8) return;
      dragged = true;

      if (isFloat) {
        const nextRect = clampFloatRect(
          {
            x: startRect.x + dx,
            y: startRect.y + dy,
            w: startRect.w,
            h: startRect.h,
          },
          window.innerWidth,
          window.innerHeight,
        );
        onUpdateFloatRect(id, nextRect);
      }

      const zone = getZone({ clientX: lastClientX, clientY: lastClientY } as globalThis.MouseEvent);
      onDragZoneChange(zone, id);
    };

    const onMove = (ev: globalThis.MouseEvent) => {
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      if (rafId === null) rafId = window.requestAnimationFrame(flushMove);
    };

    const onUp = (ev: globalThis.MouseEvent) => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      flushMove();
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      onDragZoneChange(null, null);

      if (!dragged) return;
      const zone = getZone(ev);
      if (zone === "float") {
        if (!isFloat) {
          const rect = clampFloatRect(
            {
              x: ev.clientX - Math.round(startRect.w / 2),
              y: ev.clientY - 18,
              w: startRect.w,
              h: startRect.h,
            },
            window.innerWidth,
            window.innerHeight,
          );
          onChangeDock(id, "float", rect);
        }
      } else {
        onChangeDock(id, zone);
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleFloatResizeMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !isFloat) return;
    e.preventDefault();
    e.stopPropagation();
    onBringToFront(id);

    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = layout.floatRect;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "nwse-resize";
    document.body.style.userSelect = "none";

    let rafId: number | null = null;
    let lastClientX = startX;
    let lastClientY = startY;

    const flushResize = () => {
      rafId = null;
      const dx = lastClientX - startX;
      const dy = lastClientY - startY;
      const next = clampFloatRect(
        {
          x: startRect.x,
          y: startRect.y,
          w: startRect.w + dx,
          h: startRect.h + dy,
        },
        window.innerWidth,
        window.innerHeight,
      );
      onUpdateFloatRect(id, next);
    };

    const onMove = (ev: globalThis.MouseEvent) => {
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      if (rafId === null) rafId = window.requestAnimationFrame(flushResize);
    };

    const onUp = (ev: globalThis.MouseEvent) => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      flushResize();
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <section
      className={`dock-panel is-${layout.dock}`}
      data-panel-id={id}
      style={frameStyle}
      aria-label={title}
      onMouseDown={() => {
        if (isFloat) onBringToFront(id);
      }}
    >
      <div
        className="dock-head"
        onMouseDown={handleHeaderMouseDown}
        onDoubleClick={() => onChangeDock(id, isFloat ? (id === "forecast" ? "right" : "bottom") : "float")}
        title={t("dock.dragTitle")}
      >
        {/* decorative specular sheen only — pointer-events:none keeps drag/dock behaviour on .dock-head */}
        <span className="dock-head-sheen" aria-hidden="true" />
        <div className="dock-title-grp">
          <span className="dock-grip" aria-hidden="true">⋮⋮</span>
          <span className="dock-title">{title}</span>
          {badge ? <span className="dock-badge num">{badge}</span> : null}
          {headerExtra}
        </div>
        <div className="dock-controls" onMouseDown={(e) => e.stopPropagation()}>
          {DOCK_BUTTONS.map((btn) => (
            <button
              key={btn.pos}
              type="button"
              className={`dock-ctrl-btn${layout.dock === btn.pos ? " is-on" : ""}`}
              title={t(btn.titleKey)}
              aria-label={t(btn.titleKey)}
              aria-pressed={layout.dock === btn.pos}
              onClick={() => onChangeDock(id, btn.pos)}
            >
              {btn.glyph}
            </button>
          ))}
          <button
            type="button"
            className="dock-ctrl-btn is-close"
            title={t("dock.closeTitle")}
            aria-label={t("dock.closeAria", { title })}
            onClick={() => onClose(id)}
          >
            ✕
          </button>
        </div>
      </div>

      <div className="dock-body">{children}</div>

      {isFloat && (
        <div
          className="dock-float-resizer"
          onMouseDown={handleFloatResizeMouseDown}
          title={t("dock.resizeTitle")}
          aria-hidden="true"
        />
      )}
    </section>
  );
}
