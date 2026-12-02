import { test } from "node:test";
import assert from "node:assert/strict";
import { RETIRED_KEYS, historyWords, settingsFromEnv } from "./settings.ts";

/**
 * The plan settings against a real Postgres: saved values win, every change leaves a line of history, a refused change
 * leaves nothing. Opt-in, as the other database tests (FLIP_TEST_DATABASE_URL, a database on this machine). It saves
 * and restores the settings rows it touches.
 */
const url = process.env.FLIP_TEST_DATABASE_URL;
const local = url ? ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname) : false;

test("plan settings in the database: what is saved wins, with who and when; out of bounds saves nothing", { skip: !url ? "FLIP_TEST_DATABASE_URL is not set" : !local ? "FLIP_TEST_DATABASE_URL must be a database on this machine" : false }, async () => {
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_UNPOOLED = url;
  const { planSettings, saveSettings, settingHistory, savedKeys } = await import("./store.ts");
  const { db } = await import("../db.ts");
  const before = await db.planSetting.findMany();
  const admin = { userId: `admin_${Date.now()}`, name: "Test Owner" };
  try {
    await db.planSetting.deleteMany({});
    // The prices as they ship (whatever they are today): what a first save is a change from, and what a refused one leaves.
    const shipped = settingsFromEnv({});
    assert.equal((await planSettings({ fresh: true })).plan.analyses, 20);
    const saved = await saveSettings({ "plan.analyses": 25, "plan.priceCents": 4900, "free.first": 2 }, admin);
    assert.equal(saved.ok, true);
    if (saved.ok) assert.deepEqual(saved.changed.map((c) => [c.key, c.from, c.to]), [["plan.analyses", 20, 25], ["plan.priceCents", shipped.plan.priceCents, 4900], ["free.first", 1, 2]]);
    // In force at once for this copy of the server, and in the database for the others.
    const now = await planSettings();
    assert.deepEqual([now.plan.analyses, now.plan.priceCents, now.free.first], [25, 4900, 2]);
    assert.deepEqual([...(await savedKeys())].sort(), ["free.first", "plan.analyses", "plan.priceCents"]);
    const history = (await settingHistory(10)).filter((h) => h.byName === "Test Owner");
    assert.deepEqual(history.map((h) => [h.key, h.from, h.to]).sort(), [["free.first", 1, 2], ["plan.analyses", 20, 25], ["plan.priceCents", shipped.plan.priceCents, 4900]]);
    assert.equal((await db.planSettingChange.findFirst({ where: { byUserId: admin.userId } }))?.byUserId, admin.userId);
    // A change that is out of bounds, or breaks a rule of the whole, saves nothing at all: not even its good part.
    const refused = await saveSettings({ "plan.analyses": 5000, "report.priceCents": 1500 }, admin);
    assert.equal(refused.ok, false);
    assert.equal((await planSettings({ fresh: true })).report.priceCents, shipped.report.priceCents);
    assert.equal((await saveSettings({ "free.pictures": 500 }, admin)).ok, false);
    assert.equal(await db.planSettingChange.count({ where: { byUserId: admin.userId } }), 3);
    // The switch is a setting like the rest.
    const on = await saveSettings({ selling: true }, admin);
    assert.equal(on.ok && on.settings.selling, true);
    // A retired setting's line (the migration of 2026-12-02 clears the free month with one) stays in the history,
    // readable: its last value, then "retired".
    await db.planSettingChange.create({ data: { id: `retired_${admin.userId}`, key: "free.analyses", oldValue: "5", newValue: "null", byUserId: admin.userId, byName: "Test Owner" } });
    const retired = (await settingHistory(20)).find((h) => h.key === "free.analyses" && h.byName === "Test Owner");
    assert.deepEqual(retired && [retired.from, retired.to, historyWords(retired.key, retired.from), historyWords(retired.key, retired.to), RETIRED_KEYS["free.analyses"]], [5, null, "5", "retired", "No plan: free full analyses a month (retired)"]);
  } finally {
    await db.planSettingChange.deleteMany({ where: { byUserId: admin.userId } });
    await db.planSetting.deleteMany({});
    if (before.length) await db.planSetting.createMany({ data: before });
    await db.$disconnect();
  }
});
