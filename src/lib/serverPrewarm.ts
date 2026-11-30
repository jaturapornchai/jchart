import { resolveLrcLength, type KlineInterval } from "./indicators.ts";
import { getSharedForecastCache } from "./forecastCache.ts";
import { getSharedKlineCache } from "./klineCache.ts";
import { queryAndCacheKlines } from "./klineFeed.ts";
import { getCachedSymbolsSnapshot, refreshSymbols, SYMBOLS_FRESH_TTL_MS } from "./symbolsFeed.ts";
import { DEFAULT_FAVORITES } from "./workspaceState.ts";

const WARM_TARGETS: readonly { symbol: string; interval: KlineInterval }[] = [
  ...DEFAULT_FAVORITES.map((symbol) => ({ symbol, interval: "1h" as KlineInterval })),
  { symbol: "BTCUSDT", interval: "15m" },
  { symbol: "ETHUSDT", interval: "15m" },
  { symbol: "BTCUSDT", interval: "4h" },
  { symbol: "ETHUSDT", interval: "4h" },
];

const PREWARM_INTERVAL_MS = 40_000;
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

  // 1. Keep 769-pair market scanner warm
  const symSnap = getCachedSymbolsSnapshot();
  if (!symSnap || Date.now() - symSnap.updatedAt >= SYMBOLS_FRESH_TTL_MS * 0.75) {
    try {
      await refreshSymbols();
    } catch {
      /* non-fatal: routes stay resilient even if upstream is briefly busy */
    }
  }

  // 2. Staggered warm of hot coins + timeframes + default +24 ensemble forecast & backtest
  for (const target of WARM_TARGETS) {
    try {
      const existing = klineCache.get(target.symbol, target.interval, 1500, null);
      let candles = existing.status === "HIT" || existing.status === "SLICE" ? existing.candles : null;
      if (!candles) {
        const fetched = await queryAndCacheKlines(target.symbol, target.interval, 1500, null);
        candles = fetched.candles;
      }
      if (candles.length >= 30) {
        const lrcLen = resolveLrcLength("auto", target.interval);
        forecastCache.getOrCompute(target.symbol, target.interval, candles, 24, lrcLen);
      }
    } catch {
      /* continue warming remaining targets */
    }
    await sleepUnref(STAGGER_MS);
  }
}

/** Start gentle background cache warmer so concurrent visitors hit warm RAM instead of cold queries. */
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

  const bootTimer = setTimeout(trigger, 1500);
  bootTimer.unref?.();

  const periodicTimer = setInterval(trigger, PREWARM_INTERVAL_MS);
  periodicTimer.unref?.();
}
