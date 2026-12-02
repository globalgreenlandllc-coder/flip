import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveSettings } from "../plans/settings.ts";
import { MemoryBillingStore } from "./store.ts";
import { checksStand, zipChecked, zipChecks, zipGate, zipSearched, zipStanding, type ZipGateDeps } from "./zip-gate.ts";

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
  assert.deepEqual(went, { gated: true, ok: true, open: [{ zip: "98000", until: days(7).toISOString() }], took: [{ id: store.zipPasses[0].id, zip: "98000", source: "free" }] });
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
  assert.deepEqual(await zipStanding(gate(store), "ann"), { gated: true, open: [{ zip: "98000", until: days(7).toISOString() }], freeLeft: true, priceCents: 1500, days: 7, checks: 5, plan: null });
  assert.deepEqual(await zipStanding(gate(store, { isAdmin: async () => true }), "ann"), { gated: false });
});

test("after the search: ZIP codes whose homes were read say so, once; a free ZIP code taken for a search that read nothing is given back", async () => {
  const store = new MemoryBillingStore();
  // The search read nothing (the lookups ran out): the free one is the account's again, to use on any ZIP code.
  const first = await zipGate(gate(store), { userId: "ann", zips: ["98000"], freeZip: "98000", take: true });
  assert.ok(first.gated && first.ok && first.took?.length === 1);
  assert.deepEqual(await zipSearched(gate(store), { userId: "ann", read: [], took: first.gated && first.ok ? first.took : undefined }), { returnedFree: true, returned: ["98000"] });
  assert.equal(store.zipPasses.length, 0);
  const again = await zipGate(gate(store), { userId: "ann", zips: ["98001"], take: true });
  assert.deepEqual(again.gated && !again.ok && again.needs, [{ zip: "98001", how: "free" }]);
  // Read: marked searched at that moment, kept, and never given back afterwards.
  const second = await zipGate(gate(store), { userId: "ann", zips: ["98001"], freeZip: "98001", take: true });
  assert.deepEqual(await zipSearched(gate(store), { userId: "ann", read: ["98001"], took: second.gated && second.ok ? second.took : undefined }), { returnedFree: false, returned: [] });
  assert.deepEqual(store.zipPasses.map((p) => [p.zip, p.searchedAt?.toISOString()]), [["98001", T.toISOString()]]);
  await zipSearched(gate(store, { now: () => days(1) }), { userId: "ann", read: ["98001"] });
  assert.equal(store.zipPasses[0].searchedAt?.toISOString(), T.toISOString());
  const later = await zipGate(gate(store, { now: () => days(1) }), { userId: "ann", zips: ["98001"], freeZip: "98001", take: true });
  assert.equal(later.gated && later.ok && later.took, undefined);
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

// The monthly plan (2026-12-02): its billing cycle began three days ago; five ZIP codes are included in each.
const subscriber = (store: MemoryBillingStore, over: Partial<ZipGateDeps> = {}) => gate(store, { plan: async () => ({ periodStart: days(-3) }), ...over });
const freeUsed = (store: MemoryBillingStore, userId: string) => store.addZipPass({ userId, mode: "free", zip: "98009", source: "free", purchaseId: null, startsAt: days(-30), until: days(-23), endedAt: null, searchedAt: days(-30), failedAt: null });

test("a subscriber's search: the free ZIP code first, then the ones the plan includes, asked before anything is taken; five a billing cycle, then bought; the next cycle starts again", async () => {
  const store = new MemoryBillingStore();
  const asked = await zipGate(subscriber(store), { userId: "ann", zips: ["98000", "98001"], take: true });
  assert.deepEqual(asked.gated && !asked.ok && [asked.needs, asked.totalCents, asked.title, asked.plan], [[{ zip: "98000", how: "free" }, { zip: "98001", how: "plan" }], 0, "Open 98000 and 98001 with your free and included ZIP codes", { left: 5, of: 5 }]);
  // A yes to one of the two is not a yes to the search, and an estimate takes nothing.
  const half = await zipGate(subscriber(store), { userId: "ann", zips: ["98000", "98001"], use: ["98001"], take: true });
  assert.equal(half.gated && half.ok, false);
  assert.deepEqual(await zipGate(subscriber(store), { userId: "ann", zips: ["98000", "98001"], use: ["98000", "98001"], take: false }), { gated: true, ok: true, open: [], plan: { left: 5, of: 5 } });
  assert.equal(store.zipPasses.length, 0);
  const went = await zipGate(subscriber(store), { userId: "ann", zips: ["98000", "98001"], use: ["98000", "98001"], take: true });
  assert.deepEqual(went.gated && went.ok && [went.open.map((o) => o.zip), went.took?.map((t) => [t.zip, t.source]), went.plan], [["98000", "98001"], [["98000", "free"], ["98001", "plan"]], { left: 4, of: 5 }]);
  assert.deepEqual(store.zipPasses.map((p) => [p.mode, p.zip, p.source, p.purchaseId, p.until.toISOString()]), [["free", "98000", "free", null, days(7).toISOString()], ["live", "98001", "plan", null, days(7).toISOString()]]);
  const standing = await zipStanding(subscriber(store), "ann");
  assert.deepEqual(standing.gated && [standing.open.map((o) => o.zip), standing.freeLeft, standing.checks, standing.plan], [["98000", "98001"], false, 5, { left: 4, of: 5 }]);
  // The four left go in one search; the one open already needs nothing.
  const four = ["98002", "98003", "98004", "98005"];
  const rest = await zipGate(subscriber(store), { userId: "ann", zips: ["98001", ...four], use: four, take: true });
  assert.deepEqual(rest.gated && rest.ok && rest.took?.map((t) => t.source), ["plan", "plan", "plan", "plan"]);
  // The sixth of the cycle is bought: nothing more of the plan's is taken, and nothing is charged by itself.
  const sixth = await zipGate(subscriber(store), { userId: "ann", zips: ["98006"], use: ["98006"], take: true });
  assert.deepEqual(sixth.gated && !sixth.ok && [sixth.needs, sixth.totalCents, sixth.title, sixth.plan], [[{ zip: "98006", how: "buy" }], 1500, "Open ZIP code 98006 for $15", { left: 0, of: 5 }]);
  assert.equal(store.zipPasses.filter((p) => p.source === "plan").length, 5);
  // The next billing cycle: five again. One opened in the cycle before is still open for its days.
  const renewed = await zipGate(subscriber(store, { plan: async () => ({ periodStart: days(5) }), now: () => days(6) }), { userId: "ann", zips: ["98001", "98006"], take: true });
  assert.deepEqual(renewed.gated && !renewed.ok && [renewed.open.map((o) => o.zip), renewed.needs, renewed.plan], [["98001"], [{ zip: "98006", how: "plan" }], { left: 5, of: 5 }]);
  // The plan gone (cancelled and ended): a new ZIP code is bought; what was opened stays open for its days.
  const gone = await zipGate(gate(store, { plan: async () => null, now: () => days(6) }), { userId: "ann", zips: ["98001", "98006"], use: ["98006"], take: true });
  assert.deepEqual(gone.gated && !gone.ok && [gone.open.map((o) => o.zip), gone.needs, gone.plan], [["98001"], [{ zip: "98006", how: "buy" }], undefined]);
});

test("an included ZIP code whose search read nothing is given back to the plan; one that was read is kept for good", async () => {
  const store = new MemoryBillingStore();
  await freeUsed(store, "ann");
  const went = await zipGate(subscriber(store), { userId: "ann", zips: ["98000", "98001"], use: ["98000", "98001"], take: true });
  assert.ok(went.gated && went.ok && went.took?.length === 2);
  assert.deepEqual(await zipSearched(subscriber(store), { userId: "ann", read: ["98000"], failed: ["98001"], took: went.gated && went.ok ? went.took : undefined }), { returnedFree: false, returned: ["98001"] });
  assert.deepEqual(store.zipPasses.filter((p) => p.source === "plan").map((p) => [p.zip, Boolean(p.searchedAt)]), [["98000", true]]);
  const standing = await zipStanding(subscriber(store), "ann");
  assert.deepEqual(standing.gated && standing.plan, { left: 4, of: 5 });
  // Searched once, it is never handed back.
  await store.returnFreeZip({ userId: "ann", passId: store.zipPasses.find((p) => p.zip === "98000")!.id });
  assert.equal(store.zipPasses.filter((p) => p.source === "plan").length, 1);
});

test("the plan's ZIP codes are never more than it includes, however many searches ask at once; a search that also needs a purchase takes none of them", async () => {
  const store = new MemoryBillingStore();
  await freeUsed(store, "ann");
  const two = subscriber(store, { settings: async () => resolveSettings({ selling: true, "plan.zips": 2 }, {}) });
  const answers = await Promise.all(["98000", "98001", "98002", "98003"].map((zip) => zipGate(two, { userId: "ann", zips: [zip], use: [zip], take: true })));
  assert.equal(answers.filter((a) => a.gated && a.ok).length, 2);
  assert.equal(store.zipPasses.filter((p) => p.source === "plan").length, 2);
  // One left of the plan's and two new ZIP codes: the second is bought, so nothing is taken until it is.
  await freeUsed(store, "bob");
  const one = subscriber(store, { settings: async () => resolveSettings({ selling: true, "plan.zips": 1 }, {}) });
  const mixed = await zipGate(one, { userId: "bob", zips: ["98000", "98001"], use: ["98000", "98001"], take: true });
  assert.deepEqual(mixed.gated && !mixed.ok && [mixed.needs, mixed.totalCents, mixed.lines[0]], [[{ zip: "98000", how: "plan" }, { zip: "98001", how: "buy" }], 1500, "98000: one of the ZIP codes your monthly plan includes (0 of 1 left this billing month after it). It stays open for 7 days."]);
  assert.equal(store.zipPasses.filter((p) => p.userId === "bob" && p.source === "plan").length, 0);
});

test("Check homes: an open ZIP code lets five of its homes be checked; a look that gave no result gives its place back; an admin and a site that sells nothing have no count", async () => {
  const store = new MemoryBillingStore();
  const bought = (userId: string, zip: string, from: Date, purchaseId: string) => store.addZipPass({ userId, mode: "live", zip, source: "purchase", purchaseId, startsAt: from, until: new Date(from.getTime() + 7 * 86_400_000), endedAt: null, searchedAt: from, failedAt: null });
  await bought("ann", "98000", T, "pur_1");
  const homes = (...ids: string[]) => ids.map((id) => ({ id, zip: "98000" }));
  const first = await zipChecks(gate(store), { userId: "ann", homes: homes("h1", "h2", "h3", "h4", "h5", "h6") });
  if (!first.gated) throw new Error("the door is on here");
  assert.deepEqual([first.allowed, first.refused, first.places.filter((p) => p.own).length, first.zips, first.of], [["h1", "h2", "h3", "h4", "h5"], ["h6"], 5, [{ zip: "98000", used: 5, of: 5 }], 5]);
  // Three gave a result; two did not (the lookups ran out): their places are free again, and the count says three.
  await zipChecked(gate(store), { userId: "ann", held: first, done: ["h1", "h2", "h3"], failed: ["h4", "h5"] });
  assert.deepEqual(checksStand(first, ["h4", "h5"]), [{ zip: "98000", used: 3, of: 5 }]);
  assert.deepEqual(store.zipChecks.map((c) => [c.listingId, c.status]), [["h1", "done"], ["h2", "done"], ["h3", "done"]]);
  // One checked before goes again for nothing; two new ones take the last places; the next is refused.
  const nextDay = gate(store, { now: () => days(1) });
  const second = await zipChecks(nextDay, { userId: "ann", homes: homes("h1", "h6", "h7", "h8") });
  if (!second.gated) throw new Error("the door is on here");
  assert.deepEqual([second.allowed, second.refused, second.places.filter((p) => p.own).map((p) => p.id)], [["h1", "h6", "h7"], ["h8"], ["h6", "h7"]]);
  await zipChecked(nextDay, { userId: "ann", held: second, done: ["h1", "h6", "h7"], failed: [] });
  const third = await zipChecks(nextDay, { userId: "ann", homes: homes("h4") });
  assert.deepEqual(third.gated && [third.allowed, third.refused, third.zips], [[], ["h4"], [{ zip: "98000", used: 5, of: 5 }]]);
  // Two presses at once never check more than the ZIP code allows.
  await bought("bob", "98001", T, "pur_2");
  const both = await Promise.all([["a", "b", "c"], ["d", "e", "f"]].map((ids) => zipChecks(gate(store), { userId: "bob", homes: ids.map((id) => ({ id, zip: "98001" })) })));
  assert.equal(both.flatMap((b) => (b.gated ? b.allowed : [])).length, 5);
  // The same ZIP code opened again after its days ran out: five again.
  await bought("ann", "98000", days(8), "pur_3");
  const fresh = await zipChecks(gate(store, { now: () => days(9) }), { userId: "ann", homes: homes("h8") });
  assert.deepEqual(fresh.gated && [fresh.allowed, fresh.zips], [["h8"], [{ zip: "98000", used: 1, of: 5 }]]);
  // A home of a ZIP code that is not open is not checked. No door: no count.
  const closed = await zipChecks(gate(store), { userId: "ann", homes: [{ id: "x", zip: "98005" }] });
  assert.deepEqual(closed.gated && [closed.allowed, closed.refused, closed.zips], [[], ["x"], []]);
  assert.deepEqual(await zipChecks(gate(store, { isAdmin: async () => true }), { userId: "ann", homes: homes("h9") }), { gated: false });
  assert.deepEqual(await zipChecks(gate(store, { settings: async () => resolveSettings({}, {}) }), { userId: "ann", homes: homes("h9") }), { gated: false });
});

test("two looks at one home at once: a look that fails gives back only the place it reserved itself, and a look that gives a result always holds a place", async () => {
  const pass = (store: MemoryBillingStore) => store.addZipPass({ userId: "ann", mode: "live", zip: "98000", source: "purchase", purchaseId: "pur_1", startsAt: T, until: days(7), endedAt: null, searchedAt: T, failedAt: null });
  const home = [{ id: "h1", zip: "98000" }];
  const held = async (store: MemoryBillingStore) => {
    const answer = await zipChecks(gate(store), { userId: "ann", homes: home });
    if (!answer.gated) throw new Error("the door is on here");
    return answer;
  };
  // A reserves the place; B, a moment later, goes ahead on A's reservation (not its own).
  const one = new MemoryBillingStore();
  await pass(one);
  const a = await held(one);
  const b = await held(one);
  assert.deepEqual([a.places.map((p) => p.own), b.places.map((p) => p.own), one.zipChecks.length], [[true], [false], 1]);
  // B's look fails first: A's reservation is not B's to give back. A's then gives a result: the place is held.
  await zipChecked(gate(one), { userId: "ann", held: b, done: [], failed: ["h1"] });
  assert.deepEqual(one.zipChecks.map((c) => c.status), ["reserved"]);
  await zipChecked(gate(one), { userId: "ann", held: a, done: ["h1"], failed: [] });
  assert.deepEqual(one.zipChecks.map((c) => [c.listingId, c.status]), [["h1", "done"]]);
  // The other way round: A's look fails first and gives its place back; B's then gives a result, and holds one all the same.
  const two = new MemoryBillingStore();
  await pass(two);
  const a2 = await held(two);
  const b2 = await held(two);
  await zipChecked(gate(two), { userId: "ann", held: a2, done: [], failed: ["h1"] });
  assert.equal(two.zipChecks.length, 0);
  await zipChecked(gate(two), { userId: "ann", held: b2, done: ["h1"], failed: [] });
  assert.deepEqual(two.zipChecks.map((c) => [c.listingId, c.status, c.passId === a2.places[0].passId]), [["h1", "done", true]]);
  // Both fail: no place is held. Both give a result: one place, not two.
  const three = new MemoryBillingStore();
  await pass(three);
  const [a3, b3] = [await held(three), await held(three)];
  await zipChecked(gate(three), { userId: "ann", held: b3, done: [], failed: ["h1"] });
  await zipChecked(gate(three), { userId: "ann", held: a3, done: [], failed: ["h1"] });
  assert.equal(three.zipChecks.length, 0);
  const [a4, b4] = [await held(three), await held(three)];
  await zipChecked(gate(three), { userId: "ann", held: a4, done: ["h1"], failed: [] });
  await zipChecked(gate(three), { userId: "ann", held: b4, done: ["h1"], failed: [] });
  assert.deepEqual(three.zipChecks.map((c) => c.status), ["done"]);
});

test("a plan that includes no ZIP codes says nothing of them: no count on the page, none in the door's answer", async () => {
  const store = new MemoryBillingStore();
  await freeUsed(store, "ann");
  const none = subscriber(store, { settings: async () => resolveSettings({ selling: true, "plan.zips": 0 }, {}) });
  const standing = await zipStanding(none, "ann");
  assert.equal(standing.gated && standing.plan, null);
  const asked = await zipGate(none, { userId: "ann", zips: ["98000"], use: ["98000"], take: true });
  assert.deepEqual(asked.gated && !asked.ok && [asked.needs, asked.plan, asked.lines.some((l) => /monthly plan/.test(l))], [[{ zip: "98000", how: "buy" }], undefined, false]);
});
