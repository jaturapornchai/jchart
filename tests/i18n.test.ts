import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_LOCALE,
  I18N_DICT,
  LANG_STORAGE_KEY,
  SUPPORTED_LOCALES,
  formatBkkCrosshair,
  formatBkkTick,
  formatRelativeTime,
  getLocaleMeta,
  normalizeLocale,
  translate,
  type I18nKey,
  type LocaleCode,
} from "../src/lib/i18n.ts";

const ALL_CODES = SUPPORTED_LOCALES.map((l) => l.code) as LocaleCode[];
const KEYS = Object.keys(I18N_DICT.th) as I18nKey[];
const VAR_RE = /\{(\w+)\}/g;
const varsOf = (s: string): string => [...s.matchAll(VAR_RE)].map((m) => m[1]).sort().join(",");

test("i18n: default locale, storage key and 11 supported locales (2 primary + 9 alternative)", () => {
  assert.equal(DEFAULT_LOCALE, "en");
  assert.equal(LANG_STORAGE_KEY, "jc_lang");
  assert.equal(SUPPORTED_LOCALES.length, 11);
  assert.equal(SUPPORTED_LOCALES.filter((l) => l.group === "primary").length, 2);
  assert.equal(SUPPORTED_LOCALES.filter((l) => l.group === "alternative").length, 9);
  assert.deepEqual(
    SUPPORTED_LOCALES.filter((l) => l.group === "primary").map((l) => l.code),
    ["en", "th"],
  );
  assert.deepEqual(ALL_CODES, ["en", "th", "zh", "es", "pt", "hi", "ru", "ko", "ja", "tr", "vi"]);
  assert.equal(getLocaleMeta("pt").intlLocale, "pt-BR");
  assert.equal(getLocaleMeta("th").shortCode, "TH");
});

test("i18n: every key exists as a non-empty string in all 11 locales with identical {vars}", () => {
  assert.ok(KEYS.length > 200, `expected a full dictionary, got ${KEYS.length} keys`);
  for (const code of ALL_CODES) {
    const dict = I18N_DICT[code] as Record<string, unknown>;
    assert.deepEqual(Object.keys(dict).sort(), [...KEYS].sort(), `key set mismatch in ${code}`);
    for (const key of KEYS) {
      const value = dict[key];
      assert.equal(typeof value, "string", `${code}:${key} must be a string`);
      assert.ok((value as string).trim().length > 0, `${code}:${key} must be non-empty`);
      assert.equal(varsOf(value as string), varsOf(I18N_DICT.th[key]), `${code}:${key} placeholders differ from th`);
    }
  }
});

test("i18n: translate resolves locales and interpolates {var}", () => {
  assert.equal(translate("th", "theme.dark"), "มืด");
  assert.equal(translate("en", "theme.dark"), "Dark");
  assert.notEqual(translate("zh", "theme.dark"), translate("en", "theme.dark"));
  assert.equal(translate("en", "app.tabAll", { n: 12 }), "All (12)");
  assert.equal(translate("en", "al.title", { coin: "BTC" }), "Price alerts (BTC)");
  assert.equal(translate("zh", "app.tabAll", { n: 7 }).includes("7"), true);
  // ตัวแปรที่ไม่ได้ส่งมาต้องคงรูป {var} ไว้ ไม่ crash
  assert.equal(translate("en", "app.tabAll", {}), "All ({n})");
  assert.equal(translate("en", "app.tabAll"), "All ({n})");
  // ไม่รู้จักภาษา → fallback en
  assert.equal(translate("xx" as LocaleCode, "theme.light"), "Light");
});

test("i18n: normalizeLocale handles case, region tags and falls back to en", () => {
  assert.equal(normalizeLocale("en-US"), "en");
  assert.equal(normalizeLocale("  ZH  "), "zh");
  assert.equal(normalizeLocale("pt_BR"), "pt");
  assert.equal(normalizeLocale("vi"), "vi");
  assert.equal(normalizeLocale(null), "en");
  assert.equal(normalizeLocale(undefined), "en");
  assert.equal(normalizeLocale(""), "en");
  assert.equal(normalizeLocale("xx"), "en");
  assert.equal(normalizeLocale(42), "en");
});

test("i18n: no third-party trademarks in dictionary or locale metadata", () => {
  const forbidden = /tradingview|binance|clickhouse|bottrade/i;
  assert.equal(forbidden.test(JSON.stringify(I18N_DICT)), false);
  assert.equal(forbidden.test(JSON.stringify(SUPPORTED_LOCALES)), false);
});

test("i18n: non-Thai locales contain no leftover Thai text", () => {
  for (const code of ALL_CODES) {
    if (code === "th") continue;
    for (const key of KEYS) {
      assert.equal(/[\u0e00-\u0e7f]/.test(I18N_DICT[code][key]), false, `${code}:${key} contains Thai text`);
    }
  }
});

test("i18n: Bangkok date/time helpers use Asia/Bangkok and the requested locale", () => {
  const sec = Date.UTC(2026, 10, 26, 6, 45) / 1000; // 13:45 เวลาไทย
  assert.equal(formatBkkTick(sec, false, "en-US"), "13:45");
  assert.equal(formatBkkTick(sec, false, "th-TH"), "13:45");
  assert.ok(/26/.test(formatBkkTick(sec, true, "en-US")));
  assert.ok(/Nov/.test(formatBkkTick(sec, true, "en-US")));
  assert.ok(/13:45/.test(formatBkkCrosshair(sec, "en-US")));
  assert.ok(/พ\.ย\./.test(formatBkkCrosshair(sec, "th-TH")));
  assert.equal(formatBkkCrosshair(Number.NaN, "en-US"), "");
  // locale ผิดรูปแบบต้องไม่ throw
  assert.ok(formatBkkTick(sec, false, "not a locale!!").length > 0);
});

test("i18n: formatRelativeTime returns localized relative text and empty for invalid", () => {
  const now = Date.UTC(2026, 10, 26, 6, 45);
  assert.equal(formatRelativeTime(0, "en-US", now), "");
  assert.equal(formatRelativeTime(Number.NaN, "en-US", now), "");
  assert.equal(formatRelativeTime(now - 5 * 60_000, "en-US", now), "5 min. ago");
  assert.equal(formatRelativeTime(now - 3 * 3_600_000, "en-US", now), "3 hr. ago");
  assert.equal(formatRelativeTime(now - 2 * 86_400_000, "en-US", now), "2 days ago");
  assert.ok(formatRelativeTime(now - 10_000, "en-US", now).length > 0);
  assert.ok(/[\u0e00-\u0e7f]/.test(formatRelativeTime(now - 5 * 60_000, "th-TH", now)));
});

test("i18n: perf.* and sig.* keys cover backend tier ids and signal kinds", () => {
  for (const k of ["perf.high", "perf.balanced", "perf.eco", "sig.rsiBull", "sig.rsiHiddenBull", "sig.rsiBear", "sig.rsiHiddenBear", "sig.cvdBull", "sig.cvdBear", "sig.breakout", "sig.breakoutStrong", "sig.breakdown", "sig.breakdownStrong"] as const) {
    assert.ok(translate("ja", k).length > 0);
    assert.notEqual(translate("ja", k), translate("th", k));
  }
});
