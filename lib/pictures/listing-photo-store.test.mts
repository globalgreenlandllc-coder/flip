import { test } from "node:test";
import assert from "node:assert/strict";

/**
 * The listing-photo hourly count and its key, against a real Postgres. Opt-in: it writes rows, so it runs only when
 * FLIP_TEST_DATABASE_URL names a database on this machine that already has the migrations applied:
 *
 *   FLIP_TEST_DATABASE_URL=postgresql://flip@127.0.0.1:54329/flip_stand npm test
 */
const url = process.env.FLIP_TEST_DATABASE_URL;
const local = url ? ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname) : false;

test("the listing-photo count: every one of many requests at once is counted; old counts are cleared; the key holds", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const store = await import("./listing-photo-store.ts");
  const { db } = await import("../db.ts");
  const user = `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const prefix = `pictures:listing-photos:${user}:`;
  try {
    const now = new Date();
    // Fifty at once: each gets its own count, 1 to 50, and the row says 50.
    const counts = await Promise.all(Array.from({ length: 50 }, () => store.countListingPhoto(user, now)));
    assert.deepEqual([...counts].sort((a, b) => a - b), Array.from({ length: 50 }, (_, i) => i + 1));
    const row = await db.dataCache.findFirst({ where: { key: { startsWith: prefix } }, select: { payload: true, expiresAt: true, fetchedAt: true } });
    assert.equal(row?.payload, "50");
    // The times are UTC, as the app's own writes are: the row runs out two hours after the hour began.
    const hour = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
    assert.equal(row?.expiresAt.getTime(), hour + 2 * 3_600_000);
    assert.ok(Math.abs((row?.fetchedAt.getTime() ?? 0) - now.getTime()) < 1_000);
    // Another hour is counted apart.
    assert.equal(await store.countListingPhoto(user, new Date(now.getTime() + 3_600_000)), 1);
    // The cards' covers are counted on their own (2026-12-01): they never use up the room views' count.
    assert.equal(await store.countListingPhoto(user, now, "cover"), 1);
    assert.equal(await store.countListingPhoto(user, now, "cover"), 2);
    assert.equal(await store.countListingPhoto(user, now), 51);
    // Three hours on, all are over and cleared, the covers' too; nothing else is touched.
    const later = new Date(now.getTime() + 4 * 3_600_000);
    assert.ok((await store.sweepListingPhotoCounts(later)) >= 3);
    assert.equal(await db.dataCache.count({ where: { key: { startsWith: prefix } } }), 0);
    assert.equal(await db.dataCache.count({ where: { key: { startsWith: `pictures:cover-photos:${user}:` } } }), 0);
    // The key: the same from the database as held, 64 hex characters.
    const held = await store.listingPhotoKey();
    assert.match(held, /^[0-9a-f]{64}$/);
    assert.equal(await store.listingPhotoKey({ fresh: true }), held);
  } finally {
    await db.dataCache.deleteMany({ where: { OR: [{ key: { startsWith: prefix } }, { key: { startsWith: `pictures:cover-photos:${user}:` } }] } });
    await db.$disconnect();
  }
});
