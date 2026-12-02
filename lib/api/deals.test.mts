import { test } from "node:test";
import assert from "node:assert/strict";
import { createCheckHandler, createFindHandler, readSearch } from "./deals.ts";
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
  return { api, store, searched, find: (body: unknown) => call(createFindHandler(deps), body), check: (body: unknown) => call(createCheckHandler(deps), body) };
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
