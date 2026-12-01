import { test } from "node:test";
import assert from "node:assert/strict";
import { CHECKS_PER_HOUR, slotKey, takeSourcesCheck, type SlotStore } from "./sources-limit.ts";

/** A store that, like the database's unique key, lets exactly one claim of a key through, however many come at once. */
function memoryStore(): SlotStore & { rows: Set<string> } {
  const rows = new Set<string>();
  return {
    rows,
    async claim(e) {
      // Let every caller start before any answers, as concurrent requests would.
      await new Promise((r) => setImmediate(r));
      if (rows.has(e.key)) return false;
      rows.add(e.key);
      return true;
    },
  };
}

const T0 = new Date("2026-11-30T20:10:00Z");

test("sources limit: ten checks an hour per admin, then when the next opens; another admin and the next hour have their own", async () => {
  const store = memoryStore();
  for (let i = 0; i < CHECKS_PER_HOUR; i++) {
    const got = await takeSourcesCheck(store, "user_a", new Date(T0.getTime() + i * 60_000));
    assert.ok(got.ok, `check ${i + 1}`);
    assert.equal(got.ok && got.left, CHECKS_PER_HOUR - i - 1);
  }
  const over = await takeSourcesCheck(store, "user_a", new Date("2026-11-30T20:20:00Z"));
  assert.equal(over.ok, false);
  assert.match(!over.ok ? over.why : "", /opens in 40 minutes, at the top of the hour/);
  assert.ok((await takeSourcesCheck(store, "user_b", T0)).ok, "another admin has their own hour");
  assert.ok((await takeSourcesCheck(store, "user_a", new Date("2026-11-30T21:00:00Z"))).ok, "the next hour opens again");
  assert.ok(store.rows.has(slotKey("user_a", Math.floor(T0.getTime() / 3_600_000), 1)));
});

test("sources limit: thirty checks sent at once get exactly ten slots between them", async () => {
  const store = memoryStore();
  const answers = await Promise.all(Array.from({ length: 30 }, () => takeSourcesCheck(store, "user_a", T0)));
  assert.equal(answers.filter((a) => a.ok).length, CHECKS_PER_HOUR);
  assert.equal(answers.filter((a) => !a.ok).length, 30 - CHECKS_PER_HOUR);
  assert.equal(store.rows.size, CHECKS_PER_HOUR);
});

test("sources limit: a slot that cannot be taken for another reason stops the check", async () => {
  const broken: SlotStore = {
    async claim() {
      throw new Error("db down");
    },
  };
  const got = await takeSourcesCheck(broken, "user_a", T0);
  assert.equal(got.ok, false);
  assert.match(!got.ok ? got.why : "", /could not count your checks/);
});
