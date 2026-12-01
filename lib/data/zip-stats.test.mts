import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanZipSignals, marketsQuestion, MARKETS_KEPT_DAYS, zipSignals, zipStatsFrom, zipStatsKey } from "./zip-stats.ts";
import { askRentcast, marketsUrl } from "./rentcast.ts";
import { fakeRentcast, marketsAnswer } from "./rentcast-fixtures.mts";
import { sealZipMarket, zipMarketSealed } from "../listing/market-seal.ts";

// Made up, in RentCast's shape (rentcast-fixtures.mts marketsAnswer), as it would stand on December 1st: December in progress
// (a copy of November), November the last finished month. Single-family: 117 listed in November against 84 the
// November before; 54 days in the middle against 45; $421 a square foot asked against $432; 18 days in May.
const DAYS = [54, 50, 45, 40, 38, 30, 18, 19, 21, 30, 40, 44, 45];
const answer = marketsAnswer("98000", "2026-12-01", { sfCount: (b) => (b === 12 ? 84 : 117), sfDays: (b) => DAYS[b], sfPpsf: (b) => (b === 12 ? 432 : 421) });

test("RentCast's market statistics read: fourteen months, oldest first, the month in progress last; each type's figures", () => {
  const s = zipStatsFrom(answer)!;
  assert.deepEqual([s.zip, s.updated, s.months.length, s.months[0].month, s.months[12].month, s.months[13].month], ["98000", "2026-12-01", 14, "2025-11", "2026-11", "2026-12"]);
  assert.deepEqual(s.months[12].byType["Single Family"], { listings: 117, medianDays: 54, medianPpsf: 421 });
  // December so far is November again (RentCast's 1st of the month).
  assert.deepEqual(s.months[13].byType["Single Family"], s.months[12].byType["Single Family"]);
  assert.deepEqual(s.months[0].byType["Single Family"], { listings: 84, medianDays: 45, medianPpsf: 432 });
  // Not a /markets answer at all: none (said garbled, asked again).
  for (const bad of [null, "x", { zipCode: "abc", saleData: {} }, { unexpected: true }]) assert.equal(zipStatsFrom(bad), null);
  // A /markets answer with no sale figures (rentals only, an empty history): an answer of no months, kept, saying nothing.
  for (const none of [{ zipCode: "98000", rentalData: { medianRent: 3_000 } }, { zipCode: "98000", saleData: { lastUpdatedDate: "2026-12-01", history: {} } }]) {
    const s = zipStatsFrom(none)!;
    assert.deepEqual([s.zip, s.months.length], ["98000", 0]);
    assert.equal(zipSignals(s, "Single Family"), null);
  }
});

test("one object for an answer, not a list: read as one record, or said garbled; fourteen months asked; kept a week", async () => {
  const api = fakeRentcast([], [], { "98000": answer, "98002": { unexpected: true } as never, "98003": { zipCode: "98003", rentalData: {} } as never });
  const one = await askRentcast(marketsUrl("https://api.test/v1", "98000"), "k", api.fetch, 5_000, zipStatsFrom, true);
  assert.deepEqual([one.status, one.records.length, one.records[0]?.zip, one.garbled], [200, 1, "98000", undefined]);
  // An object that cannot be read (RentCast changed its shape): billed all the same, and said to be garbled.
  const odd = await askRentcast(marketsUrl("https://api.test/v1", "98002"), "k", api.fetch, 5_000, zipStatsFrom, true);
  assert.deepEqual([odd.status, odd.records.length, odd.garbled], [200, 0, true]);
  assert.equal((await askRentcast(marketsUrl("https://api.test/v1", "98001"), "k", api.fetch, 5_000, zipStatsFrom, true)).status, 404);
  // Rentals only: an answer (one record of no months), never garbled, so it is kept a week.
  const rentals = await askRentcast(marketsUrl("https://api.test/v1", "98003"), "k", api.fetch, 5_000, zipStatsFrom, true);
  assert.deepEqual([rentals.records.length, rentals.records[0]?.months.length, rentals.garbled], [1, 0, undefined]);
  assert.deepEqual(api.calls.map((c) => [c.kind, c.params.zipCode, c.params.dataType, c.params.historyRange])[0], ["markets", "98000", "All", "14"]);
  const q = marketsQuestion({ key: "k", baseUrl: "https://api.test/v1", budget: { requests: 1, perPerson: 1, windowDays: 31 } }, "98000", { timeoutMs: 5_000 });
  assert.deepEqual([q.what, q.key, q.single, q.emptyIsAnswer, q.keptDays({ status: 200, records: [], returned: 0, total: null })], ["markets", zipStatsKey("98000"), true, true, MARKETS_KEPT_DAYS]);
});

test("the signals: the last finished month (never the one in progress) against the same month a year before; the home's own type only", () => {
  const s = zipStatsFrom(answer)!;
  assert.deepEqual(zipSignals(s, "Single Family"), { zip: "98000", month: "2026-11", label: "single-family homes", days: { median: 54, homes: 117 }, supply: { now: 117, yearAgo: 84, daysNow: 54, daysAgo: 45 }, asking: { change: -0.0255 } });
  // Six condos listed: too few, and every type together (land lots among them) is never taken for a condo's.
  assert.equal(zipSignals(s, "Condo"), null);
  assert.equal(zipSignals(s, null), null);
  assert.equal(zipSignals(s, "Land"), null);
  // Mid-month, the month in progress is part of a month: still November, against November.
  const mid = zipStatsFrom({ ...answer, saleData: { ...answer.saleData, lastUpdatedDate: "2026-12-17T00:00:00.000Z" } })!;
  assert.equal(zipSignals(mid, "Single Family")!.month, "2026-11");
});

test("year on year only on 30 listings or more in both months; a month's days on 10 or more; too few, nothing", () => {
  const few = (n: number, ago: number) => zipSignals(zipStatsFrom(marketsAnswer("98000", "2026-12-01", { sfCount: (b) => (b === 12 ? ago : n), sfDays: () => 40, sfPpsf: () => 400 })), "Single Family");
  assert.deepEqual([few(20, 40)!.days, few(20, 40)!.supply, few(20, 40)!.asking], [{ median: 40, homes: 20 }, null, null]);
  assert.deepEqual(few(40, 25)!.supply, null);
  assert.deepEqual(few(40, 30)!.supply, { now: 40, yearAgo: 30, daysNow: 40, daysAgo: 40 });
  assert.equal(few(8, 40), null);
  // A short history: no year before to compare with.
  const short = zipSignals(zipStatsFrom(marketsAnswer("98000", "2026-12-01", { months: 6, sfCount: () => 117, sfDays: () => 54, sfPpsf: () => 421 })), "Single Family")!;
  assert.deepEqual([short.days, short.supply, short.asking], [{ median: 54, homes: 117 }, null, null]);
});

test("signals sent back by a browser or kept with a deal: held to their shape and minimums; the server's seal says they are its own", () => {
  const good = zipSignals(zipStatsFrom(answer), "Single Family")!;
  assert.deepEqual(cleanZipSignals(JSON.parse(JSON.stringify(good))), good);
  assert.equal(cleanZipSignals({ ...good, label: "homes" }), null);
  assert.equal(cleanZipSignals({ ...good, zip: "9829" }), null);
  assert.deepEqual(cleanZipSignals({ ...good, days: { median: 0.5, homes: 0 }, supply: { now: 999_999, yearAgo: 1, daysNow: 54, daysAgo: 45 }, asking: { change: -0.9 } }), { ...good, days: null, supply: null, asking: null });
  assert.equal(cleanZipSignals("junk"), null);
  const KEY = "z".repeat(64);
  const HOUSE = "12 Main St, Fixture Falls, WA 98000";
  const sealed = { ...good, seal: sealZipMarket(KEY, "ann", HOUSE, good)! };
  assert.ok(zipMarketSealed([KEY], "ann", HOUSE, sealed));
  assert.ok(zipMarketSealed([KEY], "ann", "12  main st, fixture falls, wa 98000", cleanZipSignals(JSON.parse(JSON.stringify(sealed)))!));
  assert.equal(zipMarketSealed([KEY], "bob", HOUSE, sealed), false);
  // Another house's deal (in another zip code, or the same): not these figures'.
  assert.equal(zipMarketSealed([KEY], "ann", "40 Oak Ave, Everett, WA 98201", sealed), false);
  assert.equal(zipMarketSealed([KEY], "ann", HOUSE, { ...sealed, supply: { now: 200, yearAgo: 84, daysNow: 54, daysAgo: 45 } }), false);
  assert.equal(zipMarketSealed([KEY], "ann", HOUSE, good), false);
  assert.equal(zipMarketSealed([KEY], "ann", undefined, sealed), false);
});

test("what zipSignals shows is always within what a saved deal keeps: one set of limits", () => {
  const odd = zipSignals(zipStatsFrom(marketsAnswer("98000", "2026-12-01", { sfCount: () => 117, sfDays: (b) => (b === 0 ? 0.5 : 40), sfPpsf: (b) => (b === 12 ? 250 : 400) })), "Single Family")!;
  // A month's middle under a day, an asking change of 60%: not shown, so nothing shown is lost on saving.
  assert.deepEqual([odd.days, odd.supply, odd.asking], [null, null, null]);
  const fine = zipSignals(zipStatsFrom(answer), "Single Family")!;
  assert.deepEqual(cleanZipSignals(fine), fine);
});
