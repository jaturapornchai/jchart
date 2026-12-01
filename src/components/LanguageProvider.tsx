"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_LOCALE,
  LANG_STORAGE_KEY,
  getLocaleMeta,
  normalizeLocale,
  translate,
  type I18nKey,
  type LocaleCode,
  type LocaleMeta,
} from "@/lib/i18n";

export interface I18nContextValue {
  locale: LocaleCode;
  setLocale: (next: LocaleCode) => void;
  t: (key: I18nKey, vars?: Record<string, string | number>) => string;
  intlLocale: string;
  meta: LocaleMeta;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  // เริ่มที่ค่าเริ่มต้นเสมอเพื่อให้ SSR กับ hydration ตรงกัน 100% แล้วค่อยอ่านค่าที่บันทึกใน effect
  const [locale, setLocaleState] = useState<LocaleCode>(DEFAULT_LOCALE);

  useEffect(() => {
    let saved: LocaleCode = DEFAULT_LOCALE;
    try {
      saved = normalizeLocale(window.localStorage.getItem(LANG_STORAGE_KEY));
    } catch {
      /* localStorage ใช้ไม่ได้ (private mode) — คงค่าเริ่มต้น */
    }
    if (saved !== DEFAULT_LOCALE) setLocaleState(saved);
  }, []);

  const skipFirstApply = useRef(true);
  useEffect(() => {
    // รอบ mount แรก: ยังเป็นค่าเริ่มต้น — ห้ามเขียนทับค่าที่ผู้ใช้บันทึกไว้ก่อนที่ effect อ่านจะ setState เสร็จ
    if (skipFirstApply.current) {
      skipFirstApply.current = false;
      return;
    }
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, locale);
    } catch {
      /* ignore */
    }
    const root = document.documentElement;
    root.lang = locale;
    root.dataset.lang = locale;
    document.title = translate(locale, "meta.title");
  }, [locale]);

  const setLocale = useCallback((next: LocaleCode) => {
    setLocaleState(normalizeLocale(next));
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const meta = getLocaleMeta(locale);
    return {
      locale,
      setLocale,
      t: (key, vars) => translate(locale, key, vars),
      intlLocale: meta.intlLocale,
      meta,
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx) return ctx;
  // ใช้นอก Provider ได้ปลอดภัย (ค่าเริ่มต้นภาษาอังกฤษ) เพื่อไม่ให้หน้าแตก
  const meta = getLocaleMeta(DEFAULT_LOCALE);
  return {
    locale: DEFAULT_LOCALE,
    setLocale: () => undefined,
    t: (key, vars) => translate(DEFAULT_LOCALE, key, vars),
    intlLocale: meta.intlLocale,
    meta,
  };
}
