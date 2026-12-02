import { test } from "node:test";
import assert from "node:assert/strict";
import { marketRead, WAY_WORDS } from "./market-read.ts";
import type { ZipSignals } from "../data/zip-stats.ts";

const zip = (over: Partial<ZipSignals> = {}): ZipSignals => ({ zip: "98000", month: "2026-11", label: "single-family homes", days: { median: 20, homes: 40 }, supply: { now: 40, yearAgo: 40, daysNow: 20, daysAgo: 20 }, asking: { change: 0 }, ...over });
const up = { change: 0.08, sales: 60, clear: true };
const down = { change: -0.07, sales: 60, clear: true };
const flat = { change: 0.02, sales: 60, clear: false };

test("rising: prices up, by the sold homes (clearly) or the asking prices (3% or more), and homes not piling up", () => {
  assert.equal(marketRead({ trend: up, zip: null })!.way, "rising");
  assert.equal(marketRead({ trend: null, zip: zip({ asking: { change: 0.031 } }) })!.way, "rising");
  assert.equal(marketRead({ trend: flat, zip: zip({ asking: { change: 0.05 } }) })!.way, "rising");
  // Up, but a quarter more homes for sale taking a week and a quarter longer: steady, and said why.
  const piling = marketRead({ trend: up, zip: zip({ supply: { now: 50, yearAgo: 40, daysNow: 30, daysAgo: 20 } }) })!;
  assert.equal(piling.way, "steady");
  assert.match(piling.why, /more homes are for sale and they take longer/);
});

test("declining: prices down; cooling: level prices, but more homes for sale taking longer; steady otherwise", () => {
  assert.equal(marketRead({ trend: down, zip: null })!.way, "declining");
  assert.equal(marketRead({ trend: null, zip: zip({ asking: { change: -0.04 } }) })!.way, "declining");
  assert.equal(marketRead({ trend: flat, zip: zip({ supply: { now: 55, yearAgo: 40, daysNow: 35, daysAgo: 22 } }) })!.way, "cooling");
  // More homes but not slower, or slower by less than a week: steady.
  assert.equal(marketRead({ trend: flat, zip: zip({ supply: { now: 55, yearAgo: 40, daysNow: 22, daysAgo: 20 } }) })!.way, "steady");
  assert.equal(marketRead({ trend: null, zip: zip({ supply: { now: 55, yearAgo: 40, daysNow: 8, daysAgo: 5 } }) })!.way, "steady");
  // The two prices disagreeing: no direction claimed.
  const mixed = marketRead({ trend: up, zip: zip({ asking: { change: -0.05 } }) })!;
  assert.equal(mixed.way, "steady");
  assert.match(mixed.why, /different ways/);
  // A sold change inside the usual ups and downs is level, whatever its sign.
  assert.equal(marketRead({ trend: { change: -0.04, sales: 30, clear: false }, zip: null })!.way, "steady");
});

test("every figure it rests on is said, in order, with its month and counts", () => {
  const r = marketRead({ trend: up, zip: zip({ asking: { change: 0.021 }, supply: { now: 41, yearAgo: 33, daysNow: 21, daysAgo: 18 } }), zipCode: "98000" })!;
  assert.deepEqual(r.lines.map((l) => l.key), ["sold", "asking", "supply", "days"]);
  assert.equal(r.lines[0].text, "Sold prices a sq ft in 98000: up 8.0% over the last 6 months, against the 6 before (60 sales)");
  assert.equal(r.lines[1].text, "Asking prices a sq ft for single-family homes: about level (+2.1%) in November 2026, against a year before");
  assert.equal(r.lines[2].text, "Homes for sale: 41 in November 2026, against 33 a year before");
  assert.equal(r.lines[3].text, "Days on the market (the middle): 21, against 18 a year before");
  assert.equal(WAY_WORDS[r.way], "Rising");
  assert.match(marketRead({ trend: flat, zip: null })!.lines[0].text, /about level over the last 6 months \(\+2\.0%, within their usual ups and downs; 60 sales\)/);
});

test("nothing to compare: no word at all, never a guess", () => {
  assert.equal(marketRead({ trend: null, zip: null }), null);
  assert.equal(marketRead({ trend: null, zip: zip({ asking: null, supply: null }) }), null);
  // A swing over half is the few sales', not the market's.
  assert.equal(marketRead({ trend: { change: 0.8, sales: 20, clear: true }, zip: null }), null);
});
