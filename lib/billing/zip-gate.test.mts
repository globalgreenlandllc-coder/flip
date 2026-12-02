import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveSettings } from "../plans/settings.ts";
import { MemoryBillingStore } from "./store.ts";
import { zipGate, zipSearched, zipStanding, type ZipGateDeps } from "./zip-gate.ts";

const T = new Date("2026-12-02T12:00:00Z");
const days = (n: number) => new Date(T.getTime() + n * 86_400_000);
const selling = resolveSettings({ selling: true }, {});
const gate = (store: MemoryBillingStore, over: Partial<ZipGateDeps> = {}): ZipGateDeps => ({ settings: async () => selling, mode: () => "live", isAdmin: async () => false, store, now: () => T, ...over });

test("no door where nothing is on sale to the public, and none for an admin", async () => {
  const store = new MemoryBillingStore();
  const q = { userId: "ann", zips: ["98000"], take: true };
  assert.deepEqual(await zipGate(gate(store, { settings: async () => resolveSettings({}, {}) }), q), { gated: false });
  assert.deepEqual(await zipGate(gate(store, { mode: () => "test" }), q), { gated: false });
  assert.deepEqual(await zipGate(gate(store, { mode: () => null }), q), { gated: false });
  assert.deepEqual(await zipGate(gate(store, { isAdmin: async () => true }), q), { gated: false });
  assert.equal(store.zipPasses.length, 0);
});

test("a first search says the free ZIP code can open it and takes nothing; said yes to, it is taken once and the search goes through", async () => {
  const store = new MemoryBillingStore();
  const asked = await zipGate(gate(store), { userId: "ann", zips: ["98000"], take: true });
  assert.equal(asked.gated && !asked.ok && asked.title, "Use your free ZIP code on 98000");
  assert.deepEqual(asked.gated && !asked.ok && [asked.needs, asked.totalCents, asked.priceCents, asked.days], [[{ zip: "98000", how: "free" }], 0, 1500, 7]);
  assert.equal(store.zipPasses.length, 0);
  // What it would cost (an estimate): passes, and still takes nothing.
  assert.deepEqual(await zipGate(gate(store), { userId: "ann", zips: ["98000"], freeZip: "98000", take: false }), { gated: true, ok: true, open: [] });
  assert.equal(store.zipPasses.length, 0);
  const went = await zipGate(gate(store), { userId: "ann", zips: ["98000"], freeZip: "98000", take: true });
  assert.deepEqual(went, { gated: true, ok: true, open: [{ zip: "98000", until: days(7).toISOString() }], tookFree: store.zipPasses[0].id });
  assert.deepEqual(store.zipPasses.map((p) => [p.userId, p.mode, p.zip, p.source, p.purchaseId]), [["ann", "free", "98000", "free", null]]);
  // Again within its days: open, nothing more taken. Another ZIP code: bought, the free one is spent.
  await store.markZipsSearched({ userId: "ann", zips: ["98000"], at: T, mode: "live" });
  assert.deepEqual(await zipGate(gate(store), { userId: "ann", zips: ["98000"], take: true }), { gated: true, ok: true, open: [{ zip: "98000", until: days(7).toISOString() }] });
  const other = await zipGate(gate(store), { userId: "ann", zips: ["98000", "98001"], freeZip: "98001", take: true });
  assert.deepEqual(other.gated && !other.ok && [other.needs, other.totalCents, other.title, other.open], [[{ zip: "98001", how: "buy" }], 1500, "Open ZIP code 98001 for $15", [{ zip: "98000", until: days(7).toISOString() }]]);
  assert.equal(store.zipPasses.length, 1);
  // Run out: the same ZIP code is bought now.
  const later = await zipGate(gate(store, { now: () => days(8) }), { userId: "ann", zips: ["98000"], freeZip: "98000", take: true });
  assert.deepEqual(later.gated && !later.ok && later.needs, [{ zip: "98000", how: "buy" }]);
});

test("the free ZIP code is one, however many ask at once, and is never taken for a search that needs more than it", async () => {
  const store = new MemoryBillingStore();
  const answers = await Promise.all(["98000", "98001", "98002"].map((zip) => zipGate(gate(store), { userId: "ann", zips: [zip], freeZip: zip, take: true })));
  assert.equal(answers.filter((a) => a.gated && a.ok).length, 1);
  assert.equal(store.zipPasses.length, 1);
  // Two new ZIP codes with the free one unused: the first is the free one, the second is bought; nothing is taken.
  const bob = await zipGate(gate(store), { userId: "bob", zips: ["98000", "98001"], freeZip: "98000", take: true });
  assert.deepEqual(bob.gated && !bob.ok && [bob.needs, bob.totalCents], [[{ zip: "98000", how: "free" }, { zip: "98001", how: "buy" }], 1500]);
  assert.equal(store.zipPasses.filter((p) => p.userId === "bob").length, 0);
});

test("a ZIP code bought is open in the mode it was paid in; one bought with a test key opens nothing on the live site", async () => {
  const store = new MemoryBillingStore();
  await store.addZipPass({ userId: "ann", mode: "live", zip: "98000", source: "purchase", purchaseId: "pur_1", startsAt: T, until: days(7), endedAt: null, searchedAt: null, failedAt: null });
  await store.addZipPass({ userId: "ann", mode: "test", zip: "98001", source: "purchase", purchaseId: "pur_2", startsAt: T, until: days(7), endedAt: null, searchedAt: null, failedAt: null });
  const both = await zipGate(gate(store), { userId: "ann", zips: ["98000", "98001"], take: true });
  assert.deepEqual(both.gated && !both.ok && [both.open.map((o) => o.zip), both.needs], [["98000"], [{ zip: "98001", how: "free" }]]);
  // What the page shows before any search: the ones open, and whether the free one is left.
  assert.deepEqual(await zipStanding(gate(store), "ann"), { gated: true, open: [{ zip: "98000", until: days(7).toISOString() }], freeLeft: true, priceCents: 1500, days: 7 });
  assert.deepEqual(await zipStanding(gate(store, { isAdmin: async () => true }), "ann"), { gated: false });
});

test("after the search: ZIP codes whose homes were read say so, once; a free ZIP code taken for a search that read nothing is given back", async () => {
  const store = new MemoryBillingStore();
  // The search read nothing (the lookups ran out): the free one is the account's again, to use on any ZIP code.
  const first = await zipGate(gate(store), { userId: "ann", zips: ["98000"], freeZip: "98000", take: true });
  assert.ok(first.gated && first.ok && first.tookFree);
  assert.deepEqual(await zipSearched(gate(store), { userId: "ann", read: [], tookFree: first.gated && first.ok ? first.tookFree : undefined }), { returnedFree: true });
  assert.equal(store.zipPasses.length, 0);
  const again = await zipGate(gate(store), { userId: "ann", zips: ["98001"], take: true });
  assert.deepEqual(again.gated && !again.ok && again.needs, [{ zip: "98001", how: "free" }]);
  // Read: marked searched at that moment, kept, and never given back afterwards.
  const second = await zipGate(gate(store), { userId: "ann", zips: ["98001"], freeZip: "98001", take: true });
  assert.deepEqual(await zipSearched(gate(store), { userId: "ann", read: ["98001"], tookFree: second.gated && second.ok ? second.tookFree : undefined }), { returnedFree: false });
  assert.deepEqual(store.zipPasses.map((p) => [p.zip, p.searchedAt?.toISOString()]), [["98001", T.toISOString()]]);
  await zipSearched(gate(store, { now: () => days(1) }), { userId: "ann", read: ["98001"] });
  assert.equal(store.zipPasses[0].searchedAt?.toISOString(), T.toISOString());
  const later = await zipGate(gate(store, { now: () => days(1) }), { userId: "ann", zips: ["98001"], freeZip: "98001", take: true });
  assert.equal(later.gated && later.ok && later.tookFree, undefined);
  await store.returnFreeZip({ userId: "ann", passId: store.zipPasses[0].id });
  assert.equal(store.zipPasses.length, 1);
  // A bought pass is never given back this way, and nobody returns another person's.
  await store.addZipPass({ userId: "bob", mode: "live", zip: "98000", source: "purchase", purchaseId: "pur_1", startsAt: T, until: days(7), endedAt: null, searchedAt: null, failedAt: null });
  await store.returnFreeZip({ userId: "bob", passId: store.zipPasses[1].id });
  await store.returnFreeZip({ userId: "bob", passId: store.zipPasses[0].id });
  assert.equal(store.zipPasses.length, 2);
});

test("a search of a paid ZIP code that could not read its homes is recorded on the pass, so the refund the policy owes can be seen", async () => {
  const { refundOwed } = await import("./zip-pass.ts");
  const store = new MemoryBillingStore();
  await store.addZipPass({ userId: "ann", mode: "live", zip: "98000", source: "purchase", purchaseId: "pur_1", startsAt: T, until: days(7), endedAt: null, searchedAt: null, failedAt: null });
  await store.addZipPass({ userId: "ann", mode: "live", zip: "98001", source: "purchase", purchaseId: "pur_1", startsAt: T, until: days(7), endedAt: null, searchedAt: null, failedAt: null });
  // 98000 was read; 98001 could not be.
  await zipSearched(gate(store), { userId: "ann", read: ["98000"], failed: ["98001"] });
  assert.deepEqual(store.zipPasses.map((p) => [p.zip, Boolean(p.searchedAt), Boolean(p.failedAt), refundOwed(p)]), [["98000", true, false, false], ["98001", false, true, true]]);
  // A later search of 98001 works: paid for from then on, nothing owed, whatever it found.
  await zipSearched(gate(store, { now: () => days(1) }), { userId: "ann", read: ["98001"], failed: [] });
  assert.equal(refundOwed(store.zipPasses[1]), false);
  // Somebody else's ZIP codes, or one that has run out, are not touched.
  await zipSearched(gate(store, { now: () => days(9) }), { userId: "ann", read: [], failed: ["98000"] });
  await zipSearched(gate(store), { userId: "bob", read: [], failed: ["98000"] });
  assert.equal(store.zipPasses[0].failedAt, null);
});
