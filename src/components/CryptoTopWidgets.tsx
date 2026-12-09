"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/LanguageProvider";
import type { I18nKey } from "@/lib/i18n";
import { INTERVAL_SECONDS, formatVolume, type KlineInterval } from "@/lib/indicators";

export type MarketRegimeCode = "bull_strong" | "bull" | "caution" | "bear";

export interface MarketRegimeData {
  btcUp1h?: boolean;
  btcAboveSma20?: boolean;
  btcUnderSma200?: boolean;
  breadthPct: number;
  upCount?: number;
  totalCount?: number;
  regimeCode: MarketRegimeCode;
  labelTh?: string;
  allowLong?: boolean;
  allowShort?: boolean;
}

export interface SymbolFundingSnapshot {
  fundingRatePct: number;
  dailyFundingPct?: number | null;
  nextFundingTimeMs?: number | null;
  fundingIntervalHours?: number | null;
  markPrice?: number | null;
  indexPrice?: number | null;
  basisPct?: number | null;
}

export interface SymbolDerivativesData {
  symbol?: string;
  funding?: SymbolFundingSnapshot | null;
  oiContracts?: number | null;
  oiUsd?: number | null;
  oiChange1hPct?: number | null;
  oiChange24hPct?: number | null;
  oiSignal?: string | null;
  oiSignalTh?: string | null;
  globalLongPct?: number | null;
  globalShortPct?: number | null;
  globalLsRatio?: number | null;
  topLongShortRatio?: number | null;
  updatedAt?: number | null;
}

const RING_R = 5.5;
const RING_C = 2 * Math.PI * RING_R;

const p2 = (n: number) => String(Math.max(0, Math.trunc(n))).padStart(2, "0");

function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.trunc(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${p2(m)}:${p2(rem)}`;
}

function formatHhMmSs(totalSec: number): string {
  const s = Math.max(0, Math.trunc(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${p2(h)}:${p2(m)}:${p2(rem)}`;
}

function useSecondTick(active = true): { mounted: boolean; nowMs: number } {
  const [mounted, setMounted] = useState(false);
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    setMounted(true);
    setNowMs(Date.now());
    if (!active) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [active]);

  return { mounted, nowMs };
}

function fmtSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "-";
  return `${val >= 0 ? "+" : ""}${val.toFixed(digits)}%`;
}

function signClass(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val === 0) return "";
  return val > 0 ? "pos" : "neg";
}

/**
 * 16x16 SVG ring + live 1-second candle close countdown aligned on toolbar baseline.
 */
export function CandleCloseCountdown({ interval }: { interval: KlineInterval }) {
  const { t } = useI18n();
  const { mounted, nowMs } = useSecondTick(true);
  const periodSec = INTERVAL_SECONDS[interval];
  const periodMs = periodSec * 1000;
  const useHours = interval === "4h" || interval === "1d";

  const remMs = mounted ? periodMs - (((nowMs % periodMs) + periodMs) % periodMs) : periodMs;
  const remSec = Math.max(1, Math.min(periodSec, Math.ceil(remMs / 1000)));
  const left = mounted ? remSec / periodSec : 1;
  const dashOffset = (RING_C * (1 - left)).toFixed(2);
  const timeText = mounted
    ? (useHours ? formatHhMmSs(remSec) : formatMmSs(remSec))
    : (useHours ? "--:--:--" : "--:--");

  const soon = mounted && remSec <= 10;
  const reset = !mounted || remSec >= periodSec;

  return (
    <span
      className={`ind-pill jc-cd-chip${soon ? " is-soon" : ""}`}
      title={t("cd.title", { tf: interval })}
      aria-label={t("cd.aria", { time: timeText })}
    >
      <span className={`jc-cd-ring${reset ? " is-reset" : ""}${soon ? " is-soon" : ""}`} aria-hidden="true">
        <svg viewBox="0 0 16 16" width="16" height="16" focusable="false">
          <circle className="jc-cd-track" cx="8" cy="8" r={RING_R} />
          <circle
            className="jc-cd-arc"
            cx="8"
            cy="8"
            r={RING_R}
            strokeDasharray={RING_C.toFixed(2)}
            strokeDashoffset={dashOffset}
          />
        </svg>
      </span>
      <span className="jc-cd-label">{t("cd.label")}</span>
      <span className="jc-cd-time num">{timeText}</span>
    </span>
  );
}

/**
 * Live 1-second perpetual funding rate + settlement countdown chip.
 */
export function FundingCountdownChip({
  fundingRatePct,
  nextFundingTimeMs,
  dailyFundingPct,
}: {
  fundingRatePct: number | null | undefined;
  nextFundingTimeMs?: number | null;
  dailyFundingPct?: number | null;
}) {
  const { t } = useI18n();
  const hasTarget = typeof nextFundingTimeMs === "number" && Number.isFinite(nextFundingTimeMs) && nextFundingTimeMs > 0;
  const { mounted, nowMs } = useSecondTick(hasTarget);

  const validRate = typeof fundingRatePct === "number" && Number.isFinite(fundingRatePct);
  const rateText = validRate ? `${fundingRatePct >= 0 ? "+" : ""}${fundingRatePct.toFixed(4)}%` : "-";
  const toneClass = validRate
    ? fundingRatePct < 0
      ? " is-neg-fund"
      : fundingRatePct >= 0.03
        ? " is-hot-fund"
        : ""
    : "";

  let countdownText: string | null = null;
  if (hasTarget) {
    if (!mounted) {
      countdownText = "--:--:--";
    } else {
      const remSec = Math.max(0, Math.floor((nextFundingTimeMs - nowMs) / 1000));
      countdownText = formatHhMmSs(remSec);
    }
  }

  const dailyHint =
    typeof dailyFundingPct === "number" && Number.isFinite(dailyFundingPct)
      ? t("fund.daily", { pct: `${dailyFundingPct >= 0 ? "+" : ""}${dailyFundingPct.toFixed(3)}` })
      : "";
  const directionHint = validRate
    ? fundingRatePct < 0
      ? t("fund.negative")
      : fundingRatePct >= 0.03
        ? t("fund.high")
        : t("fund.normal")
    : "";

  return (
    <span
      className={`ind-pill jc-fund-chip${toneClass}`}
      title={t("fund.title", { daily: dailyHint, direction: directionHint })}
    >
      <span className="jc-fund-lbl">Funding</span>
      <span className="jc-fund-rate num">{rateText}</span>
      {countdownText !== null && (
        <>
          <span className="jc-fund-sep" aria-hidden="true">·</span>
          <span className="jc-fund-cd num">{countdownText}</span>
        </>
      )}
    </span>
  );
}

/**
 * Compact pill chip summarizing BTC structure and overall market breadth.
 */
export function MarketRegimeStrip({ regime }: { regime: MarketRegimeData | null | undefined }) {
  const { t } = useI18n();
  if (!regime) {
    return (
      <span className="ind-pill jc-regime-chip is-loading" title={t("regime.loadingTitle")}>
        <span className="jc-regime-dot" aria-hidden="true" />
        <span className="jc-regime-label">{t("regime.loading")}</span>
      </span>
    );
  }

  const label = t(isRegimeCode(regime.regimeCode) ? `regime.${regime.regimeCode}` : "regime.neutral");
  const breadth = Number.isFinite(regime.breadthPct) ? Math.round(regime.breadthPct) : 0;
  const parts: string[] = [t("regime.title", { label })];
  if (typeof regime.btcUp1h === "boolean") {
    parts.push(t("regime.btc1h", { dir: t(regime.btcUp1h ? "regime.positive" : "regime.negative") }));
  }
  if (typeof regime.btcAboveSma20 === "boolean") {
    parts.push(t(regime.btcAboveSma20 ? "regime.aboveSma20" : "regime.belowSma20"));
  }
  if (typeof regime.btcUnderSma200 === "boolean" && regime.btcUnderSma200) {
    parts.push(t("regime.underSma200"));
  }
  if (typeof regime.upCount === "number" && typeof regime.totalCount === "number" && regime.totalCount > 0) {
    parts.push(t("regime.breadthCoins", { up: regime.upCount, total: regime.totalCount, pct: breadth }));
  } else {
    parts.push(t("regime.breadth", { pct: breadth }));
  }
  if (typeof regime.allowLong === "boolean" || typeof regime.allowShort === "boolean") {
    const bias =
      regime.allowLong && regime.allowShort
        ? t("regime.allowBoth")
        : regime.allowLong
          ? t("regime.favorLong")
          : regime.allowShort
            ? t("regime.favorShort")
            : t("regime.hold");
    parts.push(bias);
  }

  return (
    <span className={`ind-pill jc-regime-chip is-${regime.regimeCode}`} title={parts.join(" · ")}>
      <span className="jc-regime-dot" aria-hidden="true" />
      <span className="jc-regime-label">{label}</span>
      <span className="jc-regime-sep" aria-hidden="true">·</span>
      <span className="jc-regime-breadth num">{t("regime.breadth", { pct: breadth })}</span>
    </span>
  );
}

const REGIME_CODES: ReadonlySet<string> = new Set(["bull_strong", "bull", "caution", "bear", "neutral"]);
const OI_SIGNAL_CODES: ReadonlySet<string> = new Set(["neutral", "long_buildup", "short_buildup", "short_squeeze", "long_unwind"]);

function isRegimeCode(code: string): code is "bull_strong" | "bull" | "caution" | "bear" | "neutral" {
  return REGIME_CODES.has(code);
}

function isOiSignalCode(code: string | null | undefined): code is "neutral" | "long_buildup" | "short_buildup" | "short_squeeze" | "long_unwind" {
  return typeof code === "string" && OI_SIGNAL_CODES.has(code);
}

function oiSignalTone(signal: string | null | undefined, signalTh: string | null | undefined): string {
  if (signal === "long_unwind") return "is-warn";
  if (signal === "short_squeeze" || signal === "long_buildup") return "is-bull";
  if (signal === "short_buildup") return "is-bear";
  if (signal === "neutral") return "is-flat";
  const raw = `${signal ?? ""} ${signalTh ?? ""}`.toLowerCase();
  if (raw.includes("unwind") || raw.includes("ปิด") || raw.includes("ลด")) return "is-warn";
  if (raw.includes("squeeze") || raw.includes("long") || raw.includes("แรงซื้อ")) return "is-bull";
  if (raw.includes("short") || raw.includes("กด") || raw.includes("ขาย")) return "is-bear";
  return "is-flat";
}

/**
 * Compact glass telemetry strip for Open Interest, Long/Short positioning, Basis %, and OI signal.
 */
export function DerivativesStrip({
  loading = false,
  data,
}: {
  loading?: boolean;
  data: SymbolDerivativesData | null | undefined;
}) {
  const { t } = useI18n();
  if (loading && !data) {
    return (
      <div className="jc-deriv-strip is-loading" role="status" aria-live="polite">
        <span className="jc-deriv-loading">{t("deriv.loading")}</span>
      </div>
    );
  }

  const oiText =
    data?.oiUsd !== null && data?.oiUsd !== undefined && Number.isFinite(data.oiUsd)
      ? `$${formatVolume(data.oiUsd)}`
      : data?.oiContracts !== null && data?.oiContracts !== undefined && Number.isFinite(data.oiContracts)
        ? formatVolume(data.oiContracts)
        : "-";

  const lsRatio =
    data?.globalLsRatio !== null && data?.globalLsRatio !== undefined && Number.isFinite(data.globalLsRatio)
      ? data.globalLsRatio.toFixed(2)
      : "-";

  const lsSplitTitle =
    data?.globalLongPct !== null &&
    data?.globalLongPct !== undefined &&
    data?.globalShortPct !== null &&
    data?.globalShortPct !== undefined &&
    Number.isFinite(data.globalLongPct) &&
    Number.isFinite(data.globalShortPct)
      ? `Long ${data.globalLongPct.toFixed(1)}% / Short ${data.globalShortPct.toFixed(1)}%`
      : t("deriv.lsAccountTitle");

  const topLs =
    data?.topLongShortRatio !== null && data?.topLongShortRatio !== undefined && Number.isFinite(data.topLongShortRatio)
      ? data.topLongShortRatio.toFixed(2)
      : "-";

  const basisPct = data?.funding?.basisPct;
  const signalText = isOiSignalCode(data?.oiSignal) ? t(`oi.${data.oiSignal}` as I18nKey) : data?.oiSignalTh?.trim() || null;

  return (
    <div className="jc-deriv-strip" aria-label={t("deriv.aria")}>
      <div className="jc-deriv-item" title={t("deriv.oiTitle")}>
        <span className="jc-deriv-k">OI</span>
        <span className="jc-deriv-v num">{oiText}</span>
      </div>
      <div className="jc-deriv-item" title={t("deriv.oi1hTitle")}>
        <span className="jc-deriv-k">OI 1H</span>
        <span className={`jc-deriv-v num ${signClass(data?.oiChange1hPct)}`}>{fmtSignedPct(data?.oiChange1hPct)}</span>
      </div>
      <div className="jc-deriv-item" title={t("deriv.oi24hTitle")}>
        <span className="jc-deriv-k">OI 24H</span>
        <span className={`jc-deriv-v num ${signClass(data?.oiChange24hPct)}`}>{fmtSignedPct(data?.oiChange24hPct)}</span>
      </div>
      <div className="jc-deriv-item" title={lsSplitTitle}>
        <span className="jc-deriv-k">{t("deriv.lsAccount")}</span>
        <span className="jc-deriv-v num">{lsRatio}</span>
      </div>
      <div className="jc-deriv-item" title={t("deriv.lsTopTitle")}>
        <span className="jc-deriv-k">Top L/S</span>
        <span className="jc-deriv-v num">{topLs}</span>
      </div>
      <div className="jc-deriv-item" title={t("deriv.basisTitle")}>
        <span className="jc-deriv-k">Basis %</span>
        <span className={`jc-deriv-v num ${signClass(basisPct)}`}>{fmtSignedPct(basisPct, 3)}</span>
      </div>
      {signalText && (
        <span className={`jc-deriv-signal ${oiSignalTone(data?.oiSignal, signalText)}`} title={t("deriv.signalTitle")}>
          {signalText}
        </span>
      )}
    </div>
  );
}
