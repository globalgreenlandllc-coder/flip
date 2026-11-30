import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, evaluate } from "./index.ts";
import { generateMarketData } from "./synthetic.ts";
import { CLOSEST_SHOWN, compsFacts, compsSentence } from "./comps-summary.ts";
import { ownResaleReport } from "./own-resale.ts";
import type { ArvEstimate, CompResult } from "./types.ts";

function demoReport() {
  const { subject, sales } = generateMarketData({ seed: 11, asOf: "2026-09-01" });
  return evaluate({ subject, sales, asOf: "2026-09-01", config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab: 60_000 } });
}

test("the comps summary is the result's own comps: their count, the search that found them, and the three nearest", () => {
  const { arv } = demoReport();
  const f = compsFacts(arv)!;
  assert.equal(f.count, arv.comps.length);
  assert.deepEqual([f.radiusMiles, f.months], [arv.criteriaUsed.radiusMiles, arv.criteriaUsed.months]);
  // The nearest three, nearest first: exactly what sorting the comps tab by distance gives.
  const byDistance = [...arv.comps].sort((a, b) => a.distanceMiles - b.distanceMiles || a.monthsAgo - b.monthsAgo);
  assert.deepEqual(f.closest.map((c) => c.sale.id), byDistance.slice(0, CLOSEST_SHOWN).map((c) => c.sale.id));
  assert.ok(f.closest.every((c, i, all) => i === 0 || all[i - 1].distanceMiles <= c.distanceMiles));
  // What they sold for is what they sold for, not what they come to once adjusted.
  assert.deepEqual([f.soldLow, f.soldHigh], [Math.min(...arv.comps.map((c) => c.sale.price)), Math.max(...arv.comps.map((c) => c.sale.price))]);
  assert.equal(f.newest, arv.comps.map((c) => c.sale.saleDate).sort().at(-1));
  assert.deepEqual([f.real, f.confidence], [false, arv.confidence]);
  const said = compsSentence(f);
  assert.match(said, new RegExp(`^The resale value rests on ${arv.comps.length} sold homes like this one within ${arv.criteriaUsed.radiusMiles} miles?, sold in the last ${arv.criteriaUsed.months} months \\(the newest in [A-Z][a-z]+ \\d{4}\\); they sold for \\$[\\d,]+ to \\$[\\d,]+, before adjusting for what differs from this house\\.$`));
});

const comp = (id: string, distanceMiles: number, price: number, saleDate: string, address?: string): CompResult => ({
  sale: { id, lat: 0, lng: 0, submarket: "98000", sqft: 1_800, lotSqft: null, beds: 3, baths: 2, yearBuilt: 1980, garage: null, condition: "unknown", price, saleDate, address },
  distanceMiles,
  monthsAgo: 2,
  timeAdjustedPrice: price,
  adjustments: [],
  notCompared: [],
  netAdjustment: 0,
  grossAdjustmentPct: 0,
  adjustedPrice: price,
  weight: 1,
});

function arvOf(comps: CompResult[], over: Partial<ArvEstimate> = {}): ArvEstimate {
  return { compBased: 500_000, point: 500_000, low: 480_000, high: 520_000, spreadPct: 0.08, confidence: "MEDIUM", comps, criteriaUsed: { radiusMiles: 1, months: 12, sqftTolerance: 0.3 }, ceiling: null, cappedByCeiling: false, leftOut: { outliers: 0, overAdjusted: 0, lotSales: 0 }, conditionKnown: false, lowBecause: [], ...over };
}

test("the summary's words follow the comps: one, two alike, real ones with addresses, and why the confidence is low", () => {
  const one = compsFacts(arvOf([comp("a", 0.4, 510_000, "2026-08-14", "12 Real St")], { confidence: "LOW", lowBecause: ["few", "wide"], criteriaUsed: { radiusMiles: 5, months: 24, sqftTolerance: 0.4 } }))!;
  assert.deepEqual([one.count, one.real, one.closest.length], [1, true, 1]);
  assert.equal(compsSentence(one), "The resale value rests on 1 sold home like this one within 5 miles, sold in the last 24 months (the newest in August 2026); it sold for $510,000, before adjusting for what differs from this house.");
  assert.deepEqual(one.lowWhy, ["there is only one comparable sale", "comparable sales had to be looked for as far as 5 miles away and 24 months back"]);

  const same = compsFacts(arvOf([comp("a", 0.4, 500_000, "2026-08-14"), comp("b", 0.2, 500_000, "2026-09-02")]))!;
  assert.match(compsSentence(same), /within 1 mile, sold in the last 12 months \(the newest in September 2026\); each sold for \$500,000,/);
  assert.deepEqual([same.closest.map((c) => c.sale.id), same.lowWhy], [["b", "a"], []]);

  // Equally near: the more recent first, then by id, so the order never depends on how the list arrived.
  const tie = compsFacts(arvOf([{ ...comp("z", 0.3, 1, "2026-01-01"), monthsAgo: 9 }, { ...comp("y", 0.3, 2, "2026-06-01"), monthsAgo: 3 }, comp("x", 0.3, 3, "2026-06-01"), comp("w", 0.1, 4, "2026-06-01")]))!;
  assert.deepEqual(tie.closest.map((c) => c.sale.id), ["w", "x", "y"]);
});

test("a result with no sold prices behind it has no comps summary at all", () => {
  assert.equal(compsFacts(arvOf([])), null);
  const own = ownResaleReport({ subject: demoReport().subject, asOf: "2026-11-30", rehab: { low: 1, likely: 2, high: 3 }, askingPrice: 300_000, terms: { ...DEFAULT_DEAL_TERMS, rehab: 40_000 }, riskFlags: [], narrative: [] }, 500_000);
  assert.equal(compsFacts(own.arv), null);
  assert.equal(compsFacts(ownResaleReport({ subject: demoReport().subject, asOf: "2026-11-30", rehab: { low: 1, likely: 2, high: 3 }, askingPrice: 300_000, terms: { ...DEFAULT_DEAL_TERMS, rehab: 40_000 }, riskFlags: [], narrative: [] }, null).arv), null);
});
