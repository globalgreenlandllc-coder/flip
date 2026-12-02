import { test } from "node:test";
import assert from "node:assert/strict";
import { againstTop, topPrice } from "./neighborhood-top.ts";
import type { ArvEstimate, CompResult } from "./types.ts";

const comp = (price: number, sqft: number, distanceMiles: number, saleDate: string) => ({ sale: { price, sqft, saleDate }, distanceMiles }) as unknown as CompResult;
const arv = (over: Partial<Pick<ArvEstimate, "ceiling" | "comps">> = {}): Pick<ArvEstimate, "ceiling" | "comps"> => ({ ceiling: null, comps: [], ...over });
const carried = { at: "2026-12-01", zip: "98000", ceiling: { value: 720_000, perSqft: 400, sales: 24, lo: 1_350, hi: 2_250 } };

test("the top price: Find deals' own for the home's size first, and what it is drawn from", () => {
  const top = topPrice({ carried, arv: arv({ ceiling: { value: 650_000, pricePerSqft: 361, sampleSize: 12, basis: "all" } }), sqft: 1_800, label: "single-family homes" });
  assert.deepEqual(top, { kind: "zip", value: 720_000, note: "The top tenth of 24 sold single-family homes of 1,350–2,250 sq ft in 98000 over the last 12 months: $400 a sq ft, for 1,800 sq ft. From your Find deals search of Dec 1." });
});

test("no search behind it: the analysis' own ceiling from the homes sold near it; with too few, the highest similar sale, said as one sale", () => {
  const near = topPrice({ carried: { at: "2026-12-01", zip: "98000" }, arv: arv({ ceiling: { value: 650_000, pricePerSqft: 361.11, sampleSize: 12, basis: "all" } }), sqft: 1_800 });
  assert.deepEqual(near, { kind: "near", value: 650_000, note: "The top tenth of 12 homes that sold near it over the last 12 months: $361 a sq ft, for 1,800 sq ft." });
  assert.match(topPrice({ arv: arv({ ceiling: { value: 650_000, pricePerSqft: 361, sampleSize: 6, basis: "renovated" } }), sqft: 1_800 }).note, /^The top tenth of 6 renovated homes that sold near it/);
  const few = topPrice({ arv: arv({ comps: [comp(590_000, 1_750, 0.42, "2026-08-14"), comp(640_000, 1_900, 0.31, "2026-03-02"), comp(0, 1_800, 0.1, "2026-10-01")] }), sqft: 1_800 });
  assert.deepEqual(few, { kind: "top-sale", value: 640_000, note: "Too few sold homes of its size near it for a top-of-market figure (it takes 10). The highest of the 2 similar homes that sold near it: 1,900 sq ft, 0.3 mi away, sold March 2026." });
  assert.deepEqual(topPrice({ arv: arv(), sqft: 1_800 }), { kind: "none", note: "No sold homes near it to set a top price from." });
});

test("the resale against the top: room under it, at it within 3%, or over it; one sale is never called a ceiling", () => {
  const zip = topPrice({ carried, arv: arv(), sqft: 1_800 });
  assert.equal(againstTop(612_562, zip), "Your resale estimate, $612,562, is $107,438 under it: the neighborhood pays more for a home this size.");
  assert.equal(againstTop(705_000, zip), "Your resale estimate, $705,000, is at the top of the market here: more renovation is not paid back.");
  assert.equal(againstTop(735_000, zip), "Your resale estimate, $735,000, is at the top of the market here: more renovation is not paid back.");
  assert.equal(againstTop(800_000, zip), "Your resale estimate, $800,000, is $80,000 over it: check the comps before counting on it.");
  const sale = topPrice({ arv: arv({ comps: [comp(640_000, 1_900, 0.3, "2026-03-02")] }), sqft: 1_800 });
  assert.equal(againstTop(600_000, sale), "Your resale estimate, $600,000, is $40,000 under the highest sale.");
  assert.equal(againstTop(650_000, sale), "Your resale estimate, $650,000, is at or above the highest sale near it.");
  assert.equal(againstTop(0, zip), "");
  assert.equal(againstTop(600_000, topPrice({ arv: arv(), sqft: 1_800 })), "");
});
