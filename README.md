# JChart — เทอร์มินัลกราฟคริปโตและพยากรณ์ราคาเชิงปริมาณ

> เว็บแอปวิเคราะห์กราฟคริปโตระดับ Quant Terminal (Futures / Spot / Alpha, **ค่าเริ่มต้นภาษาอังกฤษ + รองรับ 11 ภาษาหลักของนักเทรดคริปโตทั่วโลก รวมถึงภาษาไทย**) ครบทั้ง **แบ่งจอหลายกราฟ 1–16 ช่อง (52 รูปแบบ) ลากสลับตำแหน่งได้พร้อม FLIP Animation**, **โหมดเล่นซ้ำแท่งเทียนย้อนหลัง (Bar Replay + เลื่อนจอซ้ายอัตโนมัติ + Paper Trading Simulator)**, **ปรับขนาดตัวอักษรทั้งระบบ (`A-` / `100%` / `A+` `85%–132%`)**, พยากรณ์ราคา 4 โมเดล, Fibonacci อัตโนมัติ & วาดเอง A→B, CVD Divergence, Volume Profile (VPVR/POC), กล่องวางแผนไม้ Long/Short R:R ลากเส้นสด, Funding Rate + นาฬิกานับถอยหลัง, แถบสภาวะตลาดรวม & อนุพันธ์, แจ้งเตือนราคา, ตารางสแกน Heatmap และระบบแคช **L1 LRU + L2 Redis (`jchart-redis`)** รองรับผู้ใช้งานพร้อมกันจำนวนมาก

🌐 **ใช้งานจริง (Production Live):** [`https://chart.bcsmethai.com`](https://chart.bcsmethai.com)  
📦 **ซอร์สโค้ด (GitHub Repository):** [`https://github.com/jaturapornchai/jchart`](https://github.com/jaturapornchai/jchart)

---

## ภาพรวมหน้าจอจริง (Dark & Light Themes)

### โหมดมืด — Deep Obsidian + Champagne Gold (ค่าเริ่มต้นภาษาอังกฤษ, Fibo, VPVR, CVD, ปรับขนาดฟอนต์ `A-/100%/A+`)
![JChart Dark Mode Hero](assets/screenshots/01-hero-dark.png)

### โหมดสว่าง — Architectural Porcelain + Royal Sapphire (แสดงไอคอนเลย์เอาต์บนปุ่ม Split ชัดเจน)
![JChart Light Mode Hero](assets/screenshots/02-hero-light.png)

---

## คุณสมบัติและความสามารถทั้งหมด

### 1. แบ่งจอหลายกราฟ 1–16 ช่อง + ซิงค์ 5 แบบ + ลากสลับตำแหน่งพร้อม Animation
![JChart Multi-Chart Layout Menu](assets/screenshots/07-multichart-menu.png)
![JChart Multi-Chart Drag and Swap](assets/screenshots/08-multichart-grid.png)

- **52 รูปแบบเลย์เอาต์ (1–16 กราฟ)** ([`chartLayouts.ts`](src/lib/chartLayouts.ts), [`LayoutMenuPopover.tsx`](src/components/LayoutMenuPopover.tsx)):
  - จัดกลุ่มครบ `1` ถึง `16` กราฟ (ตารางสมมาตร, แถวตั้ง/นอน, กราฟหลักซ้าย/ขวา/บน/ล่าง และเลย์เอาต์ผสม) พร้อม **ไอคอนเวกเตอร์แสดงผังที่เลือกอยู่จริงบนปุ่ม Split/แบ่งจอ** และจำกัดขอบอัตโนมัติไม่ให้เมนูหลุดจอบนทุกความกว้าง ([`usePopoverClamp.ts`](src/components/usePopoverClamp.ts))
- **ซิงค์ข้ามกราฟ 5 โหมด** ([`MultiChartGrid.tsx`](src/components/MultiChartGrid.tsx)):
  - **`Symbol` (สัญลักษณ์)**, **`Interval` (ช่วงเวลา)**, **`Crosshair` (เคอร์เซอร์ร่วมเวลา)**, **`Time` (คลิกกระโดดเวลาพร้อมกัน)** และ **`Date range` (ซูม/เลื่อนช่วงวันที่พร้อมกัน)** พร้อม Queue ดึงข้อมูลสูงสุด 4 คิวรีพร้อมกัน + Live Ticker Overlay ทุกช่อง
- **ลากสลับตำแหน่งอิสระ + FLIP Animation**:
  - กดจับที่แถบหัวหรือไอคอนจุดลาก (6 จุด) ของกราฟใดก็ได้แล้วลากไปวางบนกราฟอื่น จะเห็นการ์ดลอย 60 FPS พร้อมกรอบเป้า `"Drop to swap"` และ **สลับช่องด้วย FLIP Spring Animation โดยไม่สร้าง/โหลด Canvas ซ้ำ (Zero Canvas Teardown)**

### 2. โหมดเล่นซ้ำย้อนหลัง (Bar Replay) + เลื่อนจอซ้ายอัตโนมัติ + Paper Trade Simulator
![JChart Bar Replay Mode](assets/screenshots/09-bar-replay.png)

- **ตัดกราฟย้อนหลัง & Zero Look-Ahead** ([`barReplay.ts`](src/lib/barReplay.ts), [`replayOverlayPrimitive.ts`](src/lib/replayOverlayPrimitive.ts)):
  - คลิก `Replay` / `เล่นซ้ำ` แล้วเลื่อนเมาส์เลือกจุดตัดในอดีต ตัวชี้วัด (EMA, LRC, RSI, CVD, Breakout/Divergence) จะคำนวณเฉพาะแท่งถึงจุดที่เล่นจริงเท่านั้นโดยไม่แอบดูอนาคต
- **เลื่อนจอไปด้านซ้ายอัตโนมัติระหว่าง Play/Step** (`calcReplayVisibleRange`):
  - เมื่อกด `▶ Play` (`0.5x`–`10x`) หรือกดทีละแท่ง `⏭` กรอบเวลาบนกราฟจะขยับตามอัตโนมัติให้แท่งล่าสุดไม่หลุดขอบขวาและเห็นแท่งใหม่โผล่ต่อเนื่องทางขวาอย่างเป็นธรรมชาติ
- **จำลองเปิดไม้ (`Buy Long` / `Sell Short` / `Close` / `Equity`)** ([`ReplayBar.tsx`](src/components/ReplayBar.tsx)):
  - คำนวณ PnL และ Balance ด้วย `BigInt` (`minor-unit`), วาดลูกศรเข้า-ออกบนแท่งเทียน, แสดง Win Rate และแถบควบคุมลากย้ายตำแหน่งได้อิสระ

### 3. รองรับ 11 ภาษายอดนิยมของนักเทรดคริปโต (English Default + ไทย + 9 ภาษาทางเลือก)
![JChart 11 Languages Switcher](assets/screenshots/10-multilang-en.png)

- **ค่าเริ่มต้นภาษาอังกฤษ (`en`) พร้อมสลับ 11 ภาษาทันทีแบบ Zero Hydration Warning** ([`i18n.ts`](src/lib/i18n.ts), [`LanguageProvider.tsx`](src/components/LanguageProvider.tsx), [`LanguageSwitcher.tsx`](src/components/LanguageSwitcher.tsx)):
  - **ภาษาหลัก (`Main Languages`)**: **English (`EN` — Default)** และ **ไทย (`TH`)**
  - **ภาษาทางเลือกยอดนิยมของนักเทรดคริปโตทั่วโลก (`Other Languages`)**: 简体中文 (`ZH`), Español (`ES`), Português (`PT`), हिन्दी (`HI`), Русский (`RU`), 한국어 (`KO`), 日本語 (`JA`), Türkçe (`TR`), Tiếng Việt (`VI`)
  - ครอบคลุมทุกปุ่ม หัวคอลัมน์ แผงพยากรณ์ 4 โมเดล กราฟหลายช่อง แกนเวลา/Crosshair (`Asia/Bangkok UTC+7`) และข้อความบน Canvas Primitives พร้อมบันทึกใน `localStorage` (`jc_lang`)

### 4. ปรับขนาดฟอนต์ทั้งระบบทันที (`A-` / `100%` / `A+`) & ตัวเลขป้ายสนามบิน Zero-Layout-Shift
![JChart Global Font Scaling](assets/screenshots/11-font-scale.png)

- **ปรับขนาดฟอนต์ทั้งหน้า + กราฟ Canvas + ป้าย Overlay** ([`fontScale.ts`](src/lib/fontScale.ts), [`FontSizeControl.tsx`](src/components/FontSizeControl.tsx)):
  - รองรับ 7 ระดับ **`85% / 92% / 100% (Default) / 108% / 116% / 124% / 132%`** ด้วย CSS `rem` ทั้งไฟล์ [`globals.css`](src/app/globals.css) + ปรับขนาดฟอนต์ของกราฟหลัก กราฟแบ่งจอ และ Canvas 2D ทันที โดยไม่ทำให้พิกัดเมาส์บนกราฟเพี้ยน
- **Split-Flap ("ป้ายสนามบิน") Zero-Layout-Shift** ([`splitFlap.ts`](src/lib/splitFlap.ts), [`MotionWidgets.tsx`](src/components/MotionWidgets.tsx)):
  - แยกความแตกต่างรายหลักด้วย `BigInt` เฟรมแบบ Out-of-Flow (`width: 1ch`, `tabular-nums`) ทำให้หัวบาร์นิ่ง **`0px` Shift** ขณะราคาขยับและปลด `.flap` กลับเป็นตัวอักษรปกติทันทีเมื่อหยุดพลิก

### 5. กราฟวิเคราะห์ขั้นสูง & Canvas Primitives ลื่นระดับ 60 FPS
- **Fibonacci Retracement & Extension (`Fibo`)** ([`fibonacci.ts`](src/lib/fibonacci.ts), [`fiboOverlayPrimitive.ts`](src/lib/fiboOverlayPrimitive.ts)):
  - **Auto Swing High/Low** (`Auto / 50 / 100 / 150 / 200` แท่ง) ครบทุกระดับ `0%–100%` + Extension `127.2%`, `161.8%` พร้อม **แถบสีโซน Golden Pocket** และโหมด **วาดเอง A→B** ลื่นตามเมาส์แบบเรียลไทม์
- **CVD & Divergence (`CVD`)** ([`cryptoIndicators.ts`](src/lib/cryptoIndicators.ts)): ใช้ `taker_buy_base_volume` จริงเป็น Pane ที่ 4 พร้อมสัญญาณ `CVD+` / `CVD-`
- **Volume Profile (`VPVR` + `POC` / Value Area)** ([`vpvrPrimitive.ts`](src/lib/vpvrPrimitive.ts)): แท่งวอลุ่มแนวนอนแยกฝั่งซื้อ/ขายบนกราฟราคา
- **กล่องวางแผนไม้ (`R:R trade plan`)** ([`riskPlannerPrimitive.ts`](src/lib/riskPlannerPrimitive.ts), [`RiskPlannerPopover.tsx`](src/components/RiskPlannerPopover.tsx)): ลากเส้น `Entry / SL / TP` บนกราฟได้ตรง คำนวณ `Liq / Risk$ / Profit$ / ROI` และ **กดลากย้ายหน้าต่างอิสระทั่วจอ**

### 6. ข้อมูลอนุพันธ์ สภาวะตลาดรวม แจ้งเตือน & พยากรณ์ราคา 4 โมเดล
![JChart 4-Model Ensemble Forecast](assets/screenshots/03-forecast-4models.png)
![JChart Market Scanner Heatmap](assets/screenshots/04-market-heatmap.png)

- **Funding Rate + นับถอยหลังปิดแท่ง & Market Regime + Derivatives Strip** ([`derivativesFeed.ts`](src/lib/derivativesFeed.ts), [`CryptoTopWidgets.tsx`](src/components/CryptoTopWidgets.tsx)): แสดง `OI`, `OI 1H/24H`, `L/S`, `Top L/S`, `Basis %`, สัดส่วนเหรียญบวกทั้งตลาด (`Breadth %`) และแจ้งเตือนราคา Web Audio ([`priceAlerts.ts`](src/lib/priceAlerts.ts), [`AlertsDrawer.tsx`](src/components/AlertsDrawer.tsx))
- **พยากรณ์ 4 โมเดลใน Log-Price Space ($\ln C$)** ([`forecast.ts`](src/lib/forecast.ts)): Pattern Matching (`35%`), Damped Holt (`25%`), LRC Mean Reversion (`25%`) และ Market Regime Momentum (`15%`) พร้อมแถบ `P10–P90` และ **Walk-Forward Backtest 16 รอบ**
- **สลับ 3 ตลาด (`Futures / Spot / Alpha`) + ตารางสแกน Heatmap 9 คอลัมน์**: รองรับชื่อคู่เหรียญ CJK (เช่น `牛来USDT`) และ `ALPHA_*USDT`, ฟิลเตอร์ `Squeeze` / `Neg. funding`, และตัวนับผู้ใช้งานวันนี้ไม่นับซ้ำ ([`visitorCounter.ts`](src/lib/visitorCounter.ts))

### 7. แผงหน้าต่างยึดขอบ/ลอยอิสระ & Zero-Stale-Cache Deploy
![JChart Dockable and Floating Panels](assets/screenshots/05-dock-floating.png)
![JChart Quick Coin Switcher and Picker](assets/screenshots/06-quick-switcher-picker.png)

- **จัดวางแผงอิสระ** ([`DockPanelFrame.tsx`](src/components/DockPanelFrame.tsx), [`workspaceState.ts`](src/lib/workspaceState.ts)): `Single / 2 columns / Stack` ลากยึดขอบหรือลอยอิสระพร้อมปุ่ม Reset
- **Zero-Stale-Cache & Auto Performance Tier** ([`perfTier.ts`](src/lib/perfTier.ts)): Dynamic entry `/` + `ASSET_RECOVERY_BOOT` กู้คืน chunk หลัง Deploy อัตโนมัติ

---

## สถาปัตยกรรมระบบ L1 LRU + L2 Redis (`jchart-redis`) + Origin Cache

```mermaid
flowchart LR
  CH[("ClickHouse\naltcoin.ohlcv (15m Base + taker_buy_base_volume)")] -->|"SQL Rollup 15m/1H/4H/1D\n(um_futures / spot / alpha)"| WARM["Server Pre-Warmer\n(instrumentation.ts + serverPrewarm.ts)"]
  PUB["Public Derivatives Feed\n(Funding, OI, L/S Ratio)"] --> DF["derivativesFeed.ts\n(L1 SWR + L2 Redis)"]

  subgraph L2["Redis L2 Shared Cache (jchart-redis :6380)"]
    RED[("Redis 7 Alpine (256MB Allkeys-LRU)\njc:kl | jc:fc | jc:bt | jc:sym | jc:deriv | jc:regime\n+ 300ms Timeout + 15s Fail-Open Circuit Breaker")]
  end

  WARM --> KCACHE["L1 KlineLruCache + Sub-Slice"]
  WARM --> SCACHE["L1 SymbolsSnapshot + ETag"]
  KCACHE <-->|"L1 MISS → L2-REDIS → ORIGIN"| RED
  FCACHE["L1 ForecastLruCache + Backtest"] <-->|"Reuse on Restart / Concurrent Users"| RED
  SCACHE <--> RED
  DF <--> RED

  KCACHE --> API["API Routes\n/api/klines · /forecast · /symbols · /derivatives · /regime\n(Header: X-JChart-Cache-Tier: L1 | L2-REDIS | ORIGIN)"]
  FCACHE --> API
  SCACHE --> API
  API --> UI["JChart Terminal\n(1–16 Multi-Chart FLIP · Bar Replay · 11 Locales · Rem Font Scale)"]
```

### ตารางอายุแคช L1 + L2 Redis (`src/lib/*`)

| ประเภทข้อมูล | L1 Fresh (`HIT`) | L1 Stale / SWR | L2 Redis TTL (`jc:*:v1`) | หมายเหตุ |
| :--- | :---: | :---: | :---: | :--- |
| แท่งล่าสุด **`15m` / `1h` / `4h` / `1d`** | 10s / 15s / 25s / 40s | 3m / 5m / 10m / 15m | `180s` / `300s` / `600s` / `900s` | คืนค่าผ่าน L2 Redis ทันทีแม้เพิ่งรีสตาร์ต Container |
| ข้อมูลอดีต **`before=<ts>`** | 30 นาที | 2 ชั่วโมง | `7200s` (2 ชม.) | `Cache-Control: public, s-maxage=3600` |
| ผลพยากรณ์ **`ForecastLruCache`** | ตลอดอายุ `(barTime, close)` | Backtest คีย์ `closedTime` | `120s` (Forecast) / `900s` (Backtest) | แชร์ผลคำนวณ Ensemble ข้ามผู้ใช้จำนวนมาก |
| รายชื่อตลาด **`/api/symbols`** | 3 วินาที (Base 30s) | 10 นาที | `300s` | `ETag`/`304` + รวม Bulk Funding + Live Ticker Overlay |
| อนุพันธ์ **`/api/derivatives`** & **Regime** | Bulk 15s / Symbol 20s / Regime 30s | 3–5 นาที | `180s` (Bulk) / `60s` (Sym) / `300s` (Regime) | Fail-open 300ms timeout + 15s Circuit Breaker |

---

## การสะสมข้อมูลแท่งเทียนด้วย ClickHouse

```sql
CREATE DATABASE IF NOT EXISTS altcoin;

CREATE TABLE IF NOT EXISTS altcoin.ohlcv
(
    `exchange`               String DEFAULT 'binance',
    `market`                 LowCardinality(String),
    `symbol`                 LowCardinality(String),
    `interval`               LowCardinality(String),
    `open_time`              DateTime64(3, 'UTC'),
    `close_time`             DateTime64(3, 'UTC'),
    `open`                   Decimal(38, 18),
    `high`                   Decimal(38, 18),
    `low`                    Decimal(38, 18),
    `close`                  Decimal(38, 18),
    `volume`                 Decimal(38, 18),
    `quote_volume`           Nullable(Decimal(38, 18)),
    `trade_count`            Nullable(UInt64),
    `taker_buy_base_volume`  Nullable(Decimal(38, 18)),
    `taker_buy_quote_volume` Nullable(Decimal(38, 18)),
    `ingested_at`            DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ingested_at)
PARTITION BY toYYYYMM(open_time)
ORDER BY (market, interval, symbol, open_time)
SETTINGS index_granularity = 8192;
```

- **เก็บแค่ `interval = '15m'`**: [`src/lib/clickhouse.ts`](src/lib/clickhouse.ts) Roll Up เป็น `1h`, `4h`, `1d` ด้วย `argMin/max/min/argMax/sum` และใช้ `taker_buy_base_volume` สำหรับ CVD + `taker_buy_quote_volume` สำหรับคอลัมน์แรงซื้อ `Buy%`

---

## โครงสร้างโปรเจกต์

```text
jchart/
├── Dockerfile                          # Multi-stage Next.js standalone image
├── docker-compose.yml                  # jchart + jchart-redis (Redis 7 Alpine 127.0.0.1:6380)
├── deploy/deploy.sh                    # Tar-over-SSH deploy script สำหรับ Production Host
├── src/
│   ├── instrumentation.ts              # บูต Server Pre-Warmer อัตโนมัติ
│   ├── app/
│   │   ├── layout.tsx                  # SEO/Metadata, THEME_BOOT, LANG_BOOT, FONT_BOOT, ASSET_RECOVERY
│   │   ├── page.tsx                    # Dynamic entry route + <LanguageProvider>
│   │   ├── globals.css                 # Full-rem scaling + Obsidian/Porcelain + FLIP Drag + Zero-Shift SplitFlap
│   │   └── api/
│   │       ├── klines/route.ts         # GET /api/klines (L1/L2-REDIS + takerBuyVolume + forecast)
│   │       ├── forecast/route.ts       # GET /api/forecast (L1/L2-REDIS 4 โมเดล + Backtest)
│   │       ├── symbols/route.ts        # GET /api/symbols (Futures/Spot/Alpha + Squeeze + Funding)
│   │       ├── derivatives/route.ts    # GET /api/derivatives (Bulk Funding, OI, L/S Ratio, Basis)
│   │       ├── live-prices/route.ts    # GET /api/live-prices (Real-time futures price stream snapshot)
│   │       ├── regime/route.ts         # GET /api/regime (BTC Trend Regime + Market Breadth %)
│   │       └── visitors/route.ts       # GET/POST /api/visitors (ตัวนับผู้เข้าชมวันนี้แบบไม่นับซ้ำ)
│   ├── components/
│   │   ├── TradingForecastApp.tsx      # เทอร์มินัลหลัก (4-Pane Chart, Multi-Chart, Replay, Alerts)
│   │   ├── MultiChartGrid.tsx          # ตาราง 1–16 กราฟ ซิงค์ 5 แบบ & Pointer Drag-to-Swap FLIP
│   │   ├── LayoutMenuPopover.tsx       # เมนู 52 รูปแบบเลย์เอาต์ + ไอคอนเวกเตอร์ + สวิตช์ซิงค์ 5 แบบ
│   │   ├── ReplayBar.tsx               # แถบควบคุม Bar Replay + Scrubbing + Paper Trade Simulator
│   │   ├── LanguageProvider.tsx        # React Context สำหรับ 11 ภาษา (Default: EN, zero hydration warning)
│   │   ├── LanguageSwitcher.tsx        # เมนูสลับ 11 ภาษาบน Header
│   │   ├── FontSizeControl.tsx         # ปุ่ม A- / 100% / A+ ปรับขนาดตัวอักษรทั้งเว็บ & กราฟทันที
│   │   ├── ForecastPanel.tsx           # แผงพยากรณ์ 4 โมเดล & ตารางสแกนตลาด 9 คอลัมน์ Heatmap
│   │   ├── CryptoTopWidgets.tsx        # นับถอยหลังปิดแท่ง/Funding, Regime Strip, Derivatives Strip
│   │   ├── RiskPlannerPopover.tsx      # หน้าต่างวางแผนความเสี่ยง R:R ลากย้ายอิสระทั่วหน้าจอ
│   │   ├── AlertsDrawer.tsx            # หน้าต่างตั้ง/จัดการแจ้งเตือนราคา
│   │   ├── DockPanelFrame.tsx          # กรอบแผงหน้าต่างยึดขอบ/ลอยอิสระ
│   │   ├── usePopoverClamp.ts          # Hook ยึดขอบหน้าจออัตโนมัติสำหรับ Popover/Dropdown
│   │   ├── ResizableTable.tsx          # ตารางปรับความกว้างคอลัมน์เป็น % เต็ม 100%
│   │   ├── MotionWidgets.tsx           # Split-Flap Zero-Shift, AnimatedPrice, Emblem, Radar
│   │   └── ThemeToggle.tsx             # ปุ่มสลับโหมด มืด / สว่าง
│   └── lib/
│       ├── clickhouse.ts               # Parameterized SQL Builder (multi-market) & Symbol Parser
│       ├── redisCache.ts               # Fail-open Redis L2 client + 300ms timeout + 15s circuit breaker
│       ├── klineCache.ts / klineFeed.ts
│       ├── symbolsFeed.ts / serverPrewarm.ts
│       ├── derivativesFeed.ts          # Funding, OI, L/S Ratio, Market Regime
│       ├── liveTickerOverlay.ts        # Live tick + 24h overlay บนแท่งเทียนและรายการตลาด
│       ├── forecast.ts / forecastCache.ts
│       ├── chartLayouts.ts             # 52 Presets (1–16 กราฟ), Slot Allocation & swapChartSlots
│       ├── barReplay.ts                # Paper Trade BigInt PnL math & calcReplayVisibleRange
│       ├── replayOverlayPrimitive.ts   # Canvas Primitive เส้นตัดอดีตแบบ Realtime
│       ├── i18n.ts                     # Dictionary 11 ภาษา (EN Default / TH / ZH / ES / PT / HI / RU / KO / JA / TR / VI)
│       ├── fontScale.ts                # สเกลฟอนต์ 85%–132% ซิงค์ CSS & Canvas
│       ├── indicators.ts               # SMA, EMA, RSI, ATR, LRC, Breakouts, Divergences
│       ├── fibonacci.ts                # Auto/Manual Swing, Levels, BuildFiboBands
│       ├── fiboOverlayPrimitive.ts     # Canvas Primitive แถบสี Fibo + แอนิเมชันวาดตามเมาส์ A→B
│       ├── cryptoIndicators.ts         # CVD (+Divergence), Volume Profile (VPVR/POC), Risk Plan Math
│       ├── vpvrPrimitive.ts            # Canvas Primitive แสดง Volume Profile + POC
│       ├── riskPlannerPrimitive.ts     # Canvas Primitive โซนกำไร/ขาดทุน + ลาก Entry/SL/TP
│       ├── priceAlerts.ts              # Alert CRUD, Evaluator, Web Audio Chime, Notification
│       ├── splitFlap.ts                # Decimal-aligned split-flap diff engine (BigInt)
│       ├── visitorCounter.ts           # Deduplicated daily visitor counter (UTC+7)
│       └── perfTier.ts / colwidths.ts / workspaceState.ts
├── tests/                              # 91 Unit Tests (Node native test runner)
├── assets/screenshots/                 # 11 ภาพหน้าจอจริงประกอบ README
└── .env.example                        # ตัวอย่างตัวแปรสภาพแวดล้อม (ไม่มีค่าลับ)
```

---

## การติดตั้ง ใช้งาน และ Deploy

### 1. ตั้งค่า Environment บนเครื่องพัฒนา
```bash
npm install
cp .env.example .env.local
```

กำหนดค่า ClickHouse และ Redis (ถ้ามี) ใน `.env.local` (ถูกกันไว้ใน `.gitignore` แล้ว):
```env
CLICKHOUSE_HOST=127.0.0.1
CLICKHOUSE_PORT=8123
CLICKHOUSE_USER=default
CLICKHOUSE_PASSWORD=change-me
CLICKHOUSE_DATABASE=altcoin
# Optional local L2 cache (Docker Compose enables redis://127.0.0.1:6380 automatically)
# REDIS_URL=redis://127.0.0.1:6380
```

### 2. ตรวจสอบโค้ด ทดสอบ และ Build
```bash
npm run typecheck
npm test          # รันครบทั้ง 91 unit tests
npm run build
```

### 3. รันบน Production ด้วย Docker Compose (`jchart` + `jchart-redis`)
```bash
docker compose up -d --build
# หรือแพ็กซอร์สจากเครื่องพัฒนาไป Deploy บนเซิร์ฟเวอร์เป้าหมายผ่าน SSH:
bash deploy/deploy.sh
```

---

## ข้อความชี้แจง

ข้อมูล ตัวเลขพยากรณ์ คะแนนจัดอันดับ ข้อมูลอนุพันธ์ และสัญญาณทางเทคนิคทั้งหมดใน **JChart** คำนวณจากแบบจำลองเชิงปริมาณเพื่อ **การศึกษาและการวิเคราะห์ข้อมูลย้อนหลังเท่านั้น** ไม่ใช่คำแนะนำการลงทุนหรือการชี้ชวนซื้อขายสินทรัพย์ดิจิทัล
