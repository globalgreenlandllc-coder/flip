import { test } from "node:test";
import assert from "node:assert/strict";
import { CHECKS_PER_HOUR, takeSourcesCheck, type LimitStore } from "./sources-limit.ts";

function memoryStore(): LimitStore & { rows: Map<string, { payload: string; expiresAt: Date }> } {
  const rows = new Map<string, { payload: string; expiresAt: Date }>();
  return {
    rows,
    async cacheGet(key, at) {
      const r = rows.get(key);
      return r && r.expiresAt > at ? { payload: r.payload, fetchedAt: at } : null;
    },
    async cachePut(e) {
      rows.set(e.key, { payload: e.payload, expiresAt: e.expiresAt });
    },
  };
}

test("sources limit: ten checks an hour per admin, then the hour says when the next opens", async () => {
  const store = memoryStore();
  const t0 = new Date("2026-11-30T20:00:00Z");
  for (let i = 0; i < CHECKS_PER_HOUR; i++) {
    const got = await takeSourcesCheck(store, "user_a", new Date(t0.getTime() + i * 60_000));
    assert.ok(got.ok, `check ${i + 1}`);
    assert.equal(got.ok && got.left, CHECKS_PER_HOUR - i - 1);
  }
  const over = await takeSourcesCheck(store, "user_a", new Date(t0.getTime() + 20 * 60_000));
  assert.equal(over.ok, false);
  assert.match(!over.ok ? over.why : "", /opens in 40 minutes/);
  assert.ok((await takeSourcesCheck(store, "user_b", t0)).ok, "another admin has their own hour");
  assert.ok((await takeSourcesCheck(store, "user_a", new Date(t0.getTime() + 61 * 60_000))).ok, "an hour later the first one is back");
});

test("sources limit: a count that cannot be read or written stops the check", async () => {
  const broken: LimitStore = {
    async cacheGet() {
      throw new Error("db down");
    },
    async cachePut() {},
  };
  assert.equal((await takeSourcesCheck(broken, "user_a", new Date())).ok, false);
  const unwritable: LimitStore = {
    async cacheGet() {
      return null;
    },
    async cachePut() {
      throw new Error("db down");
    },
  };
  assert.equal((await takeSourcesCheck(unwritable, "user_a", new Date())).ok, false);
  const garbled = memoryStore();
  garbled.rows.set("admin:listing-sources:v1:user_a", { payload: "{not json", expiresAt: new Date(Date.now() + 3_600_000) });
  assert.equal((await takeSourcesCheck(garbled, "user_a", new Date())).ok, false, "a garbled count fails closed too");
});
