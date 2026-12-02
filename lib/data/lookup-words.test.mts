import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DATA_BUDGET, dataBudgetFromEnv } from "./budget.ts";
import { LEAST_PER_HOUSE, LEAST_PER_ZIP, MOST_PER_ANALYSIS, MOST_PER_HOUSE, WHEN_LOOKUPS_RUN_OUT, lookupWords } from "./lookup-words.ts";

test("the free plan never promises one person more sold-price lookups than everyone has", () => {
  // As the code has them: 40 for everyone, 30 a person.
  assert.equal(lookupWords(DEFAULT_DATA_BUDGET).budget, "RenoFlip has 40 in any 31 days for everyone together, and one person may use up to 30 of them.");
  // After the plan is upgraded and both settings are made.
  assert.equal(lookupWords(dataBudgetFromEnv({ FLIP_RENTCAST_REQUESTS: "900", FLIP_RENTCAST_PER_PERSON: "50" })).budget, "RenoFlip has 900 in any 31 days for everyone together, and one person may use up to 50 of them.");
  // Only one of the two settings changed. A share larger than the budget is not a share: only the budget is said.
  const smallSite = lookupWords(dataBudgetFromEnv({ FLIP_RENTCAST_REQUESTS: "12" }));
  assert.equal(smallSite.budget, "RenoFlip has 12 in any 31 days for everyone together.");
  assert.ok(!/30/.test(smallSite.budget));
  assert.equal(lookupWords(dataBudgetFromEnv({ FLIP_RENTCAST_PER_PERSON: "50" })).budget, "RenoFlip has 40 in any 31 days for everyone together.");
  assert.equal(lookupWords(dataBudgetFromEnv({ FLIP_RENTCAST_REQUESTS: "900" })).budget, "RenoFlip has 900 in any 31 days for everyone together, and one person may use up to 30 of them.");
  // Whatever the two numbers, the person's is never the larger.
  for (const requests of [1, 5, 30, 31, 40, 900]) {
    for (const perPerson of [1, 5, 30, 50, 2_000]) {
      const said = lookupWords({ requests, perPerson, windowDays: 31 }).budget.match(/\d+/g)!.map(Number);
      assert.equal(said[0], requests);
      if (said.length === 3) assert.ok(said[2] < requests && said[2] === perPerson, `${requests} ${perPerson}`);
      else assert.ok(perPerson >= requests, `${requests} ${perPerson}`);
    }
  }
});

test("what uses the lookups is read from the code, and what happens when they run out is said for an analysis and for a search apart", () => {
  const words = lookupWords(DEFAULT_DATA_BUDGET);
  // A house: its record and one to four searches. A zip code: its homes for sale and one or two pages of its sold homes. Five homes a closer look.
  // An analysis also asks, once a week, for its zip code's market statistics; so does a search, for each zip code (2026-12-01).
  assert.deepEqual([LEAST_PER_HOUSE, MOST_PER_HOUSE, MOST_PER_ANALYSIS, LEAST_PER_ZIP], [2, 5, 6, 2]);
  assert.equal(words.uses, "An analysis uses 2 to 6 lookups; a search 2 to 4 for each ZIP code not searched that day (its market figures once a week among them); a closer look (“Check the hot ones”) 2 to 5 for each home, 5 homes at most.");
  // An analysis falls back to the demo's data; a search does not search the zip code. One sentence, the one to change when the demo fallback goes.
  assert.equal(words.runOut, WHEN_LOOKUPS_RUN_OUT);
  // Nothing is made up when they run out (2026-11-30): no demo data, and the sentence promises none.
  assert.match(words.runOut, /an analysis says so and makes nothing up: it shows the photo reading and the renovation's cost, and asks for the resale value you expect; a search says so and does not search that ZIP code\./);
  assert.doesNotMatch(words.runOut, /demo/i);
});

test("the lookups' words name a subscriber's share only where it is more than anyone's, and never more than everyone has", () => {
  const site = { requests: 900, perPerson: 50, windowDays: 31 };
  assert.equal(lookupWords(site, 300).budget, "RenoFlip has 900 in any 31 days for everyone together, and one person may use up to 50 of them (300 on the monthly plan).");
  assert.equal(lookupWords(site, 5_000).budget, "RenoFlip has 900 in any 31 days for everyone together, and one person may use up to 50 of them (900 on the monthly plan).");
  assert.equal(lookupWords(site, 50).budget, "RenoFlip has 900 in any 31 days for everyone together, and one person may use up to 50 of them.");
  assert.equal(lookupWords(site).budget, "RenoFlip has 900 in any 31 days for everyone together, and one person may use up to 50 of them.");
  // Where one person's share is the whole budget already, there is no larger share to name.
  assert.equal(lookupWords({ requests: 12, perPerson: 30, windowDays: 31 }, 300).budget, "RenoFlip has 12 in any 31 days for everyone together.");
});
