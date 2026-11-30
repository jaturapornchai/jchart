export type PerfTier = "high" | "balanced" | "eco";

export interface PerfProfile {
  tier: PerfTier;
  labelTh: string;
  crosshairThrottleMs: number;
}

export const PERF_PROFILES: Record<PerfTier, PerfProfile> = {
  high: {
    tier: "high",
    labelTh: "ลื่นไหลสูงสุด",
    crosshairThrottleMs: 0,
  },
  balanced: {
    tier: "balanced",
    labelTh: "สมดุลอัตโนมัติ",
    crosshairThrottleMs: 28,
  },
  eco: {
    tier: "eco",
    labelTh: "ลื่นพิเศษ (ประหยัดเครื่อง)",
    crosshairThrottleMs: 56,
  },
};

export interface HardwareInfo {
  cores?: number;
  memoryGb?: number;
  reducedMotion?: boolean;
  saveData?: boolean;
}

const TIER_RANK: Record<PerfTier, number> = {
  eco: 0,
  balanced: 1,
  high: 2,
};

const RANK_TIER: readonly PerfTier[] = ["eco", "balanced", "high"];

/** Classify initial rendering profile from client hardware capabilities. */
export function classifyHardwareTier(info: HardwareInfo): PerfTier {
  if (info.reducedMotion || info.saveData) return "eco";
  const cores = typeof info.cores === "number" && Number.isFinite(info.cores) && info.cores > 0 ? info.cores : 0;
  const mem = typeof info.memoryGb === "number" && Number.isFinite(info.memoryGb) && info.memoryGb > 0 ? info.memoryGb : 0;

  if ((cores > 0 && cores <= 2) || (mem > 0 && mem <= 2)) return "eco";
  if ((cores > 0 && cores <= 4) || (mem > 0 && mem <= 4)) return "balanced";
  if (cores >= 8 && (mem === 0 || mem >= 8)) return "high";
  return "balanced";
}

export interface FpsEvalState {
  current: PerfTier;
  ceiling: PerfTier;
  lowStreak: number;
  highStreak: number;
}

export interface FpsSample {
  fps: number;
  slowFrames: number;
}

/** Smooth hysteresis state machine stepping perf tier down on frame drops and back up up to ceiling. */
export function evaluateFpsAdjustment(state: FpsEvalState, sample: FpsSample): FpsEvalState {
  const fps = Number.isFinite(sample.fps) ? sample.fps : 60;
  const slowFrames = Number.isFinite(sample.slowFrames) ? sample.slowFrames : 0;
  const curRank = TIER_RANK[state.current];
  const ceilRank = TIER_RANK[state.ceiling];

  if (fps < 34 || slowFrames >= 6) {
    const lowStreak = state.lowStreak + 1;
    if (lowStreak >= 2 && curRank > 0) {
      return {
        current: RANK_TIER[curRank - 1],
        ceiling: state.ceiling,
        lowStreak: 0,
        highStreak: 0,
      };
    }
    return {
      current: state.current,
      ceiling: state.ceiling,
      lowStreak,
      highStreak: 0,
    };
  }

  if (fps >= 54 && slowFrames <= 1) {
    const highStreak = state.highStreak + 1;
    if (highStreak >= 3 && curRank < ceilRank) {
      return {
        current: RANK_TIER[curRank + 1],
        ceiling: state.ceiling,
        lowStreak: 0,
        highStreak: 0,
      };
    }
    return {
      current: state.current,
      ceiling: state.ceiling,
      lowStreak: 0,
      highStreak,
    };
  }

  return {
    current: state.current,
    ceiling: state.ceiling,
    lowStreak: 0,
    highStreak: 0,
  };
}

/** Detect hardware tier and periodically probe real frame rate to adapt UI smoothness automatically. */
export function startAdaptivePerfMonitor(onChange: (tier: PerfTier, fps: number | null) => void): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const motionMq = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  const readHardwareCeiling = (): PerfTier =>
    classifyHardwareTier({
      cores: nav.hardwareConcurrency,
      memoryGb: nav.deviceMemory,
      reducedMotion: motionMq?.matches ?? false,
      saveData: nav.connection?.saveData ?? false,
    });

  let state: FpsEvalState = {
    current: readHardwareCeiling(),
    ceiling: readHardwareCeiling(),
    lowStreak: 0,
    highStreak: 0,
  };

  const applyDomTier = (tier: PerfTier, fps: number | null) => {
    document.documentElement.dataset.perf = tier;
    onChange(tier, fps);
  };

  applyDomTier(state.current, null);

  let disposed = false;
  let probeTimer: number | null = null;
  let intervalTimer: number | null = null;
  let rafId: number | null = null;

  const cancelProbe = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const runProbe = () => {
    if (disposed || document.hidden || rafId !== null) return;
    let frames = 0;
    let slowFrames = 0;
    let firstTs = 0;
    let prevTs = 0;

    const step = (ts: number) => {
      if (disposed || document.hidden) {
        rafId = null;
        return;
      }
      if (firstTs === 0) {
        firstTs = ts;
        prevTs = ts;
        rafId = window.requestAnimationFrame(step);
        return;
      }
      const dt = ts - prevTs;
      prevTs = ts;
      frames += 1;
      if (dt > 28) slowFrames += 1;

      if (frames < 30) {
        rafId = window.requestAnimationFrame(step);
        return;
      }

      rafId = null;
      const elapsedMs = Math.max(16, ts - firstTs);
      const fps = Math.round((frames * 1000) / elapsedMs);
      const prevTier = state.current;
      state = evaluateFpsAdjustment(state, { fps, slowFrames });
      if (state.current !== prevTier) {
        applyDomTier(state.current, fps);
      } else {
        onChange(state.current, fps);
      }
    };

    rafId = window.requestAnimationFrame(step);
  };

  const onVisibilityChange = () => {
    if (document.hidden) cancelProbe();
  };

  const onMotionChange = () => {
    const nextCeiling = readHardwareCeiling();
    const nextTier = TIER_RANK[state.current] > TIER_RANK[nextCeiling] ? nextCeiling : nextCeiling === "eco" ? "eco" : state.current;
    state = {
      current: nextTier,
      ceiling: nextCeiling,
      lowStreak: 0,
      highStreak: 0,
    };
    applyDomTier(state.current, null);
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
  motionMq?.addEventListener("change", onMotionChange);

  probeTimer = window.setTimeout(runProbe, 1500);
  intervalTimer = window.setInterval(runProbe, 15_000);

  return () => {
    disposed = true;
    cancelProbe();
    if (probeTimer !== null) window.clearTimeout(probeTimer);
    if (intervalTimer !== null) window.clearInterval(intervalTimer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    motionMq?.removeEventListener("change", onMotionChange);
  };
}
