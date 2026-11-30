"use client";

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { ForecastResult } from "@/lib/forecast";
import {
  bkkCrosshairTime,
  formatChartPrice,
  formatHorizonDurationTh,
  formatVolume,
} from "@/lib/indicators";
import type { RecentCoinEntry, ScannerFilter, ScannerSortKey, SortDir } from "@/lib/workspaceState";
import {
  AccuracyGauge,
  AnimatedPrice,
  ConfidenceRing,
  ForecastSpark,
  PriceSpectrum,
  ShimmerRows,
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
  { key: "coin", label: "เหรียญ", defaultWidth: 16, minPx: 74, align: "left", title: "ชื่อเหรียญ (USDT สัญญาถาวร) — กด ★ เพื่อติดดาว" },
  { key: "lastPrice", label: "ราคา", defaultWidth: 13, minPx: 62, title: "ราคาล่าสุด" },
  { key: "change1hPct", label: "1H%", defaultWidth: 10, minPx: 48, title: "เปลี่ยนแปลงราคา 1 ชั่วโมงล่าสุด" },
  { key: "priceChangePercent", label: "24H%", defaultWidth: 11, minPx: 50, title: "เปลี่ยนแปลงราคา 24 ชั่วโมง" },
  { key: "range24hPct", label: "แกว่ง%", defaultWidth: 10, minPx: 46, title: "ช่วงสูงสุด-ต่ำสุด รอบ 24 ชั่วโมง (%)" },
  { key: "quoteVolume", label: "วอลุ่ม", defaultWidth: 12, minPx: 52, title: "มูลค่าซื้อขาย 24 ชม. (USDT)" },
  { key: "buyRatioPct", label: "ซื้อ%", defaultWidth: 10, minPx: 44, title: "สัดส่วนแรงซื้อฝั่งรับ 24 ชม. (%)" },
  { key: "adviceScore", label: "คำแนะนำ", defaultWidth: 18, minPx: 76, align: "center", title: "เรียงความน่าสนใจ ฝั่งซื้อ → ฝั่งขาย (เพื่อการศึกษาเท่านั้น)" },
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

export const MarketScannerBody = memo(function MarketScannerBody({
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
  const prevTickMapRef = useRef<Map<string, { lastPrice: number; change1hPct: number; priceChangePercent: number }>>(new Map());
  const [tickPulse, setTickPulse] = useState<{
    gen: number;
    diffs: Map<string, { px?: "up" | "down"; c1h?: "up" | "down"; c24h?: "up" | "down" }>;
  }>({ gen: 0, diffs: new Map() });

  useEffect(() => {
    if (symbols.length === 0) return;
    const prevMap = prevTickMapRef.current;
    const diffs = new Map<string, { px?: "up" | "down"; c1h?: "up" | "down"; c24h?: "up" | "down" }>();
    const nextMap = new Map<string, { lastPrice: number; change1hPct: number; priceChangePercent: number }>();

    for (const s of symbols) {
      nextMap.set(s.symbol, {
        lastPrice: s.lastPrice,
        change1hPct: s.change1hPct,
        priceChangePercent: s.priceChangePercent,
      });
      const prev = prevMap.get(s.symbol);
      if (!prev) continue;
      const d: { px?: "up" | "down"; c1h?: "up" | "down"; c24h?: "up" | "down" } = {};
      if (s.lastPrice !== prev.lastPrice) d.px = s.lastPrice > prev.lastPrice ? "up" : "down";
      if (s.change1hPct !== prev.change1hPct) d.c1h = s.change1hPct > prev.change1hPct ? "up" : "down";
      if (s.priceChangePercent !== prev.priceChangePercent) {
        d.c24h = s.priceChangePercent > prev.priceChangePercent ? "up" : "down";
      }
      if (d.px || d.c1h || d.c24h) diffs.set(s.symbol, d);
    }

    prevTickMapRef.current = nextMap;
    if (diffs.size > 0) {
      setTickPulse((cur) => ({ gen: cur.gen + 1, diffs }));
    }
  }, [symbols]);

  const colResize = useResizableColumns({
    storageKey: "market_scanner_8col",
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

  const filteredSymbols = useMemo(() => {
    let base = [...symbols];
    if (scannerFilter === "fav") {
      base = base.filter((s) => favSet.has(s.symbol));
    } else if (scannerFilter === "recent") {
      base = base.filter((s) => recentOrder.has(s.symbol));
    }
    const q = scannerQuery.trim().toUpperCase();
    if (q) {
      base = base.filter((s) => s.coin.includes(q) || s.symbol.includes(q));
    }
    const mult = sortDir === "asc" ? 1 : -1;
    base.sort((a, b) => {
      if (sortBy === "coin") return mult * a.coin.localeCompare(b.coin);
      const diff = (a[sortBy] ?? 0) - (b[sortBy] ?? 0);
      if (diff !== 0) return mult * diff;
      return (b.quoteVolume ?? 0) - (a.quoteVolume ?? 0);
    });
    return base;
  }, [symbols, scannerFilter, favSet, recentOrder, scannerQuery, sortBy, sortDir]);

  const fmtShortPct = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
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
              {filteredSymbols.map((item) => {
                const buyCls = item.buyRatioPct >= 52 ? "pos" : item.buyRatioPct <= 48 ? "neg" : "dim";
                const isFav = favSet.has(item.symbol);
                const heat = Math.min(1, Math.max(0.08, Math.abs(item.adviceScore) / 100));
                const td = tickPulse.diffs.get(item.symbol);
                return (
                  <tr
                    key={item.symbol}
                    className={`sc-tr sc-tier-${item.adviceCode}${item.symbol === symbol ? " is-on" : ""}`}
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
                      </span>
                    </td>
                    <td>
                      <span
                        key={td?.px ? `px-${tickPulse.gen}-${td.px}` : "px"}
                        className={td?.px ? `sc-tick sc-tick-${td.px}` : undefined}
                      >
                        {formatCompactPx(item.lastPrice)}
                      </span>
                    </td>
                    <td className={item.change1hPct >= 0 ? "pos" : "neg"}>
                      <span
                        key={td?.c1h ? `c1h-${tickPulse.gen}-${td.c1h}` : "c1h"}
                        className={td?.c1h ? `sc-tick sc-tick-${td.c1h}` : undefined}
                      >
                        {fmtShortPct(item.change1hPct)}
                      </span>
                    </td>
                    <td className={item.priceChangePercent >= 0 ? "pos" : "neg"}>
                      <span
                        key={td?.c24h ? `c24h-${tickPulse.gen}-${td.c24h}` : "c24h"}
                        className={td?.c24h ? `sc-tick sc-tick-${td.c24h}` : undefined}
                      >
                        {fmtShortPct(item.priceChangePercent)}
                      </span>
                    </td>
                    <td className="dim">{item.range24hPct.toFixed(1)}%</td>
                    <td>{formatVolume(item.quoteVolume)}</td>
                    <td className={buyCls}>{item.buyRatioPct.toFixed(0)}%</td>
                    <td className="ta-c" title={item.adviceReason}>
                      <span className={`sc-adv is-${item.adviceCode}`}>{item.adviceLabel}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
});
