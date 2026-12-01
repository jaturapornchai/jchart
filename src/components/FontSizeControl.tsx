"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/LanguageProvider";
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_EVENT,
  FONT_SCALE_STORAGE_KEY,
  applyFontScaleToDocument,
  formatFontScalePct,
  normalizeFontScale,
  stepFontScale,
} from "@/lib/fontScale";

/** A- / 100% / A+ — ปรับขนาดตัวอักษรทั้งระบบทันที (rem + กราฟ canvas) */
export function FontSizeControl() {
  const { t } = useI18n();
  // เริ่มที่ค่า default เสมอ → HTML ฝั่ง server/client ตรงกัน (ไม่มี hydration mismatch)
  const [scale, setScale] = useState<number>(DEFAULT_FONT_SCALE);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(FONT_SCALE_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const initial = applyFontScaleToDocument(normalizeFontScale(stored));
    setScale(initial);
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<number>).detail;
      setScale(normalizeFontScale(detail));
    };
    window.addEventListener(FONT_SCALE_EVENT, onChange);
    return () => window.removeEventListener(FONT_SCALE_EVENT, onChange);
  }, []);

  const change = (next: number) => setScale(applyFontScaleToDocument(next));

  return (
    <div className="jc-font-ctrl" role="group" aria-label={t("font.groupAria")}>
      <button
        className="jc-font-btn"
        type="button"
        onClick={() => change(stepFontScale(scale, -1))}
        disabled={scale <= 0.85}
        title={t("font.decTitle")}
        aria-label={t("font.decTitle")}
      >
        A-
      </button>
      <button
        className={`jc-font-btn jc-font-reset${scale !== DEFAULT_FONT_SCALE ? " is-custom" : ""}`}
        type="button"
        onClick={() => change(DEFAULT_FONT_SCALE)}
        title={t("font.resetTitle")}
        aria-label={t("font.resetTitle")}
      >
        {formatFontScalePct(scale)}
      </button>
      <button
        className="jc-font-btn"
        type="button"
        onClick={() => change(stepFontScale(scale, 1))}
        disabled={scale >= 1.32}
        title={t("font.incTitle")}
        aria-label={t("font.incTitle")}
      >
        A+
      </button>
    </div>
  );
}
