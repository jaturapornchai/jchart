import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, JetBrains_Mono, Noto_Sans_Thai } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });
const display = Barlow_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-display", display: "swap" });
const thai = Noto_Sans_Thai({ subsets: ["thai", "latin"], variable: "--font-thai", display: "swap" });

export const metadata: Metadata = {
  title: "JChart — เทอร์มินัลกราฟคริปโตและพยากรณ์ราคาเชิงปริมาณ",
  description:
    "เทอร์มินัลกราฟแท่งเทียนคริปโตแบบ Interactive เรียลไทม์ พร้อมระบบพยากรณ์ราคาล่วงหน้า Quantitative Ensemble, แถบความเชื่อมั่น P10–P90 และ Walk-Forward Backtest",
  openGraph: {
    title: "JChart — Quant Chart & Price Forecast Terminal",
    description: "กราฟแท่งเทียนคริปโตเรียลไทม์ พร้อมพยากรณ์ราคาล่วงหน้าและวัดผล Backtest จริง",
    type: "website",
    locale: "th_TH",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#050d1c",
};

const THEME_BOOT = `(function(){var d=document.documentElement,t="dark";try{var s=localStorage.getItem("jc_theme");t=s==="light"||s==="dark"?s:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark")}catch(e){}d.dataset.theme=t;d.style.colorScheme=t;if(t==="light"){var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)m[i].setAttribute("content","#0047ab")}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th" data-theme="dark" className={`${mono.variable} ${display.variable} ${thai.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
