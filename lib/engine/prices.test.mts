import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, evaluate, rehabFromCondition } from "./index.ts";
import { generateMarketData } from "./synthetic.ts";
import { DEFAULT_RENOVATION_COSTS, SHARED_REASON, advisedChoices, costOnlyPlan, dealCostsOf, paysNote, planRenovation, scopePlan, type CategoryKey, type CategoryNeeds, type Need, type RenovationPlan } from "./renovation.ts";
import { studioBase } from "./studio.ts";
import { advisorBase, advisorLive, afterCrew, approaches, belowTypical, choiceKeys, cleanAdvisor, coveredBy, defaultAdvisor, highestProfit, sameAdvisor, scopeCost, takesPlaceOf, withPutBack, type AdvisorBase } from "./advisor.ts";
import {
  BASEMENT_SQFT,
  SHARED_OUTSIDE,
  farFromResearched,
  feeOf,
  sharedOutside,
  FACTOR_BOUNDS,
  PRICE_BOUNDS,
  REPAIR_RECIPES,
  RESEARCHED_LIST,
  RESEARCHED_PRICES,
  editError,
  inPriceRegion,
  priceHouse,
  priceList,
  quantitiesFor,
  rehabPerSqftFor,
  repairFor,
  researchedRow,
  type PriceList,
} from "./prices.ts";
import type { Condition, Report } from "./types.ts";

const KEYS = Object.keys(DEFAULT_RENOVATION_COSTS) as CategoryKey[];
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;

test("price list: every line of the plan has a researched price at both levels, inside its own range and its unit's bounds", () => {
  for (const key of KEYS)
    for (const level of ["refresh", "replace"] as const) {
      const row = researchedRow(`${key}.${level}`);
      assert.ok(row, `${key}.${level} is in the list`);
      assert.equal(row!.kind, "line");
    }
  const ids = new Set<string>();
  for (const r of RESEARCHED_PRICES) {
    assert.ok(!ids.has(r.id), `${r.id} is there once`);
    ids.add(r.id);
    assert.equal(editError(r, r), null, `${r.id} passes its own bounds`);
    assert.ok(r.low <= r.price && r.price <= r.high, `${r.id}: low ≤ price ≤ high`);
    assert.ok(r.labor >= 0 && r.labor <= 1);
    assert.ok(["good", "rough", "guess"].includes(r.confidence));
    assert.ok(r.source.length > 10 && r.what.length > 5, `${r.id} says where its number comes from`);
    // Nothing in the list calls itself a quote.
    assert.ok(!/\bquote[ds]?\b/i.test(`${r.label} ${r.what}`), r.id);
  }
  // The optional jobs the owner was promised.
  for (const id of ["panel", "rewire", "repipe", "furnace", "mini-split", "water-heater", "sewer-scope", "sewer-repair", "oil-tank", "foundation"]) assert.ok(researchedRow(`addon.${id}`), id);
});

test("price list: how a house is sized — counted where a fact says, estimated from the living area where none does", () => {
  const q = quantitiesFor({ sqft: 1_800, baths: 2 });
  assert.deepEqual(q, { sqft: 1_800, baths: 2, bathsAssumed: false, windows: 13, roofSquares: 22, sidingSqft: 1_620, basementSqft: BASEMENT_SQFT });
  // A house whose bathroom count nobody gave is priced as having two, and says so.
  assert.deepEqual([quantitiesFor({ sqft: 1_800, baths: null }).baths, quantitiesFor({ sqft: 1_800, baths: null }).bathsAssumed], [2, true]);
  // Held to a sane range at the ends.
  assert.equal(quantitiesFor({ sqft: 400, baths: 1 }).windows, 6);
  assert.equal(quantitiesFor({ sqft: 20_000, baths: 6 }).windows, 40);
  assert.equal(quantitiesFor({ sqft: 400, baths: 1 }).roofSquares, 10);
  assert.equal(quantitiesFor({ sqft: 0, baths: 1 }).sqft, 0);
});

test("price list: each job's cost for a house is the list's price times what the house holds, and says how", () => {
  const h = priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 2, yearBuilt: 1962 }, "98103");
  const cost = (k: CategoryKey, level: "refresh" | "replace") => h.prices[k][level].likely;
  assert.equal(cost("kitchen", "refresh"), 15_000);
  assert.equal(cost("kitchen", "replace"), 40_000);
  assert.equal(cost("baths", "refresh"), 2 * 6_500);
  assert.equal(cost("baths", "replace"), 2 * 22_000);
  assert.equal(cost("flooring", "refresh"), 1_800 * 4.5);
  assert.equal(cost("flooring", "replace"), 1_800 * 7);
  assert.equal(cost("paint", "refresh"), 1_800 * 3);
  assert.equal(cost("exterior", "refresh"), 7_000);
  assert.equal(cost("exterior", "replace"), 1_620 * 11);
  assert.equal(cost("windows", "replace"), 13 * 750);
  assert.equal(cost("roof", "replace"), 22 * 650);
  assert.equal(cost("basement", "replace"), BASEMENT_SQFT * 20);
  // The range is the row's range times the same quantity.
  assert.deepEqual([h.prices.windows.replace.low, h.prices.windows.replace.high], [13 * 575, 13 * 1_300]);
  // What is estimated says so; what is counted does not.
  assert.equal(h.prices.windows.replace.estimated, true);
  assert.match(h.prices.windows.replace.how, /^About 13 windows, estimated from the size × \$750\.$/);
  assert.match(h.prices.roof.replace.how, /about 22 roofing squares, estimated from the size as a one-storey roof × \$650/i);
  assert.equal(h.prices.baths.replace.estimated, false);
  assert.equal(h.prices.baths.replace.how, "2 bathrooms × $22,000.");
  // A flat line names its own job.
  assert.equal(h.prices.kitchen.replace.how, "Kitchen · full remodel, same layout: a flat typical price.");
  assert.equal(h.prices.hvac.replace.how, "Heating · new furnace: a flat typical price.");
  assert.equal(priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: null }).prices.baths.refresh.estimated, true);
  // The list it came from is stamped on it.
  assert.deepEqual(h.list, { version: 0, updatedAt: "2026-11-30T20:00:00.000Z", region: "Seattle–Tacoma", factor: 1, inRegion: true });
  assert.equal(priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 2 }, "97201").list.inRegion, false);
  assert.equal(priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 2 }).list.inRegion, null);
  assert.deepEqual([inPriceRegion("98499"), inPriceRegion("98501"), inPriceRegion("9810"), inPriceRegion(null)], [true, false, null, null]);
});

test("price list: the optional jobs are priced for the house, and an age only makes one common", () => {
  const old = priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 2, yearBuilt: 1948 });
  const by = (h: typeof old, id: string) => h.addons.find((a) => a.id === `addon.${id}`)!;
  assert.equal(by(old, "sewer-scope").cost, 400);
  assert.equal(by(old, "rewire").cost, 1_800 * 10);
  assert.deepEqual(["sewer-scope", "sewer-repair", "panel", "rewire", "repipe", "oil-tank", "foundation"].map((id) => by(old, id).common), [true, true, true, true, true, true, true]);
  // Not a matter of age: never called common.
  assert.deepEqual(["furnace", "mini-split", "water-heater", "tree", "dumpster"].map((id) => by(old, id).common), [false, false, false, false, false]);
  const newer = priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 2, yearBuilt: 1975 });
  assert.deepEqual([by(newer, "sewer-scope").common, by(newer, "panel").common, by(newer, "rewire").common], [true, false, false]);
  assert.equal(priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 2, yearBuilt: 2015 }).addons.some((a) => a.common), false);
  // The year built is not known: nothing is called common, and nothing is called uncommon.
  assert.equal(by(priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 2, yearBuilt: null }), "panel").common, null);
});

test("price list: the owner's value stands over the researched one; an edit out of bounds is not taken", () => {
  const list = priceList([{ id: "kitchen.replace", price: 28_000, low: 22_000, high: 45_000, labor: 0.4 }], { version: 7, updatedAt: "2026-12-02T18:00:00.000Z" });
  // Far from the researched value: more than 5× or under a fifth needs the admin's "I mean it" (the store checks it).
  const k = researchedRow("kitchen.replace")!;
  assert.equal(farFromResearched(k, 28_000), null);
  assert.match(farFromResearched(k, 200_001)!, /more than 5 times the researched value \(\$40,000\)/);
  assert.match(farFromResearched(k, 7_999)!, /less than a fifth of the researched value \(\$40,000\)/);
  assert.deepEqual(list.edited, ["kitchen.replace"]);
  assert.deepEqual([list.version, list.updatedAt, list.factor], [7, "2026-12-02T18:00:00.000Z", 1]);
  const h = priceHouse(list, { sqft: 1_800, baths: 2 });
  assert.equal(h.prices.kitchen.replace.likely, 28_000);
  assert.equal(h.prices.kitchen.replace.labor, 0.4);
  assert.equal(h.prices.kitchen.refresh.likely, 15_000, "the rows not edited keep the researched value");
  assert.equal(h.list.version, 7);
  // Bounds, each in words.
  const row = researchedRow("kitchen.replace")!;
  assert.match(editError(row, { price: 0, low: 0, high: 10, labor: 0.3 })!, /price must be between/);
  assert.match(editError(row, { price: 600_000, low: 0, high: 700_000, labor: 0.3 })!, /price must be between/);
  assert.match(editError(row, { price: 30_000, low: 31_000, high: 40_000, labor: 0.3 })!, /inside its own range/);
  assert.match(editError(row, { price: 30_000, low: 20_000, high: 25_000, labor: 0.3 })!, /inside its own range/);
  assert.match(editError(row, { price: 30_000, low: 20_000, high: 40_000, labor: 1.2 })!, /labor share/);
  assert.match(editError(row, { price: NaN, low: 20_000, high: 40_000, labor: 0.3 })!, /must be a number/);
  assert.match(editError(researchedRow("flooring.replace")!, { price: 700, low: 5, high: 800, labor: 0.4 })!, /price must be between/);
  for (const u of Object.keys(PRICE_BOUNDS) as (keyof typeof PRICE_BOUNDS)[]) assert.ok(PRICE_BOUNDS[u].min > 0 && PRICE_BOUNDS[u].max > PRICE_BOUNDS[u].min);
  // An edit that does not pass is left out of the list (the researched value stands), and so is one for a row that is gone.
  const bad = priceList([{ id: "kitchen.replace", price: -5, low: 0, high: 10, labor: 0.3 }, { id: "sauna.replace", price: 1, low: 1, high: 1, labor: 0 }]);
  assert.deepEqual([bad.edited, priceHouse(bad, { sqft: 1_800, baths: 2 }).prices.kitchen.replace.likely], [[], 40_000]);
  // The region factor multiplies every price; out of its range it is 1.
  const f = priceHouse(priceList([], { factor: 1.1 }), { sqft: 1_800, baths: 2 });
  assert.ok(near(f.prices.kitchen.replace.likely, 44_000) && near(f.prices.windows.replace.low, 13 * 575 * 1.1));
  assert.ok(near(f.addons.find((a) => a.id === "addon.panel")!.cost, 3_850));
  assert.equal(priceList([], { factor: FACTOR_BOUNDS.max + 1 }).factor, 1);
  assert.equal(priceList([], { factor: NaN }).factor, 1);
});

test("price list: a repair nobody read from photos is whole jobs of the list, and the engine's tier estimate gives it back", () => {
  const facts = { sqft: 1_800, baths: 2 };
  const h = priceHouse(RESEARCHED_LIST, facts);
  assert.equal(repairFor("average", h)[1], 15_000 + 13_000 + 8_100 + 5_400 + 7_000 + 1_500);
  assert.equal(repairFor("dated", h)[1], 40_000 + 13_000 + 12_600 + 5_400 + 7_000 + 1_500 + 2_250);
  // More work never costs less.
  const order: Condition[] = ["renovated", "updated", "average", "dated", "distressed"];
  for (let i = 1; i < order.length; i++) assert.ok(repairFor(order[i], h)[1] > repairFor(order[i - 1], h)[1], `${order[i]} over ${order[i - 1]}`);
  for (const c of order) {
    const [lo, likely, hi] = repairFor(c, h);
    assert.ok(lo <= likely && likely <= hi);
    assert.ok(REPAIR_RECIPES[c].jobs.every(([k, level]) => !!researchedRow(`${k}.${level}`)));
    // The engine reads dollars per sq ft and multiplies by the living area: the recipe's total comes back.
    const config = { ...DEFAULT_MARKET_CONFIG, rehabPerSqft: rehabPerSqftFor(RESEARCHED_LIST, facts) };
    const r = rehabFromCondition(c, facts.sqft, config);
    assert.ok(near(r.likely, likely) && near(r.low, lo) && near(r.high, hi));
  }
  // A house with three bathrooms costs three bathrooms.
  assert.equal(repairFor("dated", priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 3 }))[1] - repairFor("dated", h)[1], 6_500);
  assert.equal(repairFor("distressed", priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 3 }))[1] - repairFor("distressed", h)[1], 22_000);
});

// ---- The planner and the advisor on the price list ----

const ASOF = "2026-09-01";
const NEEDS: CategoryNeeds = { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "replace", landscaping: "refresh", windows: "replace", roof: "replace", electrical: "none", plumbing: "unknown", hvac: "none", basement: "none" };

/** An analysis as the analyze route works it, priced from `list` (absent: the old ranges, as a deal saved before the list). */
function analysis(list?: PriceList, opts: { seed?: number } = {}): { report: Report; plan: RenovationPlan; facts: { sqft: number; baths: number | null; yearBuilt: number | null } } {
  const { subject, sales } = generateMarketData({ seed: opts.seed ?? 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  const facts = { sqft: subject.sqft, baths: subject.baths, yearBuilt: subject.yearBuilt };
  const plan = planRenovation({ subject, currentCondition: subject.condition, needs: NEEDS, arvPoint: first.arv.compBased, ceiling: null, config: DEFAULT_MARKET_CONFIG, ...(list ? { priced: priceHouse(list, facts, "98103") } : {}) });
  const report = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab: plan.rehab.likely }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
  return { report, plan, facts };
}
function baseOf(a: { report: Report; plan: RenovationPlan }): AdvisorBase {
  const s = studioBase(a.report);
  if (!s.editable) throw new Error("not editable");
  const r = advisorBase(a.report, a.plan, s);
  if (!r.ok) throw new Error(`no advisor: ${r.why}`);
  return r.base;
}

test("plan: every line is priced from the list for this house, and the plan keeps the prices it was priced with", () => {
  const a = analysis(RESEARCHED_LIST);
  const h = priceHouse(RESEARCHED_LIST, a.facts, "98103");
  for (const item of a.plan.items) {
    if (item.costLikely === 0) continue;
    const level = item.action === "replace" || (item.action === "required" && item.need === "replace") ? "replace" : "refresh";
    const p = h.prices[item.key][level];
    assert.ok(near(item.costLikely, p.likely) && near(item.costLow, p.low) && near(item.costHigh, p.high), `${item.key} ${item.action}`);
    assert.equal(item.how, p.how);
    assert.equal(item.labor, p.labor);
    assert.deepEqual(item.sized, { unit: p.unit, qty: p.qty, price: p.price, low: p.unitLow, high: p.unitHigh });
  }
  // A system not in the photos is budgeted at the list's service price, never $0.
  const plumbing = a.plan.items.find((i) => i.key === "plumbing")!;
  assert.deepEqual([plumbing.action, plumbing.costLikely], ["inspect", 3_000]);
  assert.deepEqual(a.plan.basis!.priceList, h.list);
  assert.deepEqual(a.plan.basis!.prices, h.prices);
  assert.equal(a.plan.basis!.addons!.length, RESEARCHED_PRICES.filter((r) => r.kind === "addon").length);
  // It travels as JSON, whole.
  assert.deepEqual(JSON.parse(JSON.stringify(a.plan.basis)), a.plan.basis);
});

test("plan: a deal saved before the list, with no prices kept, is still priced from the old ranges and gives back its own numbers", () => {
  const before = analysis();
  assert.equal(before.plan.basis!.prices, undefined);
  const kitchen = before.plan.items.find((i) => i.key === "kitchen")!;
  assert.equal(kitchen.costLikely, (25_000 + 45_000) / 2);
  assert.equal(kitchen.how, undefined);
  const base = baseOf(before);
  assert.ok(near(advisorLive(base, studioBase(before.report).editable ? (studioBase(before.report) as { inputs: Parameters<typeof advisorLive>[1] }).inputs : (null as never), defaultAdvisor(base)).cost.rehab, before.plan.rehab.likely));
  // The crew discount comes off the whole cost there, as it did when the deal was saved.
  const line = scopeCost(before.plan, { costs: [], crewPct: 0.2 }).lines.find((l) => l.key === "kitchen")!;
  assert.ok(near(line.standard, 35_000 * 0.8));
});

test("a saved deal does not move when the list does: its plan reopens on the prices it was analysed with", () => {
  const a = analysis(RESEARCHED_LIST);
  // The deal as it is kept (JSON), then the owner halves the kitchen and a new analysis of the same house is run.
  const saved = JSON.parse(JSON.stringify({ report: a.report, plan: a.plan })) as { report: Report; plan: RenovationPlan };
  const cheaper = priceList([{ id: "kitchen.replace", price: 17_500, low: 15_000, high: 30_000, labor: 0.3 }], { version: 3 });
  const fresh = analysis(cheaper);
  const kitchenOf = (p: RenovationPlan) => p.items.find((i) => i.key === "kitchen")!.costLikely;
  assert.equal(kitchenOf(fresh.plan), 17_500, "the new analysis has the new price");
  assert.equal(fresh.plan.basis!.priceList!.version, 3);
  // The saved deal: its advisor opens (its own numbers come back to the dollar) and every scope is priced as before.
  const base = baseOf(saved);
  const inputs = (studioBase(saved.report) as { inputs: Parameters<typeof advisorLive>[1] }).inputs;
  const now = advisorLive(base, inputs, defaultAdvisor(base));
  assert.ok(near(now.cost.rehab, a.plan.rehab.likely));
  assert.ok(near(now.live.deal.profit, a.report.deal.profit, 1));
  assert.equal(now.cost.lines.find((l) => l.key === "kitchen")!.listed, 40_000);
  const refreshed = scopePlan(saved.plan.basis!, { ...base.advised, kitchen: "refresh" }, { mode: "chosen" });
  assert.equal(refreshed.items.find((i) => i.key === "kitchen")!.costLikely, 15_000);
  assert.equal(saved.plan.basis!.priceList!.version, 0);
});

test("my crew: the discount comes off the labor share of each job, never the materials, never a cost typed by hand", () => {
  const a = analysis(RESEARCHED_LIST);
  const base = baseOf(a);
  const inputs = (studioBase(a.report) as { inputs: Parameters<typeof advisorLive>[1] }).inputs;
  const plain = advisorLive(base, inputs, defaultAdvisor(base));
  const crew = advisorLive(base, inputs, cleanAdvisor(base, { ...defaultAdvisor(base), crewPct: 0.2 }));
  for (const l of crew.cost.lines) {
    const was = plain.cost.lines.find((x) => x.key === l.key)!;
    assert.ok(typeof l.labor === "number");
    assert.ok(near(l.standard, was.standard * (1 - 0.2 * l.labor!)), `${l.key}: 20% off ${Math.round(l.labor! * 100)}% of it`);
    assert.ok(l.standard > was.standard * 0.8 - 0.01, "never the whole cost");
  }
  // The kitchen is 30% labor: 20% off that is 6% off the job.
  assert.ok(near(crew.cost.lines.find((l) => l.key === "kitchen")!.standard, 40_000 * (1 - 0.2 * 0.3)));
  assert.equal(afterCrew(10_000, 0.5, 0.4), 8_000);
  assert.equal(afterCrew(10_000, 0.5, undefined), 5_000);
  // A cost the person typed is theirs.
  const typed = advisorLive(base, inputs, cleanAdvisor(base, { ...defaultAdvisor(base), crewPct: 0.5, costs: [{ key: "kitchen", action: "replace", cost: 30_000 }] }));
  assert.equal(typed.cost.lines.find((l) => l.key === "kitchen")!.used, 30_000);
  // With the discount on labor only, half off labor does not take the standard lines under the typical range by itself…
  assert.ok(belowTypical(crew.cost.lines).length <= belowTypical(advisorLive(base, inputs, cleanAdvisor(base, { ...defaultAdvisor(base), crewPct: 0.5 })).cost.lines).length);
  // …and the approach cards carry the same rule.
  const cards = approaches(base, inputs, 0.2);
  assert.ok(near(cards.find((c) => c.id === "ready")!.rehab, crew.cost.rehab));
});

test("optional jobs: none is in the budget unless it is ticked, each once, at the list's price for the house", () => {
  const a = analysis(RESEARCHED_LIST);
  const base = baseOf(a);
  const inputs = (studioBase(a.report) as { inputs: Parameters<typeof advisorLive>[1] }).inputs;
  const none = advisorLive(base, inputs, defaultAdvisor(base));
  assert.deepEqual(defaultAdvisor(base).addons, []);
  assert.deepEqual(none.cost.addons, []);
  assert.ok(near(none.cost.rehab, a.plan.rehab.likely), "the analysis' own renovation has no optional job in it");
  const ticked = cleanAdvisor(base, { ...defaultAdvisor(base), addons: ["addon.sewer-scope", "addon.panel", "addon.panel", "addon.not-a-job"] });
  assert.deepEqual(ticked.addons, ["addon.sewer-scope", "addon.panel"], "only the house's own jobs, each once, in the list's order");
  const some = advisorLive(base, inputs, ticked);
  assert.deepEqual(some.cost.addons.map((x) => [x.id, x.used]), [["addon.sewer-scope", 400], ["addon.panel", 3_500]]);
  assert.ok(near(some.cost.rehab, none.cost.rehab + 3_900));
  // The reserve is for what photos cannot show: an added job is that work already, so it is counted once, outside the
  // reserve (2026-11-30 review). The loan's cost rides on it like on any other work.
  assert.ok(near(some.live.deal.profit, none.live.deal.profit - 3_900 * (1 + (inputs.rate * inputs.months / 12 + inputs.points) * inputs.ltc), 1), "outside the reserve");
  assert.ok(near(some.live.deal.rehabWithReserve - none.live.deal.rehabWithReserve, 3_900, 0.01));
  assert.ok(near(some.cost.linesTotal, none.cost.linesTotal) && near(some.cost.addonsTotal, 3_900));
  assert.equal(sameAdvisor(base, ticked, defaultAdvisor(base)), false, "a ticked job is a change to keep");
  assert.equal(sameAdvisor(base, ticked, cleanAdvisor(base, { ...defaultAdvisor(base), addons: ["addon.panel", "addon.sewer-scope"] })), true);
  // Unticked again: back to the analysis' renovation.
  assert.ok(near(advisorLive(base, inputs, cleanAdvisor(base, { ...ticked, addons: [] })).cost.rehab, none.cost.rehab));
  // The crew discount comes off an added job's labor share too.
  const crew = advisorLive(base, inputs, cleanAdvisor(base, { ...ticked, crewPct: 0.5 }));
  assert.ok(near(crew.cost.addons.find((x) => x.id === "addon.panel")!.used, 3_500 * (1 - 0.5 * 0.6)));
  // The house's jobs are in every approach and in the best scope's cost: they are the house's, not a scope's.
  const cards = approaches(base, inputs, 0, undefined, ticked.addons);
  const without = approaches(base, inputs, 0);
  for (const c of cards) assert.ok(near(c.rehab, without.find((w) => w.id === c.id)!.rehab + 3_900));
  assert.ok(near(highestProfit(base, inputs, ticked).rehab - highestProfit(base, inputs, defaultAdvisor(base)).rehab, 3_900));
  // A plan priced before the list has no optional jobs to tick.
  const before = baseOf(analysis());
  assert.deepEqual(cleanAdvisor(before, { ...defaultAdvisor(before), addons: ["addon.panel"] }).addons, []);
});

// ---- The review of 2026-11-30 ----

test("review 1: a ticked job that a plan line already does is not paid for twice, and says where it is", () => {
  const facts = { sqft: 1_800, baths: 2, yearBuilt: 1950 };
  const priced = priceHouse(RESEARCHED_LIST, facts, "98103");
  assert.deepEqual(priced.addons.filter((a) => a.sameAs).map((a) => [a.id, a.sameAs]), [["addon.panel", "electrical"], ["addon.repipe", "plumbing"], ["addon.furnace", "hvac"]]);
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  // Heating needs replacing: the plan has it as a required new furnace.
  const plan = planRenovation({ subject, currentCondition: subject.condition, needs: { ...NEEDS, hvac: "replace", electrical: "refresh" }, arvPoint: first.arv.compBased, ceiling: null, config: DEFAULT_MARKET_CONFIG, priced: priceHouse(RESEARCHED_LIST, subject, "98103") });
  const hvac = plan.items.find((i) => i.key === "hvac")!;
  assert.deepEqual([hvac.action, hvac.costLikely], ["required", 6_000]);
  const both = scopeCost(plan, { costs: [], crewPct: 0, addons: ["addon.furnace", "addon.panel"] }, plan.basis!.addons);
  assert.deepEqual(both.covered, [{ id: "addon.furnace", label: "New furnace", line: "Heating / cooling" }]);
  assert.deepEqual(both.addons.map((a) => a.id), ["addon.panel"], "the panel is not in the plan at replace (Electrical is a service): it counts");
  const none = scopeCost(plan, { costs: [], crewPct: 0 }, plan.basis!.addons);
  // The panel is the Electrical line replaced, and the plan only services that line: the panel takes its place (the
  // audit of 2026-12-02, RF-03), so the service is not paid for as well. The furnace is not paid for twice either.
  const electrical = plan.items.find((i) => i.key === "electrical")!;
  assert.equal(electrical.costLikely, 2_250);
  assert.deepEqual(both.replaced, [{ key: "electrical", label: electrical.label, by: { id: "addon.panel", label: "Electrical panel upgrade" }, cost: 2_250 }]);
  assert.ok(near(both.rehab - none.rehab, 3_500 - 2_250), "the panel in place of the service: the difference between them");
  assert.equal(coveredBy(plan, { sameAs: "hvac" }), "Heating / cooling");
  assert.equal(coveredBy(plan, { sameAs: "electrical" }), null);
  assert.equal(coveredBy(plan, {}), null);
});

test("review 3: a person's own count is kept as a count, follows the line's level, keeps the crew on labor, and its own range", () => {
  const a = analysis(RESEARCHED_LIST);
  const base = baseOf(a);
  const inputs = (studioBase(a.report) as { inputs: Parameters<typeof advisorLive>[1] }).inputs;
  // Windows replaced (per window, estimated 13 from the size), with the person's count of 10.
  const withCount = cleanAdvisor(base, { ...defaultAdvisor(base), choices: { ...base.advised, windows: "replace" }, counts: [{ key: "windows", unit: "window", qty: 10 }], crewPct: 0.2 });
  assert.deepEqual(withCount.counts, [{ key: "windows", unit: "window", qty: 10 }]);
  const now = advisorLive(base, inputs, withCount);
  const w = now.cost.lines.find((l) => l.key === "windows")!;
  assert.deepEqual(w.count, { qty: 10, unit: "window" });
  assert.equal(w.listed, 7_500);
  assert.equal(w.how, "10 windows (your count) × $750.");
  assert.deepEqual([w.costLow, w.costHigh], [10 * 575, 10 * 1_300], "the typical range is the one for the person's count");
  assert.ok(near(w.standard, 7_500 * (1 - 0.2 * 0.35)), "the crew's discount still comes off the labor share of a count-based cost");
  assert.equal(w.edited, null);
  // Back to a repair: a flat price, and the count is said to price only new windows.
  const repair = advisorLive(base, inputs, cleanAdvisor(base, { ...withCount, choices: { ...withCount.choices, windows: "refresh" } }));
  const r = repair.cost.lines.find((l) => l.key === "windows")!;
  assert.equal(r.count, undefined);
  assert.deepEqual(r.countUnused, { qty: 10, unit: "window" });
  assert.equal(r.listed, 2_250);
  // A count in a unit the line is never priced by, a bad number, or a count on a plan priced before the list: dropped.
  assert.deepEqual(cleanAdvisor(base, { ...defaultAdvisor(base), counts: [{ key: "windows", unit: "square", qty: 5 }, { key: "roof", unit: "square", qty: NaN }] }).counts, []);
  const before = baseOf(analysis());
  assert.deepEqual(cleanAdvisor(before, { ...defaultAdvisor(before), counts: [{ key: "windows", unit: "window", qty: 10 }] }).counts, []);
  // A count is a change to keep; the same count in another order is the same state.
  assert.equal(sameAdvisor(base, withCount, cleanAdvisor(base, { ...withCount })), true);
  assert.equal(sameAdvisor(base, withCount, cleanAdvisor(base, { ...withCount, counts: [] })), false);
  // A cost typed on top of a count is the person's: used as typed.
  const typed = advisorLive(base, inputs, cleanAdvisor(base, { ...withCount, costs: [{ key: "windows", action: "replace", cost: 6_000 }] }));
  assert.equal(typed.cost.lines.find((l) => l.key === "windows")!.used, 6_000);
});

test("re-check: a condo's outside is left out, a townhouse's only where it pays an association, and every left-out line keeps its price", () => {
  assert.deepEqual(SHARED_OUTSIDE, ["exterior", "roof", "windows", "landscaping"]);
  // A condo, a co-op, an apartment: whatever any source says of a fee.
  for (const type of ["Condo", "condominium", "Co-op", "Apartment"]) assert.equal(sharedOutside({ types: [type] }), true, type);
  for (const type of ["Single Family", "single-family residence", "Manufactured", null]) assert.equal(sharedOutside({ types: [type], hoaMonthly: 0 }), false, String(type));
  // A townhouse (the re-check of 2026-11-30): a fee-simple one keeps up its own outside; one that pays an association does not.
  for (const type of ["Townhouse", "Town home", "townhome"]) {
    assert.equal(sharedOutside({ types: [type] }), false, `${type}, no fee given`);
    assert.equal(sharedOutside({ types: [type], hoaMonthly: 0 }), false, `${type}, a fee of $0`);
    assert.equal(sharedOutside({ types: [type], hoaMonthly: 240 }), true, `${type} with a fee`);
  }
  // The record says townhouse and the listing condo (or the other way round): a source that says condo decides.
  assert.equal(sharedOutside({ types: ["Townhouse", "Condo"] }), true);
  assert.equal(sharedOutside({ types: [null, "Townhouse"], hoaMonthly: feeOf(null, 180) }), true, "the record's fee where the listing gives none");
  assert.equal(sharedOutside({ types: ["Townhouse"], hoaMonthly: feeOf(0, 180) }), false, "the listing's own $0 is the first one given");
  assert.deepEqual([feeOf(), feeOf(null, undefined), feeOf(NaN, -3), feeOf(undefined, 0, 9)], [null, null, null, 0]);
  // A unit address with a fee, whatever the type says; a fee alone is not an association's outside.
  assert.equal(sharedOutside({ types: [null], hoaMonthly: 420, address: "1200 Pine St Unit 4, Seattle, WA 98101" }), true);
  assert.equal(sharedOutside({ hoaMonthly: 420, address: "1200 Pine St #12, Seattle, WA 98101" }), true);
  assert.equal(sharedOutside({ hoaMonthly: 35, address: "48 Maple Ln, Tacoma, WA 98402" }), false, "an HOA alone is not a condo");
  assert.equal(sharedOutside({ hoaMonthly: null, address: "1200 Pine St Unit 4, Seattle, WA 98101" }), false);
  // A left-out line keeps its own price (it can be put back); a repair of any size still leaves it out.
  const facts = { sqft: 900, baths: 1, yearBuilt: 1975 };
  const condo = priceHouse(RESEARCHED_LIST, facts, "98101", { shared: true });
  const house = priceHouse(RESEARCHED_LIST, facts, "98101");
  assert.deepEqual(condo.prices, house.prices);
  assert.deepEqual(condo.shared, SHARED_OUTSIDE);
  assert.ok(!condo.addons.some((a) => a.id === "addon.tree"));
  assert.deepEqual(house.shared, []);
  assert.equal(repairFor("dated", condo)[1], repairFor("dated", house)[1] - 7_000 - 1_500 - 2_250);
  const outside = (["exterior", "landscaping", "windows", "roof"] as const).reduce((sum, k) => sum + house.prices[k].replace.likely, 0);
  assert.equal(repairFor("distressed", condo)[1], repairFor("distressed", house)[1] - outside);
  // The analysis' plan: the outside lines are skipped with the reason and cost no resale.
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  const plan = planRenovation({ subject, currentCondition: subject.condition, needs: NEEDS, arvPoint: first.arv.compBased, ceiling: null, config: DEFAULT_MARKET_CONFIG, priced: priceHouse(RESEARCHED_LIST, subject, "98103", { shared: true }), dealCosts: dealCostsOf(DEFAULT_DEAL_TERMS) });
  for (const k of SHARED_OUTSIDE) {
    const item = plan.items.find((i) => i.key === k)!;
    assert.deepEqual([item.action, item.costLikely, item.valueAdded, item.reason], ["skip", 0, 0, SHARED_REASON], k);
  }
  assert.ok(!(plan.leftBelowPar ?? []).some((b) => SHARED_OUTSIDE.includes(b.key)), "the association's outside is the comps' too: no lost resale");
  assert.deepEqual(plan.basis!.shared, SHARED_OUTSIDE);
});

test("re-check: a left-out outside line can always be put back (this home keeps up its own), at the work the photos show, and left out again", () => {
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  const priced = priceHouse(RESEARCHED_LIST, subject, "98103", { shared: true });
  const plan = planRenovation({ subject, currentCondition: subject.condition, needs: NEEDS, arvPoint: first.arv.compBased, ceiling: null, config: DEFAULT_MARKET_CONFIG, priced, dealCosts: dealCostsOf(DEFAULT_DEAL_TERMS) });
  const r = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab: plan.rehab.likely }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
  const base = baseOf({ report: r, plan });
  const inputs = (studioBase(r) as { inputs: Parameters<typeof advisorLive>[1] }).inputs;
  for (const k of SHARED_OUTSIDE) assert.ok(!choiceKeys(base.basis).includes(k), `${k} is left out`);
  const plain = advisorLive(base, inputs, defaultAdvisor(base));
  // The exterior (the photos: replace) and the roof (a system: required) put back.
  const back = cleanAdvisor(base, { ...defaultAdvisor(base), putBack: ["roof", "exterior"] });
  assert.deepEqual(back.putBack, ["exterior", "roof"], "held to the lines left out, in the list's order");
  assert.equal(back.choices.exterior, "replace", "at the work the photos show");
  const eff = withPutBack(base, back.putBack);
  assert.ok(choiceKeys(eff.basis).includes("exterior"));
  assert.ok(!choiceKeys(eff.basis).includes("roof"), "a system is required, as any house's");
  assert.deepEqual(eff.basis.shared, ["windows", "landscaping"]);
  const now = advisorLive(eff, inputs, back);
  assert.ok(near(now.cost.rehab - plain.cost.rehab, priced.prices.exterior.replace.likely + priced.prices.roof.replace.likely));
  assert.equal(now.plan.items.find((i) => i.key === "roof")!.action, "required");
  assert.ok(near(now.estimate, plain.estimate), "brought to par: the resale stays where the analysis had it");
  assert.equal(sameAdvisor(base, back, defaultAdvisor(base)), false, "a line put back is a change to keep");
  // A line put back and then left as it is costs resale like any house's part below par.
  const left = cleanAdvisor(base, { ...back, choices: { ...back.choices, exterior: "skip" } });
  assert.ok(advisorLive(eff, inputs, left).estimate < plain.estimate - 1);
  // Left out again: the analysis' own state, its choice gone.
  const again = cleanAdvisor(base, { ...back, putBack: [] });
  assert.equal(again.choices.exterior, undefined);
  assert.equal(sameAdvisor(base, again, defaultAdvisor(base)), true);
  // Only a line the analysis left out can be put back; a house with none left out takes none.
  assert.deepEqual(cleanAdvisor(base, { ...defaultAdvisor(base), putBack: ["kitchen", "sauna" as CategoryKey] }).putBack, []);
  const houseBase = baseOf(analysis(RESEARCHED_LIST));
  assert.equal(withPutBack(houseBase, ["exterior"]), houseBase);
  assert.deepEqual(cleanAdvisor(houseBase, { ...defaultAdvisor(houseBase), putBack: ["exterior"] }).putBack, []);
});

test("follow the photos (the owner's decision, 2026-11-30): the analysis' plan does the work the photos show each part needs, whatever the rough estimate says", () => {
  let x = 20261130;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  const NEED: Need[] = ["none", "refresh", "replace", "unknown"];
  const { subject: s0, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  let advisors = 0;
  for (let n = 0; n < 400; n++) {
    const needs = Object.fromEntries(KEYS.map((k) => [k, pick(NEED)])) as unknown as CategoryNeeds;
    const arvPoint = 250_000 + rand() * 1_150_000;
    const roll = rand();
    // No ceiling, one far above, or one under the comps' value: the ceiling caps what a line adds, it drops nothing.
    const ceiling = roll < 0.4 ? null : { pricePerSqft: 500, value: arvPoint * (roll < 0.6 ? 1.3 : 0.8 + rand() * 0.35), sampleSize: 20, basis: "renovated" as const };
    const shared = rand() < 0.2;
    const subject = { ...s0, sqft: Math.round(700 + rand() * 3_000), baths: rand() < 0.2 ? null : 1 + Math.floor(rand() * 3), condition: pick(["distressed", "dated", "average"] as const) };
    const priced = priceHouse(RESEARCHED_LIST, subject, "98103", { shared });
    const plan = planRenovation({ subject, currentCondition: subject.condition, needs, arvPoint, ceiling, config: DEFAULT_MARKET_CONFIG, priced, dealCosts: dealCostsOf(DEFAULT_DEAL_TERMS) });
    assert.equal(plan.basis!.advice, "photos");
    for (const item of plan.items) {
      const need = needs[item.key];
      const sys = DEFAULT_RENOVATION_COSTS[item.key].system;
      const at = `house ${n}, ${item.key} (${need})`;
      assert.equal(item.reasonEstimate, undefined, `${at}: nothing is left as it is for not paying`);
      if (shared && SHARED_OUTSIDE.includes(item.key)) assert.deepEqual([item.action, item.reason], ["skip", SHARED_REASON], at);
      else if (need === "none") assert.equal(item.action, "skip", at);
      else if (need === "unknown") assert.equal(item.action, "inspect", at);
      else {
        assert.equal(item.action, sys ? "required" : need, at);
        assert.ok(near(item.costLikely, priced.prices[item.key][need].likely), `${at}: priced from the list`);
      }
      const done = (item.action === "refresh" || item.action === "replace") && !sys;
      assert.equal(item.estimateNote, done ? (paysNote(plan.basis!, item.valueAdded, item.costLikely) ?? undefined) : undefined, at);
    }
    // Every part the photos show below par is brought to par: the resale is the comps' value, under the ceiling.
    assert.deepEqual(plan.leftBelowPar, [], `house ${n}`);
    assert.ok(near(plan.afterPlanValue!, Math.min(arvPoint, ceiling ? ceiling.value : Infinity)), `house ${n}`);
    // advisedChoices says the same: each choosable line at what the photos show.
    for (const [k, o] of Object.entries(advisedChoices(plan.basis!))) assert.equal(o, needs[k as CategoryKey]);
    // "Find highest profit" is still the search by the estimate: it never makes less than the analysis' plan, and the
    // two may differ (the plan follows the photos; Find highest profit follows the numbers).
    const report = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: arvPoint * 0.6, rehab: plan.rehab.likely }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
    const st = studioBase(report);
    if (n % 8 !== 0 || !st.editable) continue;
    const ab = advisorBase(report, plan, st);
    if (!ab.ok) continue;
    const ready = approaches(ab.base, st.inputs, 0).find((c) => c.id === "ready")!;
    assert.ok(highestProfit(ab.base, st.inputs, defaultAdvisor(ab.base)).live.deal.profit >= ready.live.deal.profit - 0.5, `house ${n}`);
    advisors++;
  }
  assert.ok(advisors > 20, `compared ${advisors}`);
});

test("follow the photos: the reviewer's dated 1,800 sq ft house — kitchen and floors done at every value, and where the rough estimate says they do not pay, one plain line says so", () => {
  const needs: CategoryNeeds = { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "refresh", landscaping: "none", windows: "none", roof: "unknown", electrical: "unknown", plumbing: "unknown", hvac: "unknown", basement: "none" };
  const subject = { id: "x", lat: 47.6, lng: -122.3, submarket: "98103", sqft: 1_800, lotSqft: 6_000, beds: 3, baths: 2, yearBuilt: 1975, garage: null, condition: "dated" as const };
  const plan = (arvPoint: number) => planRenovation({ subject, currentCondition: "dated", needs, arvPoint, ceiling: null, config: DEFAULT_MARKET_CONFIG, priced: priceHouse(RESEARCHED_LIST, subject, "98103"), dealCosts: dealCostsOf(DEFAULT_DEAL_TERMS) });
  for (const arv of [355_000, 460_000, 515_000, 600_000, 725_000, 990_000]) {
    const p = plan(arv);
    const at = (k: CategoryKey) => p.items.find((i) => i.key === k)!;
    assert.deepEqual([at("kitchen").action, at("kitchen").costLikely, at("flooring").action, at("flooring").costLikely], ["replace", 40_000, "replace", 12_600], `$${arv}`);
    assert.deepEqual(["baths", "paint", "exterior"].map((k) => at(k as CategoryKey).action), ["refresh", "refresh", "refresh"], `$${arv}`);
    assert.equal(p.rehab.likely, 87_000, `$${arv}`);
    assert.equal(p.afterPlanValue, arv, `$${arv}: nothing left below par`);
  }
  const kitchen = plan(515_000).items.find((i) => i.key === "kitchen")!;
  assert.equal(kitchen.estimateNote, "By RenoFlip's rough estimate this adds $30,348 for $40,000; flippers usually do it to sell; your call.");
  assert.equal(kitchen.reasonEstimate, undefined);
  assert.equal(kitchen.how, "Kitchen · full remodel, same layout: a flat typical price.", "a line done keeps how it was priced");
  // Where the estimate adds more than the price but not once the deal's costs are counted, the line says that too.
  assert.equal(plan(600_000).items.find((i) => i.key === "flooring")!.estimateNote, "By RenoFlip's rough estimate this adds $14,143 for $12,600, less than it costs once the 12% reserve, the loan's cost and 7% selling costs are counted; flippers usually do it to sell; your call.");
  // By $990,000 every line pays by the estimate: no line says otherwise.
  assert.deepEqual(plan(990_000).items.filter((i) => i.estimateNote).map((i) => i.key), []);
});

test("re-check: windows, bathrooms and roofing squares are counted in whole ones; known bathrooms take no count; a count under half the estimate is flagged", () => {
  const a = analysis(RESEARCHED_LIST);
  const base = baseOf(a);
  const inputs = (studioBase(a.report) as { inputs: Parameters<typeof advisorLive>[1] }).inputs;
  const s0 = { ...defaultAdvisor(base), choices: { ...base.advised, windows: "replace" as const } };
  const counted = (counts: { key: CategoryKey; unit: "window" | "bath" | "square" | "siding" | "basement"; qty: number }[], b: AdvisorBase = base) => cleanAdvisor(b, { ...s0, counts }).counts;
  assert.deepEqual(counted([{ key: "windows", unit: "window", qty: 2.5 }]), []);
  assert.deepEqual(counted([{ key: "roof", unit: "square", qty: 0.01 }]), []);
  assert.deepEqual(counted([{ key: "roof", unit: "square", qty: 20 }]), [{ key: "roof", unit: "square", qty: 20 }]);
  assert.deepEqual(counted([{ key: "exterior", unit: "siding", qty: 1_234.5 }]), [{ key: "exterior", unit: "siding", qty: 1_234.5 }], "an area may be any number");
  // The record gives the bathrooms: a count for them is not taken. Where nobody gave them (priced as two), it is.
  assert.equal(typeof base.basis.baths, "number");
  assert.deepEqual(counted([{ key: "baths", unit: "bath", qty: 1 }]), []);
  const unknown = { ...base, basis: { ...base.basis, baths: null } };
  assert.deepEqual(counted([{ key: "baths", unit: "bath", qty: 1 }], unknown), [{ key: "baths", unit: "bath", qty: 1 }]);
  assert.deepEqual(counted([{ key: "baths", unit: "bath", qty: 0.01 }], unknown), []);
  // One window for an estimate of 13: under half, flagged with the estimate's typical range, though its own range is not.
  const one = advisorLive(base, inputs, cleanAdvisor(base, { ...s0, counts: [{ key: "windows", unit: "window", qty: 1 }] }));
  const line = one.cost.lines.find((l) => l.key === "windows")!;
  assert.deepEqual([line.used, line.costLow, line.estimate], [750, 575, { qty: 13, low: 13 * 575, high: 13 * 1_300 }]);
  const flagged = belowTypical(one.cost.lines).find((b) => b.key === "windows")!;
  assert.deepEqual(flagged, { key: "windows", label: "Windows", cost: 750, low: 13 * 575, high: 13 * 1_300, typed: false, count: { qty: 1, estimate: 13, unit: "window" } });
  // Said on every approach the count prices (new windows: Market-ready and Premium); Cosmetic repairs them at a flat price.
  const cards = approaches(base, inputs, 0, undefined, [], [{ key: "windows", unit: "window", qty: 1 }]);
  assert.deepEqual(cards.map((c) => [c.id, c.belowTypical.some((b) => b.key === "windows" && !!b.count)]), [["cosmetic", false], ["ready", true], ["premium", true]]);
  // Seven of 13 is not under half: not flagged.
  const seven = advisorLive(base, inputs, cleanAdvisor(base, { ...s0, counts: [{ key: "windows", unit: "window", qty: 7 }] }));
  assert.equal(belowTypical(seven.cost.lines).find((b) => b.key === "windows"), undefined);
});

test("review: 0 bathrooms on the record is a number nobody knows: priced as two, and the line says so", () => {
  const h = priceHouse(RESEARCHED_LIST, { sqft: 1_800, baths: 0 });
  assert.deepEqual([h.quantities.baths, h.quantities.bathsAssumed], [2, true]);
  assert.match(h.prices.baths.refresh.how, /not known: priced as 2/);
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  void sales;
  const plan = planRenovation({ subject: { ...subject, baths: 0 }, currentCondition: subject.condition, needs: NEEDS, arvPoint: 700_000, ceiling: null, config: DEFAULT_MARKET_CONFIG, priced: h });
  const baths = plan.items.find((i) => i.key === "baths")!;
  assert.match(baths.reason, /The number of bathrooms is not known: priced as 2\./);
});

test("rebase onto My numbers: a deal saved before the list keeps its crew on the whole cost and opens on its own numbers; one priced from the list moves the labor share only", () => {
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  for (const priced of [undefined, priceHouse(RESEARCHED_LIST, subject, "98103")]) {
    const plan = planRenovation({ subject, currentCondition: subject.condition, needs: NEEDS, arvPoint: first.arv.compBased, ceiling: null, config: DEFAULT_MARKET_CONFIG, ...(priced ? { priced } : {}) });
    // As the analysis works it with My numbers' crew of 15% (lib/api/analyze.ts): the plan's renovation at the crew's.
    const rehab = scopeCost(plan, { costs: [], crewPct: 0.15 }).rehab;
    const whole = plan.rehab.likely * 0.85;
    if (priced) assert.ok(rehab > whole + 1, "priced from the list: the crew moves the labor share, so less comes off");
    else assert.ok(near(rehab, whole), "priced before the list: the whole cost, as when it was saved");
    const report = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab, crew: 0.15 }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
    const saved = JSON.parse(JSON.stringify({ report, plan })) as { report: Report; plan: RenovationPlan };
    const base = baseOf(saved);
    assert.equal(base.crew, 0.15);
    const inputs = (studioBase(saved.report) as { inputs: Parameters<typeof advisorLive>[1] }).inputs;
    const now = advisorLive(base, inputs, defaultAdvisor(base));
    assert.ok(near(now.cost.rehab, rehab), `${priced ? "list" : "old ranges"}: the advisor opens on the saved renovation`);
    assert.ok(near(now.live.deal.profit, saved.report.deal.profit, 1));
  }
});

test("no sold prices (#25): the cost-only plan is priced from the list, says nothing of what a line adds or whether it pays, and a condo's outside stays left out", () => {
  const subject = { sqft: 1_800, baths: 2 };
  const priced = priceHouse(RESEARCHED_LIST, { ...subject, yearBuilt: 1975 }, "98103", { shared: true });
  const plan = costOnlyPlan({ subject, needs: NEEDS, priced });
  assert.deepEqual(plan.basis!.prices, priced.prices);
  assert.equal(plan.basis!.advice, "photos");
  for (const i of plan.items) {
    assert.equal(i.valueAdded, 0, i.key);
    assert.equal(i.estimateNote, undefined, `${i.key}: no "does not pay" line without a resale estimate`);
    if (SHARED_OUTSIDE.includes(i.key)) assert.deepEqual([i.action, i.reason], ["skip", SHARED_REASON], i.key);
  }
  // The work the photos show, at the list's prices: the kitchen replaced at $40,000, the bathrooms refreshed.
  assert.deepEqual([plan.items.find((i) => i.key === "kitchen")!.costLikely, plan.items.find((i) => i.key === "baths")!.costLikely], [40_000, 13_000]);
  assert.deepEqual(plan.leftBelowPar, []);
  // A line with no cost nets 0, never −0 (the review of the rebase).
  assert.ok(plan.items.filter((i) => i.costLikely === 0).every((i) => Object.is(i.net, 0)), "no −0 on a line with no cost");
});

// ---- The audit of 2026-12-02 ----

test("audit RF-03: a new panel or a new furnace takes the place of the serviced line: the two are never both paid, and unticking brings the line back", () => {
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  const plan = planRenovation({ subject, currentCondition: subject.condition, needs: { ...NEEDS, hvac: "refresh", electrical: "refresh" }, arvPoint: first.arv.compBased, ceiling: null, config: DEFAULT_MARKET_CONFIG, priced: priceHouse(RESEARCHED_LIST, subject, "98103") });
  const jobs = plan.basis!.addons;
  const state = (addons: string[] = []) => ({ costs: [], crewPct: 0, addons });
  const none = scopeCost(plan, state(), jobs);
  const used = (key: string) => none.lines.find((l) => l.key === key)!.used;
  assert.deepEqual([used("electrical"), used("hvac"), none.replaced], [2_250, 1_000, []]);

  // Electrical: $2,250 replaced with $3,500 is $1,250 more, not $3,500 more.
  const panel = scopeCost(plan, state(["addon.panel"]), jobs);
  assert.ok(near(panel.rehab - none.rehab, 3_500 - 2_250));
  assert.deepEqual(panel.replaced.map((r) => [r.key, r.by.id, r.by.label, r.cost]), [["electrical", "addon.panel", "Electrical panel upgrade", 2_250]]);
  assert.equal(panel.lines.some((l) => l.key === "electrical"), false);
  assert.deepEqual([takesPlaceOf(panel, "addon.panel")?.key, takesPlaceOf(panel, "addon.furnace")], ["electrical", null]);
  // The reserve is for the plan's lines: the line it no longer has is out of that sum, the job is in the added ones.
  assert.ok(near(panel.linesTotal, none.linesTotal - 2_250) && near(panel.addonsTotal, 3_500));

  // Heating: $1,000 replaced with $6,000 is $5,000 more, not $6,000 more.
  const furnace = scopeCost(plan, state(["addon.furnace"]), jobs);
  assert.ok(near(furnace.rehab - none.rehab, 6_000 - 1_000));
  assert.deepEqual(furnace.replaced.map((r) => [r.key, r.cost]), [["hvac", 1_000]]);

  // Both; a job named twice is once; and unticked, the lines are back with their own costs: nothing is left behind.
  const both = scopeCost(plan, state(["addon.panel", "addon.furnace", "addon.panel"]), jobs);
  assert.ok(near(both.rehab - none.rehab, 1_250 + 5_000));
  assert.deepEqual(scopeCost(plan, state([]), jobs), none);
  assert.deepEqual(scopeCost(plan, state(["addon.panel"]), jobs), panel, "worked out again, it is the same: no second copy of the cost");

  // The person's own cost for the line is what is not counted; the sum is the same as with the list's.
  const mine = scopeCost(plan, { costs: [{ key: "electrical", action: plan.items.find((i) => i.key === "electrical")!.action, cost: 3_000 }], crewPct: 0, addons: ["addon.panel"] }, jobs);
  assert.deepEqual([mine.replaced[0].cost, near(mine.rehab, panel.rehab)], [3_000, true]);

  // A job that is on top of the plan (a sewer scope) takes no line's place.
  const scope = scopeCost(plan, state(["addon.sewer-scope"]), jobs);
  assert.deepEqual([scope.replaced, near(scope.rehab - none.rehab, 400)], [[], true]);
});
