import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const BKK_DAY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const BOT_UA_RE =
  /bot|crawl|spider|slurp|wget|curl|python-|go-http-client|axios|node-fetch|undici|uptime|pingdom|lighthouse|ahrefs|semrush|gptbot|claudebot|oai-searchbot|perplexitybot|bytespider|yandex|baidu|facebookexternalhit|twitterbot|slackbot|discordbot|applebot|bingpreview|headlesschrome\/0\.0|java\//i;

const VALID_VID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_DAYS_RETAINED = 7;

interface PersistedDayBucket {
  salt: string;
  count: number;
  vids: string[];
  fps: string[];
}

interface DayState {
  salt: string;
  count: number;
  vids: Set<string>;
  fps: Set<string>;
}

export interface RecordVisitorInput {
  vid?: string | null;
  hasExistingCookie: boolean;
  ip?: string | null;
  userAgent?: string | null;
  screenSig?: string | null;
  now?: number;
}

export interface RecordVisitorResult {
  day: string;
  todayUnique: number;
  counted: boolean;
  vid: string;
  shouldSetCookie: boolean;
}

/** Return YYYY-MM-DD in Asia/Bangkok so daily uniqueness resets cleanly at 00:00 Thai time. */
export function getBangkokDayKey(now = Date.now()): string {
  return BKK_DAY_FMT.format(new Date(now));
}

/** Reject automated bots, CLI clients, monitors, and empty User-Agents so only human browsers count. */
export function isAutomatedClient(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? "").trim();
  if (!ua || ua.length < 12) return true;
  return BOT_UA_RE.test(ua);
}

/** Normalize browser + OS family without minor patch versions for stable device-level fingerprint hashing. */
export function normalizeUaCore(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").toLowerCase();
  let os = "other";
  if (ua.includes("iphone") || ua.includes("ipad")) os = "ios";
  else if (ua.includes("android")) os = "android";
  else if (ua.includes("windows")) os = "win";
  else if (ua.includes("mac os") || ua.includes("macintosh")) os = "mac";
  else if (ua.includes("linux")) os = "linux";

  let br = "other";
  if (ua.includes("edg/") || ua.includes("edga/") || ua.includes("edgios/")) br = "edge";
  else if (ua.includes("opr/") || ua.includes("opera")) br = "opera";
  else if (ua.includes("firefox/") || ua.includes("fxios/")) br = "firefox";
  else if (ua.includes("chrome/") || ua.includes("crios/") || ua.includes("chromium")) br = "chrome";
  else if (ua.includes("safari/")) br = "safari";

  return `${os}:${br}`;
}

/** Extract primary client IP from proxy headers without storing or logging the raw address. */
export function extractClientIp(
  forwardedFor: string | null | undefined,
  realIp?: string | null,
  cfConnectingIp?: string | null,
): string {
  const xff = (forwardedFor ?? "")
    .split(",")[0]
    ?.trim();
  const raw = xff || (cfConnectingIp ?? "").trim() || (realIp ?? "").trim();
  if (!raw || raw.length > 64) return "";
  return raw;
}

function shortSaltedHash(day: string, salt: string, raw: string): string {
  return createHash("sha256")
    .update(`${day}|${salt}|${raw}`)
    .digest("hex")
    .slice(0, 16);
}

function sanitizeVid(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  return VALID_VID_RE.test(trimmed) ? trimmed : null;
}

function sanitizeScreenSig(raw: string | null | undefined): string {
  const cleaned = (raw ?? "").trim().replace(/[^A-Za-z0-9x|:_-]/g, "").slice(0, 32);
  return cleaned || "unknown";
}

/**
 * Privacy-preserving, restart-safe daily unique visitor store.
 * Uses dual anchors (persistent visitor ID + salted daily network/browser/screen hash)
 * so refreshes, network switches, and cleared-cookie incognito sessions never double-count.
 */
export class VisitorCounterStore {
  private readonly filePath: string | null;
  private readonly days = new Map<string, DayState>();
  private loaded = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor(filePath?: string | null) {
    if (filePath === null) {
      this.filePath = null;
    } else {
      const configured = (filePath ?? process.env.VISITORS_DATA_PATH ?? "").trim();
      this.filePath = configured || path.join(process.cwd(), ".jchart-data", "visitors.json");
    }
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.filePath) return;

    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Record<string, PersistedDayBucket>;
      if (!parsed || typeof parsed !== "object") return;

      for (const [day, bucket] of Object.entries(parsed)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !bucket || typeof bucket !== "object") continue;
        const salt = typeof bucket.salt === "string" && bucket.salt ? bucket.salt : randomBytes(16).toString("hex");
        const count = Number.isFinite(bucket.count) && bucket.count >= 0 ? Math.floor(bucket.count) : 0;
        const vids = new Set(Array.isArray(bucket.vids) ? bucket.vids.filter((x) => typeof x === "string") : []);
        const fps = new Set(Array.isArray(bucket.fps) ? bucket.fps.filter((x) => typeof x === "string") : []);
        this.days.set(day, { salt, count, vids, fps });
      }
      this.pruneOldDays();
    } catch {
      /* ignore corrupt/missing persistence file and start clean */
    }
  }

  private pruneOldDays(): void {
    if (this.days.size <= MAX_DAYS_RETAINED) return;
    const sortedKeys = Array.from(this.days.keys()).sort();
    while (sortedKeys.length > MAX_DAYS_RETAINED) {
      const oldest = sortedKeys.shift();
      if (oldest) this.days.delete(oldest);
    }
  }

  private getOrCreateDay(day: string): DayState {
    this.ensureLoaded();
    let st = this.days.get(day);
    if (!st) {
      st = {
        salt: randomBytes(16).toString("hex"),
        count: 0,
        vids: new Set<string>(),
        fps: new Set<string>(),
      };
      this.days.set(day, st);
      this.pruneOldDays();
      this.scheduleSave();
    }
    return st;
  }

  private scheduleSave(): void {
    if (!this.filePath) return;
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushSync();
    }, 3_000);
    this.saveTimer.unref?.();
  }

  /** Flush current day buckets atomically to disk. */
  flushSync(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.filePath || !this.dirty) return;
    try {
      this.pruneOldDays();
      const out: Record<string, PersistedDayBucket> = {};
      for (const [day, st] of this.days) {
        out[day] = {
          salt: st.salt,
          count: st.count,
          vids: Array.from(st.vids),
          fps: Array.from(st.fps),
        };
      }
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(out), "utf8");
      fs.renameSync(tmpPath, this.filePath);
      this.dirty = false;
    } catch {
      /* non-fatal on read-only FS */
    }
  }

  /** Read today's unique human count without modifying state. */
  getSnapshot(now = Date.now()): { day: string; todayUnique: number } {
    this.ensureLoaded();
    const day = getBangkokDayKey(now);
    const st = this.days.get(day);
    return { day, todayUnique: st ? st.count : 0 };
  }

  /** Record a visit with strict deduplication across reloads, network switches, and private browsing. */
  record(input: RecordVisitorInput): RecordVisitorResult {
    const now = input.now ?? Date.now();
    const day = getBangkokDayKey(now);
    this.ensureLoaded();

    const cleanVid = sanitizeVid(input.vid);
    const vid = cleanVid ?? randomUUID();
    const shouldSetCookie = !input.hasExistingCookie || cleanVid === null;

    if (isAutomatedClient(input.userAgent)) {
      const snap = this.getSnapshot(now);
      return {
        day: snap.day,
        todayUnique: snap.todayUnique,
        counted: false,
        vid,
        shouldSetCookie: false,
      };
    }

    const st = this.getOrCreateDay(day);
    const vh = shortSaltedHash(day, st.salt, `v:${vid}`);
    const cleanIp = (input.ip ?? "").trim();
    const uaCore = normalizeUaCore(input.userAgent);
    const screenSig = sanitizeScreenSig(input.screenSig);
    const fh = cleanIp ? shortSaltedHash(day, st.salt, `f:${cleanIp}|${uaCore}|${screenSig}`) : null;

    if (st.vids.has(vh)) {
      if (fh && !st.fps.has(fh)) {
        st.fps.add(fh);
        this.scheduleSave();
      }
      return { day, todayUnique: st.count, counted: false, vid, shouldSetCookie };
    }

    if (!input.hasExistingCookie && fh && st.fps.has(fh)) {
      st.vids.add(vh);
      this.scheduleSave();
      return { day, todayUnique: st.count, counted: false, vid, shouldSetCookie };
    }

    st.count += 1;
    st.vids.add(vh);
    if (fh) st.fps.add(fh);
    this.scheduleSave();
    return { day, todayUnique: st.count, counted: true, vid, shouldSetCookie };
  }
}

const globalVisitorStore = globalThis as typeof globalThis & {
  __jcVisitorCounter?: VisitorCounterStore;
};

/** Return the process-wide persistent daily unique visitor counter. */
export function getSharedVisitorCounter(): VisitorCounterStore {
  if (!globalVisitorStore.__jcVisitorCounter) {
    globalVisitorStore.__jcVisitorCounter = new VisitorCounterStore();
  }
  return globalVisitorStore.__jcVisitorCounter;
}
