import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  extractClientIp,
  getBangkokDayKey,
  isAutomatedClient,
  normalizeUaCore,
  VisitorCounterStore,
} from "../src/lib/visitorCounter.ts";

const CHROME_WIN_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"; // pragma: allowlist secret

test("visitorCounter: deduplicates reloads, network switches, and private browsing while distinguishing real users", () => {
  const store = new VisitorCounterStore(null);
  const t = Date.parse("2026-11-30T08:00:00Z"); // 15:00+07

  // First visit counts once
  const v1 = store.record({
    vid: "user-aaaa-1111-2222-3333",
    hasExistingCookie: false,
    ip: "203.0.113.10",
    userAgent: CHROME_WIN_UA,
    screenSig: "1920x1080|20",
    now: t,
  });
  assert.equal(v1.counted, true);
  assert.equal(v1.todayUnique, 1);

  // 4 reloads from same visitor ID -> stays 1
  for (let i = 0; i < 4; i++) {
    const reload = store.record({
      vid: v1.vid,
      hasExistingCookie: true,
      ip: "203.0.113.10",
      userAgent: CHROME_WIN_UA,
      screenSig: "1920x1080|20",
      now: t + 1000 * (i + 1),
    });
    assert.equal(reload.counted, false);
    assert.equal(reload.todayUnique, 1);
  }

  // Wi-Fi -> 5G IP switch with existing cookie -> stays 1
  const mobileNet = store.record({
    vid: v1.vid,
    hasExistingCookie: true,
    ip: "198.51.100.44",
    userAgent: CHROME_WIN_UA,
    screenSig: "1920x1080|20",
    now: t + 10_000,
  });
  assert.equal(mobileNet.counted, false);
  assert.equal(mobileNet.todayUnique, 1);

  // Incognito / cleared cookies on same IP + UA + screen -> deduped to 1
  const incognito = store.record({
    vid: null,
    hasExistingCookie: false,
    ip: "203.0.113.10",
    userAgent: CHROME_WIN_UA,
    screenSig: "1920x1080|20",
    now: t + 20_000,
  });
  assert.equal(incognito.counted, false);
  assert.equal(incognito.todayUnique, 1);

  // Different screen / device on same office IP -> counts as 2nd user
  const user2 = store.record({
    vid: null,
    hasExistingCookie: false,
    ip: "203.0.113.10",
    userAgent: CHROME_WIN_UA,
    screenSig: "2560x1440|10",
    now: t + 30_000,
  });
  assert.equal(user2.counted, true);
  assert.equal(user2.todayUnique, 2);

  // Different existing cookie on same office IP/screen -> counts as 3rd user
  const user3 = store.record({
    vid: "user-bbbb-4444-5555-6666",
    hasExistingCookie: true,
    ip: "203.0.113.10",
    userAgent: CHROME_WIN_UA,
    screenSig: "2560x1440|10",
    now: t + 40_000,
  });
  assert.equal(user3.counted, true);
  assert.equal(user3.todayUnique, 3);
});

test("visitorCounter: filters bots, resets on Bangkok midnight, and persists across restarts", () => {
  assert.equal(isAutomatedClient("Googlebot/2.1 (+http://www.google.com/bot.html)"), true);
  assert.equal(isAutomatedClient("curl/8.5.0"), true);
  assert.equal(isAutomatedClient("GPTBot/1.0"), true);
  assert.equal(isAutomatedClient(""), true);
  assert.equal(isAutomatedClient(CHROME_WIN_UA), false);
  assert.equal(normalizeUaCore(CHROME_WIN_UA), "win:chrome");
  assert.equal(extractClientIp("203.0.113.5, 10.0.0.1"), "203.0.113.5");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jc-visitors-"));
  const filePath = path.join(tmpDir, "visitors.json");
  try {
    const store1 = new VisitorCounterStore(filePath);
    const beforeMidnight = Date.parse("2026-11-30T16:59:59Z"); // 2026-11-30 23:59:59+07
    const afterMidnight = Date.parse("2026-11-30T17:00:01Z"); // 2026-12-01 00:00:01+07
    assert.equal(getBangkokDayKey(beforeMidnight), "2026-11-30");
    assert.equal(getBangkokDayKey(afterMidnight), "2026-12-01");

    // Bots are ignored cleanly
    const botRes = store1.record({
      vid: null,
      hasExistingCookie: false,
      ip: "203.0.113.88",
      userAgent: "Wget/1.21.4",
      now: beforeMidnight,
    });
    assert.equal(botRes.counted, false);
    assert.equal(botRes.todayUnique, 0);

    const human = store1.record({
      vid: "user-persist-12345678",
      hasExistingCookie: false,
      ip: "203.0.113.99",
      userAgent: CHROME_WIN_UA,
      screenSig: "1440x900|20",
      now: beforeMidnight,
    });
    assert.equal(human.todayUnique, 1);

    // Midnight rollover resets to 0 on new day until visited
    assert.equal(store1.getSnapshot(afterMidnight).todayUnique, 0);
    const nextDayVisit = store1.record({
      vid: "user-persist-12345678",
      hasExistingCookie: true,
      ip: "203.0.113.99",
      userAgent: CHROME_WIN_UA,
      screenSig: "1440x900|20",
      now: afterMidnight,
    });
    assert.equal(nextDayVisit.counted, true);
    assert.equal(nextDayVisit.todayUnique, 1);

    store1.flushSync();

    // New store instance loads persisted JSON and continues deduplicating
    const store2 = new VisitorCounterStore(filePath);
    assert.equal(store2.getSnapshot(beforeMidnight).todayUnique, 1);
    assert.equal(store2.getSnapshot(afterMidnight).todayUnique, 1);
    const dupAfterRestart = store2.record({
      vid: "user-persist-12345678",
      hasExistingCookie: true,
      ip: "203.0.113.99",
      userAgent: CHROME_WIN_UA,
      screenSig: "1440x900|20",
      now: afterMidnight + 5000,
    });
    assert.equal(dupAfterRestart.counted, false);
    assert.equal(dupAfterRestart.todayUnique, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
