import { resolveLrcLength, type KlineInterval } from "./indicators.ts";
import { getSharedForecastCache } from "./forecastCache.ts";
import { getSharedKlineCache } from "./klineCache.ts";
import { queryAndCacheKlines } from "./klineFeed.ts";
import {
  applyLivePriceToCandles,
  getCachedLiveTickerSnapshot,
  refreshLive24hStats,
  refreshLiveTickers,
} from "./liveTickerOverlay.ts";
import { getCachedSymbolsSnapshot, getSymbolsBaseAgeMs, refreshSymbols, SYMBOLS_BASE_TTL_MS } from "./symbolsFeed.ts";
import { DEFAULT_FAVORITES } from "./workspaceState.ts";

const WARM_TARGETS: readonly { symbol: string; interval: KlineInterval }[] = [
  ...DEFAULT_FAVORITES.map((symbol) => ({ symbol, interval: "1h" as KlineInterval })),
  { symbol: "BTCUSDT", interval: "5m" },
  { symbol: "BTCUSDT", interval: "15m" },
  { symbol: "ETHUSDT", interval: "15m" },
  { symbol: "BTCUSDT", interval: "4h" },
  { symbol: "ETHUSDT", interval: "4h" },
];

const PREWARM_INTERVAL_MS = 15_000;
const LIVE_PREWARM_INTERVAL_MS = 2_500;
const LIVE_24H_PREWARM_INTERVAL_MS = 10_000;
const STAGGER_MS = 150;

const globalPrewarmStore = globalThis as typeof globalThis & {
  __jcPrewarmerStarted?: boolean;
};

function sleepUnref(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

async function runPrewarmCycle(): Promise<void> {
  const klineCache = getSharedKlineCache();
  const forecastCache = getSharedForecastCache();

  // 1. Keep ClickHouse 769-pair base + hybrid snapshot warm
  const symSnap = getCachedSymbolsSnapshot();
  if (!symSnap || getSymbolsBaseAgeMs() >= SYMBOLS_BASE_TTL_MS * 0.8) {
    try {
      await refreshSymbols(false);
    } catch {
      /* non-fatal: routes stay resilient even if upstream is briefly busy */
    }
  }

  // 2. Staggered warm of hot coins + timeframes + default +24 ensemble forecast & backtest
  const liveSnap = getCachedLiveTickerSnapshot();
  for (const target of WARM_TARGETS) {
    try {
      const existing = klineCache.get(target.symbol, target.interval, 1500, null);
      let candles = existing.status === "HIT" || existing.status === "SLICE" ? existing.candles : null;
      if (!candles) {
        const fetched = await queryAndCacheKlines(target.symbol, target.interval, 1500, null);
        candles = fetched.candles;
      }
      if (candles.length >= 30) {
        const overlaid = applyLivePriceToCandles(candles, target.interval, liveSnap?.ticks.get(target.symbol) ?? null);
        const lrcLen = resolveLrcLength("auto", target.interval);
        forecastCache.getOrCompute(target.symbol, target.interval, overlaid, 24, lrcLen);
      }
    } catch {
      /* continue warming remaining targets */
    }
    await sleepUnref(STAGGER_MS);
  }
}

/** Start gentle background cache warmers so concurrent visitors hit warm RAM instead of cold queries. */
export function startServerPrewarmer(): void {
  if (globalPrewarmStore.__jcPrewarmerStarted) return;
  globalPrewarmStore.__jcPrewarmerStarted = true;

  let running = false;
  const trigger = () => {
    if (running) return;
    running = true;
    void runPrewarmCycle().finally(() => {
      running = false;
    });
  };

  let liveRunning = false;
  const triggerLive = () => {
    if (liveRunning) return;
    liveRunning = true;
    void refreshLiveTickers().finally(() => {
      liveRunning = false;
    });
  };

  let live24hRunning = false;
  const triggerLive24h = () => {
    if (live24hRunning) return;
    live24hRunning = true;
    void refreshLive24hStats().finally(() => {
      live24hRunning = false;
    });
  };

  const liveBootTimer = setTimeout(triggerLive, 300);
  liveBootTimer.unref?.();

  const live24hBootTimer = setTimeout(triggerLive24h, 500);
  live24hBootTimer.unref?.();

  const bootTimer = setTimeout(trigger, 1_500);
  bootTimer.unref?.();

  const liveTimer = setInterval(triggerLive, LIVE_PREWARM_INTERVAL_MS);
  liveTimer.unref?.();

  const live24hTimer = setInterval(triggerLive24h, LIVE_24H_PREWARM_INTERVAL_MS);
  live24hTimer.unref?.();

  const periodicTimer = setInterval(trigger, PREWARM_INTERVAL_MS);
  periodicTimer.unref?.();
}
