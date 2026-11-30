import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, evaluate, evaluateDeal, gateReasons, rehabFromCondition, withGate } from "./index.ts";
import { confidenceSaid } from "./confidence.ts";
import { TYPICAL_MONEY, termsFromMoney } from "./money.ts";
import { generateMarketData } from "./synthetic.ts";
import { costOnly, costOnlyPlan, planRenovation, scopePlan, type CategoryNeeds } from "./renovation.ts";
import { liveReport, studioBase } from "./studio.ts";
import { advisorBase, advisorLive, applyWholeScope, approachChoices, approaches, changeScope, cleanAdvisor, defaultAdvisor, estimateFor, resaleIsEstimate, scopeNotes, scopeOf } from "./advisor.ts";
import { NO_SOLD_PRICES_FLAG, OWN_NUMBERS_ID, isOwnNumbers, needsResale, onOwnResale, ownNumbersBase, ownPlan, ownResaleReason, ownResaleReport, readNoSalesBase, validOwnResale, type NoSalesBase } from "./own-resale.ts";
import { dealSentences, dealStanding, pendingSentences } from "./deal-line.ts";
import { scenarioFor } from "../api/scenario.ts";
import { buildDealExport } from "../api/deal-export.ts";
import { dealColumns, dealReport, dealTitle, type DealPayload } from "../deals.ts";
import type { PropertyFacts } from "./types.ts";

const ASOF = "2026-11-30";
const NEEDS: CategoryNeeds = { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "none", landscaping: "refresh", windows: "none", roof: "replace", electrical: "unknown", plumbing: "unknown", hvac: "refresh", basement: "unknown" };
const SUBJECT: PropertyFacts = { id: "no-record:9-nowhere-rd", lat: 0, lng: 0, submarket: "98203", sqft: 1_650, lotSqft: null, beds: 3, baths: 2, yearBuilt: 1954, garage: null, condition: "dated" };

/** A base as the analyze route makes it when no sold prices could be had. */
function base(asking = 525_000): { base: NoSalesBase; plan: ReturnType<typeof costOnlyPlan> } {
  const plan = costOnlyPlan({ subject: SUBJECT, needs: NEEDS });
  return {
    plan,
    base: {
      subject: SUBJECT,
      asOf: ASOF,
      rehab: rehabFromCondition(SUBJECT.condition, SUBJECT.sqft, DEFAULT_MARKET_CONFIG),
      askingPrice: asking,
      terms: { ...DEFAULT_DEAL_TERMS, rehab: plan.rehab.likely },
      riskFlags: [{ code: "PHOTO_RED_FLAG", message: "Water stain on the kitchen ceiling.", basis: "photos" }],
      narrative: ["Photos: a dated 1954 ranch.", "Renovation: priced from the photos."],
    },
  };
}

test("no sold prices, no resale value yet: the price and the work are figures, and nothing that rests on a sale is a number", () => {
  const { base: b } = base();
  const r = ownResaleReport(b, null);
  assert.equal(needsResale(r.deal), true);
  assert.deepEqual([r.deal.resaleBasis, r.deal.purchasePrice, Math.round(r.deal.rehabWithReserve)], ["own", 525_000, Math.round(b.terms.rehab * (1 + b.terms.hiddenRiskReserve))]);
  // Not a number, never a plausible stand-in: a screen that forgot to check would print NaN, not a profit.
  for (const figure of [r.deal.arv, r.deal.profit, r.deal.maxAllowableOffer, r.deal.worstCaseProfit, r.deal.totalCost, r.arv.point, r.arv.low, r.arv.high]) assert.ok(Number.isNaN(figure));
  assert.deepEqual([r.arv.comps.length, r.deal.sensitivity.length, r.arv.ceiling], [0, 0, null]);
  assert.equal(r.deal.decidingFactor, "The offer and the profit need a resale value: RenoFlip found no sold prices for this house.");
  assert.doesNotMatch(JSON.stringify(r.narrative), /VERDICT|GO|TIGHT|PASS/);
  // It cannot be worked in Deal Studio, kept as columns, or called a verdict.
  assert.deepEqual(studioBase(r), { editable: false, why: "no-deal" });
  assert.equal(dealColumns(r), null);
  // The flags the photos raised stay; one more says there are no sold prices.
  assert.deepEqual(r.riskFlags.map((f) => f.code), ["PHOTO_RED_FLAG", NO_SOLD_PRICES_FLAG]);
  assert.equal(pendingSentences({ price: 525_000, priceKind: "asking", rehabWithReserve: r.deal.rehabWithReserve }).join(" "), `Asking is $525,000. Put about $${Math.round(r.deal.rehabWithReserve).toLocaleString("en-US")} into the work, reserve included. RenoFlip found no sold prices for this house, so what to offer and what you would make need the resale value you expect after the work: enter it to finish the math.`);
});

test("the person's own resale value finishes the math with the engine's arithmetic, is called theirs, and is never a bare GO", () => {
  const { base: b } = base(300_000);
  for (const resale of [1, 250_000, 480_000, 700_000, 5_000_000]) {
    const r = ownResaleReport(b, resale);
    const plain = evaluateDeal(resale, { ...b.terms, askingPrice: b.askingPrice });
    assert.deepEqual([r.deal.arv, r.deal.profit, r.deal.maxAllowableOffer, r.deal.worstCaseProfit, r.deal.resaleBasis], [resale, plain.profit, plain.maxAllowableOffer, plain.worstCaseProfit, "own"]);
    assert.equal(needsResale(r.deal), false);
    assert.equal(onOwnResale(r.deal), true);
    // Where the arithmetic says GO, the verdict is the numbers' own, said as resting on the person's number: WORKS
    // ("Works by your resale value"), never the bare word GO, and with the one reason that nothing checked the number.
    assert.notEqual(r.deal.verdict, "GO");
    if (plain.verdict === "GO") {
      assert.deepEqual([r.deal.verdict, r.deal.withheld?.map((w) => w.code)], ["WORKS", ["OWN_RESALE"]]);
      assert.match(r.deal.decidingFactor, /^By your resale value the numbers work at this price: asking is \$[\d,]+ under the max offer, and the deal survives resale -10% with rehab \+20%\. RenoFlip found no sold prices for this house to check that value against\.$/);
      assert.equal(r.narrative[0], `VERDICT: WORKS BY YOUR RESALE VALUE. ${r.deal.decidingFactor}`);
      assert.equal(r.deal.careful, undefined, "there is no range to take a low end of");
    } else {
      assert.deepEqual([r.deal.verdict, r.deal.withheld], [plain.verdict, undefined]);
    }
    // No sold home, no ceiling, no range: nothing that would look like evidence.
    assert.deepEqual([r.arv.comps.length, r.arv.ceiling, r.arv.low, r.arv.high, r.arv.point], [0, null, resale, resale, resale]);
    assert.ok(r.narrative.some((n) => n.startsWith(`Resale $${Math.round(resale).toLocaleString("en-US")} is the value you entered. No sold prices were found for this house`)));
    // Deal Studio opens on it, and its live deal is gated the same way whatever the person changes.
    const s = studioBase(r);
    assert.equal(s.editable, true);
    if (s.editable) {
      const live = liveReport(r, evaluateDeal(resale, { ...b.terms, askingPrice: 1_000 }), { demo: false });
      assert.notEqual(live.deal.verdict, "GO");
      if (live.deal.withheld) assert.deepEqual(live.deal.withheld.map((w) => w.code), ["OWN_RESALE"]);
    }
  }
  // There are no comparable sales, so none to be weak: the gate has no reason of its own, and no confidence is said.
  assert.deepEqual(gateReasons(ownResaleReport(b, 700_000)), []);
  assert.deepEqual(ownResaleReport(b, 700_000).deal.withheld, [ownResaleReason()]);
  assert.equal(confidenceSaid(ownResaleReport(b, 700_000).arv), null);
  // A value out of range is no value.
  assert.deepEqual([validOwnResale(0), validOwnResale(-1), validOwnResale(Number.NaN), validOwnResale("500000"), validOwnResale(50_000_001), validOwnResale(480_000)], [false, false, false, false, false, true]);
  assert.equal(needsResale(ownResaleReport(b, 0).deal), true);
});

test("a result drawn from sold prices is not touched by the own-resale rule: its GO stands where its comps are solid", () => {
  const { subject, sales } = generateMarketData({ seed: 11, asOf: "2026-09-01" });
  const r = evaluate({ subject, sales, asOf: "2026-09-01", config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 250_000, rehab: 40_000 } });
  assert.equal(r.deal.verdict, "GO");
  assert.notEqual(r.arv.confidence, "LOW");
  const gated = withGate(r);
  assert.equal(gated, r);
  assert.deepEqual([gated.deal.verdict, gated.deal.withheld], ["GO", undefined]);
  assert.notEqual(confidenceSaid(r.arv), null);
});

test("the plan with no sold prices says what each part needs and costs, and nothing of what it adds", () => {
  const { plan } = base();
  // The same costs as a plan ranked by profit would give each action; no value, no net, no ladder to draw.
  assert.ok(plan.items.every((i) => i.valueAdded === 0 && Number.isNaN(i.roi) && i.net === -i.costLikely));
  assert.deepEqual([plan.totals.valueAdded, plan.leftBelowPar, plan.ceilingBinds], [0, [], false]);
  assert.deepEqual(Object.fromEntries(plan.items.map((i) => [i.key, i.action])), { kitchen: "replace", baths: "refresh", flooring: "replace", paint: "refresh", exterior: "skip", landscaping: "refresh", windows: "skip", roof: "required", electrical: "inspect", plumbing: "inspect", hvac: "required", basement: "inspect" });
  assert.equal(plan.rehab.likely, plan.items.filter((i) => i.action !== "skip").reduce((s, i) => s + i.costLikely, 0));
  for (const i of plan.items) assert.doesNotMatch(i.reason, /block|comps|buyers|earn|adds|resale counts|par for/i, `${i.key}: ${i.reason}`);
  assert.match(plan.finishAdvice, /^No sold prices were found for this house, so RenoFlip cannot say what finish level its block pays for\./);
  // A plan ranked by profit on a resale of zero would have skipped every line: this one does not.
  const ranked = planRenovation({ subject: SUBJECT, currentCondition: "dated", needs: NEEDS, arvPoint: 0, ceiling: null, config: DEFAULT_MARKET_CONFIG });
  assert.ok(ranked.rehab.likely < plan.rehab.likely);
});

test("Deal Studio's advisor on the person's own resale value has a cost side only: every scope sells for their number", () => {
  const { base: b, plan } = base(300_000);
  const resale = 620_000;
  const report = ownResaleReport(b, resale);
  const mine = ownPlan(plan, resale);
  const studio = studioBase(report);
  assert.ok(studio.editable);
  if (!studio.editable) return;
  const ab = advisorBase(report, mine, studio);
  assert.ok(ab.ok, JSON.stringify(ab));
  if (!ab.ok) return;
  const a = ab.base;
  assert.deepEqual([a.own, a.resale, a.fullValue, a.analysisEstimated, Math.round(a.rehab)], [true, resale, resale, false, Math.round(plan.rehab.likely)]);
  // Every approach: another cost, the same resale, never called an estimate.
  const cards = approaches(a, studio.inputs, 0, b.askingPrice);
  assert.deepEqual(cards.map((c) => [c.resale, c.estimated]), [[resale, false], [resale, false], [resale, false]]);
  assert.ok(cards[0].rehab < cards[2].rehab, "Cosmetic costs less than Premium");
  for (const c of cards) assert.equal(estimateFor(a, c.choices), resale);
  // A change of scope, by a line or as a whole, keeps the person's number and opens nothing to review.
  const start = defaultAdvisor(a);
  for (const next of [changeScope(a, start, { ...start.choices, kitchen: "skip" }), applyWholeScope(a, start, approachChoices(a, "premium")), cleanAdvisor(a, { ...start, resale: { basis: "estimate", value: 1 }, reviewOpen: true })]) {
    assert.deepEqual([next.resale, next.reviewOpen, resaleIsEstimate(a, next)], [{ basis: "analysis", value: resale }, false, false]);
    const live = advisorLive(a, studio.inputs, next, b.askingPrice);
    assert.equal(live.resale, resale);
    assert.deepEqual(Object.keys(scopeNotes(a, next, live)), ["costsBelowTypical"]);
    // A chosen scope says nothing of value either.
    const scoped = scopeOf(a, next.choices);
    assert.ok(scoped.items.every((i) => i.valueAdded === 0));
    for (const i of scoped.items) assert.doesNotMatch(i.reason, /block|comps|buyers|earn|resale counts/i, i.reason);
  }
  // The cost-only wording is the raw scope's with its value side taken out, and nothing else.
  const raw = scopePlan(mine.basis!, { kitchen: "refresh", baths: "replace" }, { mode: "chosen" });
  assert.deepEqual(costOnly(raw).items.map((i) => [i.key, i.action, i.costLikely]), raw.items.map((i) => [i.key, i.action, i.costLikely]));
});

test("a scenario on the person's own resale value is worked out on the server from the base, and is never a GO", () => {
  const { base: b, plan } = base(250_000);
  const payload: DealPayload = { provider: "none", noSales: { why: { code: "budget", message: "RenoFlip's real sold-price lookups are used up for now." }, base: b }, ownResale: 640_000, plan };
  const worked = dealReport(payload);
  assert.ok(worked && worked.own);
  if (!worked || !worked.own) return;
  assert.deepEqual([worked.own.resale, worked.own.why, worked.own.quick, worked.report.deal.arv, worked.plan?.afterPlanValue], [640_000, "RenoFlip's real sold-price lookups are used up for now.", false, 640_000, 640_000]);
  const cols = dealColumns(worked.report);
  assert.ok(cols && cols.verdict !== "GO" && cols.arv === 640_000);
  const s = studioBase(worked.report);
  if (!s.editable) throw new Error("not editable");
  const kept = scenarioFor(worked.report, { inputs: { ...s.inputs, purchase: 200_000 }, advisor: { choices: [{ key: "kitchen", option: "refresh" }], costs: [], crewPct: 0.1, resale: { basis: "estimate", value: 999_999 }, reviewOpen: true } }, { demo: false, now: new Date("2026-11-30T10:00:00Z"), plan: worked.plan });
  assert.ok(kept.ok && kept.scenario);
  if (!kept.ok || !kept.scenario) return;
  // The browser's "estimate" is not taken: the resale stays the person's number.
  assert.deepEqual([kept.scenario.snapshot.resale, kept.scenario.advisor?.resale, kept.scenario.advisor?.reviewOpen], [640_000, { basis: "analysis", value: 640_000 }, false]);
  assert.notEqual(kept.scenario.snapshot.verdict, "GO");
  // Without a resale value there is no report to keep a scenario of, and no columns but the price.
  const waiting = dealReport({ ...payload, ownResale: null });
  assert.ok(waiting && needsResale(waiting.report.deal) && waiting.plan === plan);
  assert.equal(dealColumns(waiting!.report), null);
  // A report a browser put beside the base is not what is worked: the base and the number are.
  const forged = dealReport({ ...payload, report: { ...worked.report, deal: { ...worked.report.deal, profit: 9_999_999, verdict: "GO" } } });
  assert.deepEqual([forged?.report.deal.profit, forged?.report.deal.verdict], [worked.report.deal.profit, worked.report.deal.verdict]);
  assert.equal(dealTitle(payload), "1,650 sqft · 3 bd / 2 ba · 98203");
});

test("a base a browser sends back is held to its shape, and anything else is not a base", () => {
  const { base: b } = base();
  const sent = JSON.parse(JSON.stringify(b));
  assert.deepEqual(readNoSalesBase(sent), b);
  // The flag this result adds itself is not taken twice; an unknown basis is dropped; long text is cut.
  const padded = readNoSalesBase({ ...sent, riskFlags: [...sent.riskFlags, { code: NO_SOLD_PRICES_FLAG, message: "x" }, { code: "X", message: "y".repeat(5_000), basis: "rumour" }], narrative: ["a", 5, "b".repeat(5_000)] });
  assert.deepEqual([padded?.riskFlags.map((f) => f.code), padded?.riskFlags[1].basis, padded?.riskFlags[1].message.length, padded?.narrative.map((n) => n.length)], [["PHOTO_RED_FLAG", "X"], undefined, 2_000, [1, 2_000]]);
  for (const bad of [null, 5, {}, { ...sent, askingPrice: 0 }, { ...sent, askingPrice: "525000" }, { ...sent, asOf: "today" }, { ...sent, subject: { ...sent.subject, sqft: null } }, { ...sent, subject: { ...sent.subject, condition: "perfect" } }, { ...sent, terms: { ...sent.terms, financing: null } }, { ...sent, terms: { ...sent.terms, rehab: -1 } }, { ...sent, rehab: null }, { ...sent, riskFlags: [{ code: 1 }] }]) {
    assert.equal(readNoSalesBase(bad), null, JSON.stringify(bad)?.slice(0, 80));
  }
  assert.equal(dealReport({ noSales: { base: { ...sent, askingPrice: -5 } } }), null);
});

test("Quick numbers on the person's own figures: about no house, nothing looked up, nothing called missing", () => {
  const b = ownNumbersBase({ asOf: ASOF, askingPrice: 400_000, terms: { ...DEFAULT_DEAL_TERMS, rehab: 55_000 } });
  assert.deepEqual([b.subject.id, isOwnNumbers(b), b.riskFlags.length], [OWN_NUMBERS_ID, true, 0]);
  const r = ownResaleReport(b, 610_000);
  assert.deepEqual([r.deal.arv, r.riskFlags.length, r.deal.terms?.rehab], [610_000, 0, 55_000]);
  assert.ok(r.narrative.some((n) => /these are your own numbers, and RenoFlip looked nothing up/.test(n)));
  assert.doesNotMatch(JSON.stringify(r), /No sold prices were found for this house/);
  assert.notEqual(r.deal.verdict, "GO");
  assert.equal(dealTitle({ provider: "none", noSales: { base: b }, ownResale: 610_000 }), "Your own numbers");
});

test("the sentence under the line calls the resale the person's own, and says nothing checked it", () => {
  const { base: b } = base(300_000);
  const r = ownResaleReport(b, 620_000);
  const text = dealSentences({ price: 300_000, analysedPrice: 300_000, priceKind: "asking", maxOffer: r.deal.maxAllowableOffer, target: r.deal.targetProfit, targetIsYours: false, rehabWithReserve: r.deal.rehabWithReserve, resale: 620_000, resaleKind: "own", months: 6, profit: r.deal.profit, downside: r.deal.worstCaseProfit, demo: false, untested: false }).join(" ");
  assert.match(text, /the sale is taken at your resale value, \$620,000, in about 6 months\. RenoFlip found no sold prices for this house to check that against\. An estimate, not advice\.$/);
  assert.doesNotMatch(text, /expect to sell near|demo|accuracy-tested/i);
  assert.equal(dealStanding(r.deal), "makes");
});

test("the export of a result with no sold prices: no figure that rests on a sale until the person enters theirs", () => {
  const { base: b, plan } = base(300_000);
  const x = { title: "9 Nowhere Rd", source: null, demo: false, demoKind: "analysis" as const, untested: false, analysisEstimate: false, plan, scenario: null, exportedAt: new Date("2026-11-30T10:00:00Z") };
  const waiting = buildDealExport({ ...x, report: ownResaleReport(b, null), own: { resale: null, why: "The records have no property there." } });
  assert.deepEqual([waiting.flags.demo, waiting.flags.untested, waiting.flags.noSoldPrices, waiting.flags.needsResaleValue], [false, false, true, true]);
  assert.deepEqual([waiting.analysis.verdict, waiting.analysis.resale, waiting.analysis.profit, waiting.analysis.maximumOffer, waiting.analysis.downsideProfit, waiting.analysis.price, waiting.analysis.needsResaleValue], [null, null, null, null, null, 300_000, true]);
  assert.ok(waiting.analysis.renovationWithReserve > 0);
  assert.ok(waiting.marks.some((m) => m.startsWith("NO SOLD PRICES: The records have no property there. RenoFlip estimated no resale value for this house and made none up. No resale value has been entered")));
  assert.ok(waiting.plan!.every((l) => l.addsToResale === null));
  assert.deepEqual(waiting.soldHomes, []);
  assert.doesNotMatch(JSON.stringify(waiting), /NaN|DEMO|UNTESTED/);
  const worked = buildDealExport({ ...x, report: ownResaleReport(b, 620_000), own: { resale: 620_000 } });
  assert.deepEqual([worked.flags.needsResaleValue, worked.analysis.resale, worked.analysis.resaleBasis, worked.analysis.needsResaleValue], [false, 620_000, "own", false]);
  assert.notEqual(worked.analysis.verdict, "GO");
  assert.ok(worked.marks.some((m) => /The resale value is the one the person entered/.test(m)));
});

test("a base worked out with My numbers is read back with its itemised terms, so the saved deal is the one that was shown", () => {
  const { base: b } = base(300_000);
  const itemisedTerms = { ...termsFromMoney(TYPICAL_MONEY, { months: 6, house: { washington: true, asOf: "2026-11-30", taxAnnual: 4_800, taxSource: "record" }, from: "typical", monthsRule: { weight: "ready", perSqft: 40 } }), rehab: b.terms.rehab, crew: 0.1 };
  const withMoney = { ...b, terms: itemisedTerms };
  const shown = ownResaleReport(withMoney, 560_000);
  assert.ok(shown.deal.lines, "worked line by line");
  const read = readNoSalesBase(JSON.parse(JSON.stringify(withMoney)));
  assert.ok(read);
  const again = ownResaleReport(read!, 560_000);
  assert.deepEqual([again.deal.profit, again.deal.maxAllowableOffer, again.deal.verdict], [shown.deal.profit, shown.deal.maxAllowableOffer, shown.deal.verdict]);
  assert.deepEqual([read!.terms.moneyFrom, read!.terms.crew, read!.terms.monthsRule, read!.terms.house?.taxAnnual], ["typical", 0.1, { weight: "ready", perSqft: 40 }, 4_800]);
  // A base with the six rough numbers reads back as it was.
  assert.equal(readNoSalesBase(JSON.parse(JSON.stringify(b)))!.terms.money, undefined);
});
