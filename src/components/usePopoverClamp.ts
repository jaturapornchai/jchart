"use client";

import { useLayoutEffect, type RefObject } from "react";

const EDGE_MARGIN_PX = 8;

/**
 * ดันป๊อปโอเวอร์ที่ผูกกับปุ่ม (absolute) ให้อยู่ในกรอบจอเสมอ — ใช้เมื่อแถบบนตัดบรรทัดแล้วปุ่มไปอยู่ชิดขอบซ้าย/ขวา
 * ใช้ CSS `translate` (แยกจาก `transform` ของ animation) จึงไม่ชนกับ popIn; คำนวณใหม่เมื่อ resize / เปลี่ยนภาษา (dep).
 */
export function usePopoverClamp(ref: RefObject<HTMLElement | null>, dep: unknown): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.translate = "";
      const rect = el.getBoundingClientRect();
      const maxRight = document.documentElement.clientWidth - EDGE_MARGIN_PX;
      let dx = 0;
      if (rect.left < EDGE_MARGIN_PX) dx = EDGE_MARGIN_PX - rect.left;
      else if (rect.right > maxRight) dx = maxRight - rect.right;
      if (dx !== 0) el.style.translate = `${Math.round(dx)}px 0`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [ref, dep]);
}
