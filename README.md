# JChart — เทอร์มินัลกราฟคริปโตและพยากรณ์ราคาเชิงปริมาณ

> เว็บแอปวิเคราะห์กราฟคริปโตครบวงจร (Futures / Spot / Alpha, ภาษาไทยเป็นหลัก) พร้อมระบบพยากรณ์ราคา 4 โมเดล, Fibonacci อัตโนมัติ & วาดเองแบบเรียลไทม์, CVD Divergence, Volume Profile (VPVR/POC), กล่องวางแผนไม้ Long/Short R:R ลากเส้นสด, Funding Rate + นาฬิกานับถอยหลัง, แถบสภาวะตลาดรวม & อนุพันธ์, แจ้งเตือนราคา, ตารางสแกนตลาด Heatmap และแคชความเร็วสูงสำหรับผู้ใช้งานพร้อมกันจำนวนมาก

🌐 **ใช้งานจริง (Production Live):** [`https://chart.bcsmethai.com`](https://chart.bcsmethai.com)  
📦 **ซอร์สโค้ด (GitHub Repository):** [`https://github.com/jaturapornchai/jchart`](https://github.com/jaturapornchai/jchart)

---

## ภาพรวมหน้าจอจริง (Dark & Light Themes)

### โหมดมืด — Deep Obsidian + Champagne Gold (กราฟหลายช่อง + VPVR + Fibo + วางแผนไม้ R:R + CVD)
![JChart Dark Mode Hero](assets/screenshots/01-hero-dark.png)

### โหมดสว่าง — Architectural Porcelain + Royal Sapphire (สลับดูตารางสแกนตลาดและพยากรณ์ราคาเต็มความสูง)
![JChart Light Mode Hero](assets/screenshots/02-hero-light.png)

---

## คุณสมบัติและความสามารถทั้งหมด

### 1. กราฟวิเคราะห์ขั้นสูง & Canvas Primitives ลื่นระดับ 60 FPS
- **Fibonacci Retracement & Extension (`Fibo`)** ([`fibonacci.ts`](src/lib/fibonacci.ts), [`fiboOverlayPrimitive.ts`](src/lib/fiboOverlayPrimitive.ts)):
  - **Auto Swing High/Low** พร้อมตัวเลือกย้อนหลัง `อัตโนมัติ / 50 / 100 / 150 / 200` แท่ง ครบทุกระดับ `0%`, `23.6%`, `38.2%`, `50.0%`, `61.8%` (Golden Ratio), `78.6%`, `100%` และเปิด/ปิด Extension `127.2%`, `161.8%` (`Ext`)
  - **แถบสีพื้นหลังโซน Fibonacci (`แถบสี`)**: วาดแถบสีโปร่งแสงหลังแท่งเทียนแยกทุกโซนพร้อมไล่เฉด Golden Pocket (`50%–61.8%`) ทั้งโหมดมืดและสว่าง
  - **วาดเอง A → B พร้อมแอนิเมชันเรียลไทม์**: คลิกวางจุดเริ่มต้น A แล้วเลื่อนเมาส์หาจุด B จะวาดแถบสี เส้นระดับราคา ป้ายราคา และเส้นประเชื่อม A→B ตามเมาส์ทันทีด้วย `requestAnimationFrame` พร้อมปุ่ม `↺ กลับ Auto` และจำค่าแยกตามคู่เหรียญ/Timeframe
- **CVD (Cumulative Volume Delta) & Divergence (`CVD`)** ([`cryptoIndicators.ts`](src/lib/cryptoIndicators.ts)):
  - ใช้ข้อมูลจริง `taker_buy_base_volume` จากฐานข้อมูล คำนวณแรงซื้อเคาะขวาเทียบแรงขายเคาะซ้ายแบบสะสมเป็น Pane ที่ 4 พร้อมจับสัญญาณ **`CVD+` / `CVD-` Divergence** บนกราฟ
- **Volume Profile (`VPVR` + `POC` / Value Area)** ([`vpvrPrimitive.ts`](src/lib/vpvrPrimitive.ts)):
  - วาดแท่งความหนาแน่นวอลุ่มแนวนอนแยกฝั่งซื้อ/ขายแบบเรียลไทม์ตามช่วงแท่งเทียนที่แสดงบนจอ พร้อมเส้น **POC** (Point of Control) และกรอบ **Value Area (`VAH` / `VAL`)**
- **กล่องวางแผนไม้และสัดส่วนผลตอบแทน (`วางแผนไม้ R:R`)** ([`riskPlannerPrimitive.ts`](src/lib/riskPlannerPrimitive.ts), [`RiskPlannerPopover.tsx`](src/components/RiskPlannerPopover.tsx)):
  - วาดโซนกำไร/ขาดทุน (`Entry`, `SL`, `TP`, `Est. Liq`) บนกราฟพร้อม **กดลากปรับเส้น Entry / SL / TP บนกราฟได้โดยตรง**
  - รองรับสลับ **`LONG` / `SHORT`**, เลือก **`Leverage` (`5x–50x`)**, กำหนด **มาร์จิ้น (`USDT`)**, ปุ่มลัด **`1:1.5` / `1:2` / `1:3`**, คำนวณ `R:R`, `%SL`, `%TP`, **ราคาบังคับปิด (Liq)** และ `ROI`
  - **กดลากย้ายหน้าต่างอิสระ** ได้ทั่วหน้าจอ (เมาส์/สัมผัส), จำกัดขอบไม่ให้หลุดจอ, จำตำแหน่งใน `localStorage` และดับเบิลคลิกหัวหน้าต่างเพื่อคืนตำแหน่งเดิม
- **กราฟหลายหน้าต่างอิสระ (4-Pane Chart: ราคา / วอลุ่ม / RSI 14 / CVD)**:
  - ลากปรับความสูงแต่ละช่องอิสระ, กด `▲`/`▼` สลับลำดับ, กดรวม/แยกวอลุ่มและ RSI ซ้อนบนกราฟราคา พร้อมบันทึกสัดส่วนลง `workspaceState`

### 2. ข้อมูลอนุพันธ์ สภาวะตลาดรวม และนาฬิกานับถอยหลังสด
- **Funding Rate + นับถอยหลังปิดแท่ง & รอบ Funding** ([`derivativesFeed.ts`](src/lib/derivativesFeed.ts), [`CryptoTopWidgets.tsx`](src/components/CryptoTopWidgets.tsx)):
  - แสดงอัตรา Funding ปัจจุบัน (รองรับรอบ `1h / 4h / 8h` อัตโนมัติ) พร้อมเวลานับถอยหลังบนหัวจอ และคอลัมน์ **`Funding`** เรียงได้ในตารางตลาด
  - วงแหวน SVG **`ปิดแท่ง`** นับถอยหลังเป็นวินาทีตาม Timeframe (`15m`, `1H`, `4H`, `1D`) โดยไม่ทำให้ทั้งหน้า re-render
- **แถบสภาวะตลาดรวม (`Market Regime & Breadth`)** ([`/api/regime`](src/app/api/regime/route.ts)):
  - วิเคราะห์ `BTC` EMA21/50 + Daily SMA20/SMA200 ร่วมกับ **สัดส่วนเหรียญบวก 24 ชม. ทั้งตลาด (Breadth %)** แสดงสถานะตลาดรวมบนหัวจอ
- **แถบข้อมูลอนุพันธ์ (`Derivatives Strip`)** ([`/api/derivatives`](src/app/api/derivatives/route.ts)):
  - แสดง `OI`, `OI 1H%`, `OI 24H%`, `L/S บัญชี`, `Top L/S`, `Basis %` พร้อมป้ายสรุปกระแสเงินภาษาไทย (เช่น `แรงซื้อดัน OI`, `Short Squeeze`, `กด Short เปิดใหม่`)
- **ระบบแจ้งเตือนราคา (`🔔 แจ้งเตือน`)** ([`priceAlerts.ts`](src/lib/priceAlerts.ts), [`AlertsDrawer.tsx`](src/components/AlertsDrawer.tsx)):
  - ตั้งเตือนราคาทะลุขึ้น/ลง (`สูงกว่า` / `ต่ำกว่า`) หรือดึงราคาปัจจุบัน / `Fibo 61.8%` ได้ทันที พร้อมเสียงเตือน Web Audio API, แจ้งเตือนเบราว์เซอร์ และแถบ Toast

### 3. พยากรณ์ราคา 4 โมเดล + ทดสอบย้อนหลังจริง (Ensemble Forecast & Backtest)
![JChart 4-Model Ensemble Forecast](assets/screenshots/03-forecast-4models.png)

ระบบคำนวณโมเดลคณิตศาสตร์ใน Log-Price Space ($\ln C$) บนเซิร์ฟเวอร์และแสดง Fan Chart `P10 / P25 / เป้ากลาง (Median) / P75 / P90` พร้อมสัญญาณ `RSI กลับตัว` และ `ทะลุแนวต้าน / หลุดแนวรับ`:

| โมเดล (ชื่อใน UI) | แนวคิดเชิงปริมาณ | น้ำหนักฐาน |
| :--- | :--- | :---: |
| **เทียบทรงกราฟในอดีต** | ค้นหาช่วงราคาในอดีตที่มีรูปแบบใกล้เคียงด้วย Pearson Correlation พร้อม Weighted Median Outcome | 35% |
| **แนวโน้มลดแรงเหวี่ยง** | Damped Holt Exponential Trend ลดแรงเหวี่ยง $\phi$ ป้องกันเส้นพยากรณ์พุ่งเกินจริง | 25% |
| **กรอบแนวโน้ม LRC** | Linear Regression Channel (`Auto` หรือเลือก `20`–`300` แท่ง) คำนวณ Mean Reversion & Residual Band | 25% |
| **แรงส่งตามภาวะตลาด** | ปรับทิศทาง Drift ตามสภาวะตลาดปัจจุบัน (`RSI 14`, EMA Alignment และ ATR Volatility) | 15% |

- **ผลทดสอบย้อนหลัง (Walk-Forward Backtest)**: ทดสอบเดินหน้าจริง 16 รอบบนกราฟปัจจุบัน วัดอัตรา **ทายทิศทางถูก (%)**, **ราคาเข้ากรอบ P10–P90 (%)**, **คลาดเคลื่อนเฉลี่ย** และ **เทียบราคาคงเดิม**

### 4. สลับ 3 ตลาด, ตารางสแกน Heatmap, ป้ายสนามบิน & ตัวนับผู้เข้าชม
![JChart Market Scanner Heatmap](assets/screenshots/04-market-heatmap.png)

- **สลับตลาด `Futures / Spot / Alpha`**: รองรับคิวรีข้อมูลแท่งเทียนและรายชื่อคู่เทรดแยก 3 ตลาด (`um_futures` ~769, `spot` ~532, `alpha` ~270+ คู่) พร้อมรองรับ **ชื่อเหรียญภาษาจีน/CJK** (เช่น `牛来USDT`) และคู่ที่มีขีดล่าง (`ALPHA_*USDT`)
- **9 คอลัมน์ปรับความกว้างเป็น `%` เต็ม `100%`**: `เหรียญ`, `ราคา`, `1H%`, `24H%`, `แกว่ง%`, `วอลุ่ม`, `ซื้อ%`, `Funding`, `คำแนะนำ` พร้อมปุ่มคัดกรองใหม่ **`บีบตัว`** (กรอบราคาแคบ) และ **`Funding ลบ`**
- **ตัวเลขป้ายสนามบิน (`SplitFlap`)** ([`splitFlap.ts`](src/lib/splitFlap.ts), [`MotionWidgets.tsx`](src/components/MotionWidgets.tsx)): พลิกตัวเลขเฉพาะหลักที่เปลี่ยนเรียงตามจุดทศนิยมด้วย `BigInt` พร้อมแฟลชขึ้น-ลงทุกจุด
- **ตัวนับผู้ใช้งานวันนี้ (ไม่นับซ้ำ)** ([`visitorCounter.ts`](src/lib/visitorCounter.ts), [`/api/visitors`](src/app/api/visitors/route.ts)): นับคนจริงด้วย Cookie + Fingerprint + IP ตัดบอทและรีเซ็ตเที่ยงคืนเวลาไทย

### 5. แผงหน้าต่างยึดขอบ/ลอยอิสระ & ระบบแคชไม่เพี้ยนหลังอัปเดต
![JChart Dockable and Floating Panels](assets/screenshots/05-dock-floating.png)
![JChart Quick Coin Switcher and Picker](assets/screenshots/06-quick-switcher-picker.png)

- **จัดวางแผงอิสระ**: โหมด `เต็มช่อง` / `2 คอลัมน์` / `ซ้อน`, ลากยึด ซ้าย/ขวา/บน/ล่าง หรือลอยอิสระ บันทึกใน `localStorage` (`jc_workspace_v1`)
- **Zero-Stale-Cache Deploy**: หน้าแรก `/` ให้บริการแบบ Dynamic (`Cache-Control: no-cache, no-store, must-revalidate`) ร่วมกับ `ASSET_RECOVERY_BOOT` ใน [`layout.tsx`](src/app/layout.tsx) กู้คืนเมื่อ Chunk เปลี่ยนหลัง Deploy และล้างคีย์แคชเก่าอัตโนมัติโดยยังคงรายการโปรด/ค่าตั้งเดิม
- **Auto Adaptive Performance Engine (`src/lib/perfTier.ts`)**: ปรับโหมด **`high` / `balanced` / `eco`** ตามสเปกเครื่องและ FPS จริงให้ลากกราฟนิ่งที่ ~60 FPS

---

## สถาปัตยกรรมระบบ Backend-First & High-Concurrency Cache

```mermaid
flowchart LR
  CH[("ClickHouse\naltcoin.ohlcv (15m Base + taker_buy_base_volume)")] -->|"SQL Rollup 15m/1H/4H/1D\n(um_futures / spot / alpha)"| WARM["Server Pre-Warmer\n(instrumentation.ts + serverPrewarm.ts)"]
  PUB["Public Derivatives Feed\n(Funding, OI, L/S Ratio)"] --> DF["derivativesFeed.ts\n(Bulk SWR 15s + Symbol LRU 20s)"]
  WARM --> KCACHE[("KlineLruCache\nPer-Market + Sub-Slice")]
  WARM --> SCACHE[("SymbolsSnapshot (Per Market)\nSWR + ETag + Bulk Funding")]
  DF --> SCACHE
  DF --> APID["/api/derivatives & /api/regime"]
  KCACHE --> FCACHE[("ForecastLruCache\n360 Ensemble + Backtest Memo")]

  CH -->|"Single-Flight Query on MISS"| KCACHE
  KCACHE --> APIK["/api/klines?market=...&includeForecast=1"]
  FCACHE --> APIK
  FCACHE --> APIF["/api/forecast"]
  SCACHE --> APIS["/api/symbols?market=..."]

  APIK --> UI["JChart Client\n(Canvas Primitives: Fibo / VPVR / R:R + CVD + SplitFlap)"]
  APIF --> UI
  APIS --> UI
  APID --> UI
```

### ตารางอายุแคช (`src/lib/*`)

| ประเภทข้อมูล | Fresh TTL (`HIT`) | Stale TTL (`STALE` + รีเฟรชเบื้องหลัง) | หมายเหตุ |
| :--- | :---: | :---: | :--- |
| แท่งล่าสุด **`15m` / `1h` / `4h` / `1d`** | 10s / 15s / 25s / 40s | 3m / 5m / 10m / 15m | แยกคีย์ตาม `market` + Sub-Slice Fast-Path + Live Price Overlay |
| ข้อมูลอดีต **`before=<ts>`** | 30 นาที | 2 ชั่วโมง | `Cache-Control: public, s-maxage=3600` |
| ผลพยากรณ์ **`ForecastLruCache`** | ตลอดอายุ `(barTime, close)` เดิม | Backtest แยกคีย์ตาม `closedTime` | ไม่คำนวณ Backtest ซ้ำระหว่าง Tick |
| รายชื่อตลาด **`/api/symbols?market=...`** | 3 วินาที (Base 30s) | 10 นาที | Pre-serialized JSON + `ETag`/`304` + รวม Bulk Funding บน Futures |
| อนุพันธ์ **`/api/derivatives`** & **Regime** | Bulk 15s / Symbol 20s / Regime 30s | 3–5 นาที | Single-flight + LRU 120 เหรียญ |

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

- **เก็บแค่ `interval = '15m'`**: [`src/lib/clickhouse.ts`](src/lib/clickhouse.ts) Roll Up เป็น `1h`, `4h`, `1d` ด้วย `argMin/max/min/argMax/sum` และใช้ `taker_buy_base_volume` สำหรับ CVD + `taker_buy_quote_volume` สำหรับคอลัมน์ `ซื้อ%`

---

## โครงสร้างโปรเจกต์

```text
jchart/
├── Dockerfile                          # Multi-stage Next.js standalone image
├── docker-compose.yml                  # Production container + /data persistence + healthcheck
├── deploy/deploy.sh                    # Tar-over-SSH deploy script สำหรับ Production Host
├── src/
│   ├── instrumentation.ts              # บูต Server Pre-Warmer อัตโนมัติ
│   ├── app/
│   │   ├── layout.tsx                  # SEO/Metadata, THEME_BOOT และ ASSET_RECOVERY_BOOT
│   │   ├── page.tsx                    # Dynamic entry route (no-cache HTML)
│   │   ├── globals.css                 # Dark Obsidian / Light Porcelain + Responsive Layout
│   │   └── api/
│   │       ├── klines/route.ts         # GET /api/klines (multi-market + takerBuyVolume + forecast)
│   │       ├── forecast/route.ts       # GET /api/forecast (4 โมเดล + Backtest)
│   │       ├── symbols/route.ts        # GET /api/symbols (Futures/Spot/Alpha + Squeeze + Funding)
│   │       ├── derivatives/route.ts    # GET /api/derivatives (Bulk Funding, OI, L/S Ratio, Basis)
│   │       ├── live-prices/route.ts    # GET /api/live-prices (Real-time futures price stream snapshot)
│   │       ├── regime/route.ts         # GET /api/regime (BTC Trend Regime + Market Breadth %)
│   │       └── visitors/route.ts       # GET/POST /api/visitors (ตัวนับผู้เข้าชมวันนี้แบบไม่นับซ้ำ)
│   ├── components/
│   │   ├── TradingForecastApp.tsx      # เทอร์มินัลหลัก (4-Pane Chart, Primitives, Alerts, Multi-Market)
│   │   ├── ForecastPanel.tsx           # แผงพยากรณ์ 4 โมเดล & ตารางสแกนตลาด 9 คอลัมน์ Heatmap
│   │   ├── CryptoTopWidgets.tsx        # นับถอยหลังปิดแท่ง/Funding, Regime Strip, Derivatives Strip
│   │   ├── RiskPlannerPopover.tsx      # หน้าต่างวางแผนความเสี่ยง R:R ลากย้ายอิสระทั่วหน้าจอ
│   │   ├── AlertsDrawer.tsx            # หน้าต่างตั้ง/จัดการแจ้งเตือนราคา
│   │   ├── DockPanelFrame.tsx          # กรอบแผงหน้าต่างยึดขอบ/ลอยอิสระ
│   │   ├── ResizableTable.tsx          # ตารางปรับความกว้างคอลัมน์เป็น % เต็ม 100%
│   │   ├── MotionWidgets.tsx           # Split-Flap ตัวเลขสนามบิน, AnimatedPrice, Emblem, Radar
│   │   └── ThemeToggle.tsx             # ปุ่มสลับโหมด มืด / สว่าง
│   └── lib/
│       ├── clickhouse.ts               # Parameterized SQL Builder (multi-market) & Symbol Parser
│       ├── klineCache.ts / klineFeed.ts
│       ├── symbolsFeed.ts / serverPrewarm.ts
│       ├── derivativesFeed.ts          # Funding, OI, L/S Ratio, Market Regime
│       ├── liveTickerOverlay.ts        # Live tick + 24h overlay บนแท่งเทียนและรายการตลาด
│       ├── forecast.ts / forecastCache.ts
│       ├── indicators.ts               # SMA, EMA, RSI, ATR, LRC, Breakouts, Divergences
│       ├── fibonacci.ts                # Auto/Manual Swing, Levels, BuildFiboBands
│       ├── fiboOverlayPrimitive.ts     # Canvas Primitive แถบสี Fibo + แอนิเมชันวาดตามเมาส์ A→B
│       ├── cryptoIndicators.ts         # CVD (+Divergence), Volume Profile (VPVR/POC), Risk Plan Math
│       ├── vpvrPrimitive.ts            # Canvas Primitive แสดง Volume Profile + POC
│       ├── riskPlannerPrimitive.ts     # Canvas Primitive โซนกำไร/ขาดทุน + ลาก Entry/SL/TP
│       ├── priceAlerts.ts              # Alert CRUD, Evaluator, Web Audio Chime, Notification
│       ├── splitFlap.ts                # Decimal-aligned split-flap diff engine (BigInt)
│       ├── visitorCounter.ts           # Deduplicated daily visitor counter (UTC+7)
│       ├── perfTier.ts / colwidths.ts / workspaceState.ts
├── tests/                              # 54 Unit Tests (Node native test runner)
├── assets/screenshots/                 # ภาพหน้าจอประกอบ README
└── .env.example                        # ตัวอย่างตัวแปรสภาพแวดล้อม (ไม่มีค่าลับ)
```

---

## การติดตั้ง ใช้งาน และ Deploy

### 1. ตั้งค่า Environment บนเครื่องพัฒนา
```bash
npm install
cp .env.example .env.local
```

กำหนดค่า ClickHouse ใน `.env.local` (ถูกกันไว้ใน `.gitignore` แล้ว):
```env
CLICKHOUSE_HOST=127.0.0.1
CLICKHOUSE_PORT=8123
CLICKHOUSE_USER=default
CLICKHOUSE_PASSWORD=change-me
CLICKHOUSE_DATABASE=altcoin
```

### 2. ตรวจสอบโค้ด ทดสอบ และ Build
```bash
npm run typecheck
npm test          # รันครบทั้ง 54 unit tests
npm run build
```

### 3. รันบน Production ด้วย Docker Compose
```bash
docker compose up -d --build
# หรือแพ็กซอร์สจากเครื่องพัฒนาไป Deploy บนเซิร์ฟเวอร์เป้าหมายผ่าน SSH:
bash deploy/deploy.sh
```

---

## ข้อความชี้แจง

ข้อมูล ตัวเลขพยากรณ์ คะแนนจัดอันดับ ข้อมูลอนุพันธ์ และสัญญาณทางเทคนิคทั้งหมดใน **JChart** คำนวณจากแบบจำลองเชิงปริมาณเพื่อ **การศึกษาและการวิเคราะห์ข้อมูลย้อนหลังเท่านั้น** ไม่ใช่คำแนะนำการลงทุนหรือการชี้ชวนซื้อขายสินทรัพย์ดิจิทัล
