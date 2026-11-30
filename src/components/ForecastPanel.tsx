"use client";

import { memo, useEffect, useMemo, useState, type CSSProperties } from "react";
import type { ForecastResult } from "@/lib/forecast";
import {
  bkkCrosshairTime,
  formatChartPrice,
  formatHorizonDurationTh,
  formatVolume,
} from "@/lib/indicators";
import type {
  RecentCoinEntry,
  ScannerFilter,
  ScannerSortKey,
  SortDir,
  WorkspaceMarket,
} from "@/lib/workspaceState";
import {
  AccuracyGauge,
  AnimatedPrice,
  ConfidenceRing,
  ForecastSpark,
  PriceSpectrum,
  ShimmerRows,
  SplitFlap,
  toneFromDirection,
  WeightBar,
} from "./MotionWidgets";
import {
  ColumnResizeHandle,
  ResetColumnWidthsButton,
  useResizableColumns,
  type ResizableColumnDef,
} from "./ResizableTable";

export interface SymbolTickerItem {
  symbol: string;
  coin: string;
  lastPrice: number;
  priceChangePercent: number;
  change1hPct: number;
  range24hPct: number;
  quoteVolume: number;
  buyRatioPct: number;
  tradeCount24h: number;
  adviceCode: "strong_buy" | "buy" | "hold" | "sell" | "strong_sell";
  adviceLabel: string;
  adviceScore: number;
  adviceReason: string;
  fundingRatePct?: number | null;
  dailyFundingPct?: number | null;
  nextFundingTimeMs?: number | null;
  basisPct?: number | null;
  isSqueeze?: boolean;
}

interface ScannerColMeta {
  key: ScannerSortKey;
  label: string;
  defaultWidth: number;
  minPx: number;
  align?: "left" | "center";
  title: string;
}

const COLUMNS: readonly ScannerColMeta[] = [
  { key: "coin", label: "เหรียญ", defaultWidth: 14, minPx: 68, align: "left", title: "ชื่อเหรียญ (USDT) — กด ★ เพื่อติดดาว" },
  { key: "lastPrice", label: "ราคา", defaultWidth: 12, minPx: 58, title: "ราคาล่าสุด" },
  { key: "change1hPct", label: "1H%", defaultWidth: 9, minPx: 44, title: "เปลี่ยนแปลงราคา 1 ชั่วโมงล่าสุด" },
  { key: "priceChangePercent", label: "24H%", defaultWidth: 10, minPx: 46, title: "เปลี่ยนแปลงราคา 24 ชั่วโมง" },
  { key: "range24hPct", label: "แกว่ง%", defaultWidth: 9, minPx: 42, title: "ช่วงสูงสุด-ต่ำสุด รอบ 24 ชั่วโมง (%)" },
  { key: "quoteVolume", label: "วอลุ่ม", defaultWidth: 11, minPx: 48, title: "มูลค่าซื้อขาย 24 ชม. (USDT)" },
  { key: "buyRatioPct", label: "ซื้อ%", defaultWidth: 9, minPx: 40, title: "สัดส่วนแรงซื้อฝั่งรับ 24 ชม. (%)" },
  { key: "fundingRatePct", label: "Funding", defaultWidth: 11, minPx: 54, title: "อัตรา Funding สัญญาถาวร (%)" },
  { key: "adviceScore", label: "คำแนะนำ", defaultWidth: 15, minPx: 70, align: "center", title: "เรียงความน่าสนใจ ฝั่งซื้อ → ฝั่งขาย (เพื่อการศึกษาเท่านั้น)" },
];

const COL_DEFS: readonly ResizableColumnDef[] = COLUMNS.map((c) => ({
  key: c.key,
  defaultWidth: c.defaultWidth,
  minPx: c.minPx,
}));

function formatCompactPx(px: number): string {
  if (!Number.isFinite(px) || px <= 0) return "-";
  if (px >= 1000) return px.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (px >= 100) return px.toFixed(2);
  if (px >= 1) return px.toFixed(3);
  if (px >= 0.01) return px.toFixed(4);
  if (px >= 0.0001) return px.toFixed(6);
  return px.toFixed(7);
}

export const ForecastBody = memo(function ForecastBody({
  precision,
  forecast,
}: {
  precision: number;
  forecast: ForecastResult | null;
}) {
  const fmtPct = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
  const fmtPx = (v: number) => formatChartPrice(v, precision);

  const tone = forecast ? toneFromDirection(forecast.direction) : "flat";
  const maxWeight = forecast ? Math.max(1, ...forecast.models.map((m) => m.weightPct)) : 1;
  const medianPath = forecast ? forecast.points.map((p) => p.median) : [];
  const bt = forecast?.backtest ?? null;
  const mapeScale = bt ? Math.max(bt.mapePct, bt.naiveMapePct, 0.01) * 1.2 : 1;

  return (
    <div className="jc-side-body">
      {forecast ? (
        <>
          <section className="fc-card" style={{ "--i": 0 } as CSSProperties} aria-label="สรุปผลพยากรณ์">
            <div className="fc-head">
              <span className="fc-head-l">
                <span className="fc-title">
                  เป้าหมาย +{forecast.horizon} แท่ง ({formatHorizonDurationTh(forecast.interval, forecast.horizon)})
                </span>
                <ForecastSpark values={medianPath} tone={tone} />
              </span>
              <span
                className={`fc-badge ${
                  forecast.direction === "BULLISH"
                    ? "is-bull"
                    : forecast.direction === "BEARISH"
                      ? "is-bear"
                      : "is-flat"
                }`}
              >
                {forecast.direction === "BULLISH"
                  ? "▲ แนวโน้มขึ้น"
                  : forecast.direction === "BEARISH"
                    ? "▼ แนวโน้มลง"
                    : "▬ แกว่งไซด์เวย์"}
              </span>
            </div>

            <div className="fc-sum-row">
              <ConfidenceRing score={forecast.confidenceScore} tone={tone} caption="ความสอดคล้องของโมเดล" />
              <div className="fc-sum-col">
                <div className="fc-target-row">
                  <AnimatedPrice
                    value={forecast.targetPrice}
                    format={fmtPx}
                    className="fc-target-px num"
                  />
                  <AnimatedPrice
                    value={forecast.expectedChangePct}
                    format={fmtPct}
                    className={`fc-target-chg num ${forecast.expectedChangePct >= 0 ? "pos" : "neg"}`}
                  />
                </div>
                <div className="fc-meta">
                  ถึงเวลา {bkkCrosshairTime(forecast.targetTime)} (เวลาไทย) · อ้างอิงจาก {fmtPx(forecast.anchorPrice)}
                </div>
              </div>
            </div>

            <PriceSpectrum
              p10={forecast.lowerP10}
              p25={forecast.lowerP25}
              median={forecast.targetPrice}
              p75={forecast.upperP75}
              p90={forecast.upperP90}
              current={forecast.anchorPrice}
              tone={tone}
              format={fmtPx}
            />

            <div className="fc-band-grid">
              <div className="fc-band-cell">
                <span>กรอบล่าง (P10)</span>
                <AnimatedPrice value={forecast.lowerP10} format={fmtPx} className="neg num" flashClassName="is-small" duration={360} />
                <AnimatedPrice
                  value={((forecast.lowerP10 - forecast.anchorPrice) / forecast.anchorPrice) * 100}
                  format={fmtPct}
                  className="neg num"
                  flashClassName="is-small"
                  duration={360}
                />
              </div>
              <div className="fc-band-cell">
                <span>เป้าหมายกลาง</span>
                <AnimatedPrice value={forecast.targetPrice} format={fmtPx} className="gold num" flashClassName="is-small" duration={360} />
                <AnimatedPrice
                  value={forecast.expectedChangePct}
                  format={fmtPct}
                  className={`${forecast.expectedChangePct >= 0 ? "pos" : "neg"} num`}
                  flashClassName="is-small"
                  duration={360}
                />
              </div>
              <div className="fc-band-cell">
                <span>กรอบบน (P90)</span>
                <AnimatedPrice value={forecast.upperP90} format={fmtPx} className="pos num" flashClassName="is-small" duration={360} />
                <AnimatedPrice
                  value={((forecast.upperP90 - forecast.anchorPrice) / forecast.anchorPrice) * 100}
                  format={fmtPct}
                  className="pos num"
                  flashClassName="is-small"
                  duration={360}
                />
              </div>
            </div>
          </section>

          <section className="fc-card" style={{ "--i": 1 } as CSSProperties} aria-label="รายละเอียด 4 โมเดลคณิตศาสตร์">
            <div className="fc-head">
              <span className="fc-title">น้ำหนักรวม 4 โมเดล</span>
            </div>
            <div className="fc-model-list">
              {forecast.models.map((m, i) => (
                <div key={m.key} className="fc-model-row" style={{ "--i": i } as CSSProperties}>
                  <span className="fc-model-name">
                    {m.nameTh}
                    <span className="fc-model-w">{m.weightPct}%</span>
                  </span>
                  <span className="fc-model-px">
                    {m.available ? (
                      <AnimatedPrice value={m.targetPrice} format={fmtPx} className="num" flashClassName="is-small" duration={360} />
                    ) : (
                      "ไม่พอ"
                    )}
                  </span>
                  <span className="fc-model-sub">{m.detailTh}</span>
                  <span className={`fc-model-chg ${m.changePct >= 0 ? "pos" : "neg"}`}>
                    {m.available ? (
                      <AnimatedPrice value={m.changePct} format={fmtPct} className="num" flashClassName="is-small" duration={360} />
                    ) : (
                      "-"
                    )}
                  </span>
                  <span className="fc-model-bar">
                    <WeightBar pct={m.weightPct} maxPct={maxWeight} index={i} />
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="fc-card" style={{ "--i": 2 } as CSSProperties} aria-label="ผลทดสอบย้อนหลังจริง">
            <div className="fc-head">
              <span className="fc-title">ผลทดสอบย้อนหลัง (ข้อมูลจริง)</span>
              <span className="fc-meta">
                {forecast.backtest ? `${forecast.backtest.sampleCount} รอบ` : "ข้อมูลยังไม่พอ"}
              </span>
            </div>
            {bt ? (
              <div className="fc-bt-grid">
                <div className="fc-bt-cell">
                  <span>ทายทิศทางถูก</span>
                  <AnimatedPrice
                    value={bt.directionHitRate}
                    format={(v) => `${v.toFixed(1)}%`}
                    className={`${bt.directionHitRate >= 52 ? "pos" : "neg"} num`}
                    flashClassName="is-small"
                    duration={360}
                  />
                  <AccuracyGauge
                    pct={bt.directionHitRate}
                    markerPct={52}
                    tone={bt.directionHitRate >= 52 ? "up" : "down"}
                    index={0}
                  />
                </div>
                <div className="fc-bt-cell">
                  <span>ราคาเข้ากรอบ P10–P90</span>
                  <AnimatedPrice
                    value={bt.bandCoverage80Pct}
                    format={(v) => `${v.toFixed(1)}%`}
                    className="num"
                    flashClassName="is-small"
                    duration={360}
                  />
                  <AccuracyGauge
                    pct={bt.bandCoverage80Pct}
                    markerPct={80}
                    tone={bt.bandCoverage80Pct >= 72 ? "up" : "flat"}
                    index={1}
                  />
                </div>
                <div className="fc-bt-cell">
                  <span>คลาดเคลื่อนเฉลี่ย</span>
                  <AnimatedPrice
                    value={bt.mapePct}
                    format={(v) => `${v.toFixed(2)}%`}
                    className="num"
                    flashClassName="is-small"
                    duration={360}
                  />
                  <AccuracyGauge
                    pct={(bt.mapePct / mapeScale) * 100}
                    markerPct={(bt.naiveMapePct / mapeScale) * 100}
                    tone={bt.mapePct <= bt.naiveMapePct ? "up" : "down"}
                    index={2}
                  />
                </div>
                <div className="fc-bt-cell">
                  <span>เทียบราคาคงเดิม</span>
                  <AnimatedPrice
                    value={bt.naiveMapePct}
                    format={(v) => `${v.toFixed(2)}%`}
                    className={`${bt.mapePct <= bt.naiveMapePct ? "pos" : "dim"} num`}
                    flashClassName="is-small"
                    duration={360}
                  />
                  <AccuracyGauge pct={(bt.naiveMapePct / mapeScale) * 100} tone="flat" index={3} />
                </div>
              </div>
            ) : (
              <div className="fc-meta">ต้องการแท่งเทียนอย่างน้อย 124 + {forecast.horizon} แท่งเพื่อทดสอบย้อนหลัง</div>
            )}
          </section>

          {forecast.topAnalogs.length > 0 && (
            <section className="fc-card" style={{ "--i": 3 } as CSSProperties} aria-label="ช่วงอดีตที่รูปทรงคล้ายกัน">
              <div className="fc-head">
                <span className="fc-title">ทรงกราฟอดีตที่คล้ายสุด (Top 3)</span>
              </div>
              {forecast.topAnalogs.map((a, idx) => (
                <div key={`${a.endTime}-${idx}`} className="fc-analog-item" style={{ "--i": idx } as CSSProperties}>
                  <span>
                    <b>#{idx + 1}</b> {bkkCrosshairTime(a.endTime)}
                  </span>
                  <span className="dim">เหมือน {a.similarityPct.toFixed(1)}%</span>
                  <b className={`mono ${a.outcomePct >= 0 ? "pos" : "neg"}`}>{fmtPct(a.outcomePct)}</b>
                </div>
              ))}
            </section>
          )}

          <p className="fc-disclaimer">{forecast.disclaimerTh}</p>
        </>
      ) : (
        <div className="fc-card">
          <span className="fc-meta">
            <span className="spin" aria-hidden="true" /> กำลังคำนวณแบบจำลองพยากรณ์ราคา…
          </span>
          <ShimmerRows count={6} />
        </div>
      )}
    </div>
  );
});

const SCANNER_ROW_HEIGHT = 25;
const SCANNER_OVERSCAN = 10;

const fmtShortPct = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;

const ScannerRow = memo(function ScannerRow({
  item,
  isActive,
  isFav,
  onSelectSymbol,
  onToggleFavorite,
}: {
  item: SymbolTickerItem;
  isActive: boolean;
  isFav: boolean;
  onSelectSymbol: (sym: string) => void;
  onToggleFavorite: (sym: string) => void;
}) {
  const buyCls = item.buyRatioPct >= 52 ? "pos" : item.buyRatioPct <= 48 ? "neg" : "dim";
  const heat = Math.min(1, Math.max(0.08, Math.abs(item.adviceScore) / 100));
  const hasFunding = typeof item.fundingRatePct === "number" && Number.isFinite(item.fundingRatePct);
  const fundCls = hasFunding
    ? item.fundingRatePct! < 0
      ? "pos"
      : item.fundingRatePct! >= 0.03
        ? "neg"
        : "dim"
    : "dim";
  return (
    <tr
      className={`sc-tr sc-tier-${item.adviceCode}${isActive ? " is-on" : ""}`}
      style={{ "--row-heat": heat.toFixed(2) } as CSSProperties}
      onClick={() => onSelectSymbol(item.symbol)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelectSymbol(item.symbol);
        }
      }}
    >
      <td title={`${item.symbol} — ${item.adviceReason}`}>
        <span className="sc-coin-cell">
          <button
            type="button"
            className={`sc-star-btn${isFav ? " is-fav" : ""}`}
            aria-label={isFav ? `นำดาวออกจาก ${item.coin}` : `ติดดาว ${item.coin}`}
            aria-pressed={isFav}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(item.symbol);
            }}
            title={isFav ? "นำออกจากรายการโปรด" : "เพิ่มในรายการโปรด"}
          >
            {isFav ? "★" : "☆"}
          </button>
          <span className="sc-coin-name">{item.coin}</span>
          {item.isSqueeze && (
            <span className="sc-sqz-tag" title="ความผันผวนบีบตัวแคบ">
              บีบ
            </span>
          )}
        </span>
      </td>
      <td>
        <SplitFlap value={formatCompactPx(item.lastPrice)} compact resetKey={item.symbol} />
      </td>
      <td className={item.change1hPct >= 0 ? "pos" : "neg"}>
        <SplitFlap value={fmtShortPct(item.change1hPct)} compact resetKey={item.symbol} />
      </td>
      <td className={item.priceChangePercent >= 0 ? "pos" : "neg"}>
        <SplitFlap value={fmtShortPct(item.priceChangePercent)} compact resetKey={item.symbol} />
      </td>
      <td className="dim">{item.range24hPct.toFixed(1)}%</td>
      <td>{formatVolume(item.quoteVolume)}</td>
      <td className={buyCls}>{item.buyRatioPct.toFixed(0)}%</td>
      <td
        className={fundCls}
        title={
          hasFunding && typeof item.dailyFundingPct === "number"
            ? `Funding/วัน: ${item.dailyFundingPct >= 0 ? "+" : ""}${item.dailyFundingPct.toFixed(3)}%`
            : undefined
        }
      >
        {hasFunding ? `${item.fundingRatePct! >= 0 ? "+" : ""}${item.fundingRatePct!.toFixed(4)}%` : "-"}
      </td>
      <td className="ta-c" title={item.adviceReason}>
        <span className={`sc-adv is-${item.adviceCode}`}>{item.adviceLabel}</span>
      </td>
    </tr>
  );
});

export const MarketScannerBody = memo(function MarketScannerBody({
  market,
  symbol,
  symbols,
  symbolsLoading,
  scannerFilter,
  onScannerFilterChange,
  scannerQuery,
  onScannerQueryChange,
  sortBy,
  sortDir,
  onSortChange,
  favorites,
  onToggleFavorite,
  recent,
  onSelectSymbol,
  onRefreshSymbols,
}: {
  market: WorkspaceMarket;
  symbol: string;
  symbols: readonly SymbolTickerItem[];
  symbolsLoading: boolean;
  scannerFilter: ScannerFilter;
  onScannerFilterChange: (f: ScannerFilter) => void;
  scannerQuery: string;
  onScannerQueryChange: (q: string) => void;
  sortBy: ScannerSortKey;
  sortDir: SortDir;
  onSortChange: (key: ScannerSortKey, dir: SortDir) => void;
  favorites: readonly string[];
  onToggleFavorite: (sym: string) => void;
  recent: readonly RecentCoinEntry[];
  onSelectSymbol: (sym: string) => void;
  onRefreshSymbols: () => void;
}) {
  const colResize = useResizableColumns({
    storageKey: "market_scanner_9col",
    columns: COL_DEFS,
    onHeaderRefresh: (colKey) => {
      const key = colKey as ScannerSortKey;
      if (sortBy === key) {
        onSortChange(key, sortDir === "desc" ? "asc" : "desc");
      } else {
        onSortChange(key, key === "coin" ? "asc" : "desc");
      }
      onRefreshSymbols();
    },
  });

  const favSet = useMemo(() => new Set(favorites.map((s) => s.toUpperCase())), [favorites]);
  const recentOrder = useMemo(() => {
    const map = new Map<string, number>();
    recent.forEach((r, idx) => map.set(r.symbol.toUpperCase(), idx));
    return map;
  }, [recent]);

  const squeezeCount = useMemo(() => symbols.filter((s) => Boolean(s.isSqueeze)).length, [symbols]);
  const negFundingCount = useMemo(
    () => symbols.filter((s) => typeof s.fundingRatePct === "number" && Number.isFinite(s.fundingRatePct) && s.fundingRatePct < 0).length,
    [symbols],
  );

  const filteredSymbols = useMemo(() => {
    let base = [...symbols];
    if (scannerFilter === "fav") {
      base = base.filter((s) => favSet.has(s.symbol));
    } else if (scannerFilter === "recent") {
      base = base.filter((s) => recentOrder.has(s.symbol));
    } else if (scannerFilter === "squeeze") {
      base = base.filter((s) => Boolean(s.isSqueeze));
    } else if (scannerFilter === "neg_funding" && market === "um_futures") {
      base = base.filter((s) => typeof s.fundingRatePct === "number" && Number.isFinite(s.fundingRatePct) && s.fundingRatePct < 0);
    }
    const q = scannerQuery.trim().toUpperCase();
    if (q) {
      base = base.filter((s) => s.coin.includes(q) || s.symbol.includes(q));
    }
    const mult = sortDir === "asc" ? 1 : -1;
    base.sort((a, b) => {
      if (sortBy === "coin") return mult * a.coin.localeCompare(b.coin);
      if (sortBy === "fundingRatePct") {
        const av = typeof a.fundingRatePct === "number" && Number.isFinite(a.fundingRatePct) ? a.fundingRatePct : null;
        const bv = typeof b.fundingRatePct === "number" && Number.isFinite(b.fundingRatePct) ? b.fundingRatePct : null;
        if (av === null && bv === null) return (b.quoteVolume ?? 0) - (a.quoteVolume ?? 0);
        if (av === null) return 1;
        if (bv === null) return -1;
        const diff = av - bv;
        if (diff !== 0) return mult * diff;
        return (b.quoteVolume ?? 0) - (a.quoteVolume ?? 0);
      }
      const diff = (a[sortBy] ?? 0) - (b[sortBy] ?? 0);
      if (diff !== 0) return mult * diff;
      return (b.quoteVolume ?? 0) - (a.quoteVolume ?? 0);
    });
    return base;
  }, [symbols, scannerFilter, market, favSet, recentOrder, scannerQuery, sortBy, sortDir]);

  const [scrollState, setScrollState] = useState<{ scrollTop: number; viewportHeight: number }>({
    scrollTop: 0,
    viewportHeight: 640,
  });

  useEffect(() => {
    const el = colResize.containerRef.current;
    if (!el) return;
    let rafId = 0;

    const measure = () => {
      rafId = 0;
      const nextTop = el.scrollTop;
      const nextHeight = Math.max(240, el.clientHeight || 640);
      setScrollState((cur) =>
        Math.abs(cur.scrollTop - nextTop) < 12 && Math.abs(cur.viewportHeight - nextHeight) < 12
          ? cur
          : { scrollTop: nextTop, viewportHeight: nextHeight },
      );
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(measure);
    };

    measure();
    el.addEventListener("scroll", onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(onScroll);
      ro.observe(el);
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, [colResize.containerRef, filteredSymbols.length]);

  useEffect(() => {
    const el = colResize.containerRef.current;
    if (el && el.scrollTop !== 0) {
      el.scrollTop = 0;
    }
    setScrollState((cur) => (cur.scrollTop === 0 ? cur : { ...cur, scrollTop: 0 }));
  }, [colResize.containerRef, scannerFilter, scannerQuery]);

  const rawStart = Math.max(0, Math.floor(scrollState.scrollTop / SCANNER_ROW_HEIGHT) - SCANNER_OVERSCAN);
  const startIdx = rawStart & ~1;
  const visibleCount = Math.ceil(scrollState.viewportHeight / SCANNER_ROW_HEIGHT) + SCANNER_OVERSCAN * 2 + 2;
  const endIdx = Math.min(filteredSymbols.length, startIdx + visibleCount);
  const visibleRows = filteredSymbols.slice(startIdx, endIdx);
  const topPad = startIdx * SCANNER_ROW_HEIGHT;
  const bottomPad = Math.max(0, (filteredSymbols.length - endIdx) * SCANNER_ROW_HEIGHT);

  const isAdviceSort = sortBy === "adviceScore";

  return (
    <div className="sc-pane">
      <div className="sc-top">
        <input
          type="search"
          className="jc-input"
          placeholder="ค้นหาเหรียญ เช่น BTC, ETH, SOL…"
          value={scannerQuery}
          onChange={(e) => onScannerQueryChange(e.target.value)}
          aria-label="ค้นหาเหรียญตลาด"
        />
        <span className="sc-count">
          {filteredSymbols.length.toLocaleString("en-US")} / {symbols.length.toLocaleString("en-US")}
        </span>
        <ResetColumnWidthsButton
          isCustomized={colResize.isCustomized}
          onReset={colResize.resetWidths}
        />
      </div>

      <div className="sc-filter-bar" role="group" aria-label="ตัวกรองและเรียงลำดับตารางเหรียญ">
        <button
          type="button"
          className={`sc-filter-chip${scannerFilter === "all" ? " is-on" : ""}`}
          onClick={() => onScannerFilterChange("all")}
        >
          ทั้งหมด
        </button>
        <button
          type="button"
          className={`sc-filter-chip${scannerFilter === "fav" ? " is-on" : ""}`}
          onClick={() => onScannerFilterChange("fav")}
        >
          ★ โปรด ({favSet.size})
        </button>
        <button
          type="button"
          className={`sc-filter-chip${scannerFilter === "recent" ? " is-on" : ""}`}
          onClick={() => onScannerFilterChange("recent")}
        >
          🕒 ล่าสุด ({recent.length})
        </button>
        <button
          type="button"
          className={`sc-filter-chip${scannerFilter === "squeeze" ? " is-on" : ""}`}
          onClick={() => onScannerFilterChange("squeeze")}
          title="เหรียญที่ความผันผวนบีบตัวแคบ เตรียมเลือกทาง"
        >
          บีบตัว ({squeezeCount})
        </button>
        {market === "um_futures" && (
          <button
            type="button"
            className={`sc-filter-chip${scannerFilter === "neg_funding" ? " is-on" : ""}`}
            onClick={() => onScannerFilterChange("neg_funding")}
            title="เหรียญสัญญาถาวรที่ Funding Rate ติดลบ (Short จ่าย Long)"
          >
            Funding ลบ ({negFundingCount})
          </button>
        )}
        <button
          type="button"
          className={`sc-filter-chip sc-ls-btn${isAdviceSort ? " is-on" : ""}`}
          onClick={() => {
            if (isAdviceSort) {
              onSortChange("adviceScore", sortDir === "desc" ? "asc" : "desc");
            } else {
              onSortChange("adviceScore", "desc");
            }
            onRefreshSymbols();
          }}
          title="จัดลำดับความน่าสนใจ ฝั่งซื้อแรง → ฝั่งขายแรง"
        >
          {isAdviceSort && sortDir === "asc" ? "🔴 น่าขาย → น่าซื้อ" : "🟢 น่าซื้อ → น่าขาย"}
        </button>
      </div>

      <div className="sc-wrap" ref={colResize.containerRef}>
        {symbolsLoading && symbols.length === 0 ? (
          <>
            <div className="fc-meta" style={{ padding: "10px 10px 0" }}>
              <span className="spin" aria-hidden="true" /> กำลังโหลดรายชื่อเหรียญตลาดสด…
            </div>
            <ShimmerRows count={12} />
          </>
        ) : filteredSymbols.length === 0 ? (
          <div className="fc-meta" style={{ padding: 12 }}>
            {scannerQuery
              ? `ไม่พบเหรียญที่ตรงกับ “${scannerQuery}”`
              : scannerFilter === "fav"
                ? "ยังไม่มีเหรียญติดดาว — กด ☆ หน้าชื่อเหรียญเพื่อเพิ่ม"
                : scannerFilter === "squeeze"
                  ? "ไม่พบเหรียญที่กำลังบีบตัวในขณะนี้"
                  : scannerFilter === "neg_funding"
                    ? "ไม่พบเหรียญที่ Funding ติดลบในขณะนี้"
                    : "ยังไม่มีประวัติการเลือกเหรียญ"}
          </div>
        ) : (
          <table className="sc-table" style={colResize.tableStyle} aria-label="ตารางสแกนตลาดเหรียญ">
            <colgroup>
              {COLUMNS.map((col) => (
                <col key={col.key} style={colResize.getColStyle(col.key)} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {COLUMNS.map((col, idx) => {
                  const active = sortBy === col.key;
                  const isLast = idx === COLUMNS.length - 1;
                  return (
                    <th key={col.key} title={col.title}>
                      <button
                        type="button"
                        className={`sc-th-btn${col.align === "left" ? " ta-l" : col.align === "center" ? " ta-c" : ""}${active ? " is-on" : ""}`}
                        onClick={() => colResize.handleHeaderClick(col.key)}
                        aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                      >
                        <span>{col.label}</span>
                        {active && (
                          <span className="sc-sort-arr" aria-hidden="true">
                            {sortDir === "desc" ? "▼" : "▲"}
                          </span>
                        )}
                      </button>
                      {!isLast && (
                        <ColumnResizeHandle
                          colKey={col.key}
                          isActive={colResize.activeKey === col.key}
                          onStartResize={colResize.startResize}
                          onResetColumn={colResize.resetColumnWidth}
                        />
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {topPad > 0 && (
                <>
                  <tr aria-hidden="true" style={{ height: topPad }}>
                    <td colSpan={COLUMNS.length} style={{ padding: 0, border: 0, height: topPad }} />
                  </tr>
                  <tr aria-hidden="true" style={{ display: "none" }} />
                </>
              )}
              {visibleRows.map((item) => (
                <ScannerRow
                  key={item.symbol}
                  item={item}
                  isActive={item.symbol === symbol}
                  isFav={favSet.has(item.symbol)}
                  onSelectSymbol={onSelectSymbol}
                  onToggleFavorite={onToggleFavorite}
                />
              ))}
              {bottomPad > 0 && (
                <tr aria-hidden="true" style={{ height: bottomPad }}>
                  <td colSpan={COLUMNS.length} style={{ padding: 0, border: 0, height: bottomPad }} />
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
});
