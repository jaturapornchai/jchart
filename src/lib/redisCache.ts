/**
 * L2 shared cache (Redis) — fail-open, circuit-breaker protected.
 * Disabled (0ms no-op) when REDIS_URL is empty/unset, so local dev & unit tests never hang.
 */

export interface RedisTransport {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  /** SET key value PX ttlMs NX — resolves true only when the key was newly created. */
  setNxPx(key: string, value: string, ttlMs: number): Promise<boolean>;
  ping(): Promise<string>;
  quit(): Promise<void>;
}

export interface RedisCacheStats {
  enabled: boolean;
  connected: boolean;
  hits: number;
  misses: number;
  sets: number;
  errors: number;
  circuitOpen: boolean;
}

export interface RedisCacheOptions {
  /** Redis URL; empty/undefined disables the layer unless a transport is injected. */
  url?: string | null;
  /** Dependency-injected transport (tests). */
  transport?: RedisTransport | null;
  /** Force-disable even when url/transport are provided. */
  enabled?: boolean;
  now?: () => number;
  opTimeoutMs?: number;
  circuitCooldownMs?: number;
}

export const REDIS_OP_TIMEOUT_MS = 300;
export const REDIS_CIRCUIT_COOLDOWN_MS = 15_000;

/** Minimal shape of the ioredis client we rely on (keeps typing independent of ioredis internals). */
interface IoRedisLike {
  status: string;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  once(event: string, listener: (...args: unknown[]) => void): unknown;
  connect(): Promise<void>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ...args: (string | number)[]): Promise<string | null>;
  ping(): Promise<string>;
  quit(): Promise<unknown>;
  disconnect(): void;
}

async function createIoRedisTransport(url: string): Promise<RedisTransport> {
  const mod = (await import("ioredis")) as unknown as {
    default?: unknown;
  };
  const maybeDefault = mod.default as { default?: unknown } | undefined;
  const Ctor = (maybeDefault?.default ?? maybeDefault ?? mod) as new (url: string, opts: object) => IoRedisLike;

  const client = new Ctor(url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 800,
    retryStrategy: (times: number) => Math.min(times * 200, 3000),
  });
  // Swallow connection errors: failures are surfaced through per-operation errors + circuit breaker.
  client.on("error", () => {});

  const ready = async (): Promise<void> => {
    if (client.status === "ready") return;
    if (client.status === "wait") {
      await client.connect();
      return;
    }
    if (client.status === "connecting" || client.status === "connect") {
      await new Promise<void>((resolve, reject) => {
        client.once("ready", () => resolve());
        client.once("close", () => reject(new Error("redis_closed")));
      });
      return;
    }
    throw new Error(`redis_not_ready:${client.status}`);
  };

  // Warm the connection in the background so the first request rarely pays the handshake.
  void client.connect().catch(() => {});

  return {
    async get(key) {
      await ready();
      return client.get(key);
    },
    async set(key, value, ttlSec) {
      await ready();
      await client.set(key, value, "EX", Math.max(1, Math.round(ttlSec)));
    },
    async setNxPx(key, value, ttlMs) {
      await ready();
      const res = await client.set(key, value, "PX", Math.max(1, Math.round(ttlMs)), "NX");
      return res === "OK";
    },
    async ping() {
      await ready();
      return client.ping();
    },
    async quit() {
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    },
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("redis_timeout")), ms);
    // Never keep the Node process alive just for a cache timeout.
    (timer as { unref?: () => void }).unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export class RedisCacheLayer {
  private readonly enabled: boolean;
  private readonly url: string | null;
  private readonly now: () => number;
  private readonly opTimeoutMs: number;
  private readonly cooldownMs: number;
  private transport: RedisTransport | null;
  private transportPromise: Promise<RedisTransport> | null = null;
  private circuitOpenUntil = 0;
  private lastOk = false;
  private hits = 0;
  private misses = 0;
  private sets = 0;
  private errors = 0;

  constructor(opts: RedisCacheOptions = {}) {
    const url = opts.url?.trim() || null;
    this.transport = opts.transport ?? null;
    this.url = url;
    this.enabled = opts.enabled !== false && (this.transport !== null || url !== null);
    this.now = opts.now ?? Date.now;
    this.opTimeoutMs = opts.opTimeoutMs ?? REDIS_OP_TIMEOUT_MS;
    this.cooldownMs = opts.circuitCooldownMs ?? REDIS_CIRCUIT_COOLDOWN_MS;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private isCircuitOpen(): boolean {
    return this.now() < this.circuitOpenUntil;
  }

  private trip(): void {
    this.errors += 1;
    this.lastOk = false;
    this.circuitOpenUntil = this.now() + this.cooldownMs;
  }

  private async getTransport(): Promise<RedisTransport> {
    if (this.transport) return this.transport;
    if (!this.transportPromise) {
      this.transportPromise = createIoRedisTransport(this.url ?? "").then(
        (t) => {
          this.transport = t;
          return t;
        },
        (e) => {
          this.transportPromise = null;
          throw e;
        },
      );
    }
    return this.transportPromise;
  }

  /** Run one guarded operation: returns `fallback` when disabled, circuit open, errored or timed out. */
  private async guarded<T>(fallback: T, op: (t: RedisTransport) => Promise<T>): Promise<T> {
    if (!this.enabled || this.isCircuitOpen()) return fallback;
    try {
      const result = await withTimeout(
        (async () => op(await this.getTransport()))(),
        this.opTimeoutMs,
      );
      this.lastOk = true;
      return result;
    } catch {
      this.trip();
      return fallback;
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    if (!this.enabled) return null;
    const raw = await this.guarded<string | null>(null, (t) => t.get(key));
    if (raw === null) {
      this.misses += 1;
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as T;
      this.hits += 1;
      return parsed;
    } catch {
      this.errors += 1;
      this.misses += 1;
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSec: number): Promise<boolean> {
    if (!this.enabled) return false;
    let payload: string;
    try {
      payload = JSON.stringify(value);
    } catch {
      this.errors += 1;
      return false;
    }
    const ok = await this.guarded(false, async (t) => {
      await t.set(key, payload, ttlSec);
      return true;
    });
    if (ok) this.sets += 1;
    return ok;
  }

  /** `SET key 1 PX ttlMs NX` — cross-worker single-flight helper. Returns false when disabled/failed/already held. */
  async acquireLock(key: string, ttlMs: number): Promise<boolean> {
    return this.guarded(false, (t) => t.setNxPx(key, "1", ttlMs));
  }

  getStats(): RedisCacheStats {
    const circuitOpen = this.enabled && this.isCircuitOpen();
    return {
      enabled: this.enabled,
      connected: this.enabled && this.lastOk && !circuitOpen,
      hits: this.hits,
      misses: this.misses,
      sets: this.sets,
      errors: this.errors,
      circuitOpen,
    };
  }

  async close(): Promise<void> {
    const t = this.transport;
    if (!t) return;
    try {
      await withTimeout(t.quit(), this.opTimeoutMs);
    } catch {
      // ignore: best-effort shutdown
    }
  }
}

const globalRedisStore = globalThis as typeof globalThis & {
  __jcRedisCache?: RedisCacheLayer;
};

/** Process-wide Redis L2 layer, lazily built from `REDIS_URL` (disabled when unset). */
export function getSharedRedisCache(): RedisCacheLayer {
  if (!globalRedisStore.__jcRedisCache) {
    globalRedisStore.__jcRedisCache = new RedisCacheLayer({ url: process.env.REDIS_URL });
  }
  return globalRedisStore.__jcRedisCache;
}
