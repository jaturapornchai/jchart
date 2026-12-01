import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, JetBrains_Mono, Noto_Sans_Thai } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });
const display = Barlow_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-display", display: "swap" });
const thai = Noto_Sans_Thai({ subsets: ["thai", "latin"], variable: "--font-thai", display: "swap" });

export const metadata: Metadata = {
  title: "JChart — Quant Crypto Chart & Price Forecast Terminal",
  description:
    "Real-time interactive crypto candlestick terminal with a Quantitative Ensemble price forecast, P10–P90 confidence bands and a real Walk-Forward Backtest.",
  openGraph: {
    title: "JChart — Quant Chart & Price Forecast Terminal",
    description: "Real-time crypto candlestick charts with ensemble price forecasts and a real Walk-Forward Backtest.",
    type: "website",
    locale: "en_US",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#050d1c",
};

const THEME_BOOT = `(function(){var d=document.documentElement,t="dark";try{var s=localStorage.getItem("jc_theme");t=s==="light"||s==="dark"?s:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark")}catch(e){}d.dataset.theme=t;d.style.colorScheme=t;if(t==="light"){var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)m[i].setAttribute("content","#0047ab")}})();`;

const LANG_BOOT = `(function(){try{var l=localStorage.getItem("jc_lang");if(l&&/^(th|en|zh|es|pt|hi|ru|ko|ja|tr|vi)$/.test(l)){var d=document.documentElement;d.lang=l;d.dataset.lang=l}}catch(e){}})();`;
const FONT_BOOT = `(function(){try{var v=parseFloat(localStorage.getItem("jc_font_scale"));if(isFinite(v)&&v>=0.85&&v<=1.32){var d=document.documentElement;d.style.setProperty("--jc-font-scale",String(v));d.dataset.fontScale=String(v)}}catch(e){}})();`;

const ASSET_RECOVERY_BOOT = `(function(){var K="jc_reload_ts";function r(){try{var n=Date.now(),p=Number(sessionStorage.getItem(K)||0);if(p&&n-p<15000)return;sessionStorage.setItem(K,String(n));location.reload()}catch(e){location.reload()}}window.addEventListener("error",function(e){var t=e&&e.target;if(t&&(t.tagName==="LINK"||t.tagName==="SCRIPT")){var u=t.href||t.src||"";if(u.indexOf("/_next/static/")!==-1)r()}else if(e&&e.message&&/ChunkLoadError|Loading chunk/i.test(e.message)){r()}},true);window.addEventListener("unhandledrejection",function(e){var m=e&&e.reason&&(e.reason.message||String(e.reason));if(m&&/ChunkLoadError|Loading chunk/i.test(m))r()})})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" className={`${mono.variable} ${display.variable} ${thai.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        <script dangerouslySetInnerHTML={{ __html: LANG_BOOT }} />
        <script dangerouslySetInnerHTML={{ __html: FONT_BOOT }} />
        <script dangerouslySetInnerHTML={{ __html: ASSET_RECOVERY_BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
