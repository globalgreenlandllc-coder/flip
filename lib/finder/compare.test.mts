import { test } from "node:test";
import assert from "node:assert/strict";
import { byShownPromise, readAtOf, shownScreen, summarize } from "./compare.ts";
import type { AreaRead, FoundHome } from "../data/deal-finder.ts";

const home = (id: string, heat: string, profit: number | null, over: { confidence?: string; checked?: FoundHome["checked"] } = {}): FoundHome =>
  ({
    listing: { id, address: `${id} Fixture St`, price: 300_000, zip: "98000" },
    screen: { heat, profit, worstCaseProfit: profit, maxOffer: profit === null ? null : 280_000, rehab: { low: 40_000, likely: 50_000, high: 60_000 }, arv: profit === null ? null : { point: 450_000, low: 430_000, high: 470_000, confidence: over.confidence ?? "HIGH", lowBecause: [], comps: 8, radiusMiles: 0.5, months: 6 } },
    ...(over.checked ? { checked: over.checked } : {}),
  }) as unknown as FoundHome;
const area = (zip: string, status: AreaRead["status"], readAt: string | null, message?: string): AreaRead => ({ zip, status, ...(message ? { message } : {}), listings: { found: 0, sampled: false, readAt }, sales: { found: 0, usable: 0, sampled: false, newestSale: null, readAt } });

test("compare: a setup's list in figures: how many homes its price range holds, how they stand, and its most promising home", () => {
  const homes = [home("cold", "cold", -5_000), home("warm", "warm", 20_000), home("hot-small", "hot", 61_000), home("hot-big", "hot", 90_000), home("weak", "hot", 95_000, { confidence: "LOW" }), home("unknown", "unknown", null)];
  const sum = summarize({ connected: true, areas: [area("98000", "ok", "2026-11-10T09:00:00.000Z")], homes, inRange: 40 });
  // A hot home on weak comparable sales is one to check, as its card says (lib/engine/heat.ts heatShown).
  assert.deepEqual([sum.read, sum.messages, sum.inRange, sum.hot, sum.check, sum.warm], [true, [], 40, 2, 1, 1]);
  assert.deepEqual([sum.best?.home.listing.id, sum.best?.heat, sum.best?.screen.profit], ["hot-big", "hot", 90_000]);
  // The homes given are not put in another order.
  assert.deepEqual(homes.map((h) => h.listing.id), ["cold", "warm", "hot-small", "hot-big", "weak", "unknown"]);
});

test("compare: a closer look's figures stand over the first look's; with no home that leaves a profit there is no most promising one", () => {
  const looked = home("looked", "hot", 90_000, { checked: { status: "ok", screen: home("x", "warm", 12_000).screen } });
  const failed = home("failed", "warm", 30_000, { checked: { status: "demo", message: "could not be had" } });
  assert.deepEqual([shownScreen(looked).profit, shownScreen(failed).profit], [12_000, 30_000]);
  assert.deepEqual([looked, failed].sort(byShownPromise).map((h) => h.listing.id), ["failed", "looked"]);
  const sum = summarize({ connected: true, areas: [area("98000", "ok", null)], homes: [looked, failed], inRange: 2 });
  assert.deepEqual([sum.hot, sum.warm, sum.best?.home.listing.id], [0, 2, "failed"]);
  const none = summarize({ connected: true, areas: [area("98000", "ok", null)], homes: [home("cold", "cold", -1), home("unknown", "unknown", null)], inRange: 2 });
  assert.deepEqual([none.read, none.hot, none.check, none.warm, none.best], [true, 0, 0, 0, null]);
});

test("compare: a setup whose ZIP codes could not be read says why and counts nothing; when the homes were read is the oldest read", () => {
  const unread = summarize({ connected: true, areas: [area("98000", "budget", null, "The lookups are used up for now, so 98000 could not be searched.")], homes: [], inRange: 0 });
  assert.deepEqual([unread.read, unread.messages, unread.best], [false, ["The lookups are used up for now, so 98000 could not be searched."], null]);
  assert.equal(summarize({ connected: false, areas: [], homes: [], inRange: 0 }).read, false);
  assert.equal(readAtOf({ areas: [area("98000", "ok", "2026-11-10T09:00:00.000Z"), area("98001", "ok", "2026-11-09T21:30:00.000Z"), area("98002", "late", null)] }), "2026-11-09T21:30:00.000Z");
  assert.equal(readAtOf({ areas: [area("98002", "late", null)] }), null);
});
