# JChart — เทอร์มินัลกราฟคริปโตและพยากรณ์ราคาเชิงปริมาณ

> เว็บแอปวิเคราะห์กราฟคริปโตสัญญา Perpetual เต็มรูปแบบ (ภาษาไทยเป็นหลัก) พร้อมระบบพยากรณ์ราคา 4 โมเดล, ตารางสแกนตลาด 769+ เหรียญแบบ Heatmap, แผงหน้าต่างยึดขอบ/ลอยอิสระ, การจัดการช่องกราฟแบบหลายส่วน และการประมวลผลล่วงหน้าบนเซิร์ฟเวอร์สำหรับผู้ใช้งานพร้อมกันจำนวนมาก

🌐 **ใช้งานจริง (Production Live):** [`https://chart.bcsmethai.com`](https://chart.bcsmethai.com)

---

## ภาพรวมหน้าจอจริง (Dark & Light Themes)

### โหมดมืด — Deep Obsidian + Champagne Gold (ค่าเริ่มต้น: แผงขวาเต็มความสูง + กราฟ 3 ช่อง)
![JChart Dark Mode Hero](assets/screenshots/01-hero-dark.png)

### โหมดสว่าง — Architectural Porcelain + Royal Sapphire (สลับดูแท็บพยากรณ์ราคาเต็มความสูง)
![JChart Light Mode Hero](assets/screenshots/02-hero-light.png)

---

## จุดเด่นและความสามารถหลัก

### 1. กราฟหลายหน้าต่างอิสระ (Interactive Multi-Pane Chart)
- **ปรับความสูงทุกส่วนได้ตามต้องการ**: กดเมาส์ค้างที่เส้นคั่นระหว่าง `ราคา` / `ปริมาณซื้อขาย` / `RSI 14` แล้วลากขึ้น-ลงได้ทันที ระบบบันทึกสัดส่วน (`paneWeights`) ให้อัตโนมัติแม้รีเฟรชหน้า
- **ซ่อน/แสดงผลอัตโนมัติ**: เมื่อปิดอินดิเคเตอร์ ช่องนั้นจะหายไปและคืนพื้นที่ให้กราฟราคาทันที และเมื่อเปิดใหม่ ช่องเดิมจะถูกแทรกกลับมาอย่างเป็นระเบียบ
- **เปลี่ยนลำดับ & แยก/รวมช่องกราฟ**: ใช้แถบควบคุมมุมขวาบนของแต่ละช่อง (`.pane-ctrl`) เพื่อกด `▲` / `▼` สลับลำดับบน-ล่าง กด `⊟ รวม` เพื่อซ้อนปริมาณซื้อขายหรือ RSI ลงบนกราฟราคาหลัก หรือกด `แยกวอลุ่ม ⊞` / `แยก RSI ⊞` เพื่อดึงกลับเป็นช่องปรับความสูงอิสระ

### 2. พยากรณ์ราคา 4 โมเดล + ทดสอบย้อนหลังบนข้อมูลจริง (4-Model Ensemble & Backtest)
![JChart 4-Model Ensemble Forecast](assets/screenshots/03-forecast-4models.png)

ระบบคำนวณโมเดลคณิตศาสตร์ใน Log-Price Space ($\ln C$) บนเซิร์ฟเวอร์และแสดง Fan Chart ระดับความน่าจะเป็น `P10 / P25 / เป้ากลาง (Median) / P75 / P90` พร้อมสัญญาณ `RSI กลับตัว` และ `ทะลุแนวต้าน / หลุดแนวรับ` ปักหมุดใน Floating HUD:

| โมเดล (ชื่อใน UI) | แนวคิดเชิงปริมาณ | น้ำหนักฐาน |
| :--- | :--- | :---: |
| **เทียบทรงกราฟในอดีต** | ค้นหาช่วงราคาในอดีตที่มีรูปแบบใกล้เคียงด้วย Pearson Correlation พร้อม Weighted Median Outcome | 35% |
| **แนวโน้มลดแรงเหวี่ยง** | Damped Holt Exponential Trend ลดแรงเหวี่ยง $\phi$ ป้องกันเส้นพยากรณ์พุ่งเกินจริง | 25% |
| **กรอบแนวโน้ม LRC** | Linear Regression Channel (`Auto` หรือเลือก `20`–`300` แท่ง) คำนวณ Mean Reversion & Residual Band | 25% |
| **แรงส่งตามภาวะตลาด** | ปรับทิศทาง Drift ตามสภาวะตลาดปัจจุบัน (`RSI 14`, EMA Alignment และ ATR Volatility) | 15% |

- **ผลทดสอบย้อนหลัง (Walk-Forward Backtest)**: ทดสอบเดินหน้าจริง 16 รอบย้อนหลังบนกราฟปัจจุบัน วัดอัตรา **ทายทิศทางถูก (%)**, **ราคาเข้ากรอบ P10–P90 (%)**, **คลาดเคลื่อนเฉลี่ย** และ **เทียบราคาคงเดิม**

### 3. ตารางสแกนตลาด 769+ เหรียญแบบ Heatmap (น่าซื้อ → น่าขาย)
![JChart Market Scanner Heatmap](assets/screenshots/04-market-heatmap.png)

- กดปุ่ม **`🟢 น่าซื้อ → น่าขาย`** เพื่อจัดอันดับความน่าสนใจของทุกเหรียญ USDT สัญญาถาวร พร้อมแถบสี 3 ระดับ (แดงเข้ม → กลาง → เขียวสว่าง) ตามคะแนนเทคนิค
- **8 คอลัมน์ปรับความกว้างเป็น `%` เต็ม `100%`**: `เหรียญ`, `ราคา`, `1H%`, `24H%`, `แกว่ง%`, `วอลุ่ม`, `ซื้อ%`, `คำแนะนำ` ไม่มีแถบเลื่อนซ้าย-ขวา พร้อม `content-visibility: auto` ทำให้เลื่อนดู 769+ เหรียญได้ลื่นระดับ 60–120 FPS
- ติดดาว **`★ โปรด`**, ดู **`🕒 ล่าสุด`** และปุ่ม **`รีเซ็ตคอลัมน์`**

### 4. แผงหน้าต่างยึดขอบ & หน้าต่างลอยเต็มรูปแบบ
![JChart Dockable and Floating Panels](assets/screenshots/05-dock-floating.png)

- **ค่าเริ่มต้นอยู่ด้านขวา (`เต็มช่อง`)**: แสดง `ตลาดเหรียญ` หรือ `พยากรณ์ราคา` เต็มความสูง 100% สลับผ่านแท็บด้านบนได้ทันที ไม่โดนบีบครึ่งจอ
- **สลับรูปแบบการจัดวางได้ 3 โหมด** เมื่อมี 2 แผงอยู่ฝั่งเดียวกัน:
  - **`เต็มช่อง`**: สลับดูทีละแผงเต็มความสูง
  - **`2 คอลัมน์`**: วาง `พยากรณ์ราคา` และ `ตลาดเหรียญ` เคียงข้างกันเต็มความสูง พร้อมเส้นแบ่งปรับสัดส่วนซ้าย-ขวา
  - **`ซ้อน`**: ซ้อนบน-ล่างพร้อมเส้นแบ่งปรับสัดส่วนขึ้น-ลง
- **ลากยึด 4 ทิศ & ลอยอิสระ**: ลากหัวหน้าต่างไปวาง ซ้าย (`◧`), ขวา (`◨`), บน (`⬒`), ล่าง (`⬓`) หรือกลางจอ (`❐ ลอยอิสระ`) พร้อม Drop-zone แม่เหล็กกว้างพอดีแผง และมุมขวาล่างปรับขนาดหน้าต่างลอยได้อย่างอิสระ ทุกตำแหน่งถูกบันทึกไว้ใน `localStorage` (`jc_workspace_v1`)

### 5. แถบสลับเหรียญด่วน ค้นหาทันที และปรับความเร็วตามเครื่องอัตโนมัติ
![JChart Quick Coin Switcher and Picker](assets/screenshots/06-quick-switcher-picker.png)

- แถบสลับเหรียญด่วนสลับโหมด **`★ โปรด`**, **`🕒 ล่าสุด`** และ **`🔥 ยอดนิยม (วอลุ่มสูงสุด)`** พร้อมปุ่มค้นหาด่วนบนแถบหัวกราฟ
- **ซิงก์ข้อมูลล่าสุดอัตโนมัติ + แอนิเมชันตัวเลขทุกจุด**: ดึงกราฟทุก 10 วินาทีและอัปเดตตลาดเหรียญทุก 15 วินาที (+ ซิงก์ทันทีเมื่อสลับกลับมาที่แท็บ) โดยไม่ต้องกดปุ่มรีเฟรช พร้อมแอนิเมชันตัวเลขและแถบสีขึ้น-ลงทุกจุด (Top Bar, Live HUD, Quick Coin Pills, แผงพยากรณ์ 4 โมเดล/Backtest และเซลล์ที่เปลี่ยนในตารางตลาด 769 เหรียญ) และใช้ `React.memo` ป้องกันการ Re-render เกินจำเป็นเวลาเลื่อนเมาส์บนกราฟ
- **Auto Adaptive Performance Engine (`src/lib/perfTier.ts`)**: ตรวจจับสเปกเครื่อง (`hardwareConcurrency`, `deviceMemory`, `prefers-reduced-motion`, `saveData`) และวัด FPS จริงแบบมี Hysteresis ปรับโหมดระหว่าง **`high`** (`ลื่นไหลสูงสุด`), **`balanced`** (`สมดุลอัตโนมัติ`) และ **`eco`** (`ลื่นพิเศษ/ลด Blur-Glow`) พร้อม `requestAnimationFrame` Coalescing ลดภาระ CPU บนเครื่องทุกระดับ

---

## สถาปัตยกรรมระบบ Backend-First & High-Concurrency Cache

เพื่อรองรับผู้ใช้งานพร้อมกันจำนวนมากโดยไม่ให้ฐานข้อมูลหรือเบราว์เซอร์ทำงานหนัก ระบบย้ายการคำนวณหลักมาไว้บน Next.js Server พร้อม Multi-Tier Cache และ Background Pre-Warmer:

```mermaid
flowchart LR
  CH[("ClickHouse\naltcoin.ohlcv (15m Base)")] -->|"SQL Aggregate 15m/1H/4H/1D"| WARM["Server Pre-Warmer\n(instrumentation.ts + serverPrewarm.ts)"]
  WARM -->|"อุ่นทุก 15 วินาที"| KCACHE[("Shared KlineLruCache\n240 Series + SWR + Sub-Slice")]
  WARM -->|"สแกน 769+ เหรียญ"| SCACHE[("Shared SymbolsSnapshot\nSWR + Coalescing")]
  KCACHE -->|"รวมแท่ง 1500 บาร์"| FCACHE[("Shared ForecastLruCache\n360 Ensemble + Backtest Memo")]

  CH -->|"Single-Flight Query on MISS"| KCACHE
  KCACHE --> APIK["/api/klines?includeForecast=1"]
  FCACHE --> APIK
  FCACHE --> APIF["/api/forecast"]
  SCACHE --> APIS["/api/symbols"]

  APIK -->|"Cache-Control s-maxage + SWR"| UI["Thin Client (TradingForecastApp)\n+ Client Memory Cache + Auto FPS Tier"]
  APIF --> UI
  APIS --> UI
```

```mermaid
flowchart TD
  C["แท่งเทียน OHLCV สูงสุด 1,500 แท่ง"] --> LRC["กรอบแนวโน้ม LRC (20–300 แท่ง)"]
  C --> HOLT["แนวโน้มลดแรงเหวี่ยง Damped Holt"]
  C --> ANA["เทียบทรงกราฟในอดีต (Analog Matching)"]
  C --> REG["แรงส่งตามภาวะตลาด (RSI + EMA + ATR)"]
  LRC --> ENS["รวม Log-Price Ensemble + Dispersion Fan Chart (P10–P90)"]
  HOLT --> ENS
  ANA --> ENS
  REG --> ENS
  C -->|"ล็อกผลตาม Closed Bar ล่าสุด"| BT["Walk-Forward Backtest 16 รอบ\n(จำผลย้อนหลังข้าม Tick)"]
  ENS --> OUT["ForecastResult (Cached in RAM)"]
  BT --> OUT
```

### ตารางอายุแคชแบบปรับตาม Timeframe (`src/lib/klineCache.ts`)

| ประเภทข้อมูล | Fresh TTL (ตอบทันที `HIT`) | Stale TTL (`STALE` + รีเฟรชเบื้องหลัง) | หมายเหตุ |
| :--- | :---: | :---: | :--- |
| แท่งล่าสุด **`15m`** | 10 วินาที | 3 นาที | รองรับคำขอเล็กกว่าด้วย Sub-Slice Fast-Path (`SLICE`) |
| แท่งล่าสุด **`1h`** | 15 วินาที | 5 นาที | อุ่นล่วงหน้าสำหรับ 8 เหรียญยอดนิยมทุก 15 วินาที |
| แท่งล่าสุด **`4h`** | 25 วินาที | 10 นาที | อุ่นล่วงหน้าสำหรับเหรียญหลัก |
| แท่งล่าสุด **`1d`** | 40 วินาที | 15 นาที | — |
| ข้อมูลอดีต **`before=<ts>`** | 30 นาที | 2 ชั่วโมง | แท่งอดีตไม่เปลี่ยนแปลง (`public, s-maxage=3600`) |
| ผลพยากรณ์ **`ForecastLruCache`** | ตลอดอายุ `(barTime, close)` เดิม | Backtest แยกคีย์ตาม `closedTime` | ราคา Tick ปัจจุบันขยับก็ไม่คำนวณ Backtest 16 รอบซ้ำ |
| รายชื่อตลาด **`/api/symbols`** | 12 วินาที | 10 นาที | Pre-serialized JSON + `ETag`/`304 Not Modified` + Client `localStorage` SWR (30 นาที) |

---

## การสะสมข้อมูลแท่งเทียนด้วย ClickHouse (Data Ingestion Guide)

JChart ออกแบบให้เก็บข้อมูล **ฐานความละเอียด `15m` เพียงตารางเดียว** แล้วให้ ClickHouse Roll Up เป็น `1h`, `4h`, `1d` และคำนวณสถิติสแกนตลาด 24 ชั่วโมง (พร้อม `quote_volume` และ `taker_buy_quote_volume`) แบบเรียลไทม์ผ่าน HTTP Interface

### 1. รัน ClickHouse บนเครื่องด้วย Docker Compose

สร้าง `docker-compose.yml` สำหรับพัฒนาและทดสอบ (เปลี่ยนรหัสผ่านในสภาพแวดล้อมจริงเสมอ):

```yaml
services:
  clickhouse:
    image: clickhouse/clickhouse-server:24.8-alpine
    container_name: jchart-clickhouse
    ports:
      - "127.0.0.1:8123:8123"
      - "127.0.0.1:9000:9000"
    environment:
      CLICKHOUSE_DB: altcoin
      CLICKHOUSE_USER: default
      CLICKHOUSE_PASSWORD: change-me
      CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT: "1"
    volumes:
      - ch_data:/var/lib/clickhouse
    ulimits:
      nofile:
        soft: 262144
        hard: 262144

volumes:
  ch_data:
```

### 2. สร้างฐานข้อมูลและตาราง `altcoin.ohlcv` (Schema ตรงกับ `src/lib/clickhouse.ts` 100%)

ตารางใช้ `ReplacingMergeTree(updated_at)` เพื่อป้องกันข้อมูลซ้ำเมื่อ Backfill หรือ Upsert แท่งล่าสุดที่ยังไม่ปิดแท่ง:

```sql
CREATE DATABASE IF NOT EXISTS altcoin;

CREATE TABLE IF NOT EXISTS altcoin.ohlcv
(
    `market`                 LowCardinality(String),
    `interval`               LowCardinality(String),
    `symbol`                 LowCardinality(String),
    `open_time`              DateTime('UTC'),
    `open`                   Float64 CODEC(ZSTD(3)),
    `high`                   Float64 CODEC(ZSTD(3)),
    `low`                    Float64 CODEC(ZSTD(3)),
    `close`                  Float64 CODEC(ZSTD(3)),
    `volume`                 Float64 CODEC(ZSTD(3)),
    `quote_volume`           Float64 CODEC(ZSTD(3)),
    `taker_buy_quote_volume` Float64 CODEC(ZSTD(3)),
    `trade_count`            UInt64  CODEC(ZSTD(3)),
    `updated_at`             DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(updated_at)
PARTITION BY toYYYYMM(open_time)
ORDER BY (market, interval, symbol, open_time)
SETTINGS index_granularity = 8192;
```

> **ทำไมเก็บแค่ `interval = '15m'` ก็พอ?**
> - ประหยัดพื้นที่และจำนวน Merge Part ลง 4 เท่า
> - ใน `src/lib/clickhouse.ts`: คำขอ `1h` จะ Roll Up ด้วย `toStartOfHour(open_time)`, `4h` ด้วย `toStartOfInterval(open_time, INTERVAL 4 HOUR)`, `1d` ด้วย `toStartOfDay(open_time)` และ `/api/symbols` คำนวณ `%1H`, `%24H`, `แกว่ง%`, `วอลุ่ม`, `ซื้อ%` (Taker Buy Ratio) จากแท่ง `15m` ย้อนหลัง 24 ชม. ทันที

### 3. ตัวอย่างสคริปต์ Backfill & Incremental Sync (JSONEachRow HTTP Batch)

วาง Worker รันทุก 1–5 นาทีเพื่อดึงแท่งเทียนล่าสุด 3–5 แท่ง (ส่วน Backfill รันครั้งเดียวเพื่อดึงย้อนหลังหลายเดือน):

```ts
// ตัวอย่างฟังก์ชันส่งข้อมูลเข้า ClickHouse แบบ Batch (ห้าม Insert ทีละ 1 แถวบ่อยๆ เพื่อลด Merge Load)
interface OhlcvInsertRow {
  market: "um_futures";
  interval: "15m";
  symbol: string;                 // เช่น "BTCUSDT"
  open_time: string;              // "YYYY-MM-DD HH:MM:SS" (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  quote_volume: number;
  taker_buy_quote_volume: number; // ใช้คำนวณคอลัมน์ ซื้อ% ในหน้าสแกนตลาด
  trade_count: number;
  updated_at: string;             // ISO / UTC millis สำหรับ ReplacingMergeTree
}

async function insertBatchToClickHouse(rows: OhlcvInsertRow[]) {
  if (rows.length === 0) return;
  const ndjson = rows.map((r) => JSON.stringify(r)).join("\n");
  const sql = encodeURIComponent(
    "INSERT INTO altcoin.ohlcv (market, interval, symbol, open_time, open, high, low, close, volume, quote_volume, taker_buy_quote_volume, trade_count, updated_at) FORMAT JSONEachRow",
  );
  const res = await fetch(`http://${process.env.CLICKHOUSE_HOST ?? "127.0.0.1"}:${process.env.CLICKHOUSE_PORT ?? "8123"}/?query=${sql}`, {
    method: "POST",
    body: ndjson,
    headers: {
      "Content-Type": "application/x-ndjson",
      "X-ClickHouse-User": process.env.CLICKHOUSE_USER ?? "default",
      "X-ClickHouse-Key": process.env.CLICKHOUSE_PASSWORD ?? "",
    },
  });
  if (!res.ok) throw new Error(`ClickHouse insert HTTP ${res.status}: ${await res.text()}`);
}
```

#### แนวทางปฏิบัติที่ดีในการสะสมข้อมูลระยะยาว
1. **Batch Insert 500–5,000 แถว/คำขอ**: ป้องกัน `Too many parts` ใน ClickHouse เมื่อเก็บพร้อมกัน 700+ เหรียญ
2. **จัดรูปแบบเวลา UTC**: ใช้เวลาจากแท่งเทียน (`open_time`) เป็น UTC เสมอ แล้วให้หน้า UI ของ JChart แปลงเป็นเวลาไทย (UTC+7) ให้ผู้ใช้โดยอัตโนมัติ
3. **Deduplication ปลอดภัย**: นอกจาก `ReplacingMergeTree(updated_at)` แล้ว Query ฝั่งอ่านใน JChart ยังครอบด้วย `GROUP BY open_time` และ `any(...)` จึงได้ค่าล่าสุดถูกต้องแม้ ClickHouse ยังไม่ Merge Part เสร็จ
4. **ตั้งค่า `.env.local`**: คัดลอก `.env.example` แล้วใส่ค่าจริงใน `.env.local` (ถูกกันไว้ใน `.gitignore` แล้ว ไม่ถูกส่งขึ้น Git)

---

## โครงสร้างโปรเจกต์

```text
jchart/
├── src/
│   ├── instrumentation.ts              # เรียก Server Pre-Warmer อัตโนมัติเมื่อบูต Node.js runtime
│   ├── app/
│   │   ├── layout.tsx                  # โครงสร้างหน้า SEO/Metadata และสคริปต์สลับธีมไม่กะพริบ
│   │   ├── page.tsx                    # Entry Page โหลด TradingForecastApp
│   │   ├── globals.css                 # ระบบดีไซน์ Dark/Light, Drop-Zone, Heatmap และ Adaptive GPU Rules
│   │   ├── icon.svg / robots.ts / sitemap.ts
│   │   └── api/
│   │       ├── klines/route.ts         # GET /api/klines (LRU+SWR+Sub-slice + includeForecast=1)
│   │       ├── forecast/route.ts       # GET /api/forecast (คำนวณ + แคช 4 โมเดล & Backtest บนเซิร์ฟเวอร์)
│   │       └── symbols/route.ts        # GET /api/symbols (สแกนตลาด 769+ เหรียญ + คะแนน Long→Short)
│   ├── components/
│   │   ├── TradingForecastApp.tsx      # คอมโพเนนต์หลัก (กราฟหลายช่อง, HUD, Multi-Pane, Side Dock Modes)
│   │   ├── ForecastPanel.tsx           # เนื้อหาแผงพยากรณ์ 4 โมเดล & ตารางสแกนตลาด Heatmap
│   │   ├── DockPanelFrame.tsx          # กรอบหน้าต่างยึดขอบ/ลอยอิสระ พร้อม rAF drag & resize
│   │   ├── ResizableTable.tsx          # คอลัมน์ตารางปรับสัดส่วน % เต็ม 100% + รีเซ็ต
│   │   ├── MotionWidgets.tsx           # คอมโพเนนต์แอนิเมชัน SVG (Gauge, Sparkline, Telemetry, Emblem)
│   │   └── ThemeToggle.tsx             # ปุ่มสลับโหมด มืด / สว่าง
│   └── lib/
│       ├── clickhouse.ts               # Parameterized SQL Builder, Parser และกติกาให้คะแนน Long→Short
│       ├── klineCache.ts               # Shared 240-entry LRU+SWR+Sub-Slice Cache
│       ├── klineFeed.ts                # Single-flight DB query helper
│       ├── symbolsFeed.ts              # Shared Symbols Snapshot & SWR helper
│       ├── forecast.ts                 # 4-Model Ensemble + Walk-Forward Backtester
│       ├── forecastCache.ts            # Shared 360-entry Forecast + Closed-Bar Backtest Cache
│       ├── serverPrewarm.ts            # Background Pre-Warmer สำหรับตลาดรวมและเหรียญยอดนิยม
│       ├── indicators.ts               # SMA, EMA, RSI (Wilder), ATR, LRC, Breakouts, Divergences
│       ├── perfTier.ts                 # Auto Hardware Tier + Hysteresis FPS Watchdog
│       ├── colwidths.ts                # คณิตศาสตร์ปรับสัดส่วนคอลัมน์รวม 100.00%
│       └── workspaceState.ts           # Schema, Validator และ Drop-Zone Detector สำหรับ localStorage
├── tests/                              # Unit Tests (30 test cases รันด้วย Node native test runner)
├── deploy/tunnel-supervisor.mjs        # Reverse SSH Tunnel Supervisor (อ่านค่าจาก env เท่านั้น)
├── assets/screenshots/                 # ภาพหน้าจอจริงสำหรับ README
└── .env.example                        # แม่แบบตัวแปรสภาพแวดล้อม (ไม่มีรหัสผ่านจริง)
```

---

## การติดตั้งและใช้งานในเครื่อง (Local Development)

### 1. ติดตั้ง Dependency และตั้งค่า Env
```bash
npm install
cp .env.example .env.local
```

แก้ค่าใน `.env.local` (ห้าม Commit `.env.local` ขึ้น Git):
```env
CLICKHOUSE_HOST=127.0.0.1
CLICKHOUSE_PORT=8123
CLICKHOUSE_USER=default
CLICKHOUSE_PASSWORD=change-me
CLICKHOUSE_DATABASE=altcoin
```

### 2. รันตรวจสอบโค้ด ทดสอบ และ Build
```bash
# ตรวจสอบ TypeScript
npm run typecheck

# รัน Unit Tests ทั้งหมด (30 tests: clickhouse, colwidths, forecast, forecastCache, indicators, klineCache, perfTier, workspaceState)
npm test

# ทดสอบ Build และสตาร์ตโหมด Production บนพอร์ต 3310
npm run build
npm run start
```

หรือรันโหมดพัฒนา:
```bash
npm run dev
```
เปิดเบราว์เซอร์ที่ `http://localhost:3310`

### 3. แนวทาง Deploy สู่ Production
- รัน Next.js Server (`npm run build && npm run start`) ด้านหลัง Reverse Proxy (Nginx / Caddy / Cloudflare Tunnel) ที่ชี้มายังพอร์ต `3310`
- หากเชื่อมต่อฐานข้อมูลภายในผ่าน Reverse SSH Tunnel สามารถตั้งค่าตัวแปร `JCHART_TUNNEL_*` ใน `.env.local` และรัน `node deploy/tunnel-supervisor.mjs` โดยให้ไฟล์ `.env.local` และกุญแจ SSH อยู่นอก Git เสมอ

---

## ข้อความชี้แจง

ข้อมูล ตัวเลขพยากรณ์ คะแนนจัดอันดับ และสัญญาณทางเทคนิคทั้งหมดใน **JChart** คำนวณจากแบบจำลองเชิงปริมาณเพื่อ **การศึกษาและการวิเคราะห์ข้อมูลย้อนหลังเท่านั้น** ไม่ใช่คำแนะนำการลงทุนหรือการชี้ชวนซื้อขายสินทรัพย์ดิจิทัล
