import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, evaluate, withGate } from "../engine/index.ts";
import { generateMarketData } from "../engine/synthetic.ts";
import { liveNumbers, studioBase } from "../engine/studio.ts";
import { planRenovation, type RenovationPlan } from "../engine/renovation.ts";
import { advisorBase, approachChoices, defaultAdvisor, estimateFor } from "../engine/advisor.ts";
import { readScenario, scenarioFor } from "./scenario.ts";
import type { Report } from "../engine/types.ts";

const ASOF = "2026-09-01";
const NOW = new Date("2026-11-28T10:00:00Z");

function report(asking = 420_000): Report {
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  return evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: asking, rehab: 70_000 } });
}

function inputsOf(r: Report) {
  const base = studioBase(r);
  assert.ok(base.editable);
  if (!base.editable) throw new Error("not editable");
  return base;
}

test("scenario: the analysis' own inputs keep no scenario", () => {
  const r = report();
  const res = scenarioFor(r, inputsOf(r).inputs, { demo: true, now: NOW });
  assert.deepEqual(res, { ok: true, scenario: null });
});

test("scenario: changed inputs are kept with numbers the server worked out from them", () => {
  const r = report();
  const base = inputsOf(r);
  const mine = { ...base.inputs, purchase: 380_000, months: 8, rate: 0.1 };
  const res = scenarioFor(r, mine, { demo: true, now: NOW });
  assert.ok(res.ok && res.scenario);
  if (!res.ok || !res.scenario) return;
  assert.equal(res.scenario.v, 1);
  assert.deepEqual(res.scenario.inputs, mine);
  const live = liveNumbers(base.rehab, base.resale, mine);
  assert.equal(res.scenario.snapshot.profit, live.deal.profit);
  assert.equal(res.scenario.snapshot.maxOffer, live.deal.maxAllowableOffer);
  assert.equal(res.scenario.snapshot.cashNeeded, live.cashNeeded);
  assert.equal(res.scenario.savedAt, NOW.toISOString());
});

test("scenario: numbers sent by a browser are never taken — anything but the inputs is refused", () => {
  const r = report();
  const base = inputsOf(r);
  const res = scenarioFor(r, { ...base.inputs, purchase: 300_000, profit: 9_999_999 }, { demo: true, now: NOW });
  assert.equal(res.ok, false);
});

test("scenario: inputs that are not numbers, or out of range, are refused in words", () => {
  const r = report();
  const base = inputsOf(r);
  for (const bad of [null, "x", [], { ...base.inputs, purchase: "380000" }, { ...base.inputs, months: 0 }, { ...base.inputs, rate: 2 }, { ...base.inputs, purchase: Number.POSITIVE_INFINITY }, { purchase: 1 }]) {
    const res = scenarioFor(r, bad, { demo: true, now: NOW });
    assert.equal(res.ok, false, JSON.stringify(bad));
    if (!res.ok) assert.match(res.error, /could not be read/);
  }
});

test("scenario: a deal saved before its terms were kept cannot take one", () => {
  const r = report();
  const base = inputsOf(r);
  const { terms: _t, ...old } = r.deal;
  void _t;
  const res = scenarioFor({ ...r, deal: old }, { ...base.inputs, purchase: 300_000 }, { demo: true, now: NOW });
  assert.equal(res.ok, false);
  if (!res.ok) assert.match(res.error, /saved before RenoFlip kept its assumptions/);
});

test("scenario: on real sold prices a scenario's verdict is the gate's: GO on solid comparable sales, CHECK THE COMPS on weak ones", () => {
  const r = withGate(report());
  assert.notEqual(r.arv.confidence, "LOW");
  const base = inputsOf(r);
  const res = scenarioFor(r, { ...base.inputs, purchase: 150_000 }, { demo: false, now: NOW });
  assert.ok(res.ok && res.scenario);
  if (res.ok && res.scenario) assert.equal(res.scenario.snapshot.verdict, "GO");
  const demo = scenarioFor(r, { ...base.inputs, purchase: 150_000 }, { demo: true, now: NOW });
  if (demo.ok && demo.scenario) assert.equal(demo.scenario.snapshot.verdict, "GO");

  // The same house with three comparable sales: Low confidence, worked from the low end of the range.
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const three = new Set(r.arv.comps.slice(0, 3).map((c) => c.sale.id));
  const weak = withGate(evaluate({ subject, sales: sales.filter((s) => three.has(s.id)), asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab: 70_000 }, careful: true }));
  assert.equal(weak.arv.confidence, "LOW");
  const wb = inputsOf(weak);
  const kept = scenarioFor(weak, { ...wb.inputs, purchase: 150_000 }, { demo: false, now: NOW });
  assert.ok(kept.ok && kept.scenario);
  if (kept.ok && kept.scenario) {
    assert.equal(kept.scenario.snapshot.verdict, "CHECK THE COMPS");
    // Worked from the low end of the range too: the profit is the one that resale gives, not the middle's.
    assert.ok(Math.abs(wb.resale - weak.arv.low) < 1 && weak.arv.low < weak.arv.point);
    assert.equal(kept.scenario.snapshot.profit, liveNumbers(wb.rehab, weak.arv.low, { ...wb.inputs, purchase: 150_000 }).deal.profit);
    assert.ok(kept.scenario.snapshot.profit < liveNumbers(wb.rehab, weak.arv.point, { ...wb.inputs, purchase: 150_000 }).deal.profit);
  }
});

test("scenario: a stored scenario reads back as its inputs; anything else reads as none", () => {
  const r = report();
  const base = inputsOf(r);
  const mine = { ...base.inputs, purchase: 390_000 };
  const res = scenarioFor(r, mine, { demo: true, now: NOW });
  assert.ok(res.ok && res.scenario);
  // A version 1 scenario (Studio part 1) still opens: its inputs, on the analysis' scope.
  if (res.ok && res.scenario) assert.deepEqual(readScenario(JSON.parse(JSON.stringify(res.scenario))), { inputs: mine, advisor: null });
  assert.equal(readScenario(undefined), null);
  assert.equal(readScenario({ v: 3, inputs: mine }), null);
  assert.equal(readScenario({ v: 1, inputs: { ...mine, months: 0 } }), null);
});

/** A full analysis with its plan, as the analyze route makes one (the advisor's ground). */
function analysed(asking = 420_000): { r: Report; plan: RenovationPlan } {
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: asking } });
  const plan = planRenovation({
    subject, currentCondition: subject.condition, arvPoint: first.arv.compBased, ceiling: first.arv.ceiling, config: DEFAULT_MARKET_CONFIG,
    needs: { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "none", landscaping: "refresh", windows: "replace", roof: "none", electrical: "none", plumbing: "none", hvac: "none", basement: "none" },
  });
  const r = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: asking, rehab: plan.rehab.likely }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
  return { r, plan };
}

const advisorSent = (choices: Record<string, string>, extra: Record<string, unknown> = {}) => ({
  choices: Object.entries(choices).map(([key, option]) => ({ key, option })),
  costs: [],
  crewPct: 0,
  resale: { basis: "analysis", value: 0 },
  reviewOpen: false,
  ...extra,
});

test("scenario v2: the analysis' own scope and inputs keep nothing; a changed scope is kept with server numbers", () => {
  const { r, plan } = analysed();
  const base = inputsOf(r);
  const ab = advisorBase(r, plan, base);
  assert.ok(ab.ok);
  if (!ab.ok) return;
  const same = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(ab.base.advised as Record<string, string>) }, { demo: true, now: NOW, plan });
  assert.deepEqual(same, { ok: true, scenario: null });
  const cosmetic = approachChoices(ab.base, "cosmetic") as Record<string, string>;
  // The browser says the estimate is $1: the server works the estimate out itself.
  const res = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(cosmetic, { resale: { basis: "estimate", value: 1 }, crewPct: 0.15 }) }, { demo: true, now: NOW, plan });
  assert.ok(res.ok && res.scenario);
  if (!res.ok || !res.scenario) return;
  assert.equal(res.scenario.v, 2);
  const est = estimateFor(ab.base, approachChoices(ab.base, "cosmetic"));
  assert.ok(Math.abs(res.scenario.advisor!.resale.value - est) < 0.01, "the estimate is the server's");
  assert.ok(Math.abs(res.scenario.snapshot.resale! - est) < 0.01);
  assert.equal(res.scenario.advisor!.crewPct, 0.15);
  // It reads back as the same scope.
  const back = readScenario(JSON.parse(JSON.stringify(res.scenario)));
  assert.ok(back && back.advisor);
  assert.deepEqual(back!.advisor!.choices, cosmetic);
});

test("scenario v2: a resale the person typed is theirs (held to a range); bad scope input is refused", () => {
  const { r, plan } = analysed();
  const base = inputsOf(r);
  const ab = advisorBase(r, plan, base);
  if (!ab.ok) return;
  const mine = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(ab.base.advised as Record<string, string>, { resale: { basis: "mine", value: 777_000 } }) }, { demo: true, now: NOW, plan });
  assert.ok(mine.ok && mine.scenario);
  if (mine.ok && mine.scenario) assert.equal(mine.scenario.snapshot.resale, 777_000);
  for (const bad of [
    advisorSent({ kitchen: "gold" }),
    advisorSent({ attic: "replace" }),
    advisorSent({}, { crewPct: 0.95 }),
    advisorSent({}, { resale: { basis: "estimate", value: 1e12 } }),
    advisorSent({}, { costs: [{ key: "kitchen", action: "replace", cost: -5 }] }),
    advisorSent({}, { extra: 1 }),
    { ...advisorSent({}), __proto__: { polluted: true } },
  ]) {
    const res = scenarioFor(r, { inputs: base.inputs, advisor: bad }, { demo: true, now: NOW, plan });
    assert.equal(res.ok, false, JSON.stringify(bad));
  }
});

test("scenario v2: a cost below the typical range is kept and named in the snapshot; the crew discount stops at 50%", () => {
  const { r, plan } = analysed();
  const base = inputsOf(r);
  const ab = advisorBase(r, plan, base);
  if (!ab.ok) return;
  const advised = ab.base.advised as Record<string, string>;
  const line = plan.items.find((i) => i.key === "kitchen")!;
  const res = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { costs: [{ key: "kitchen", action: line.action, cost: 0 }] }) }, { demo: true, now: NOW, plan });
  assert.ok(res.ok && res.scenario);
  if (!res.ok || !res.scenario) return;
  assert.deepEqual(res.scenario.snapshot.belowTypical, [{ key: "kitchen", label: line.label, cost: 0, low: line.costLow, high: line.costHigh, typed: true }]);
  assert.ok(Math.abs(res.scenario.snapshot.rehab! - (plan.rehab.likely - line.costLikely)) < 0.01, "the $0 is used");
  // Standard costs: nothing to name.
  const plain = scenarioFor(r, { inputs: { ...base.inputs, purchase: 400_000 }, advisor: advisorSent(advised) }, { demo: true, now: NOW, plan });
  assert.ok(plain.ok && plain.scenario && plain.scenario.snapshot.belowTypical === undefined);
  assert.equal(scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { crewPct: 0.6 }) }, { demo: true, now: NOW, plan }).ok, false);
  assert.equal(scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { crewPct: 0.5 }) }, { demo: true, now: NOW, plan }).ok, true);
});

test("scenario v2: a resale typed above the fully renovated value is kept, but its verdict is never a GO, on demo numbers either", () => {
  const { r, plan } = analysed(150_000);
  const base = inputsOf(r);
  const ab = advisorBase(r, plan, base);
  if (!ab.ok) return;
  const advised = ab.base.advised as Record<string, string>;
  const at = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { resale: { basis: "mine", value: ab.base.fullValue } }) }, { demo: true, now: NOW, plan });
  assert.ok(at.ok && at.scenario && at.scenario.snapshot.verdict === "GO", "at the fully renovated value a demo GO stands");
  const above = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { resale: { basis: "mine", value: ab.base.fullValue * 1.5 } }) }, { demo: true, now: NOW, plan });
  assert.ok(above.ok && above.scenario);
  if (above.ok && above.scenario) {
    assert.equal(above.scenario.snapshot.verdict, "CHECK FIRST");
    assert.ok(Math.abs(above.scenario.snapshot.resale! - ab.base.fullValue * 1.5) < 0.01, "the person's value is kept");
  }
});

test("scenario v2: a scope for a deal whose plan was saved before the advisor is refused in words; v1 still works there", () => {
  const { r, plan } = analysed();
  const base = inputsOf(r);
  const { basis: _b, ...old } = plan;
  void _b;
  const res = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent({ kitchen: "skip" }) }, { demo: true, now: NOW, plan: old });
  assert.equal(res.ok, false);
  const v1 = scenarioFor(r, { ...base.inputs, purchase: 400_000 }, { demo: true, now: NOW, plan: old });
  assert.ok(v1.ok && v1.scenario && v1.scenario.v === 1);
  void defaultAdvisor;
});

// ---- The renovation price list (2026-11-30): optional jobs in a scenario ----

test("scenario v2: optional jobs added to the budget are kept by their names, priced by the server from the deal's own prices", async () => {
  const { RESEARCHED_LIST, priceHouse } = await import("../engine/prices.ts");
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  const plan = planRenovation({
    subject, currentCondition: subject.condition, arvPoint: first.arv.compBased, ceiling: first.arv.ceiling, config: DEFAULT_MARKET_CONFIG,
    needs: { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "none", landscaping: "refresh", windows: "replace", roof: "none", electrical: "none", plumbing: "none", hvac: "none", basement: "none" },
    priced: priceHouse(RESEARCHED_LIST, subject, "98103"),
  });
  const r = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab: plan.rehab.likely }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
  const base = inputsOf(r);
  const ab = advisorBase(r, plan, base);
  assert.ok(ab.ok);
  if (!ab.ok) return;
  const advised = ab.base.advised as Record<string, string>;
  // Nothing ticked: the analysis' own, nothing to keep.
  assert.deepEqual(scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { addons: [] }) }, { demo: true, now: NOW, plan }), { ok: true, scenario: null });
  // Two ticked (one twice, and one this house has no price for): kept once each, and the renovation is the server's sum.
  const res = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { addons: ["addon.sewer-scope", "addon.panel", "addon.panel", "addon.nothing"] }) }, { demo: true, now: NOW, plan });
  assert.ok(res.ok && res.scenario);
  if (!res.ok || !res.scenario) return;
  assert.deepEqual(res.scenario.advisor!.addons, ["addon.sewer-scope", "addon.panel"]);
  assert.ok(Math.abs(res.scenario.snapshot.rehab! - (plan.rehab.likely + 400 + 3_500)) < 0.01);
  const back = readScenario(JSON.parse(JSON.stringify(res.scenario)));
  assert.deepEqual(back!.advisor!.addons, ["addon.sewer-scope", "addon.panel"]);
  // A scenario saved before optional jobs existed opens with none.
  const older = JSON.parse(JSON.stringify(res.scenario));
  delete older.advisor.addons;
  assert.deepEqual(readScenario(older)!.advisor!.addons, []);
  // Anything that is not a job's name is refused, not stored.
  for (const bad of [["../etc"], [42], ["addon.Panel"], "addon.panel"]) {
    assert.equal(scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { addons: bad }) }, { demo: true, now: NOW, plan }).ok, false);
  }
});

test("scenario v2: a person's own count is kept as a count, read back as one, and anything else is refused", async () => {
  const { RESEARCHED_LIST, priceHouse } = await import("../engine/prices.ts");
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  const plan = planRenovation({
    subject, currentCondition: subject.condition, arvPoint: first.arv.compBased, ceiling: first.arv.ceiling, config: DEFAULT_MARKET_CONFIG,
    needs: { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "none", landscaping: "refresh", windows: "replace", roof: "none", electrical: "none", plumbing: "none", hvac: "none", basement: "none" },
    priced: priceHouse(RESEARCHED_LIST, subject, "98103"),
  });
  const r = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab: plan.rehab.likely }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
  const base = inputsOf(r);
  const ab = advisorBase(r, plan, base);
  assert.ok(ab.ok);
  if (!ab.ok) return;
  const advised = { ...(ab.base.advised as Record<string, string>), windows: "replace" };
  const res = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { counts: [{ key: "windows", unit: "window", qty: 10 }] }) }, { demo: true, now: NOW, plan });
  assert.ok(res.ok && res.scenario);
  if (!res.ok || !res.scenario) return;
  assert.deepEqual(res.scenario.advisor!.counts, [{ key: "windows", unit: "window", qty: 10 }]);
  const back = readScenario(JSON.parse(JSON.stringify(res.scenario)));
  assert.deepEqual(back!.advisor!.counts, [{ key: "windows", unit: "window", qty: 10 }]);
  // The windows line is priced from the count on the server: 10 × $750, where the estimate was 13. (The analysis' own plan
  // replaces the windows, as the photos say: the same scope without the count keeps no scenario.)
  assert.equal(ab.base.advised.windows, "replace");
  const estimate = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised) }, { demo: true, now: NOW, plan });
  assert.ok(estimate.ok && estimate.scenario === null);
  assert.ok(Math.abs(plan.rehab.likely - res.scenario.snapshot.rehab! - (13 - 10) * 750) < 0.01);
  // Windows, bathrooms and roofing squares are counted in whole ones: a part of one is refused.
  assert.equal(scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { counts: [{ key: "windows", unit: "window", qty: 10.5 }] }) }, { demo: true, now: NOW, plan }).ok, false);
  // The bathrooms' number is known on this record: a count for them is not taken (nothing is kept for it).
  const baths = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { counts: [{ key: "baths", unit: "bath", qty: 1 }] }) }, { demo: true, now: NOW, plan });
  assert.ok(baths.ok && baths.scenario === null, "a count for known bathrooms changes nothing");
  for (const bad of [[{ key: "windows", unit: "flat", qty: 3 }], [{ key: "windows", unit: "window", qty: -1 }], [{ key: "sauna", unit: "window", qty: 3 }], [{ key: "windows", unit: "window", qty: 3, extra: 1 }]]) {
    assert.equal(scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { counts: bad }) }, { demo: true, now: NOW, plan }).ok, false, JSON.stringify(bad));
  }
});

test("scenario v2: an outside line put back (a townhome that keeps up its own) is kept, read back, and priced on the server as in the browser", async () => {
  const { RESEARCHED_LIST, priceHouse } = await import("../engine/prices.ts");
  const { advisorLive, cleanAdvisor, withPutBack } = await import("../engine/advisor.ts");
  const { dealCostsOf } = await import("../engine/renovation.ts");
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  const plan = planRenovation({
    subject, currentCondition: subject.condition, arvPoint: first.arv.compBased, ceiling: first.arv.ceiling, config: DEFAULT_MARKET_CONFIG,
    needs: { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "refresh", landscaping: "refresh", windows: "replace", roof: "unknown", electrical: "none", plumbing: "none", hvac: "none", basement: "none" },
    priced: priceHouse(RESEARCHED_LIST, subject, "98103", { shared: true }),
    dealCosts: dealCostsOf(DEFAULT_DEAL_TERMS),
  });
  const r = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab: plan.rehab.likely }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
  const base = inputsOf(r);
  const ab = advisorBase(r, plan, base);
  assert.ok(ab.ok);
  if (!ab.ok) return;
  // The windows and the exterior put back, at the work the photos show (replace, refresh).
  const sent = advisorSent({ ...(ab.base.advised as Record<string, string>), windows: "replace", exterior: "refresh" }, { putBack: ["windows", "exterior"] });
  const res = scenarioFor(r, { inputs: base.inputs, advisor: sent }, { demo: true, now: NOW, plan });
  assert.ok(res.ok && res.scenario);
  if (!res.ok || !res.scenario) return;
  assert.deepEqual(res.scenario.advisor!.putBack, ["exterior", "windows"]);
  assert.deepEqual(readScenario(JSON.parse(JSON.stringify(res.scenario)))!.advisor!.putBack, ["exterior", "windows"]);
  // The server's numbers are the browser's: the same state on the base with the lines put back.
  const state = cleanAdvisor(ab.base, readScenario(JSON.parse(JSON.stringify(res.scenario)))!.advisor!);
  const browser = advisorLive(withPutBack(ab.base, state.putBack), base.inputs, state, r.deal.purchasePrice);
  assert.ok(Math.abs(res.scenario.snapshot.rehab! - browser.cost.rehab) < 0.01);
  assert.ok(Math.abs(res.scenario.snapshot.profit - browser.live.deal.profit) < 0.01);
  const prices = plan.basis!.prices!;
  assert.ok(Math.abs(res.scenario.snapshot.rehab! - plan.rehab.likely - prices.windows.replace.likely - prices.exterior.refresh.likely) < 0.01);
  // A line the analysis did not leave out, or not a line at all, cannot be put back: refused or dropped.
  assert.equal(scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(ab.base.advised as Record<string, string>, { putBack: ["sauna"] }) }, { demo: true, now: NOW, plan }).ok, false);
  const kitchen = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(ab.base.advised as Record<string, string>, { putBack: ["kitchen"] }) }, { demo: true, now: NOW, plan });
  assert.ok(kitchen.ok && kitchen.scenario === null, "nothing to put back: the analysis' own scope");
});

// ---- The review of the rebase (2026-11-30): a saved scenario is priced from the server's own numbers ----

/** An analysis priced from `list` (the researched one unless given), as the analyze route works it. */
async function listed(listArg?: import("../engine/prices.ts").PriceList) {
  const { RESEARCHED_LIST, priceHouse } = await import("../engine/prices.ts");
  const { dealCostsOf } = await import("../engine/renovation.ts");
  const list = listArg ?? RESEARCHED_LIST;
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  const plan = planRenovation({
    subject, currentCondition: subject.condition, arvPoint: first.arv.compBased, ceiling: first.arv.ceiling, config: DEFAULT_MARKET_CONFIG,
    needs: { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "none", landscaping: "refresh", windows: "replace", roof: "none", electrical: "none", plumbing: "none", hvac: "none", basement: "none" },
    priced: priceHouse(list, { sqft: subject.sqft, baths: subject.baths, yearBuilt: subject.yearBuilt }, null),
    dealCosts: dealCostsOf(DEFAULT_DEAL_TERMS),
  });
  const r = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab: plan.rehab.likely }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
  const base = inputsOf(r);
  const ab = advisorBase(r, plan, base);
  assert.ok(ab.ok, 'ab.ok');
  return { r, plan, base, advised: (ab.ok ? ab.base.advised : {}) as Record<string, string> };
}
const tampered = (plan: RenovationPlan, change: (p: RenovationPlan) => void): RenovationPlan => {
  const copy = JSON.parse(JSON.stringify(plan)) as RenovationPlan;
  change(copy);
  return copy;
};

test("scenario: an optional job's cost sent back as −$900,000 (review case A) is priced from the list: $400, so its numbers are the honest ones", async () => {
  const { r, plan, base, advised } = await listed();
  const sent = { inputs: base.inputs, advisor: advisorSent(advised, { addons: ["addon.sewer-scope"] }) };
  const honest = scenarioFor(r, sent, { demo: false, now: NOW, plan });
  const bad = tampered(plan, (p) => (p.basis!.addons!.find((a) => a.id === "addon.sewer-scope")!.cost = -900_000));
  const kept = scenarioFor(r, sent, { demo: false, now: NOW, plan: bad });
  assert.ok(honest.ok && honest.scenario && kept.ok && kept.scenario, kept.ok ? "" : kept.error);
  if (!honest.ok || !honest.scenario || !kept.ok || !kept.scenario) return;
  assert.deepEqual(kept.scenario.snapshot, honest.scenario.snapshot, "the server's own price for the job, whatever was sent");
  assert.ok(Math.abs(kept.scenario.snapshot.rehab! - plan.rehab.likely - 400) < 0.01, 'Math.abs(kept.scenario.snapshot.rehab! - plan.rehab.likely - 400) < 0.');
  // Its range and labor share too, and a job the list does not have cannot be added at all.
  const odd = tampered(plan, (p) => p.basis!.addons!.push({ ...p.basis!.addons![0], id: "addon.free-money", cost: -1e6 }));
  const none = scenarioFor(r, { inputs: base.inputs, advisor: advisorSent(advised, { addons: ["addon.free-money"] }) }, { demo: false, now: NOW, plan: odd });
  assert.ok(none.ok && none.scenario === null, "a job the list does not have is not in the budget: the analysis' own scope");
});

test("scenario: a new window's price sent back as −$50,000 with a count (review case B) is priced from the list", async () => {
  const { r, plan, base, advised } = await listed();
  const sent = { inputs: base.inputs, advisor: advisorSent(advised, { counts: [{ key: "windows", unit: "window", qty: 10 }] }) };
  const honest = scenarioFor(r, sent, { demo: false, now: NOW, plan });
  const bad = tampered(plan, (p) => {
    const w = p.basis!.prices!.windows.replace;
    w.price = -50_000;
    w.unitLow = -60_000;
    w.unitHigh = -40_000;
  });
  const kept = scenarioFor(r, sent, { demo: false, now: NOW, plan: bad });
  assert.ok(honest.ok && honest.scenario && kept.ok && kept.scenario, kept.ok ? "" : kept.error);
  if (!honest.ok || !honest.scenario || !kept.ok || !kept.scenario) return;
  assert.deepEqual(kept.scenario.snapshot, honest.scenario.snapshot);
  assert.ok(Math.abs(plan.rehab.likely - kept.scenario.snapshot.rehab! - 3 * 750) < 0.01, "ten windows at the list's $750, where the estimate was 13");
  // A price inside every bound but not the list's (the kitchen at $1) is the list's too.
  const cheap = tampered(plan, (p) => (p.basis!.prices!.kitchen.refresh = { ...p.basis!.prices!.kitchen.refresh, price: 1, likely: 1, low: 1, high: 1 }));
  const refresh = { inputs: base.inputs, advisor: advisorSent({ ...advised, kitchen: "refresh" }) };
  const a = scenarioFor(r, refresh, { demo: false, now: NOW, plan });
  const b = scenarioFor(r, refresh, { demo: false, now: NOW, plan: cheap });
  assert.ok(a.ok && a.scenario && b.ok && b.scenario, 'a.ok && a.scenario && b.ok && b.scenario');
  if (a.ok && a.scenario && b.ok && b.scenario) assert.deepEqual(b.scenario.snapshot, a.scenario.snapshot);
});

test("scenario: a plan sent back out of bounds or with its own lines changed is refused in words (the review's sqft case among them)", async () => {
  const { PLAN_REFUSED } = await import("./scenario.ts");
  const { r, plan, base, advised } = await listed();
  const sent = { inputs: base.inputs, advisor: advisorSent({ ...advised, kitchen: "refresh" }) };
  const cases: [string, (p: RenovationPlan) => void][] = [
    ["a size of −200,000 sq ft", (p) => (p.basis!.sqft = -200_000)],
    ["no size", (p) => (p.basis!.sqft = NaN)],
    ["bathrooms −3", (p) => (p.basis!.baths = -3)],
    ["a resale of −1", (p) => (p.basis!.arvPoint = -1)],
    ["a reserve of 900%", (p) => (p.basis!.dealCosts!.reserve = 9)],
    ["a need nobody reads", (p) => ((p.basis!.needs as unknown as Record<string, string>).kitchen = "free")],
    ["a region factor of 0", (p) => (p.basis!.priceList!.factor = 0)],
    ["a line's cost lowered in the plan itself", (p) => (p.items.find((i) => i.key === "kitchen")!.costLikely = -40_000)],
    ["a line's labor share changed", (p) => (p.items.find((i) => i.key === "kitchen")!.labor = 0)],
    ["the plan's resale raised", (p) => (p.afterPlanValue = p.afterPlanValue! + 50_000)],
  ];
  for (const [what, change] of cases) {
    const res = scenarioFor(r, sent, { demo: false, now: NOW, plan: tampered(plan, change) });
    assert.deepEqual(res, { ok: false, error: PLAN_REFUSED }, what);
  }
  // The untouched plan is kept.
  assert.ok(scenarioFor(r, sent, { demo: false, now: NOW, plan }).ok, 'scenarioFor(r, sent, { demo: false, now: NOW, plan }).ok');
});

test("scenario: a plan priced from a later list is priced from that list as it stood, read from its history; unreadable, it is refused, never priced from the browser", async () => {
  const { PLAN_UNCHECKED } = await import("./scenario.ts");
  const { memoryPriceDb, priceListAt, readPriceList, saveEdit } = await import("../pricing/store.ts");
  const db = memoryPriceDb();
  const owner = { userId: "user_admin", userName: "Owner" };
  await saveEdit(db, owner, "kitchen.replace", { price: 28_000, low: 22_000, high: 45_000, labor: 0.3 });
  await saveEdit(db, owner, "windows.replace", { price: 700, low: 575, high: 1_300, labor: 0.35 });
  const v2 = await readPriceList(db);
  assert.equal(v2.version, 2);
  // The list at each version, replayed from the history, is the list as it was.
  assert.deepEqual(await priceListAt(db, 2), v2);
  assert.equal((await priceListAt(db, 1))!.rows.find((x) => x.id === "windows.replace")!.price, 750);
  assert.equal((await priceListAt(db, 1))!.rows.find((x) => x.id === "kitchen.replace")!.price, 28_000);
  assert.equal(await priceListAt(db, 3), null);
  await saveEdit(db, owner, "kitchen.replace", { price: 31_000, low: 22_000, high: 45_000, labor: 0.3 });
  const { r, plan, base, advised } = await listed(v2);
  assert.equal(plan.basis!.priceList!.version, 2);
  const sent = { inputs: base.inputs, advisor: advisorSent({ ...advised, windows: "refresh" }) };
  const kept = scenarioFor(r, sent, { demo: false, now: NOW, plan, list: await priceListAt(db, 2) });
  assert.ok(kept.ok && kept.scenario, kept.ok ? "" : kept.error);
  // Without its list, or with another version's, nothing is priced: refused in words.
  assert.deepEqual(scenarioFor(r, sent, { demo: false, now: NOW, plan }), { ok: false, error: PLAN_UNCHECKED });
  assert.deepEqual(scenarioFor(r, sent, { demo: false, now: NOW, plan, list: await priceListAt(db, 3) }), { ok: false, error: PLAN_UNCHECKED });
  // The version itself changed to 0 (the researched list): priced from that, the analysis' own scope no longer gives
  // back the deal's renovation, so it is refused.
  const zero = tampered(plan, (p) => (p.basis!.priceList!.version = 0));
  assert.equal(scenarioFor(r, sent, { demo: false, now: NOW, plan: zero }).ok, false);
});
