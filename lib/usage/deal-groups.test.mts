import { test } from "node:test";
import assert from "node:assert/strict";
import { dealGroups } from "./deal-groups.ts";
import { NEEDS_RESALE } from "../data/demo.ts";

const deal = (over: Partial<{ askingPrice: number; maxOffer: number; profit: number; verdict: string }>) => ({
  askingPrice: 400_000,
  maxOffer: 420_000,
  profit: 70_000,
  verdict: "GO",
  provider: "rentcast",
  ...over,
});

test("each saved deal counts once, in the group its card's colour says", () => {
  const g = dealGroups([
    deal({}),
    deal({ verdict: "CHECK THE COMPS" }),
    deal({ verdict: "CHECK FIRST" }),
    deal({ maxOffer: 380_000, profit: 30_000, verdict: "TIGHT" }),
    deal({ profit: -12_000, maxOffer: 300_000, verdict: "PASS" }),
    deal({ profit: 0, maxOffer: 300_000, verdict: "PASS" }),
    deal({ verdict: NEEDS_RESALE, profit: 0 }),
  ]);
  assert.deepEqual(g, { saved: 7, onTarget: 1, short: 1, toCheck: 3, noProfit: 2 });
  assert.equal(g.onTarget + g.short + g.toCheck + g.noProfit, g.saved);
});

test("a profit on target that does not hold on the downside is short, never on target", () => {
  assert.deepEqual(dealGroups([deal({ verdict: "TIGHT" })]), { saved: 1, onTarget: 0, short: 1, toCheck: 0, noProfit: 0 });
});

test("the saved count is all the person's deals, when only the latest are read", () => {
  const g = dealGroups([deal({})], 250);
  assert.equal(g.saved, 250);
  assert.equal(g.onTarget, 1);
});

test("no deals: every group is empty", () => {
  assert.deepEqual(dealGroups([]), { saved: 0, onTarget: 0, short: 0, toCheck: 0, noProfit: 0 });
});
