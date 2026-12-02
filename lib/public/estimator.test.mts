import { test } from "node:test";
import assert from "node:assert/strict";
import { HOUSE_BOUNDS, PARTS, PART_WORDS, PRESETS, SCOPES, START_HOUSE, estimate, optionalJobs, presetOf, presetScopes, presetWords, type Scopes } from "./estimator.ts";
import { REPAIR_RECIPES, RESEARCHED_LIST, priceHouse, priceList, repairFor, repairLabor } from "../engine/prices.ts";

const R = Math.round;

test("the parts are the price list's own twelve, each with a refresh and a replacement", () => {
  assert.equal(PARTS.length, 12);
  assert.equal(new Set(PARTS).size, 12);
  const priced = priceHouse(RESEARCHED_LIST, START_HOUSE).prices;
  assert.deepEqual([...PARTS].sort(), Object.keys(priced).sort());
  for (const k of PARTS) {
    assert.ok(PART_WORDS[k], k);
    assert.ok(priced[k].refresh && priced[k].replace, k);
    for (const level of ["refresh", "replace"] as const) assert.ok(RESEARCHED_LIST.rows.some((r) => r.kind === "line" && r.key === k && r.level === level), `${k}.${level}`);
  }
  assert.deepEqual(SCOPES, ["leave", "refresh", "replace"]);
});

test("the three starting points are the price list's repair recipes, to the dollar", () => {
  const house = priceHouse(RESEARCHED_LIST, START_HOUSE);
  for (const p of PRESETS) {
    const scopes = presetScopes(p.id);
    const e = estimate(RESEARCHED_LIST, START_HOUSE, scopes);
    const [low, likely, high] = repairFor(p.condition, house);
    assert.ok(Math.abs(e.low - low) < 0.01 && Math.abs(e.likely - likely) < 0.01 && Math.abs(e.high - high) < 0.01, `${p.id}: ${e.likely} against the recipe's ${likely}`);
    // The labor in it is the recipe's own share.
    assert.ok(Math.abs(e.labor / e.likely - repairLabor(p.condition, house)) < 1e-9, p.id);
    assert.equal(presetWords(p.id), REPAIR_RECIPES[p.condition].words);
    assert.equal(presetOf(scopes), p.id);
    // Every job of the recipe is in it at its level, and nothing else.
    assert.deepEqual(PARTS.filter((k) => scopes[k] !== "leave").map((k) => [k, scopes[k]]).sort(), [...REPAIR_RECIPES[p.condition].jobs].map(([k, l]) => [k, l]).sort());
  }
  // More work costs more.
  const [light, medium, heavy] = PRESETS.map((p) => estimate(RESEARCHED_LIST, START_HOUSE, presetScopes(p.id)).likely);
  assert.ok(light < medium && medium < heavy);
  // A choice that is no starting point is none.
  assert.equal(presetOf({ ...presetScopes("light"), roof: "replace" }), null);
});

test("an estimate is its lines: each priced by the list, a part left alone at nothing", () => {
  const scopes: Scopes = { ...presetScopes("medium"), basement: "leave", roof: "replace" };
  const e = estimate(RESEARCHED_LIST, { sqft: 2_400, baths: 3 }, scopes);
  const priced = priceHouse(RESEARCHED_LIST, { sqft: 2_400, baths: 3 }).prices;
  assert.equal(e.lines.length, 12);
  for (const l of e.lines) {
    if (l.scope === "leave") {
      assert.deepEqual([l.low, l.likely, l.high, l.labor], [0, 0, 0, 0], l.key);
      assert.equal(l.label, undefined);
      continue;
    }
    const p = priced[l.key][l.scope];
    assert.deepEqual([l.low, l.likely, l.high], [p.low, p.likely, p.high], l.key);
    assert.ok(l.low <= l.likely && l.likely <= l.high, l.key);
    assert.ok(l.label && l.what && l.how && l.confidence, l.key);
    // The researched list as it ships: every price is still the researched one, so each carries its mark.
    assert.equal(l.corrected, false, l.key);
    assert.ok(l.labor >= 0 && l.labor <= 1);
  }
  assert.ok(Math.abs(e.likely - e.lines.reduce((a, l) => a + l.likely, 0)) < 0.01);
  assert.ok(e.low <= e.likely && e.likely <= e.high);
  assert.ok(Math.abs(e.perSqft - e.likely / 2_400) < 1e-9);
  // Sized as the list sizes: bathrooms by their number, the roof and the windows from the living area.
  assert.equal(e.quantities.baths, 3);
  assert.equal(e.lines.find((l) => l.key === "roof")?.estimated, true);
  assert.equal(e.lines.find((l) => l.key === "baths")?.estimated, false);
  // Three bathrooms cost three times one bathroom's refresh.
  const one = estimate(RESEARCHED_LIST, { sqft: 2_400, baths: 1 }, scopes).lines.find((l) => l.key === "baths")!;
  assert.equal(R(e.lines.find((l) => l.key === "baths")!.likely), R(one.likely * 3));
});

test("the house is held inside the estimator's bounds, and nothing chosen is an estimate of nothing", () => {
  const wild = estimate(RESEARCHED_LIST, { sqft: 5, baths: 99 }, presetScopes("light"));
  assert.deepEqual(wild.house, { sqft: HOUSE_BOUNDS.sqft.min, baths: HOUSE_BOUNDS.baths.max });
  assert.deepEqual(estimate(RESEARCHED_LIST, { sqft: Number.NaN, baths: 2.4 }, presetScopes("light")).house, { sqft: HOUSE_BOUNDS.sqft.min, baths: 2 });
  const none = Object.fromEntries(PARTS.map((k) => [k, "leave"])) as Scopes;
  const empty = estimate(RESEARCHED_LIST, START_HOUSE, none);
  assert.deepEqual([empty.low, empty.likely, empty.high, empty.labor, empty.perSqft], [0, 0, 0, 0, 0]);
  // A level that is not one is read as "leave".
  assert.equal(estimate(RESEARCHED_LIST, START_HOUSE, { ...none, kitchen: "gut" as never }).likely, 0);
});

test("the list in force is the one priced from: the owner's corrections and the region factor show", () => {
  const edited = priceList([{ id: "kitchen.replace", price: 50_000, low: 45_000, high: 90_000, labor: 0.3 }], { factor: 1.1, version: 7, updatedAt: "2026-12-01T20:00:00.000Z" });
  const scopes = { ...(Object.fromEntries(PARTS.map((k) => [k, "leave"])) as Scopes), kitchen: "replace" as const };
  const e = estimate(edited, START_HOUSE, scopes);
  assert.equal(R(e.likely), 55_000);
  assert.equal(e.stamp.version, 7);
  assert.equal(e.stamp.factor, 1.1);
  assert.equal(R(estimate(RESEARCHED_LIST, START_HOUSE, scopes).likely), 40_000);
});

test("a mark of confidence is shown only for a price that is still the researched one", () => {
  const all = Object.fromEntries(PARTS.map((k) => [k, "refresh"])) as Scopes;
  // The owner has corrected one price: that line says so and carries no mark; the others keep theirs.
  const edited = priceList([{ id: "paint.refresh", price: 3.6, low: 1, high: 4, labor: 0.75 }], { version: 3 });
  const e = estimate(edited, START_HOUSE, all);
  const paint = e.lines.find((l) => l.key === "paint")!;
  assert.equal(paint.corrected, true);
  assert.equal(paint.confidence, undefined, "an edited price still carries the researched figure's mark");
  for (const l of e.lines.filter((x) => x.key !== "paint")) assert.ok(l.corrected === false && l.confidence, l.key);
  // A region factor moves every price: none is the researched figure any more.
  const factored = estimate(priceList([], { factor: 1.15 }), START_HOUSE, all);
  for (const l of factored.lines) assert.ok(l.corrected && l.confidence === undefined, l.key);
  // A part left alone has neither.
  const left = estimate(edited, START_HOUSE, { ...all, paint: "leave" }).lines.find((l) => l.key === "paint")!;
  assert.deepEqual([left.corrected, left.confidence], [false, undefined]);
});

test("the jobs photos cannot show are listed beside the estimate, and never one that is already in it", () => {
  const none = Object.fromEntries(PARTS.map((k) => [k, "leave"])) as Scopes;
  const every = optionalJobs(RESEARCHED_LIST, START_HOUSE, none);
  assert.ok(every.length >= 8);
  for (const j of every) assert.ok(j.id.startsWith("addon.") && j.label && j.what && j.cost > 0 && j.low <= j.cost && j.cost <= j.high, j.id);
  // The price list says which optional job is the same work as a part replaced: a new panel is Electrical replaced,
  // a repipe is Plumbing replaced, a new furnace is Heating replaced.
  const same = RESEARCHED_LIST.rows.filter((r) => r.kind === "addon" && r.sameAs);
  assert.deepEqual(same.map((r) => r.sameAs).sort(), ["electrical", "hvac", "plumbing"]);
  for (const r of same) {
    const priced = priceHouse(RESEARCHED_LIST, START_HOUSE);
    // The same job at the same price as the part's replacement: counting both would count it twice.
    assert.equal(priced.addons.find((a) => a.id === r.id)!.cost, priced.prices[r.sameAs!].replace.likely, r.id);
    // With that part replaced, the job is off the list; refreshed or left, it is on it.
    assert.ok(!optionalJobs(RESEARCHED_LIST, START_HOUSE, { ...none, [r.sameAs!]: "replace" }).some((j) => j.id === r.id), `${r.id} is offered again while ${r.sameAs} is replaced`);
    assert.ok(optionalJobs(RESEARCHED_LIST, START_HOUSE, { ...none, [r.sameAs!]: "refresh" }).some((j) => j.id === r.id), r.id);
    assert.ok(every.some((j) => j.id === r.id), r.id);
  }
  // The heavy starting point replaces all three: none of them is listed as "not in the total".
  const heavy = optionalJobs(RESEARCHED_LIST, START_HOUSE, presetScopes("heavy"));
  assert.equal(heavy.length, every.length - same.length);
  for (const r of same) assert.ok(!heavy.some((j) => j.id === r.id), r.id);
});
