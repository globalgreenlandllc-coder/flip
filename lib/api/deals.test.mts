import { test } from "node:test";
import assert from "node:assert/strict";
import { createCheckHandler, createCompareHandler, createFindHandler, readCompared, readSearch } from "./deals.ts";
import { marketSealed } from "../listing/market-seal.ts";
import { marketOfHome } from "../listing/listing-market.ts";
import { MemoryDataStore } from "../data/budget.ts";
import { createDealFinder } from "../data/deal-finder.ts";
import { createHouseData } from "../data/house-data.ts";
import { TODAY, fakeRentcast, listing, record, soldHomes } from "../data/rentcast-fixtures.mts";

const GOOD = { zips: ["98000"], price: { min: 200_000, max: 600_000 }, targetProfit: 60_000, repair: "medium", propertyType: "Single Family" };

function rig(user: string | null = "ann", connected = true) {
  const api = fakeRentcast([...soldHomes(40), record(501, { north: 0.1 })], [listing(501, { asking: 250_000, north: 0.1 }), listing(502, { asking: 480_000, east: 0.1 })]);
  const store = new MemoryDataStore();
  const settings = () => (connected ? { key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } } : null);
  const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch }) });
  const searched: string[] = [];
  const deps = { userId: async () => user, finder, searched: async (who: string) => void searched.push(who) };
  const call = async (handler: (req: Request) => Promise<Response>, body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  return { api, store, searched, find: (body: unknown) => call(createFindHandler(deps), body), check: (body: unknown) => call(createCheckHandler(deps), body), compare: (body: unknown) => call(createCompareHandler(deps), body) };
}

test("deals: a signed-out caller gets 401 and nothing is asked", async () => {
  const r = rig(null);
  assert.deepEqual([(await r.find(GOOD)).status, (await r.check({ ...GOOD, ids: ["x"] })).status, r.api.calls.length], [401, 401, 0]);
});

test("deals: a search that is not well formed is refused, in plain words, before anything is asked", async () => {
  const r = rig();
  const cases: [unknown, RegExp][] = [
    ["not json", /Body must be JSON/],
    [[], /Body must be a JSON object/],
    [{ ...GOOD, zips: [] }, /at least one zip code/],
    [{ ...GOOD, zips: ["9800"] }, /five digits/],
    [{ ...GOOD, zips: ["98000", "98001", "98002", "98003", "98004", "98005"] }, /at most 5 zip codes/],
    [{ ...GOOD, price: { min: 700_000, max: 600_000 } }, /lowest price is above the highest/],
    [{ ...GOOD, price: { min: "a", max: 600_000 } }, /lowest price must be a number/],
    [{ ...GOOD, targetProfit: -5 }, /profit you want must be a number/],
    [{ ...GOOD, targetProfit: 500 }, /profit you want must be a number from 1,000/],
    [{ ...GOOD, repair: "gut" }, /light, medium or heavy/],
    [{ ...GOOD, propertyType: "Land" }, /Single Family, Townhouse, Condo/],
  ];
  for (const [body, error] of cases) {
    const res = await r.find(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.match(res.body.error, error);
  }
  assert.equal(r.api.calls.length, 0);
  // The same zip code twice is one zip code; spaces around it do not matter.
  assert.deepEqual(readSearch({ ...GOOD, zips: [" 98000 ", "98000"] }).zips, ["98000"]);
});

test("deals: a search answers with the homes, the areas read, the lookups, and the word untested", async () => {
  const r = rig();
  const res = await r.find(GOOD);
  assert.equal(res.status, 200);
  assert.equal(res.body.untested, true);
  assert.deepEqual([res.body.connected, res.body.areas[0].status, res.body.homes.length, res.body.homes[0].screen.heat, res.body.homes[1].screen.heat], [true, "ok", 2, "hot", "cold"]);
  assert.deepEqual(res.body.lookups, { used: 2, of: 45, mine: 2, myShare: 30 });
  assert.deepEqual(res.body.search, { ...GOOD, price: [200_000, 600_000] });
  // Nothing in it is a verdict.
  assert.doesNotMatch(JSON.stringify(res.body), /"GO"|"verdict"/);
});

test("deals: not connected, a search says so and asks nothing", async () => {
  const r = rig("ann", false);
  const res = await r.find(GOOD);
  assert.deepEqual([res.status, res.body.connected, res.body.homes, r.api.calls.length], [200, false, [], 0]);
});

test("deals: a closer look takes the homes chosen, five at most", async () => {
  const r = rig();
  const first = await r.find(GOOD);
  const id = first.body.homes[0].listing.id;
  const res = await r.check({ ...GOOD, ids: [id] });
  assert.equal(res.status, 200);
  assert.equal(res.body.homes.find((h: { listing: { id: string } }) => h.listing.id === id).checked.status, "ok");
  assert.match((await r.check({ ...GOOD, ids: [] })).body.error, /Choose the homes/);
  assert.match((await r.check({ ...GOOD, ids: ["a", "b", "c", "d", "e", "f"] })).body.error, /5 homes at most/);
  assert.match((await r.check({ ...GOOD, ids: [7] })).body.error, /Choose the homes/);
});

test("deals: what a search may cost is answered first, asking nothing", async () => {
  const r = rig();
  const before = await r.find({ ...GOOD, estimate: true });
  assert.equal(before.status, 200);
  assert.deepEqual([before.body.estimate.upTo, before.body.estimate.zips, before.body.homes, r.api.calls.length], [3, [{ zip: "98000", upTo: 3 }], undefined, 0]);
  await r.find(GOOD);
  const after = await r.find({ ...GOOD, estimate: true });
  assert.deepEqual([after.body.estimate.upTo, r.api.calls.length], [0, 2]);
  // Only the word true asks for an estimate.
  const real = await r.find({ ...GOOD, estimate: "yes" });
  assert.equal(real.body.estimate, undefined);
  assert.equal(real.body.untested, true);
});

test("deals: a person is noted as having searched only when a search of theirs was answered", async () => {
  // An estimate asks what a search may use: it is not a search.
  const r = rig();
  assert.equal((await r.find({ ...GOOD, estimate: true })).status, 200);
  assert.deepEqual(r.searched, []);
  // A search that reads its zip code: noted, once a search.
  assert.equal((await r.find(GOOD)).status, 200);
  assert.deepEqual(r.searched, ["ann"]);
  // The same search again is answered from what was kept (no lookup): still a search of theirs.
  const calls = r.api.calls.length;
  assert.equal((await r.find(GOOD)).status, 200);
  assert.deepEqual([r.api.calls.length, r.searched], [calls, ["ann", "ann"]]);
  // A search that is refused, and one on a site with no sold prices connected: nothing is noted.
  assert.equal((await r.find({ ...GOOD, zips: [] })).status, 400);
  assert.deepEqual(r.searched, ["ann", "ann"]);
  const off = rig("bea", false);
  const none = await off.find(GOOD);
  assert.deepEqual([none.status, none.body.connected, off.searched], [200, false, []]);
});

test("deals: a search where no zip code could be read is not noted as a search, and noting may fail without failing the search", async () => {
  // The provider does not answer: the zip code is not read.
  const down = rig("cy");
  down.api.fail = { status: 500 };
  const failed = await down.find(GOOD);
  assert.equal(failed.status, 200);
  assert.notEqual(failed.body.areas[0].status, "ok");
  assert.deepEqual(down.searched, []);
  // The note cannot be written: the search is answered all the same.
  const api = fakeRentcast([...soldHomes(40)], [listing(501, { asking: 250_000, north: 0.1 })]);
  const store = new MemoryDataStore();
  const settings = () => ({ key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } });
  const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch }) });
  const handler = createFindHandler({ userId: async () => "dee", finder, searched: async () => { throw new Error("no database"); } });
  const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(GOOD) }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).areas[0].status, "ok");
});

test("deals: each home's market is sealed for the person who searched, so its full analysis can carry it; no key, no seals", async () => {
  const KEY = "m".repeat(64);
  const api = fakeRentcast([...soldHomes(40), record(501, { north: 0.1 })], [listing(501, { asking: 250_000, north: 0.1 }), listing(502, { asking: 480_000, east: 0.1 })]);
  const store = new MemoryDataStore();
  const settings = () => ({ key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } });
  const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch }) });
  const call = async (deps: Parameters<typeof createFindHandler>[0]) => {
    const res = await createFindHandler(deps)(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(GOOD) }));
    return (await res.json()) as { asOf: string; homes: { listing: { address: string; zip: string | null; daysOnMarket: number | null; listingType?: string | null }; market?: never; marketSeal?: string }[] };
  };
  const answer = await call({ userId: async () => "ann", finder, marketKey: async () => KEY });
  assert.ok(answer.homes.length >= 2);
  for (const h of answer.homes) {
    const m = marketOfHome(h.listing, h.market, answer.asOf)!;
    assert.ok(marketSealed([KEY], "ann", h.listing.address, { ...m, seal: h.marketSeal }), h.listing.address);
    assert.equal(marketSealed([KEY], "bob", h.listing.address, { ...m, seal: h.marketSeal }), false);
  }
  assert.ok((await call({ userId: async () => "ann", finder })).homes.every((h) => h.marketSeal === undefined));
});

test("deals: where ZIP codes are on sale, one that is not open answers 402 with what it needs, and nothing is estimated, searched or looked up", async () => {
  const { zipGate } = await import("../billing/zip-gate.ts");
  const { MemoryBillingStore } = await import("../billing/store.ts");
  const { resolveSettings } = await import("../plans/settings.ts");
  const billing = new MemoryBillingStore();
  const api = fakeRentcast([...soldHomes(40), record(501, { north: 0.1 })], [listing(501, { asking: 250_000, north: 0.1 })]);
  const store = new MemoryDataStore();
  const settings = () => ({ key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } });
  const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch }) });
  const gateDeps = { settings: async () => resolveSettings({ selling: true }, {}), mode: () => "live" as const, isAdmin: async (id: string) => id === "owner", store: billing, now: () => TODAY };
  const deps = (user: string) => ({ userId: async () => user, finder, zipGate: (q: Parameters<typeof zipGate>[1]) => zipGate(gateDeps, q) });
  const post = async (handler: (req: Request) => Promise<Response>, body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  // A first search, an estimate of it, a closer look: each stopped at the door, nothing asked of the data provider.
  for (const body of [GOOD, { ...GOOD, estimate: true }]) {
    const stopped = await post(createFindHandler(deps("ann")), body);
    assert.equal(stopped.status, 402);
    assert.deepEqual([stopped.body.zipGate.needs, stopped.body.zipGate.totalCents, stopped.body.zipGate.title, stopped.body.homes], [[{ zip: "98000", how: "free" }], 0, "Use your free ZIP code on 98000", undefined]);
  }
  assert.equal((await post(createCheckHandler(deps("ann")), { ...GOOD, ids: ["x"] })).status, 402);
  assert.equal(api.calls.length, 0);
  assert.equal(billing.zipPasses.length, 0);
  // "Use my free ZIP code": the estimate takes nothing; the search takes it and runs, and says until when it is open.
  assert.equal((await post(createFindHandler(deps("ann")), { ...GOOD, estimate: true, freeZip: "98000" })).status, 200);
  assert.equal(billing.zipPasses.length, 0);
  const ran = await post(createFindHandler(deps("ann")), { ...GOOD, freeZip: "98000" });
  assert.equal(ran.status, 200);
  assert.deepEqual([ran.body.areas[0].status, ran.body.zipsOpen.map((z: { zip: string }) => z.zip), billing.zipPasses.length], ["ok", ["98000"], 1]);
  assert.ok(api.calls.length > 0);
  // The same ZIP code again: open, no question. Another: bought (the free one is spent), and a junk `freeZip` is nothing.
  assert.equal((await post(createFindHandler(deps("ann")), GOOD)).status, 200);
  const other = await post(createFindHandler(deps("ann")), { ...GOOD, zips: ["98000", "98001"], freeZip: "<script>" });
  assert.deepEqual([other.status, other.body.zipGate.needs, other.body.zipGate.totalCents], [402, [{ zip: "98001", how: "buy" }], 1500]);
  // An admin has no door.
  const owner = await post(createFindHandler(deps("owner")), { ...GOOD, zips: ["98001"] });
  assert.deepEqual([owner.status, owner.body.zipsOpen], [200, undefined]);
});

test("deals: through the door, a ZIP code searched says so, a closer look goes through, and a free ZIP code whose search read nothing is given back", async () => {
  const { zipGate, zipSearched } = await import("../billing/zip-gate.ts");
  const { MemoryBillingStore } = await import("../billing/store.ts");
  const { resolveSettings } = await import("../plans/settings.ts");
  const billing = new MemoryBillingStore();
  const gateDeps = { settings: async () => resolveSettings({ selling: true }, {}), mode: () => "live" as const, isAdmin: async () => false, store: billing, now: () => TODAY };
  const post = async (handler: (req: Request) => Promise<Response>, body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  const rigged = (connected: boolean, requests = 45) => {
    const api = fakeRentcast([...soldHomes(40), record(501, { north: 0.1 })], [listing(501, { asking: 250_000, north: 0.1 })]);
    const store = new MemoryDataStore();
    const settings = () => (connected ? { key: "test-key", baseUrl: "https://api.test/v1", budget: { requests, perPerson: 30, windowDays: 31 } } : null);
    const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch }) });
    const deps = { userId: async () => "ann", finder, zipGate: (q: Parameters<typeof zipGate>[1]) => zipGate(gateDeps, q), zipSearched: (q: Parameters<typeof zipSearched>[1]) => zipSearched(gateDeps, q) };
    return { api, find: (body: unknown) => post(createFindHandler(deps), body), check: (body: unknown) => post(createCheckHandler(deps), body) };
  };
  // The search reads nothing (no provider answers here): the free ZIP code is not kept from them, and the answer says so.
  const dead = rigged(false);
  const nothing = await dead.find({ ...GOOD, freeZip: "98000" });
  assert.deepEqual([nothing.status, nothing.body.zipsOpen, nothing.body.freeZipReturned, billing.zipPasses.length], [200, [], true, 0]);
  // Not enough lookups left for the search: nothing is offered, to take or to buy, and why is said.
  const short = rigged(true, 1);
  const stopped = await short.find(GOOD);
  assert.equal(stopped.status, 402);
  assert.match(stopped.body.zipGate.blocked, /^Find deals cannot run this search right now: it may need \d+ sold-price lookups? and only 1 is left for now\. Nothing can be opened or bought until it can run; try fewer ZIP codes, or again later\.$/);
  assert.equal(short.api.calls.length, 0);
  // With room: the free one is taken, the homes are read, and the pass says it was searched.
  const live = rigged(true);
  const open = await live.find(GOOD);
  assert.deepEqual([open.status, open.body.zipGate.blocked, open.body.zipGate.needs], [402, undefined, [{ zip: "98000", how: "free" }]]);
  const ran = await live.find({ ...GOOD, freeZip: "98000" });
  assert.deepEqual([ran.status, ran.body.areas[0].status, ran.body.freeZipReturned, billing.zipPasses.map((p) => [p.zip, p.source, p.searchedAt?.toISOString()])], [200, "ok", undefined, [["98000", "free", TODAY.toISOString()]]]);
  // A paid ZIP code whose area could not be read (here: one the provider has nothing for is read; one refused for want
  // of lookups is not): the pass says its search failed, which is what the Refund Policy refunds.
  await billing.addZipPass({ userId: "ann", mode: "live", zip: "98001", source: "purchase", purchaseId: "pur_1", startsAt: TODAY, until: new Date(TODAY.getTime() + 7 * 86_400_000), endedAt: null, searchedAt: null, failedAt: null });
  const starved = rigged(true, 0);
  const failedRun = await starved.find({ ...GOOD, zips: ["98001"] });
  assert.equal(failedRun.status, 200);
  assert.notEqual(failedRun.body.areas[0].status, "ok");
  assert.deepEqual(billing.zipPasses.filter((p) => p.zip === "98001").map((p) => [Boolean(p.searchedAt), p.failedAt?.toISOString()]), [[false, TODAY.toISOString()]]);
  // A closer look at one of its homes goes through the door, and the ZIP code is still open in its answer.
  const id = ran.body.homes[0].listing.id;
  const looked = await live.check({ ...GOOD, ids: [id] });
  assert.deepEqual([looked.status, looked.body.zipsOpen.map((z: { zip: string }) => z.zip)], [200, ["98000"]]);
});

test("deals: a subscriber opens ZIP codes with the ones the plan includes: `use` says yes, the answer says what is open, and one whose homes could not be read is given back", async () => {
  const { zipGate, zipSearched } = await import("../billing/zip-gate.ts");
  const { MemoryBillingStore } = await import("../billing/store.ts");
  const { resolveSettings } = await import("../plans/settings.ts");
  const billing = new MemoryBillingStore();
  // The free one is spent long ago; the plan's billing cycle began yesterday.
  await billing.addZipPass({ userId: "ann", mode: "free", zip: "98009", source: "free", purchaseId: null, startsAt: new Date(TODAY.getTime() - 30 * 86_400_000), until: new Date(TODAY.getTime() - 23 * 86_400_000), endedAt: null, searchedAt: TODAY, failedAt: null });
  const gateDeps = { settings: async () => resolveSettings({ selling: true }, {}), mode: () => "live" as const, isAdmin: async () => false, plan: async () => ({ periodStart: new Date(TODAY.getTime() - 86_400_000) }), store: billing, now: () => TODAY };
  const post = async (handler: (req: Request) => Promise<Response>, body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  const rigged = (requests: number) => {
    const api = fakeRentcast([...soldHomes(40), record(501, { north: 0.1 })], [listing(501, { asking: 250_000, north: 0.1 })]);
    const store = new MemoryDataStore();
    const settings = () => ({ key: "test-key", baseUrl: "https://api.test/v1", budget: { requests, perPerson: requests, windowDays: 31 } });
    const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch }) });
    const deps = { userId: async () => "ann", finder, zipGate: (q: Parameters<typeof zipGate>[1]) => zipGate(gateDeps, q), zipSearched: (q: Parameters<typeof zipSearched>[1]) => zipSearched(gateDeps, q) };
    return { api, find: (body: unknown) => post(createFindHandler(deps), body) };
  };
  const planPasses = () => billing.zipPasses.filter((p) => p.source === "plan").map((p) => [p.zip, Boolean(p.searchedAt)]);
  const live = rigged(45);
  // Asked first: what the search needs is one of the plan's, nothing is charged, nothing is taken or looked up.
  const asked = await live.find(GOOD);
  assert.deepEqual([asked.status, asked.body.zipGate.needs, asked.body.zipGate.totalCents, asked.body.zipGate.plan, asked.body.zipGate.title], [402, [{ zip: "98000", how: "plan" }], 0, { left: 5, of: 5 }, "Use an included ZIP code on 98000"]);
  assert.deepEqual([live.api.calls.length, planPasses()], [0, []]);
  // A ZIP code that is not the search's, or junk, is no yes.
  assert.equal((await live.find({ ...GOOD, use: ["98001", "<script>", 98000] })).status, 402);
  const ran = await live.find({ ...GOOD, use: ["98000"] });
  assert.deepEqual([ran.status, ran.body.areas[0].status, ran.body.zipsOpen.map((z: { zip: string }) => z.zip), ran.body.zipsReturned, planPasses()], [200, "ok", ["98000"], undefined, [["98000", true]]]);
  // The answer says what the plan has left now (the page shows the server's count, not one of its own).
  assert.deepEqual(ran.body.zipPlan, { left: 4, of: 5 });
  // Another, asked with one lookup left: the door says the search cannot run, and offers nothing to take.
  const stopped = await rigged(1).find({ ...GOOD, zips: ["98001"] });
  assert.equal(stopped.status, 402);
  assert.match(stopped.body.zipGate.blocked, /^Find deals cannot run this search right now/);
  // Said yes to all the same, with nothing left to read its homes with: the included ZIP code is the plan's again,
  // and the answer says so (it is not the free one that came back).
  const failedRun = await rigged(0).find({ ...GOOD, zips: ["98001"], use: ["98001"] });
  assert.equal(failedRun.status, 200);
  assert.notEqual(failedRun.body.areas[0].status, "ok");
  assert.deepEqual([failedRun.body.zipsOpen, failedRun.body.zipsReturned, failedRun.body.freeZipReturned, planPasses()], [[], ["98001"], undefined, [["98000", true]]]);
  assert.deepEqual(failedRun.body.zipPlan, { left: 4, of: 5 });
  // The search itself fails after the door took an included ZIP code (the review of 2026-12-02): the answer is an
  // error, and the ZIP code is the plan's again, not spent on a search that read nothing.
  const base = rigged(45);
  const broken = createDealFinder({ rentcast: () => ({ key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 45, windowDays: 31 } }), store: new MemoryDataStore(), now: () => TODAY, fetcher: base.api.fetch, houseData: async () => Promise.reject(new Error("unused")) });
  const failing = { userId: async () => "ann", finder: { ...broken, find: async () => Promise.reject(new Error("the search fell over")) }, zipGate: (q: Parameters<typeof zipGate>[1]) => zipGate(gateDeps, q), zipSearched: (q: Parameters<typeof zipSearched>[1]) => zipSearched(gateDeps, q) };
  const fell = await post(createFindHandler(failing), { ...GOOD, zips: ["98002"], use: ["98002"] });
  assert.deepEqual([fell.status, fell.body.error, planPasses()], [500, "The search failed. Try again in a minute.", [["98000", true]]]);
});

test("deals: Check homes counts on the open ZIP code: a home past what it allows says so and is not looked up, and a look that gave no result gives its place back", async () => {
  const { zipChecked, zipChecks, zipGate, zipSearched } = await import("../billing/zip-gate.ts");
  const { MemoryBillingStore } = await import("../billing/store.ts");
  const { resolveSettings } = await import("../plans/settings.ts");
  const billing = new MemoryBillingStore();
  // Two homes may be checked in an open ZIP code here.
  const gateDeps = { settings: async () => resolveSettings({ selling: true, "zip.checks": 2 }, {}), mode: () => "live" as const, isAdmin: async (id: string) => id === "owner", store: billing, now: () => TODAY };
  // Three homes for sale; the public record of 503 is missing, so its closer look gives no result.
  const api = fakeRentcast([...soldHomes(40), record(501, { north: 0.1 }), record(502, { north: 0.15 })], [listing(501, { asking: 250_000, north: 0.1 }), listing(502, { asking: 255_000, north: 0.15 }), listing(503, { asking: 260_000, north: 0.12 })]);
  const store = new MemoryDataStore();
  const settings = () => ({ key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 45, windowDays: 31 } });
  const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch }) });
  const deps = (user: string) => ({ userId: async () => user, finder, zipGate: (q: Parameters<typeof zipGate>[1]) => zipGate(gateDeps, q), zipSearched: (q: Parameters<typeof zipSearched>[1]) => zipSearched(gateDeps, q), zipChecks: (q: Parameters<typeof zipChecks>[1]) => zipChecks(gateDeps, q), zipChecked: (q: Parameters<typeof zipChecked>[1]) => zipChecked(gateDeps, q) });
  const post = async (handler: (req: Request) => Promise<Response>, body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  const ran = await post(createFindHandler(deps("ann")), { ...GOOD, freeZip: "98000" });
  const idOf = (mls: string) => ran.body.homes.find((h: { listing: { mlsNumber: string } }) => h.listing.mlsNumber === mls).listing.id as string;
  const [a, b, c] = [idOf("F100501"), idOf("F100502"), idOf("F100503")];
  const records = () => api.calls.filter((call) => call.kind === "property").length;
  const statusOf = (res: { body: { homes: { listing: { id: string }; checked?: { status: string; message?: string } }[] } }, id: string) => res.body.homes.find((h) => h.listing.id === id)!.checked;
  // The first look: 501 gives a result, 503 does not, so one place is used and one is free again.
  const first = await post(createCheckHandler(deps("ann")), { ...GOOD, ids: [a, c] });
  assert.deepEqual([first.status, statusOf(first, a)?.status, statusOf(first, c)?.status, first.body.zipChecks], [200, "ok", "demo", [{ zip: "98000", used: 1, of: 2 }]]);
  assert.deepEqual(billing.zipChecks.map((k) => [k.listingId, k.status]), [[a, "done"]]);
  // The second: 501 again costs no place, 502 takes the last one, 503 is past it and is not looked up.
  const before = records();
  const second = await post(createCheckHandler(deps("ann")), { ...GOOD, ids: [a, b, c] });
  assert.deepEqual([statusOf(second, a)?.status, statusOf(second, b)?.status, statusOf(second, c)?.status, second.body.zipChecks], ["ok", "ok", "limit", [{ zip: "98000", used: 2, of: 2 }]]);
  assert.equal(statusOf(second, c)?.message, "The 2 homes you can check in ZIP code 98000 are used. A full analysis of this home is separate.");
  assert.ok(records() - before <= 2);
  // An admin has no count at all.
  const owner = await post(createFindHandler(deps("owner")), GOOD);
  const looked = await post(createCheckHandler(deps("owner")), { ...GOOD, ids: owner.body.homes.map((h: { listing: { id: string } }) => h.listing.id) });
  assert.deepEqual([looked.status, looked.body.zipChecks, looked.body.homes.some((h: { checked?: { status: string } }) => h.checked?.status === "limit")], [200, undefined, false]);
});

test("deals: a closer look that fails part-way leaves no place held: the homes can be checked again at once", async () => {
  const { zipChecked, zipChecks, zipGate } = await import("../billing/zip-gate.ts");
  const { MemoryBillingStore } = await import("../billing/store.ts");
  const { resolveSettings } = await import("../plans/settings.ts");
  const billing = new MemoryBillingStore();
  await billing.addZipPass({ userId: "ann", mode: "live", zip: "98000", source: "purchase", purchaseId: "pur_1", startsAt: TODAY, until: new Date(TODAY.getTime() + 7 * 86_400_000), endedAt: null, searchedAt: TODAY, failedAt: null });
  const gateDeps = { settings: async () => resolveSettings({ selling: true }, {}), mode: () => "live" as const, isAdmin: async () => false, store: billing, now: () => TODAY };
  const api = fakeRentcast([...soldHomes(40), record(501, { north: 0.1 }), record(502, { north: 0.15 })], [listing(501, { asking: 250_000, north: 0.1 }), listing(502, { asking: 255_000, north: 0.15 })]);
  const store = new MemoryDataStore();
  const settings = () => ({ key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 45, windowDays: 31 } });
  const real = createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch });
  let down = true;
  const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: async (ask) => (down ? Promise.reject(new Error("the data layer fell over")) : real(ask)) });
  const deps = { userId: async () => "ann", finder, zipGate: (q: Parameters<typeof zipGate>[1]) => zipGate(gateDeps, q), zipChecks: (q: Parameters<typeof zipChecks>[1]) => zipChecks(gateDeps, q), zipChecked: (q: Parameters<typeof zipChecked>[1]) => zipChecked(gateDeps, q) };
  const post = async (handler: (req: Request) => Promise<Response>, body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  const ran = await post(createFindHandler(deps), GOOD);
  const ids = ran.body.homes.map((h: { listing: { id: string } }) => h.listing.id) as string[];
  assert.equal(ids.length, 2);
  const fell = await post(createCheckHandler(deps), { ...GOOD, ids });
  assert.deepEqual([fell.status, billing.zipChecks.length], [500, 0]);
  // Once it works again both go through: nothing was left reserved against them.
  down = false;
  const again = await post(createCheckHandler(deps), { ...GOOD, ids });
  assert.deepEqual([again.status, again.body.zipChecks, billing.zipChecks.map((c) => c.status)], [200, [{ zip: "98000", used: 2, of: 5 }], ["done", "done"]]);
});

const SETUP = { price: { min: 200_000, max: 600_000 }, targetProfit: 60_000, repair: "medium", propertyType: "Single Family" };
const THREE = [SETUP, { ...SETUP, price: { min: 200_000, max: 300_000 } }, { ...SETUP, repair: "heavy", targetProfit: 30_000 }];

test("deals: a comparison answers up to three setups of the same ZIP codes from one read, each as its own search would be answered", async () => {
  const r = rig();
  // What it may cost first, asking nothing: the three are one kind of home, so what one search may cost.
  const cost = await r.compare({ zips: ["98000"], setups: THREE, estimate: true });
  assert.deepEqual([cost.status, cost.body.estimate.upTo, cost.body.answers, r.api.calls.length], [200, 3, undefined, 0]);
  const got = await r.compare({ zips: ["98000"], setups: THREE });
  assert.equal(got.status, 200);
  assert.deepEqual(r.api.calls.map((c) => c.kind), ["listings", "area-sales"]);
  // Each answer names its own search, in the order sent, and is marked as a first look.
  assert.deepEqual(got.body.answers.map((a: { untested: boolean; search: { zips: string[]; price: number[]; repair: string }; areas: { status: string }[] }) => [a.untested, a.search.zips, a.search.price, a.search.repair, a.areas[0].status]), [
    [true, ["98000"], [200_000, 600_000], "medium", "ok"],
    [true, ["98000"], [200_000, 300_000], "medium", "ok"],
    [true, ["98000"], [200_000, 600_000], "heavy", "ok"],
  ]);
  assert.deepEqual(got.body.answers.map((a: { inRange: number }) => a.inRange), [2, 1, 2]);
  // The same homes and figures its own search gives (nothing more is asked: all of it was kept).
  for (const [i, setup] of THREE.entries()) assert.deepEqual(got.body.answers[i].homes, (await r.find({ zips: ["98000"], ...setup })).body.homes);
  assert.deepEqual(r.api.calls.map((c) => c.kind), ["listings", "area-sales"]);
  // The person is noted as having searched, once for the comparison.
  assert.equal(r.searched.length, 4);
});

test("deals: a comparison that is not well formed is refused in words before anything is asked, and a signed-out caller gets 401", async () => {
  const r = rig();
  const refused = async (body: unknown) => {
    const res = await r.compare(body);
    return [res.status, res.body.error];
  };
  assert.deepEqual(await refused({ zips: ["98000"] }), [400, "Give the setups to compare."]);
  assert.deepEqual(await refused({ zips: ["98000"], setups: [] }), [400, "Give the setups to compare."]);
  assert.deepEqual(await refused({ zips: ["98000"], setups: [SETUP, SETUP, SETUP, SETUP] }), [400, "Compare at most 3 setups at a time."]);
  assert.deepEqual(await refused({ zips: [], setups: [SETUP] }), [400, "Give at least one zip code."]);
  assert.deepEqual(await refused({ zips: ["98000"], setups: [SETUP, { ...SETUP, repair: "gut" }] }), [400, "The repair is light, medium or heavy."]);
  assert.deepEqual(await refused({ zips: ["98000"], setups: [SETUP, "x"] }), [400, "The lowest price must be a number from 0 to 20,000,000."]);
  // A setup's own ZIP codes are nothing: the comparison's are the ones searched.
  assert.deepEqual(readCompared({ zips: ["98000"], setups: [{ ...SETUP, zips: ["98001", "98002"] }] }).map((s) => s.zips), [["98000"]]);
  assert.equal(r.api.calls.length, 0);
  assert.equal((await rig(null).compare({ zips: ["98000"], setups: THREE })).status, 401);
});

test("deals: a comparison opens no ZIP code: one that is not open answers 402 and nothing is read; an open one is compared, takes nothing more and is marked searched", async () => {
  const { zipGate, zipSearched } = await import("../billing/zip-gate.ts");
  const { MemoryBillingStore } = await import("../billing/store.ts");
  const { resolveSettings } = await import("../plans/settings.ts");
  const billing = new MemoryBillingStore();
  const api = fakeRentcast([...soldHomes(40), record(501, { north: 0.1 })], [listing(501, { asking: 250_000, north: 0.1 })]);
  const store = new MemoryDataStore();
  const settings = () => ({ key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } });
  const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch }) });
  const gateDeps = { settings: async () => resolveSettings({ selling: true }, {}), mode: () => "live" as const, isAdmin: async () => false, store: billing, now: () => TODAY };
  const deps = { userId: async () => "ann", finder, zipGate: (q: Parameters<typeof zipGate>[1]) => zipGate(gateDeps, q), zipSearched: (q: Parameters<typeof zipSearched>[1]) => zipSearched(gateDeps, q) };
  const post = async (handler: (req: Request) => Promise<Response>, body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  // Not open: stopped at the door, its cost too; the free ZIP code is not taken by a comparison, even when it is offered.
  for (const more of [{}, { estimate: true }, { freeZip: "98000", use: ["98000"] }]) {
    const stopped = await post(createCompareHandler(deps), { zips: ["98000"], setups: THREE, ...more });
    assert.deepEqual([stopped.status, stopped.body.zipGate.needs, stopped.body.answers], [402, [{ zip: "98000", how: "free" }], undefined]);
  }
  assert.deepEqual([api.calls.length, billing.zipPasses.length], [0, 0]);
  // A search opens it, on the person's yes (their free one); the comparison then goes through and takes nothing more.
  assert.equal((await post(createFindHandler(deps), { zips: ["98000"], ...SETUP, freeZip: "98000" })).status, 200);
  const asked = api.calls.length;
  const got = await post(createCompareHandler(deps), { zips: ["98000"], setups: THREE });
  assert.deepEqual([got.status, got.body.answers.length, got.body.zipsOpen.map((z: { zip: string }) => z.zip), billing.zipPasses.length, api.calls.length], [200, 3, ["98000"], 1, asked]);
  assert.deepEqual(billing.zipPasses.map((p) => [p.source, Boolean(p.searchedAt), p.failedAt]), [["free", true, null]]);
  // With a second ZIP code that is not open, the whole comparison waits at the door: nothing of it is read.
  const two = await post(createCompareHandler(deps), { zips: ["98000", "98001"], setups: THREE });
  assert.deepEqual([two.status, two.body.zipGate.needs, api.calls.length], [402, [{ zip: "98001", how: "buy" }], asked]);
});

test("deals: a comparison asked for only from what is kept (the lists after a reload) asks the provider nothing, ever, and answers each setup whose homes are kept", async () => {
  const r = rig();
  // Nothing kept yet: no list, what the three may cost, nothing asked of the provider.
  const first = await r.compare({ zips: ["98000"], setups: THREE, free: true });
  assert.deepEqual([first.status, first.body.answers, first.body.estimate.upTo, r.api.calls.length], [200, [null, null, null], 3, 0]);
  // A search has read the ZIP code since: the three are answered, each as its own search, with nothing more asked.
  assert.equal((await r.find({ zips: ["98000"], ...SETUP })).status, 200);
  const asked = r.api.calls.length;
  const again = await r.compare({ zips: ["98000"], setups: THREE, free: true });
  assert.deepEqual([again.status, again.body.answers.map((a: { search: { repair: string }; areas: { status: string }[] } | null) => a && [a.search.repair, a.areas[0].status]), again.body.estimate, r.api.calls.length], [200, [["medium", "ok"], ["medium", "ok"], ["heavy", "ok"]], undefined, asked]);
  assert.deepEqual(again.body.answers[1].homes, (await r.find({ zips: ["98000"], ...THREE[1] })).body.homes);
  // Each setup by itself (the review of 2026-12-02): another kind of home is not kept, so that setup has no list and
  // what it may cost is said; the kept one has its list all the same. Nothing is asked for either.
  const mixed = await r.compare({ zips: ["98000"], setups: [SETUP, { ...SETUP, propertyType: "Condo" }], free: true });
  assert.deepEqual([mixed.body.answers.map((a: unknown) => a !== null), mixed.body.estimate.upTo, r.api.calls.length], [[true, false], 3, asked]);
  // Not connected: said, nothing answered.
  const off = await rig("ann", false).compare({ zips: ["98000"], setups: THREE, free: true });
  assert.deepEqual([off.status, off.body.answers, off.body.estimate.connected], [200, [null, null, null], false]);
  // A reload is not a search the person made: it is not noted as one (the three finds above are).
  assert.equal(r.searched.length, 2);
});

test("deals: the lists after a reload note nothing on the person's ZIP codes: a paid one whose own search failed is not turned into a searched one", async () => {
  const { zipGate, zipSearched } = await import("../billing/zip-gate.ts");
  const { MemoryBillingStore } = await import("../billing/store.ts");
  const { resolveSettings } = await import("../plans/settings.ts");
  const billing = new MemoryBillingStore();
  const api = fakeRentcast([...soldHomes(40), record(501, { north: 0.1 })], [listing(501, { asking: 250_000, north: 0.1 })]);
  const store = new MemoryDataStore();
  const settings = () => ({ key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } });
  const finder = createDealFinder({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch, houseData: createHouseData({ rentcast: settings, store, now: () => TODAY, fetcher: api.fetch }) });
  const gateDeps = { settings: async () => resolveSettings({ selling: true }, {}), mode: () => "live" as const, isAdmin: async (id: string) => id === "owner", store: billing, now: () => TODAY };
  const noted: string[] = [];
  const deps = (user: string) => ({ userId: async () => user, finder, searched: async (who: string) => void noted.push(who), zipGate: (q: Parameters<typeof zipGate>[1]) => zipGate(gateDeps, q), zipSearched: (q: Parameters<typeof zipSearched>[1]) => zipSearched(gateDeps, q) });
  const post = async (handler: (req: Request) => Promise<Response>, body: unknown) => {
    const res = await handler(new Request("http://flip.test/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  // Ann paid for 98000 and her own search failed (the refund the policy owes is noted on the pass).
  await billing.addZipPass({ userId: "ann", mode: "live", zip: "98000", source: "purchase", purchaseId: "pur_1", startsAt: TODAY, until: new Date(TODAY.getTime() + 7 * 86_400_000), endedAt: null, searchedAt: null, failedAt: TODAY });
  // Someone else's search has kept the ZIP code's homes since.
  assert.equal((await post(createFindHandler(deps("owner")), { zips: ["98000"], ...SETUP })).status, 200);
  const asked = api.calls.length;
  noted.length = 0;
  const back = await post(createCompareHandler(deps("ann")), { zips: ["98000"], setups: THREE, free: true });
  assert.deepEqual([back.status, back.body.answers.every((a: unknown) => a !== null), api.calls.length, noted], [200, true, asked, []]);
  assert.deepEqual(billing.zipPasses.map((p) => [p.searchedAt, p.failedAt?.toISOString()]), [[null, TODAY.toISOString()]], "the pass is as it was: not searched, its failure still noted");
  // A comparison she presses herself is hers: it is noted, as a search is.
  assert.equal((await post(createCompareHandler(deps("ann")), { zips: ["98000"], setups: THREE })).status, 200);
  assert.deepEqual([billing.zipPasses[0].searchedAt?.toISOString(), noted], [TODAY.toISOString(), ["ann"]]);
});
