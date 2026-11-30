import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, evaluate, withGate } from "../engine/index.ts";
import { generateMarketData } from "../engine/synthetic.ts";
import { liveNumbers, liveReport, studioBase } from "../engine/studio.ts";
import { planRenovation, type RenovationPlan } from "../engine/renovation.ts";
import { advisorBase, advisorLive, approachChoices, applyWholeScope, approachOf, belowTypical, cleanAdvisor, defaultAdvisor, resaleIsEstimate, scopeNotes } from "../engine/advisor.ts";
import { buildDealExport, exportFileName, EXPORT_FORMAT, type ExportInput } from "./deal-export.ts";
import type { Report } from "../engine/types.ts";

const ASOF = "2026-09-01";
const AT = new Date("2026-11-28T12:00:00Z");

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

function base(r: Report) {
  const b = studioBase(r);
  if (!b.editable) throw new Error("not editable");
  return b;
}

const input = (over: Partial<ExportInput> & Pick<ExportInput, "report">): ExportInput => ({ title: "4821 Orchard Loop Rd, Fixture Falls, WA 98000", source: "https://listing.invalid/homedetails/x", demo: true, demoKind: "analysis", untested: false, analysisEstimate: false, scenario: null, exportedAt: AT, ...over });

test("export: the analysis' numbers are the report's own, with the marks the screen shows", () => {
  const { r, plan } = analysed();
  const out = buildDealExport(input({ report: r, plan }));
  assert.equal(out.format, EXPORT_FORMAT);
  assert.equal(out.analysis.profit, r.deal.profit);
  assert.equal(out.analysis.maximumOffer, r.deal.maxAllowableOffer);
  assert.equal(out.analysis.resale, r.deal.arv);
  assert.equal(out.analysis.verdict, r.deal.verdict);
  assert.equal(out.scenario, null);
  assert.equal(out.flags.demo, true);
  assert.ok(out.marks.some((m) => m.startsWith("DEMO:")));
  assert.ok(out.marks.some((m) => m.includes("placeholder contractor rates")));
  assert.equal(out.plan?.length, plan.items.length);
  // Demo sales have no real address to give.
  assert.ok(out.soldHomes.every((s) => s.address === null));
});

test("export: the scenario's numbers equal liveNumbers' at the same inputs, scope and resale", () => {
  const { r, plan } = analysed();
  const b = base(r);
  const ab = advisorBase(r, plan, b);
  assert.ok(ab.ok);
  if (!ab.ok) return;
  const inputs = { ...b.inputs, purchase: 395_000, months: 7 };
  const state = cleanAdvisor(ab.base, { ...applyWholeScope(ab.base, defaultAdvisor(ab.base), approachChoices(ab.base, "cosmetic")), crewPct: 0.15 });
  const now = advisorLive(ab.base, inputs, state, b.inputs.purchase);
  const live = now.live;
  const out = buildDealExport(input({
    report: r, plan,
    scenario: { inputs, live, shown: liveReport(r, live.deal, { demo: true, scope: scopeNotes(ab.base, state, now) }).deal, advisor: { approach: approachOf(ab.base, state.choices), choices: state.choices, crewPct: state.crewPct, costs: state.costs, resale: state.resale, lines: now.cost.lines, estimate: resaleIsEstimate(ab.base, state), reviewOpen: state.reviewOpen } },
  }));
  assert.ok(out.scenario);
  if (!out.scenario) return;
  const n = out.scenario.numbers;
  assert.equal(n.profit, live.deal.profit);
  assert.equal(n.maximumOffer, live.deal.maxAllowableOffer);
  assert.equal(n.cashNeeded, live.cashNeeded);
  assert.equal(n.downsideProfit, live.deal.worstCaseProfit);
  assert.deepEqual(n.oneMoreMonth, live.oneMoreMonth);
  assert.equal(n.marginPct, Math.round((live.margin as number) * 10000) / 100);
  assert.equal(out.scenario.renovation?.approach, "cosmetic");
  assert.equal(out.scenario.renovation?.crewDiscountPct, 15);
  assert.equal(out.scenario.renovation?.lines.reduce((s, l) => s + l.cost, 0), now.cost.rehab);
  assert.equal(out.flags.scenarioResaleIsEstimate, true);
  assert.ok(out.marks.some((m) => m.startsWith("ESTIMATE:")));
  // An approach applies its estimate and leaves the review open: the file says so, as the screen does.
  assert.equal(state.reviewOpen, true);
  assert.equal(out.scenario.renovation?.reviewOpen, true);
  assert.ok(out.marks.some((m) => m.startsWith("Scope changed: review the resale")));
  // The file lists the lines below their typical range exactly as the deal shown does.
  assert.deepEqual(out.flags.costsBelowTypical.map((l) => l.line), (live.deal.costsBelowTypical ?? []).map((l) => l.label));
  assert.equal(belowTypical(now.cost.lines).length >= 0, true);
});

test("export: on real sold prices the file says what est. means and how solid the comparable sales are, stays marked for a program, and sold homes keep their address", () => {
  const { r, plan } = analysed(300_000);
  const real = withGate(r);
  assert.deepEqual([real.deal.verdict, real.arv.confidence !== "LOW"], ["GO", true]);
  const sales = real.arv.comps.map((c, i) => ({ ...c, sale: { ...c.sale, address: `${100 + i} Real St, Tacoma, WA 98402` } }));
  const withAddr = { ...real, arv: { ...real.arv, comps: sales } };
  const out = buildDealExport(input({ report: withAddr, plan, demo: false, untested: true }));
  assert.ok(out.marks.some((m) => m.startsWith("EST. (real sold prices): An estimate from real sold prices near this house.")));
  assert.ok(!out.marks.some((m) => m.startsWith("UNTESTED:")), "the word that read as 'not real' is gone from what a person reads");
  assert.ok(!out.marks.some((m) => /accuracy test|is a GO|CHECK FIRST/.test(m)), "nothing about an accuracy test or a GO withheld");
  // A program still has it as a flag.
  assert.deepEqual([out.flags.untested, out.flags.noSoldPrices, out.flags.needsResaleValue], [true, false, false]);
  assert.ok(!out.marks.some((m) => m.startsWith("DEMO:")));
  // Solid comparable sales: the numbers' own GO is exported, with the confidence it rests on and the range.
  assert.equal(out.analysis.verdict, "GO");
  assert.equal(out.analysis.workedFromLowEndOfRange, null);
  assert.deepEqual(out.resaleConfidence, { level: real.arv.confidence === "HIGH" ? "High" : "Medium", reason: out.resaleConfidence!.reason, rangeLow: real.arv.low, rangeHigh: real.arv.high, middle: real.arv.point });
  assert.match(out.resaleConfidence!.reason, /^\d+ sold homes within [\d.]+ miles? in the last \d+ months$/);
  assert.equal(out.soldHomes[0].address, "100 Real St, Tacoma, WA 98402");
});

test("export: weak comparable sales are exported as that: CHECK THE COMPS, the low end the deal was worked from, and the middle it was not", () => {
  const { subject, sales: all } = generateMarketData({ seed: 11, asOf: ASOF });
  const three = new Set(analysed(300_000).r.arv.comps.slice(0, 3).map((c) => c.sale.id));
  const weak = withGate(evaluate({ subject, sales: all.filter((x) => three.has(x.id)), asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 300_000, rehab: 70_000 }, careful: true }));
  const out = buildDealExport(input({ report: weak, demo: false, untested: true }));
  assert.equal(out.analysis.verdict, "CHECK THE COMPS");
  assert.notEqual(out.analysis.verdict, "GO");
  assert.equal(out.analysis.resale, weak.arv.low);
  assert.deepEqual(out.analysis.workedFromLowEndOfRange, { low: weak.arv.low, insteadOf: weak.arv.point, rangeHigh: weak.arv.high });
  assert.equal(out.resaleConfidence?.level, "Low");
  assert.match(out.resaleConfidence!.reason, /^only 3 comparable sales/);
});

test("export: no photo, no image data and no account in the file", () => {
  const { r, plan } = analysed();
  const text = JSON.stringify(buildDealExport(input({ report: r, plan })));
  for (const bad of ["blob:", "data:image", "base64", "userId", "@"]) assert.ok(!text.includes(bad), bad);
});

test("export: the file name comes from the deal's title and the day on the area's clock", () => {
  assert.equal(exportFileName("4821 Orchard Loop Rd, Fixture Falls, WA 98000", AT), "renoflip-4821-orchard-loop-rd-fixture-falls-wa-98000-2026-11-28.json");
  assert.equal(exportFileName("!!!", AT), "renoflip-deal-2026-11-28.json");
  // 9 PM Pacific on the 28th is already the 29th in UTC: the file says the 28th.
  assert.equal(exportFileName("x", new Date("2026-11-29T05:00:00Z")), "renoflip-x-2026-11-28.json");
});

test("export: the DEMO words are the screen's — a full analysis's, or Quick numbers' (no photos read)", () => {
  const { r, plan } = analysed();
  const full = buildDealExport(input({ report: r, plan, demoKind: "analysis" }));
  const quick = buildDealExport(input({ report: r, plan: null, demoKind: "quick" }));
  assert.ok(full.marks.some((m) => m.startsWith("DEMO:") && m.includes("Only the photo reading is real")));
  assert.ok(quick.marks.some((m) => m.startsWith("DEMO:") && m.includes("The house and the sales behind this result are made up")));
  assert.ok(!quick.marks.some((m) => m.includes("photo reading")));
});

// The live numbers are those the Studio draws with (studio.ts liveNumbers); a quick self-check of the helper above.
test("export: liveNumbers at the analysis' inputs give back the analysis", () => {
  const { r } = analysed();
  const b = base(r);
  assert.ok(Math.abs(liveNumbers(b.rehab, b.resale, b.inputs).deal.profit - r.deal.profit) < 1);
});

// ---- The renovation price list (2026-11-30) ----

test("export: a plan priced from the price list says which list, how each line was priced, and the jobs the person added", async () => {
  const { RESEARCHED_LIST, priceHouse } = await import("../engine/prices.ts");
  const { subject, sales } = generateMarketData({ seed: 11, asOf: ASOF });
  const first = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } });
  const plan = planRenovation({
    subject, currentCondition: subject.condition, arvPoint: first.arv.compBased, ceiling: first.arv.ceiling, config: DEFAULT_MARKET_CONFIG,
    needs: { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "none", landscaping: "refresh", windows: "replace", roof: "none", electrical: "none", plumbing: "none", hvac: "none", basement: "none" },
    priced: priceHouse(RESEARCHED_LIST, subject, "97201"),
  });
  const r = evaluate({ subject, sales, asOf: ASOF, config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000, rehab: plan.rehab.likely }, resale: { afterPlan: plan.afterPlanValue!, leftBelowPar: plan.leftBelowPar ?? [] } });
  const b = base(r);
  const ab = advisorBase(r, plan, b);
  assert.ok(ab.ok);
  if (!ab.ok) return;
  const state = cleanAdvisor(ab.base, { ...defaultAdvisor(ab.base), crewPct: 0.2, addons: ["addon.sewer-scope"] });
  const now = advisorLive(ab.base, b.inputs, state, b.inputs.purchase);
  const out = buildDealExport(input({
    report: r, plan,
    scenario: { inputs: b.inputs, live: now.live, shown: liveReport(r, now.live.deal, { demo: true, scope: scopeNotes(ab.base, state, now) }).deal, advisor: { approach: approachOf(ab.base, state.choices), choices: state.choices, crewPct: state.crewPct, costs: state.costs, resale: state.resale, lines: now.cost.lines, addons: now.cost.addons, estimate: resaleIsEstimate(ab.base, state), reviewOpen: state.reviewOpen } },
  }));
  // The words the screen shows: typical prices from the list, with its day, for a house outside the list's area.
  const note = out.marks.find((m) => m.startsWith("Costs are"))!;
  assert.equal(note, "Costs are typical Seattle–Tacoma prices from RenoFlip's price list (updated November 30, 2026), not a quote for this house. Set your own in the plan or in My numbers. This house is outside that area: adjust the costs in the plan.");
  assert.ok(!out.marks.some((m) => m.includes("placeholder contractor rates")));
  assert.deepEqual(out.priceList, { region: "Seattle–Tacoma", updated: RESEARCHED_LIST.updatedAt, version: 0, houseInRegion: false });
  assert.ok(out.plan!.filter((l) => l.costLikely > 0).every((l) => typeof (l as { pricedAs?: string }).pricedAs === "string"));
  const ren = out.scenario!.renovation!;
  assert.deepEqual(ren.addedJobs, [{ id: "addon.sewer-scope", job: "Sewer scope", cost: 400 * (1 - 0.2 * 0.9), listPrice: 400 }]);
  const kitchen = ren.lines.find((l) => l.key === "kitchen") as { cost: number; listPrice?: number; laborSharePct?: number | null };
  assert.ok(kitchen.listPrice !== undefined && Math.abs(kitchen.cost - kitchen.listPrice * (1 - 0.2 * (kitchen.laborSharePct! / 100))) < 0.01);
  assert.ok(Math.abs(ren.lines.reduce((s, l) => s + l.cost, 0) + ren.addedJobs.reduce((s, j) => s + j.cost, 0) - now.cost.rehab) < 0.01, "the lines and the added jobs add up to the renovation");
  // A plan priced before the list has no list to name.
  assert.equal(buildDealExport(input({ report: analysed().r, plan: analysed().plan })).priceList, null);
});
