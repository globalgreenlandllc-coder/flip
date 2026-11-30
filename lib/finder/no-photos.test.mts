import { test } from "node:test";
import assert from "node:assert/strict";
import { REPAIRS, isRepair, noPhotosNote, repairChoiceAssessment, repairChoicePlan, repairNeeds } from "./no-photos.ts";
import { REPAIR_CONDITION } from "../engine/screen.ts";
import { REPAIR_RECIPES, RESEARCHED_LIST, priceHouse, repairFor } from "../engine/prices.ts";
import { planRenovation, costOnlyPlan } from "../engine/renovation.ts";
import { DEFAULT_MARKET_CONFIG } from "../engine/defaults.ts";
import { prefillFromParams } from "../listing/prefill.ts";
import { readNoSalesBase } from "../engine/own-resale.ts";
import type { PropertyFacts } from "../engine/types.ts";

const SUBJECT: PropertyFacts = { id: "h1", lat: 47.6, lng: -122.3, submarket: "98000", sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null, condition: "dated" };

test("a repair choice is one of the finder's three levels", () => {
  assert.deepEqual(REPAIRS, ["light", "medium", "heavy"]);
  for (const v of ["light", "medium", "heavy"]) assert.equal(isRepair(v), true);
  for (const v of ["Medium", "gut", "", null, undefined, 2]) assert.equal(isRepair(v), false);
});

test("each part's work is the recipe's where it names the part, and left as it is where it does not", () => {
  for (const repair of REPAIRS) {
    const needs = repairNeeds(repair);
    const jobs = new Map(REPAIR_RECIPES[REPAIR_CONDITION[repair]].jobs);
    for (const [key, need] of Object.entries(needs)) assert.equal(need, jobs.get(key as never) ?? "none", `${repair} ${key}`);
  }
  assert.deepEqual(repairNeeds("medium"), { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "refresh", landscaping: "refresh", windows: "refresh", roof: "none", electrical: "none", plumbing: "none", hvac: "none", basement: "none" });
});

test("the plan on a repair choice costs what the finder's first look priced: the list's jobs, no more", () => {
  const priced = priceHouse(RESEARCHED_LIST, SUBJECT, "98000");
  for (const repair of REPAIRS) {
    const condition = REPAIR_CONDITION[repair];
    const assessment = repairChoiceAssessment(repair);
    assert.deepEqual([assessment.overallCondition, assessment.rooms, assessment.redFlags, assessment.unknowns], [condition, [], [], []]);
    const plan = planRenovation({ subject: { ...SUBJECT, condition }, currentCondition: condition, needs: assessment.categoryNeeds, arvPoint: 600_000, ceiling: null, config: DEFAULT_MARKET_CONFIG, priced });
    const [low, likely, high] = repairFor(condition, priced);
    assert.deepEqual([Math.round(plan.rehab.low), Math.round(plan.rehab.likely), Math.round(plan.rehab.high)], [Math.round(low), Math.round(likely), Math.round(high)], repair);
    // No sold prices: the same cost.
    const cost = costOnlyPlan({ subject: SUBJECT, needs: assessment.categoryNeeds, priced });
    assert.equal(Math.round(cost.rehab.likely), Math.round(likely), repair);
  }
});

test("the plan's lines say they are the repair choice, not what photos showed; what each costs is unchanged", () => {
  const priced = priceHouse(RESEARCHED_LIST, SUBJECT, "98000");
  const assessment = repairChoiceAssessment("medium");
  const plan = planRenovation({ subject: SUBJECT, currentCondition: "dated", needs: assessment.categoryNeeds, arvPoint: 600_000, ceiling: null, config: DEFAULT_MARKET_CONFIG, priced });
  const said = repairChoicePlan(plan, "medium");
  assert.deepEqual(said.items.map((i) => i.costLikely), plan.items.map((i) => i.costLikely));
  const kitchen = said.items.find((i) => i.key === "kitchen")!;
  const roof = said.items.find((i) => i.key === "roof")!;
  assert.equal(kitchen.reason, "In your Medium repair choice: replaced. No photos were read to say what it needs.");
  assert.equal(roof.reason, "Not in your Medium repair choice: left as it is. No photos were read to say what it needs.");
  assert.ok(said.items.every((i) => !/photos show/i.test(i.reason)));
  assert.equal(noPhotosNote("heavy"), "No photos read: the work is your Heavy repair choice from the deal finder, not read from the house.");
});

test("the hand-off link carries the search's repair; anything else is not a repair", () => {
  const base = { from: "finder", address: "608 Sample St, Fixture Falls, WA 98000", price: "245000" };
  assert.equal(prefillFromParams({ ...base, repair: "heavy" })?.repair, "heavy");
  assert.equal(prefillFromParams({ ...base, repair: "gut" })?.repair, undefined);
  assert.equal(prefillFromParams(base)?.repair, undefined);
  // A link from elsewhere never has one.
  assert.equal(prefillFromParams({ listing: "https://www.zillow.com/homedetails/x/1_zpid/", repair: "heavy" })?.repair, undefined);
});

test("a saved base keeps its no-photos mark as one of the three levels, whatever shape it came in, and never drops it", () => {
  const base = { subject: SUBJECT, asOf: "2026-11-30", rehab: { low: 1, likely: 2, high: 3 }, askingPrice: 250_000, terms: { rehab: 2, hiddenRiskReserve: 0.12, holdingMonths: 6, monthlyHolding: 1_400, financing: { rate: 0.11, ltc: 0.85, points: 0.02 }, closingBuyPct: 0.015, closingSellPct: 0.07, targetProfit: 60_000 }, riskFlags: [], narrative: [] };
  assert.deepEqual(readNoSalesBase({ ...base, noPhotos: { repair: "light" } })?.noPhotos, { repair: "light" });
  // A mark of another shape is kept, as the repair the house's condition (dated) stands for.
  assert.deepEqual(readNoSalesBase({ ...base, noPhotos: { repair: "all of it" } })?.noPhotos, { repair: "medium" });
  assert.deepEqual(readNoSalesBase({ ...base, noPhotos: true })?.noPhotos, { repair: "medium" });
  assert.equal(readNoSalesBase(base)?.noPhotos, undefined);
  assert.equal(readNoSalesBase({ ...base, noPhotos: null })?.noPhotos, undefined);
});
