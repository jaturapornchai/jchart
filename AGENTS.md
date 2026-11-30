<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## JChart Project Rules (กติกาเฉพาะโปรเจกต์ `d:\jchart`)

1. **UX/UI, Motion Graphics & Animation Rule (มอบหมายให้ Claude Opus เท่านั้น)**:
   - งานออกแบบ/ปรับปรุง UX/UI, CSS, Motion Graphics และ Animation ทุกชิ้นใน `d:\jchart` ต้องมอบหมายให้ **Claude Opus (`claude -p --model opus --effort high`)** เป็นผู้สร้างหรือขัดเกลาเสมอ เพื่อรักษามาตรฐานระดับ **Private Institutional Quant Terminal ที่ดูแพง พรีเมี่ยม หรูหรา**
   - มาตรฐานความงามและเลย์เอาต์:
     - **Dark Mode**: Deep Obsidian (`#030812`–`#0b1628`) + Champagne Gold (`#f7c631`/`#ffe28a`) + Luminous Emerald/Crimson, Hairline Specular Borders, Layered Glassmorphism
     - **Light Mode**: Architectural Porcelain (`#edf2fa`–`#ffffff`) + Royal Sapphire (`#0047ab`)
     - **Motion & Micro-Interactions**: Spring hover/active, Inline SVG Motion Graphics, Smooth Tick Flash, รองรับ `@media (prefers-reduced-motion: reduce)` เสมอ
     - **Baseline-First Alignment & Zero Horizontal Scroll**: องค์ประกอบในแถวเดียวกันต้องตรงระนาบเดียวกันเป๊ะ และ `scrollWidth <= innerWidth` ทั้งเดสก์ท็อป/มือถือ

2. **Trademark-Free Brand Rule (ห้ามใช้เครื่องหมายการค้าบุคคลอื่น)**:
   - ห้ามใช้ชื่อเครื่องหมายการค้าบุคคลอื่น (`TradingView`, `Binance`, `ClickHouse` ฯลฯ) ในข้อความที่ผู้ใช้เห็น, UI, `<title>`, `<meta>`, Tooltips, Error messages หรือ `public/llms.txt` — ใช้แบรนด์ **`JChart`** / **`Quant Terminal`** / **`ฐานข้อมูลตลาดสด`** เท่านั้น

3. **Cache-First Speed Rule (ระบบ Cache ความเร็วสูง)**:
   - การดึงข้อมูลแท่งเทียน (`/api/klines`) และรายชื่อเหรียญ (`/api/symbols`) ต้องผ่านระบบ Multi-Tier Cache (Server LRU + Stale-While-Revalidate + Client Memory Cache) เพื่อให้สลับเหรียญ/Timeframe ได้ทันทีและลดโหลดฐานข้อมูล
