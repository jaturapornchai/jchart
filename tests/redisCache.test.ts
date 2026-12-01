import assert from "node:assert/strict";
import test from "node:test";

import { RedisCacheLayer, type RedisTransport } from "../src/lib/redisCache.ts";

interface MockTransport extends RedisTransport {
  calls: number;
  ttls: Map<string, number>;
  failing: boolean;
  delayMs: number;
}

function createMock(): MockTransport {
  const store = new Map<string, string>();
  const mock: MockTransport = {
    calls: 0,
    ttls: new Map(),
    failing: false,
    delayMs: 0,
    async get(key) {
      mock.calls += 1;
      await gate();
      return store.get(key) ?? null;
    },
    async set(key, value, ttlSec) {
      mock.calls += 1;
      await gate();
      store.set(key, value);
      mock.ttls.set(key, ttlSec);
    },
    async setNxPx(key, value, _ttlMs) {
      mock.calls += 1;
      await gate();
      if (store.has(key)) return false;
      store.set(key, value);
      return true;
    },
    async ping() {
      return "PONG";
    },
    async quit() {},
  };
  async function gate(): Promise<void> {
    if (mock.failing) throw new Error("boom");
    if (mock.delayMs > 0) await new Promise((r) => setTimeout(r, mock.delayMs));
  }
  return mock;
}

test("redisCache: disabled without url/transport or when enabled=false (no-op, 0 errors)", async () => {
  for (const cache of [
    new RedisCacheLayer({ url: "" }),
    new RedisCacheLayer({ url: undefined }),
    new RedisCacheLayer({ transport: createMock(), enabled: false }),
  ]) {
    assert.equal(cache.isEnabled(), false);
    assert.equal(await cache.getJson("k"), null);
    assert.equal(await cache.setJson("k", { a: 1 }, 10), false);
    assert.equal(await cache.acquireLock("l", 1000), false);
    const s = cache.getStats();
    assert.equal(s.enabled, false);
    assert.equal(s.errors, 0);
    assert.equal(s.circuitOpen, false);
  }
});

test("redisCache: setJson/getJson round-trip forwards TTL and tracks stats", async () => {
  const mock = createMock();
  const cache = new RedisCacheLayer({ transport: mock });
  assert.equal(cache.isEnabled(), true);
  assert.equal(await cache.getJson("jc:x"), null);
  assert.equal(await cache.setJson("jc:x", { n: 1, list: [1, 2] }, 120), true);
  assert.deepEqual(await cache.getJson("jc:x"), { n: 1, list: [1, 2] });
  assert.equal(mock.ttls.get("jc:x"), 120);
  const s = cache.getStats();
  assert.equal(s.hits, 1);
  assert.equal(s.misses, 1);
  assert.equal(s.sets, 1);
  assert.equal(s.errors, 0);
  assert.equal(s.connected, true);
});

test("redisCache: circuit opens on error, skips transport, and recovers after cooldown", async () => {
  const mock = createMock();
  let now = 1_000_000;
  const cache = new RedisCacheLayer({ transport: mock, now: () => now, circuitCooldownMs: 15_000 });
  mock.failing = true;
  assert.equal(await cache.getJson("k"), null);
  assert.equal(cache.getStats().circuitOpen, true);
  assert.equal(cache.getStats().errors, 1);
  assert.equal(mock.calls, 1);

  mock.failing = false;
  assert.equal(await cache.setJson("k", 1, 10), false);
  assert.equal(await cache.getJson("k"), null);
  assert.equal(await cache.acquireLock("l", 100), false);
  assert.equal(mock.calls, 1, "transport must not be called while circuit is open");

  now += 14_999;
  assert.equal(cache.getStats().circuitOpen, true);
  now += 2;
  assert.equal(cache.getStats().circuitOpen, false);
  assert.equal(await cache.setJson("k", 1, 10), true);
  assert.equal(await cache.getJson("k"), 1);
  assert.equal(mock.calls, 3);
});

test("redisCache: slow transport times out fail-open and opens circuit", async () => {
  const mock = createMock();
  mock.delayMs = 200;
  const cache = new RedisCacheLayer({ transport: mock, opTimeoutMs: 20 });
  assert.equal(await cache.getJson("slow"), null);
  assert.equal(cache.getStats().errors, 1);
  assert.equal(cache.getStats().circuitOpen, true);
  assert.equal(await cache.setJson("slow", 1, 10), false);
});

test("redisCache: acquireLock uses NX semantics (first true, second false)", async () => {
  const cache = new RedisCacheLayer({ transport: createMock() });
  assert.equal(await cache.acquireLock("jc:lock:a", 5000), true);
  assert.equal(await cache.acquireLock("jc:lock:a", 5000), false);
  assert.equal(await cache.acquireLock("jc:lock:b", 5000), true);
});
