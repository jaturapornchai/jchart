/**
 * Global font-size scale (A- / 100% / A+).
 * ใช้ CSS variable `--jc-font-scale` คูณ `html { font-size }` (หน่วย rem ทั้งระบบ)
 * ห้ามใช้ CSS `zoom` เพราะทำให้พิกัดเมาส์/ทัชของกราฟเพี้ยน
 */

export const FONT_SCALE_STEPS = [0.85, 0.92, 1, 1.08, 1.16, 1.24, 1.32] as const;
export const DEFAULT_FONT_SCALE = 1;
export const FONT_SCALE_STORAGE_KEY = "jc_font_scale";
export const FONT_SCALE_EVENT = "jc-font-scale-change";

const MIN_SCALE = FONT_SCALE_STEPS[0];
const MAX_SCALE = FONT_SCALE_STEPS[FONT_SCALE_STEPS.length - 1];

function nearestStepIndex(value: number): number {
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < FONT_SCALE_STEPS.length; i++) {
    const d = Math.abs(FONT_SCALE_STEPS[i] - value);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

/** แปลงค่าดิบ (number/string) → สเกลที่ถูกต้อง: clamp [0.85,1.32] แล้ว snap เข้า step ที่ใกล้สุด */
export function normalizeFontScale(raw: unknown): number {
  let n: number;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && raw.trim() !== "") n = Number(raw);
  else return DEFAULT_FONT_SCALE;
  if (!Number.isFinite(n)) return DEFAULT_FONT_SCALE;
  const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, n));
  return FONT_SCALE_STEPS[nearestStepIndex(clamped)];
}

/** ขยับสเกลไป step ถัดไป/ก่อนหน้า (clamp ที่ขอบ) */
export function stepFontScale(current: number, dir: -1 | 1): number {
  const idx = nearestStepIndex(Number.isFinite(current) ? current : DEFAULT_FONT_SCALE);
  const next = Math.min(FONT_SCALE_STEPS.length - 1, Math.max(0, idx + dir));
  return FONT_SCALE_STEPS[next];
}

export function formatFontScalePct(scale: number): string {
  return Math.round(normalizeFontScale(scale) * 100) + "%";
}

/** อ่านสเกลปัจจุบันจาก <html> (SSR → 1) */
export function readDocumentFontScale(): number {
  if (typeof document === "undefined") return DEFAULT_FONT_SCALE;
  const el = document.documentElement;
  const raw = el.dataset.fontScale ?? el.style.getPropertyValue("--jc-font-scale");
  return normalizeFontScale(raw);
}

/** ตั้งสเกลลง <html> + เก็บ localStorage + แจ้งผู้ฟัง (กราฟ canvas) ทันที */
export function applyFontScaleToDocument(scale: number): number {
  const s = normalizeFontScale(scale);
  if (typeof document === "undefined") return s;
  document.documentElement.style.setProperty("--jc-font-scale", String(s));
  document.documentElement.dataset.fontScale = String(s);
  try {
    localStorage.setItem(FONT_SCALE_STORAGE_KEY, String(s));
  } catch {
    /* storage ถูกปิด — ข้าม */
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(FONT_SCALE_EVENT, { detail: s }));
  }
  return s;
}
