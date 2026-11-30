import { test } from "node:test";
import assert from "node:assert/strict";
import { adminEmails } from "../admin/access.ts";
import { RESEARCHED_LIST, priceHouse, researchedRow } from "../engine/prices.ts";
import { priceEditor } from "./guard.ts";
import { previewOf } from "./preview.ts";
import { FACTOR_ROW, createPriceReader, memoryPriceDb, readPriceList, resetRow, saveEdit, saveFactor } from "./store.ts";
import { OLD_COSTS_NOTE, costsNote, listDay, pricesWords } from "./words.ts";

const OWNER = { userId: "user_owner", userName: "Owner" };
const kitchen = (list: Awaited<ReturnType<typeof readPriceList>>) => list.rows.find((r) => r.id === "kitchen.replace")!;

test("store: a fresh database gives the researched list, version 0", async () => {
  const list = await readPriceList(memoryPriceDb());
  assert.deepEqual(list, RESEARCHED_LIST);
  assert.deepEqual([list.version, list.edited, list.factor], [0, [], 1]);
});

test("store: the owner's edit stands over the researched value, raises the version, and is written to the history", async () => {
  const db = memoryPriceDb();
  const saved = await saveEdit(db, OWNER, "kitchen.replace", { price: 28_000, low: 22_000, high: 45_000, labor: 0.35 });
  assert.deepEqual(saved, { ok: true, version: 1 });
  let list = await readPriceList(db);
  assert.deepEqual([kitchen(list).price, kitchen(list).low, kitchen(list).high, kitchen(list).labor], [28_000, 22_000, 45_000, 0.35]);
  assert.deepEqual([list.version, list.edited], [1, ["kitchen.replace"]]);
  assert.notEqual(list.updatedAt, RESEARCHED_LIST.updatedAt);
  // A second edit: the history holds both, newest first, each with what stood before.
  assert.deepEqual(await saveEdit(db, OWNER, "kitchen.replace", { price: 30_000, low: 22_000, high: 45_000, labor: 0.35 }), { ok: true, version: 2 });
  const history = await db.history(10);
  assert.deepEqual(history.map((h) => [h.id, h.rowId, h.kind, h.userId, h.userName, h.before.price, h.after.price]), [
    [2, "kitchen.replace", "edit", "user_owner", "Owner", 28_000, 30_000],
    [1, "kitchen.replace", "edit", "user_owner", "Owner", 40_000, 28_000],
  ]);
  // Back to the researched value: the row is the researched one again, and the reset is in the history too.
  assert.deepEqual(await resetRow(db, OWNER, "kitchen.replace"), { ok: true, version: 3 });
  list = await readPriceList(db);
  assert.deepEqual([kitchen(list).price, list.edited, list.version], [40_000, [], 3]);
  const reset = (await db.history(1))[0];
  assert.deepEqual([reset.kind, reset.before.price, reset.after.price], ["reset", 30_000, 40_000]);
});

test("store: nothing out of bounds and no unknown job is saved, and nothing is written when it is refused", async () => {
  const db = memoryPriceDb();
  const refused = [
    await saveEdit(db, OWNER, "kitchen.replace", { price: 5_000_000, low: 1, high: 6_000_000, labor: 0.3 }),
    await saveEdit(db, OWNER, "kitchen.replace", { price: -1, low: 0, high: 10, labor: 0.3 }),
    await saveEdit(db, OWNER, "kitchen.replace", { price: 30_000, low: 40_000, high: 50_000, labor: 0.3 }),
    await saveEdit(db, OWNER, "kitchen.replace", { price: 30_000, low: 20_000, high: 50_000, labor: 3 }),
    await saveEdit(db, OWNER, "kitchen.replace", { price: NaN, low: 20_000, high: 50_000, labor: 0.3 }),
    await saveEdit(db, OWNER, "sauna.replace", { price: 30_000, low: 20_000, high: 50_000, labor: 0.3 }),
    await saveEdit(db, OWNER, FACTOR_ROW, { price: 1.5, low: 1.5, high: 1.5, labor: 0 }),
    await resetRow(db, OWNER, "no.such-row"),
    await saveFactor(db, OWNER, 5),
    await saveFactor(db, OWNER, NaN),
  ];
  for (const r of refused) assert.equal(r.ok, false);
  assert.deepEqual(await db.history(10), []);
  assert.deepEqual(await readPriceList(db), RESEARCHED_LIST);
});

test("store: the region factor multiplies every price for new analyses, and is in the history", async () => {
  const db = memoryPriceDb();
  assert.deepEqual(await saveFactor(db, OWNER, 1.1), { ok: true, version: 1 });
  const list = await readPriceList(db);
  assert.deepEqual([list.factor, list.edited, list.version], [1.1, [], 1]);
  assert.ok(Math.abs(priceHouse(list, { sqft: 1_800, baths: 2 }).prices.kitchen.replace.likely - 44_000) < 0.01);
  assert.equal(kitchen(list).price, 40_000, "the list's own rows are not rewritten");
  // Back to 1 removes it.
  await saveFactor(db, OWNER, 1);
  assert.equal((await readPriceList(db)).factor, 1);
  assert.deepEqual((await db.history(2)).map((h) => [h.rowId, h.before.price, h.after.price]), [[FACTOR_ROW, 1.1, 1], [FACTOR_ROW, 1, 1.1]]);
});

test("store: an analysis reads the list at most once a minute, and a change shows from the next read", async () => {
  const db = memoryPriceDb();
  let reads = 0;
  const counted = { ...db, rows: async () => (reads++, db.rows()) };
  let t = 1_000_000;
  const reader = createPriceReader(counted, () => t);
  assert.equal((await reader.current()).version, 0);
  await saveEdit(db, OWNER, "kitchen.replace", { price: 28_000, low: 22_000, high: 45_000, labor: 0.3 });
  // Within the minute the kept list answers; twenty analyses at once still cost one read.
  await Promise.all(Array.from({ length: 20 }, () => reader.current()));
  assert.deepEqual([(await reader.current()).version, reads], [0, 1]);
  t += 60_001;
  const [a, b] = await Promise.all([reader.current(), reader.current()]);
  assert.deepEqual([a.version, b.version, reads], [1, 1, 2]);
  assert.equal(kitchen(a).price, 28_000);
  // The copy of the server that made the change forgets at once.
  await saveEdit(db, OWNER, "kitchen.replace", { price: 26_000, low: 22_000, high: 45_000, labor: 0.3 });
  reader.forget();
  assert.equal(kitchen(await reader.current()).price, 26_000);
});

test("store: when the database cannot be read an analysis still gets a list — the one read last, else the researched one", async () => {
  const errors = console.error;
  console.error = () => {};
  try {
    const down = memoryPriceDb();
    down.failing = true;
    assert.deepEqual(await createPriceReader(down).current(), RESEARCHED_LIST);
    const db = memoryPriceDb();
    await saveEdit(db, OWNER, "kitchen.replace", { price: 28_000, low: 22_000, high: 45_000, labor: 0.3 });
    let t = 0;
    const reader = createPriceReader(db, () => t);
    assert.equal(kitchen(await reader.current()).price, 28_000);
    db.failing = true;
    t += 120_000;
    assert.equal(kitchen(await reader.current()).price, 28_000, "the list read last, not the researched one");
    db.failing = false;
    t += 120_000;
    assert.equal((await reader.current()).version, 1);
  } finally {
    console.error = errors;
  }
});

test("access: only an admin, through an address the sign-in service verified, may change the list", () => {
  const admins = adminEmails({ FLIP_ADMIN_EMAILS: "owner@stand.test" });
  const user = (email: string, status: string | null) => ({ id: "user_1", firstName: "Sam", lastName: "Owner", emailAddresses: [{ emailAddress: email, verification: { status } }] });
  assert.deepEqual(priceEditor(user("owner@stand.test", "verified"), admins), { userId: "user_1", userName: "Sam Owner" });
  assert.deepEqual(priceEditor(user("OWNER@stand.test", "verified"), admins), { userId: "user_1", userName: "Sam Owner" });
  assert.equal(priceEditor(null, admins), null, "signed out");
  assert.equal(priceEditor(user("someone@else.test", "verified"), admins), null, "not an admin");
  assert.equal(priceEditor(user("owner@stand.test", "unverified"), admins), null, "an address not verified as theirs");
  assert.equal(priceEditor(user("owner@stand.test", null), admins), null);
  assert.equal(priceEditor(user("owner@stand.test", "verified"), adminEmails({})), null, "no admins set: nobody");
  // The history keeps a name, never the address.
  assert.equal(priceEditor({ id: "user_2", emailAddresses: [{ emailAddress: "owner@stand.test", verification: { status: "verified" } }] }, admins)!.userName, null);
});

test("preview: a typical house at the three approaches and the three repair sizes, worked out from the list given", async () => {
  const p = previewOf(RESEARCHED_LIST);
  // Cosmetic: kitchen, two bathrooms and the floors refreshed, paint, outside and yard; and the three systems' service budgets.
  const systems = 2_250 + 3_000 + 1_000;
  assert.equal(p.cosmetic, 15_000 + 13_000 + 8_100 + 5_400 + 7_000 + 1_500 + systems);
  assert.equal(p.premium, 40_000 + 44_000 + 12_600 + 5_400 + 1_620 * 11 + 8_000 + systems);
  // Market-ready is the analysis' plan: since 2026-11-30 it follows the photos (the kitchen, both bathrooms and the floors
  // replaced; the paint, the outside and the yard refreshed), whatever the rough value estimate says.
  assert.equal(p.ready, 40_000 + 44_000 + 12_600 + 5_400 + 7_000 + 1_500 + systems);
  assert.ok(p.cosmetic <= p.ready && p.ready <= p.premium);
  assert.ok(p.light < p.medium && p.medium < p.heavy);
  // The owner's edit moves what it prices, and nothing else.
  const db = memoryPriceDb();
  await saveEdit(db, OWNER, "kitchen.replace", { price: 28_000, low: 22_000, high: 45_000, labor: 0.3 });
  const after = previewOf(await readPriceList(db));
  assert.deepEqual([after.cosmetic, after.light], [p.cosmetic, p.light]);
  assert.deepEqual([p.premium - after.premium, p.ready - after.ready, p.medium - after.medium, p.heavy - after.heavy], [12_000, 12_000, 12_000, 12_000]);
  // A medium repair is a kitchen remodel with the bathrooms refreshed.
  assert.equal(p.medium, 40_000 + 13_000 + 12_600 + 5_400 + 7_000 + 1_500 + 2_250);
  assert.ok(researchedRow("kitchen.replace")!.price === 40_000);
});

test("words: costs are called typical prices from the list, with its day; a plan priced before the list says what it was", () => {
  const stamp = { version: 2, updatedAt: "2026-12-03T02:00:00.000Z", region: "Seattle–Tacoma", factor: 1, inRegion: true as boolean | null };
  // The day is the area's own (6 PM on December 2 in Seattle), not UTC's.
  assert.equal(listDay(stamp.updatedAt), "December 2, 2026");
  assert.equal(costsNote(stamp), "Costs are typical Seattle–Tacoma prices from RenoFlip's price list (updated December 2, 2026), not a quote for this house. Set your own in the plan or in My numbers.");
  assert.equal(costsNote({ ...stamp, inRegion: null }), costsNote(stamp), "a ZIP code that is not known claims nothing");
  assert.match(costsNote({ ...stamp, inRegion: false }), /This house is outside that area: adjust the costs in the plan\.$/);
  // The researched list, as it ships, reads as the day of the research on the area's clock.
  assert.equal(listDay(RESEARCHED_LIST.updatedAt), "November 30, 2026");
  assert.equal(costsNote(null), OLD_COSTS_NOTE);
  assert.equal(costsNote(undefined), "Costs are placeholder contractor rates for the Seattle area, not quotes for this house.");
  // No sentence calls a price a quote.
  for (const s of [costsNote(stamp), costsNote({ ...stamp, inRegion: false })]) assert.ok(/not a quote/.test(s) && !/\bis a quote\b/.test(s));
});

test("store: a read under way when the list changes does not put the old list back, and a newer list is never replaced by an older", async () => {
  const db = memoryPriceDb();
  let release: (() => void) | null = null;
  let slow = false;
  const gated = {
    ...db,
    rows: async () => {
      const rows = await db.rows();
      if (slow) await new Promise<void>((r) => (release = r));
      return rows;
    },
  };
  const t = 0;
  const reader = createPriceReader(gated, () => t);
  // A read starts on the old list and is held...
  slow = true;
  const inFlight = reader.current();
  await new Promise((r) => setTimeout(r, 0));
  // ...the owner saves a change on this copy of the server, which forgets...
  slow = false;
  await saveEdit(db, OWNER, "kitchen.replace", { price: 28_000, low: 22_000, high: 45_000, labor: 0.3 });
  reader.forget();
  // ...the next analysis reads the new list...
  assert.equal(kitchen(await reader.current()).price, 28_000);
  // ...and the old read, finishing late, is not kept.
  release!();
  assert.equal(kitchen(await inFlight).price, 28_000, "the late read finds a newer list kept and answers with that one");
  assert.equal(kitchen(await reader.current()).price, 28_000, "and the old list is not what this copy keeps");
  // With nothing kept, a late read of an older generation answers its caller but is not kept.
  const db2 = memoryPriceDb();
  let release2: (() => void) | null = null;
  let slow2 = true;
  const reader2 = createPriceReader({ ...db2, rows: async () => { const rows = await db2.rows(); if (slow2) await new Promise<void>((r) => (release2 = r)); return rows; } }, () => t);
  const late = reader2.current();
  await new Promise((r) => setTimeout(r, 0));
  slow2 = false;
  await saveEdit(db2, OWNER, "kitchen.replace", { price: 28_000, low: 22_000, high: 45_000, labor: 0.3 });
  reader2.forget();
  release2!();
  assert.equal(kitchen(await late).price, 40_000);
  assert.equal(kitchen(await reader2.current()).price, 28_000, "the next read is a new one, not the late old list");
});

test("store: a price more than 5× or under a fifth of the researched value is saved only when the admin means it", async () => {
  const db = memoryPriceDb();
  const big = await saveEdit(db, OWNER, "kitchen.replace", { price: 250_000, low: 40_000, high: 300_000, labor: 0.3 });
  assert.equal(big.ok, false);
  assert.match((big as { error: string }).error, /more than 5 times the researched value \(\$40,000\)\. Tick "I mean it" to save it\./);
  const small = await saveEdit(db, OWNER, "kitchen.replace", { price: 5_000, low: 4_000, high: 45_000, labor: 0.3 });
  assert.match((small as { error: string }).error, /less than a fifth/);
  assert.deepEqual(await db.history(5), []);
  assert.deepEqual(await saveEdit(db, OWNER, "kitchen.replace", { price: 250_000, low: 40_000, high: 300_000, labor: 0.3 }, { meanIt: true }), { ok: true, version: 1 });
  assert.equal(await db.historyCount(), 1);
});

test("words: a region factor is said wherever the costs are", () => {
  const stamp = { version: 3, updatedAt: "2026-12-03T02:00:00.000Z", region: "Seattle–Tacoma", factor: 1.15, inRegion: true as boolean | null };
  assert.equal(costsNote(stamp), "Costs are typical Seattle–Tacoma prices × 1.15 from RenoFlip's price list (updated December 2, 2026), not a quote for this house. Set your own in the plan or in My numbers.");
  assert.equal(pricesWords({ region: "Seattle–Tacoma", factor: 1 }), "typical Seattle–Tacoma prices");
});
