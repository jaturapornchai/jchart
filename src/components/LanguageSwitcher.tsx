"use client";

import { useEffect, useRef, useState } from "react";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type LocaleMeta } from "@/lib/i18n";
import { useI18n } from "./LanguageProvider";
import { usePopoverClamp } from "./usePopoverClamp";

function GlobeIcon() {
  return (
    <svg className="jc-lang-globe" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M2.5 12h19" />
      <path d="M12 2.5c2.6 2.7 4 6 4 9.5s-1.4 6.8-4 9.5c-2.6-2.7-4-6-4-9.5s1.4-6.8 4-9.5Z" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg className="jc-lang-chevron" width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m2.5 6.2 2.4 2.4 4.6-5" />
    </svg>
  );
}

const PRIMARY_LOCALES = SUPPORTED_LOCALES.filter((l) => l.group === "primary");
const ALTERNATIVE_LOCALES = SUPPORTED_LOCALES.filter((l) => l.group === "alternative");

export function LanguageSwitcher() {
  const { locale, setLocale, t, meta } = useI18n();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  usePopoverClamp(menuRef, open);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const renderItem = (item: LocaleMeta) => {
    const active = item.code === locale;
    return (
      <button
        key={item.code}
        type="button"
        role="menuitemradio"
        aria-checked={active}
        className={`jc-lang-item ${active ? "is-active" : ""}`}
        data-locale={item.code}
        onClick={() => {
          setLocale(item.code);
          setOpen(false);
        }}
      >
        <span className="jc-lang-code">{item.shortCode}</span>
        <span className="jc-lang-native">{item.nativeName}</span>
        {item.code === DEFAULT_LOCALE ? <span className="jc-lang-default">{t("lang.defaultBadge")}</span> : null}
        {active ? (
          <span className="jc-lang-check">
            <CheckIcon />
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div className="jc-lang-wrap" ref={wrapRef}>
      <button
        type="button"
        className="btn btn-sm jc-lang-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        title={t("lang.switchTitle")}
        aria-label={t("lang.switchTitle")}
        onClick={() => setOpen((v) => !v)}
      >
        <GlobeIcon />
        <span className="jc-lang-btn-code">{meta.shortCode}</span>
        <ChevronIcon />
      </button>
      {open ? (
        <div ref={menuRef} className="jc-lang-menu" role="menu" aria-label={t("lang.menuLabel")}>
          <div className="jc-lang-group-label">{t("lang.primary")}</div>
          {PRIMARY_LOCALES.map(renderItem)}
          <div className="jc-lang-sep" role="separator" />
          <div className="jc-lang-group-label">{t("lang.alternative")}</div>
          {ALTERNATIVE_LOCALES.map(renderItem)}
        </div>
      ) : null}
    </div>
  );
}
