import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, DEFAULT_MARKET_CONFIG, REAL_SALES_CONFIG, REAL_SALES_TIERS, estimateArv, evaluate, evaluateDeal, gateReasons, gatedToStore, regated, screenListing, solidByItsOwnFigures, withGate } from "./index.ts";
import { withReasons } from "./gate.ts";
import { dealHoldsTogether, dealReport, readsAsReport, scenarioVerdictToday, verdictToday, type DealPayload } from "../deals.ts";
import { TYPICAL_MONEY, termsFromMoney } from "./money.ts";
import type { ArvEstimate, PropertyFacts, Report, Sale } from "./index.ts";
import { generateMarketData } from "./synthetic.ts";
import { carefulResale, confidenceReason, confidenceSaid, levelOf, lowWords } from "./confidence.ts";
import { TONE_SHORT, dealSentences, dealStanding, screenStanding, toneOf, toneWords } from "./deal-line.ts";
import { liveNumbers, liveReport, studioBase } from "./studio.ts";

/**
 * "Confidence per house" (the owner's decision, 2026-11-30): what a result says of its resale value, and what a Low
 * one changes. The level itself is the engine's (arv.ts); these tests hold the thresholds it is described by, the
 * words, the careful end of the range, and the gate at the door of the database.
 */

const ASOF = "2026-11-10";
const MILE = 1 / 69.0;
const SUBJECT: PropertyFacts = { id: "subject", lat: 47.1, lng: -122.3, submarket: "98000", sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null, condition: "dated" };
const daysBefore = (days: number) => new Date(Date.parse(`${ASOF}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** A sold home like the subject. A public record says no condition ("unknown"); a made-up demo sale says one. */
function sold(n: number, over: Partial<Sale> & { miles?: number; daysAgo?: number } = {}): Sale {
  const { miles = 0.2 + (n % 5) * 0.05, daysAgo = 30 + n * 9, ...rest } = over;
  return { id: `sale-${n}`, address: `${100 + n} Sample St, Fixture Falls, WA 98000`, lat: SUBJECT.lat + miles * MILE, lng: SUBJECT.lng, submarket: "98000", sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null, condition: "unknown", price: 520_000 + (n % 4) * 5_000, saleDate: daysBefore(daysAgo), ...rest };
}
const town = (count: number, over: Partial<Sale> = {}) => Array.from({ length: count }, (_, i) => sold(i, over));
const arvOf = (sales: Sale[]) => estimateArv(SUBJECT, sales, ASOF, REAL_SALES_CONFIG, { tiers: REAL_SALES_TIERS });

test("the three levels are the engine's own, by the count, the spread and how far the search went", () => {
  // Eight or more, close in price, found nearby: Medium on public records (no sold home says its condition)…
  const records = arvOf(town(12));
  assert.deepEqual([records.comps.length >= 8, records.spreadPct < 0.1, records.conditionKnown, records.confidence, levelOf(records)], [true, true, false, "MEDIUM", "Medium"]);
  // …and High only where every one of them says the condition it sold in (the demo's made-up sales do).
  const known = arvOf(town(12, { condition: "renovated" }));
  assert.deepEqual([known.conditionKnown, known.confidence, levelOf(known)], [true, "HIGH", "High"]);
  // Five to seven: Medium. Four: Low, "few".
  assert.deepEqual([5, 6, 7].map((n) => arvOf(town(n, { condition: "renovated" })).confidence), ["MEDIUM", "MEDIUM", "MEDIUM"]);
  const four = arvOf(town(4));
  assert.deepEqual([four.confidence, four.lowBecause, levelOf(four)], ["LOW", ["few"], "Low"]);
  // Prices 18% or more apart: Low, "apart", however many and however near.
  const apart = arvOf(Array.from({ length: 8 }, (_, i) => sold(i, { miles: 0.05 + i * 0.02, daysAgo: 20 + i * 5, price: i % 2 ? 620_000 : 430_000 })));
  assert.deepEqual([apart.comps.length, apart.spreadPct >= 0.18, apart.confidence, apart.lowBecause], [8, true, "LOW", ["apart"]]);
  // Found only by the widest steps of the search: Low, "wide".
  const wide = arvOf(Array.from({ length: 5 }, (_, i) => sold(i, { miles: 3 + i * 0.3, daysAgo: 500 })));
  assert.deepEqual([wide.confidence, wide.lowBecause], ["LOW", ["wide"]]);
});

test("what a result says of its resale value: the level in words, one reason from the facts, and the range", () => {
  const medium = arvOf(town(12));
  assert.deepEqual(confidenceSaid(medium), {
    level: "Medium",
    label: "Medium confidence",
    reason: `${medium.comps.length} sold homes within ${medium.criteriaUsed.radiusMiles} miles in the last ${medium.criteriaUsed.months} months`,
    range: { low: medium.low, middle: medium.point, high: medium.high },
    capped: false,
  });
  // A value the block's ceiling caps says so: its range is capped with it, the spread of the sales is not.
  assert.equal(confidenceSaid({ ...medium, cappedByCeiling: true })?.capped, true);
  assert.ok(medium.low <= medium.point && medium.point <= medium.high);
  // Low: what makes it weak, each reason that holds.
  assert.equal(confidenceSaid(arvOf(town(3)))?.reason, "only 3 comparable sales");
  assert.equal(confidenceSaid(arvOf(town(1)))?.reason, "only 1 comparable sale");
  const farAndFew = arvOf([sold(1, { miles: 4, daysAgo: 600 }), sold(2, { miles: 4.5, daysAgo: 650 })]);
  assert.equal(confidenceSaid(farAndFew)?.reason, "only 2 comparable sales, comparable sales looked for as far as 5 miles away and 24 months back");
  assert.deepEqual(lowWords(farAndFew), ["only 2 comparable sales", "comparable sales looked for as far as 5 miles away and 24 months back"]);
  const apart = arvOf(Array.from({ length: 8 }, (_, i) => sold(i, { miles: 0.05 + i * 0.02, daysAgo: 20 + i * 5, price: i % 2 ? 620_000 : 430_000 })));
  assert.match(confidenceReason(apart), /^comparable sales are \d\d% apart in price$/);
  // One mile is a mile.
  assert.match(confidenceReason({ ...medium, criteriaUsed: { ...medium.criteriaUsed, radiusMiles: 1 } }), /within 1 mile in the last/);
  // No comparable sales (no value at all, or the person's own resale value): nothing is said.
  assert.equal(confidenceSaid(arvOf([])), null);
  assert.equal(confidenceSaid({ ...medium, comps: [] }), null);
  // Nothing a result says of its confidence speaks of an accuracy test or of a GO.
  for (const arv of [medium, farAndFew, apart]) assert.doesNotMatch(JSON.stringify(confidenceSaid(arv)), /accuracy|GO\b|untested/i);
});

test("the careful resale: the low end of a Low value's range, where the deal would otherwise use more; nothing else", () => {
  const low = { confidence: "LOW", low: 480_000 } as const;
  assert.equal(carefulResale(low, 520_000), 480_000);
  // A plan that already reaches less than the low end, or exactly it: the deal's own resale stands.
  assert.equal(carefulResale(low, 470_000), null);
  assert.equal(carefulResale(low, 480_000), null);
  // High and Medium change nothing.
  assert.equal(carefulResale({ confidence: "MEDIUM", low: 480_000 }, 520_000), null);
  assert.equal(carefulResale({ confidence: "HIGH", low: 480_000 }, 520_000), null);
  // No range, no number: nothing is invented.
  assert.equal(carefulResale({ confidence: "LOW", low: Number.NaN }, 520_000), null);
  assert.equal(carefulResale(low, Number.NaN), null);
});

test("the analysis asks for the careful end only on real sold prices; a demo is worked as before, to the cent", () => {
  const { subject, sales: all } = generateMarketData({ seed: 11, asOf: "2026-09-01" });
  const call = { subject, asOf: "2026-09-01", config: DEFAULT_MARKET_CONFIG, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 420_000 } };
  const full = evaluate({ ...call, sales: all });
  const three = new Set(full.arv.comps.slice(0, 3).map((c) => c.sale.id));
  const sales = all.filter((s) => three.has(s.id));
  // Not asked for (the demo, and every caller written before 2026-11-30): the middle, and no word of a low end.
  const plain = evaluate({ ...call, sales });
  assert.deepEqual([plain.arv.confidence, plain.deal.arv, plain.deal.careful], ["LOW", plain.arv.point, undefined]);
  assert.deepEqual(evaluate({ ...call, sales, careful: false }), plain);
  assert.ok(!plain.narrative.some((n) => /low end/.test(n)));
  // Asked for: the low end, and every figure that follows from it.
  const careful = evaluate({ ...call, sales, careful: true });
  assert.equal(careful.deal.arv, careful.arv.low);
  const fromLow = evaluateDeal(careful.arv.low, { ...call.deal, rehab: careful.rehab.likely });
  assert.deepEqual([careful.deal.profit, careful.deal.maxAllowableOffer, careful.deal.worstCaseProfit], [fromLow.profit, fromLow.maxAllowableOffer, fromLow.worstCaseProfit]);
  // Solid comparable sales: asking for it changes nothing at all.
  assert.deepEqual(evaluate({ ...call, sales: all, careful: true }), full);
  // The value itself, its range and its comps are the same either way: only the deal moves.
  assert.deepEqual(careful.arv, plain.arv);
});

test("the gate at the door of the database: a GO is stored only where the report shows solid comparable sales", () => {
  const run = (sales: Sale[], careful = true) => evaluate({ subject: SUBJECT, sales, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 }, careful });
  const solid = run(town(12));
  assert.equal(solid.deal.verdict, "GO");
  assert.equal(gatedToStore(solid), solid);
  // Weak: exactly what the analysis showed.
  const weak = run(town(3));
  assert.deepEqual(gatedToStore(weak), withGate(weak));
  assert.equal(gatedToStore(weak).deal.verdict, "CHECK THE COMPS");
  // A browser's copy that says GO, and says it is solid without showing it: never stored as a GO.
  // A browser's copy that says GO, and says it is solid without being so by its own figures: never stored as a GO.
  // (The review's probe P1: Medium claimed on a search five miles wide, and five bare numbers for comps.)
  const far = Array.from({ length: 8 }, (_, i) => sold(i, { miles: 0.05 + i * 0.02, daysAgo: 20 + i * 5, price: i % 2 ? 620_000 : 430_000 }));
  const apartComps = run(far).arv.comps;
  const lies: [string, Report][] = [
    ["Medium with three comps", { ...weak, arv: { ...weak.arv, confidence: "MEDIUM", lowBecause: [] } }],
    ["High with three comps", { ...weak, arv: { ...weak.arv, confidence: "HIGH", lowBecause: [] } }],
    ["Medium claimed on a search 5 miles and 24 months wide", { ...solid, arv: { ...solid.arv, criteriaUsed: { ...solid.arv.criteriaUsed, radiusMiles: 5, months: 24 } } }],
    ["five bare numbers for comps, and a spread of 1%", { ...solid, arv: { ...solid.arv, comps: [1, 2, 3, 4, 5] as unknown as ArvEstimate["comps"], spreadPct: 0.01 } }],
    ["comps 44% apart that say they are 1% apart", { ...solid, arv: { ...solid.arv, comps: apartComps, spreadPct: 0.01 } }],
    ["a comp outside the search it claims", { ...solid, arv: { ...solid.arv, comps: solid.arv.comps.map((c, i) => (i === 0 ? { ...c, distanceMiles: 3 } : c)) } }],
    ["a comp with no adjusted price", { ...solid, arv: { ...solid.arv, comps: solid.arv.comps.map((c, i) => (i === 0 ? { ...c, adjustedPrice: undefined as unknown as number } : c)) } }],
    ["a value above what its comps give", { ...solid, arv: { ...solid.arv, compBased: solid.arv.compBased * 1.3 } }],
    ["a deal worked on more than its comps give", { ...solid, deal: { ...solid.deal, arv: solid.arv.compBased * 1.3 } }],
    ["no comps", { ...solid, arv: { ...solid.arv, comps: undefined as unknown as ArvEstimate["comps"] } }],
    ["no search", { ...solid, arv: { ...solid.arv, criteriaUsed: undefined as unknown as ArvEstimate["criteriaUsed"] } }],
    ["no value part at all", { ...solid, arv: undefined as unknown as ArvEstimate }],
  ];
  for (const [name, report] of lies) {
    assert.equal(report.deal.verdict, "GO", name);
    const kept = gatedToStore(report);
    assert.equal(kept.deal.verdict, "CHECK THE COMPS", name);
    assert.deepEqual(kept.deal.withheld?.map((r) => r.code), ["LOW_CONFIDENCE"], name);
    assert.equal(solidByItsOwnFigures(report), false, name);
  }
  // What the report says of itself is not what decides: solid comps are solid whatever spread or level it states.
  for (const report of [{ ...solid, arv: { ...solid.arv, spreadPct: 0.3 } }, { ...solid, arv: { ...solid.arv, confidence: "SOLID" as ArvEstimate["confidence"] } }]) assert.equal(gatedToStore(report).deal.verdict, "GO");
  // A crafted payload never throws: no deal, an empty report, odd shapes.
  for (const odd of [{}, { deal: null }, { deal: {} }, { deal: { verdict: "GO" } }, { deal: { verdict: "GO" }, arv: { comps: "x" } }, null, undefined]) {
    assert.doesNotThrow(() => gatedToStore(odd as unknown as Report), JSON.stringify(odd));
    assert.doesNotThrow(() => withGate(odd as unknown as Report), JSON.stringify(odd));
    assert.doesNotThrow(() => regated(odd as unknown as Report), JSON.stringify(odd));
    assert.equal(dealReport({ provider: "rentcast", report: odd } as unknown as DealPayload), null, JSON.stringify(odd));
  }
  assert.equal(readsAsReport(solid), true);
  // TIGHT and PASS are stored as they are; so is a result on the person's own resale value (worded apart).
  const pass = evaluate({ subject: SUBJECT, sales: town(12), asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 900_000 } });
  assert.equal(gatedToStore(pass), pass);
});

test("the finder's first look is worked from the low end too, and weak comparable sales are never a green pin", () => {
  const look = (sales: Sale[], askingPrice = 150_000) => screenListing({ subject: SUBJECT, askingPrice, sales, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, terms: { ...DEFAULT_DEAL_TERMS, targetProfit: 60_000 } });
  const solid = look(town(12));
  assert.deepEqual([solid.arv?.confidence, solid.careful], ["MEDIUM", undefined]);
  assert.equal(screenStanding(solid, 150_000, 60_000), "makes");
  const weak = look(town(3));
  assert.deepEqual([weak.arv?.confidence, weak.careful], ["LOW", true]);
  const fromLow = evaluateDeal(weak.arv!.low, { ...DEFAULT_DEAL_TERMS, targetProfit: 60_000, askingPrice: 150_000, rehab: evaluate({ subject: SUBJECT, sales: town(3), asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 } }).rehab.likely });
  assert.deepEqual([weak.profit, weak.maxOffer], [fromLow.profit, fromLow.maxAllowableOffer]);
  assert.ok(weak.arv!.low < weak.arv!.point);
  assert.equal(screenStanding(weak, 150_000, 60_000), "comps");
  assert.equal(toneOf(screenStanding(weak, 150_000, 60_000)!), "thin");
});

test("a deal saved under the old rule (no GO on real sold prices) reads by today's: its numbers as saved, no word of an accuracy test", () => {
  const run = (sales: Sale[], askingPrice = 150_000) => evaluate({ subject: SUBJECT, sales, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice } });
  // As it was stored until 2026-11-30: CHECK FIRST for the area's accuracy test, and for weak comparable sales besides.
  const UNTESTED = { code: "AREA_UNTESTED" as const, message: "RenoFlip's resale estimate has not been tested against real completed flips in this area yet.", clears: "An accuracy test against completed flips here." };
  const asStored = (r: Report) => withReasons(r, [UNTESTED, ...gateReasons(r)]);

  // Solid comparable sales: today it is the GO the numbers gave, in the deal math's own sentence, and nothing else moved.
  const go = run(town(12));
  const old = asStored(go);
  assert.deepEqual([old.deal.verdict, old.deal.withheld?.map((w) => w.code)], ["CHECK FIRST", ["AREA_UNTESTED"]]);
  assert.match(old.deal.decidingFactor, /It is not a GO yet: RenoFlip's resale estimate has not been tested/);
  assert.deepEqual(regated(old), go);
  // Through JSON, as a saved deal is kept.
  assert.deepEqual(regated(JSON.parse(JSON.stringify(old)) as Report).deal, JSON.parse(JSON.stringify(go.deal)));
  assert.equal(verdictToday(JSON.stringify({ report: old, provider: "rentcast" })), "GO");

  // Weak comparable sales: CHECK THE COMPS, on the saved numbers (worked from the middle then; nothing claims the low end).
  const weak = run(town(3));
  const oldWeak = asStored(weak);
  assert.deepEqual(oldWeak.deal.withheld?.map((w) => w.code), ["AREA_UNTESTED", "LOW_CONFIDENCE"]);
  const now = regated(oldWeak);
  assert.deepEqual([now.deal.verdict, now.deal.withheld?.map((w) => w.code), now.deal.careful], ["CHECK THE COMPS", ["LOW_CONFIDENCE"], undefined]);
  assert.deepEqual([now.deal.arv, now.deal.profit, now.deal.maxAllowableOffer], [weak.deal.arv, weak.deal.profit, weak.deal.maxAllowableOffer]);
  assert.match(now.deal.decidingFactor, /^The numbers work at this price: asking is \$[\d,]+ under the max offer, and the deal survives resale -10% with rehab \+20%\. Check the comps before you offer: there are only 3 comparable sales\.$/);
  assert.doesNotMatch(JSON.stringify([now.deal, now.narrative]), /accuracy|tested against|in this area yet|low end/);
  assert.equal(verdictToday(JSON.stringify({ report: oldWeak })), "CHECK THE COMPS");

  // What is not the old rule's is left alone: a TIGHT, a PASS, today's own verdicts, a resale typed above the fully renovated value.
  const pass = run(town(12), 900_000);
  assert.equal(regated(pass), pass);
  assert.equal(regated(go), go);
  const today = withGate(evaluate({ subject: SUBJECT, sales: town(3), asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 }, careful: true }));
  assert.equal(regated(today), today);
  const typed = withReasons(go, [UNTESTED, { code: "RESALE_ABOVE_FULL", message: "The resale you typed is above the fully renovated value.", clears: "A resale at or under it." }]);
  assert.equal(regated(typed), typed);
  // A payload that does not read has no verdict to give; one with no report (no sold prices) is not this function's.
  assert.deepEqual([verdictToday("not json"), verdictToday("{}"), verdictToday(JSON.stringify({ noSales: { base: {} } }))], [null, null, null]);
});

test("a Low result is never green, whatever verdict stands beside it: a resale typed above the fully renovated value on weak comps (the review's P2)", () => {
  const weak = withGate(evaluate({ subject: SUBJECT, sales: town(3), asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 }, careful: true }));
  const solid = withGate(evaluate({ subject: SUBJECT, sales: town(12), asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 }, careful: true }));
  for (const [name, report] of [["weak", weak], ["solid", solid]] as const) {
    const s = studioBase(report);
    assert.ok(s.editable, name);
    if (!s.editable) return;
    const full = report.deal.fullyRenovated!;
    const live = liveNumbers(s.rehab, full * 1.2, s.inputs);
    assert.equal(live.deal.verdict, "GO", `${name}: the numbers alone`);
    const shown = liveReport(report, live.deal, { demo: false, scope: { resaleChoice: "mine" } }).deal;
    assert.equal(shown.verdict, "CHECK FIRST", name);
    const codes = shown.withheld?.map((r) => r.code);
    const standing = dealStanding({ ...shown, targetProfit: DEFAULT_DEAL_TERMS.targetProfit });
    if (name === "weak") {
      // The probe: [LOW_CONFIDENCE, RESALE_ABOVE_FULL] and CHECK FIRST. It was green "Makes the target"; it is amber, "check the comps".
      assert.deepEqual(codes, ["LOW_CONFIDENCE", "RESALE_ABOVE_FULL"]);
      assert.equal(standing, "comps");
    } else {
      // Solid comps and a typed resale above the fully renovated value: amber too, "check first", never green beside CHECK FIRST.
      assert.deepEqual(codes, ["RESALE_ABOVE_FULL"]);
      assert.equal(standing, "check");
    }
    assert.equal(toneOf(standing), "thin", name);
    // The line under the verdict says the same, from the same deal.
    const words = dealSentences({ price: shown.purchasePrice, analysedPrice: shown.purchasePrice, priceKind: "asking", maxOffer: shown.maxAllowableOffer, target: DEFAULT_DEAL_TERMS.targetProfit, targetIsYours: false, rehabWithReserve: shown.rehabWithReserve, resale: shown.arv, months: 6, profit: shown.profit, downside: shown.worstCaseProfit, demo: false, untested: true, verdict: shown.verdict, withheld: shown.withheld, resaleKind: "mine" });
    assert.ok(words.length > 2, name);
  }
  // A card that keeps only the saved verdict: CHECK FIRST (a deal saved before 28 November) is amber, never "On target".
  assert.equal(dealStanding({ profit: 90_000, purchasePrice: 200_000, maxAllowableOffer: 260_000, holdsOnDownside: true, verdict: "CHECK FIRST" }), "check");
  assert.deepEqual([toneWords("check", false), TONE_SHORT.check], ["Makes the target: check first", "Check first"]);
});

test("a deal saved before 28 November (on the fully renovated value) is not lifted to today's verdict: it keeps CHECK FIRST and says to analyse again (the review's P3)", () => {
  const run = (sales: Sale[]) => evaluate({ subject: SUBJECT, sales, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 } });
  const UNTESTED = { code: "AREA_UNTESTED" as const, message: "RenoFlip's resale estimate has not been tested against real completed flips in this area yet.", clears: "The area's accuracy test." };
  for (const [name, sales, alsoLow] of [["solid", town(12), false], ["weak", town(3), true]] as const) {
    const now = run(sales);
    // As a deal was saved between 26 and 28 November: no resaleBasis (its arv was the fully renovated value), CHECK FIRST.
    const { resaleBasis: _b, fullyRenovated: _f, ...older } = now.deal;
    void _b;
    void _f;
    const stored = withReasons({ ...now, deal: older }, [UNTESTED, ...(alsoLow ? gateReasons(now) : [])]);
    assert.equal(stored.deal.verdict, "CHECK FIRST", name);
    const read = regated(JSON.parse(JSON.stringify(stored)) as Report);
    assert.equal(read.deal.verdict, "CHECK FIRST", `${name}: kept as saved`);
    assert.deepEqual(read.deal.withheld?.map((r) => r.code), alsoLow ? ["LOW_CONFIDENCE", "SAVED_BEFORE"] : ["SAVED_BEFORE"], name);
    assert.match(read.deal.decidingFactor, alsoLow ? /^The numbers work at this price: asking is \$[\d,]+ under the max offer, and the deal survives resale -10% with rehab \+20%\. Worked out before 28 November, on the fully renovated value; analyse the house again for today's rule\. Check the comps before you offer: there are only 3 comparable sales\.$/ : /^The numbers work at this price: asking is \$[\d,]+ under the max offer, and the deal survives resale -10% with rehab \+20%\. Worked out before 28 November, on the fully renovated value; analyse the house again for today's rule\.$/, name);
    // Deal Studio at its own inputs says the same, and stays CHECK FIRST whatever price is tried.
    const s = studioBase(read);
    if (s.editable) {
      const live = liveReport(read, liveNumbers(s.rehab, s.resale, s.inputs).deal, { demo: false });
      assert.deepEqual([live.deal.verdict, live.deal.decidingFactor], [read.deal.verdict, read.deal.decidingFactor], name);
      assert.equal(liveReport(read, liveNumbers(s.rehab, s.resale, { ...s.inputs, purchase: 1_000 }).deal, { demo: false }).deal.verdict, "CHECK FIRST", name);
    }
    assert.equal(read.narrative[0], `VERDICT: CHECK FIRST. ${read.deal.decidingFactor}`);
    assert.doesNotMatch(JSON.stringify([read.deal, read.narrative]), /accuracy|tested against|in this area yet/, name);
    assert.deepEqual([read.deal.arv, read.deal.profit, read.deal.maxAllowableOffer], [now.deal.arv, now.deal.profit, now.deal.maxAllowableOffer], name);
    assert.equal(verdictToday(JSON.stringify({ report: stored })), "CHECK FIRST", name);
    // Its card is amber either way: "check the comps" where they are weak, "check first" where they are not.
    assert.equal(dealStanding({ ...read.deal, targetProfit: DEFAULT_DEAL_TERMS.targetProfit }), alsoLow ? "comps" : "check", name);
    // Reading it twice changes nothing more.
    assert.deepEqual(regated(read), read, name);
  }
});

test("a scenario's CHECK FIRST reads by today's rule: kept for a typed resale above the fully renovated value or a deal saved before 28 November, else GO or CHECK THE COMPS", () => {
  const run = (sales: Sale[]) => evaluate({ subject: SUBJECT, sales, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 } });
  const scenario = (over: Record<string, unknown> = {}) => ({ v: 2, inputs: {}, snapshot: { verdict: "CHECK FIRST" }, savedAt: "2026-11-27T10:00:00Z", ...over });
  const solid = run(town(12));
  const weak = run(town(3));
  // The old rule's CHECK FIRST (no reason the snapshot kept): today's verdict, by the deal's own comparable sales.
  assert.deepEqual(scenarioVerdictToday({ report: solid, scenario: scenario() } as unknown as DealPayload), { verdict: "GO", why: null });
  assert.deepEqual(scenarioVerdictToday({ report: weak, scenario: scenario() } as unknown as DealPayload), { verdict: "CHECK THE COMPS", why: null });
  // A resale the person typed above the fully renovated value: CHECK FIRST, and that is why.
  const typed = scenario({ advisor: { resale: { basis: "mine", value: solid.deal.fullyRenovated! * 1.3 } } });
  assert.deepEqual(scenarioVerdictToday({ report: solid, scenario: typed } as unknown as DealPayload), { verdict: "CHECK FIRST", why: "resale-above-full" });
  // Any other verdict is the snapshot's own; a payload with no report gives no reason.
  assert.deepEqual(scenarioVerdictToday({ report: solid, scenario: scenario({ snapshot: { verdict: "TIGHT" } }) } as unknown as DealPayload), { verdict: "TIGHT", why: null });
  assert.deepEqual(scenarioVerdictToday({ scenario: scenario() } as unknown as DealPayload), { verdict: "CHECK FIRST", why: null });
  assert.deepEqual(scenarioVerdictToday(null), { verdict: null, why: null });
});

test("My numbers' money model: a Low result's low end feeds the itemised solver, Deal Studio works from it, and the save's recompute uses the deal's own kind of terms", () => {
  const money = termsFromMoney(TYPICAL_MONEY, { months: 6, house: { washington: true, asOf: ASOF }, from: "typical" });
  const run = (sales: Sale[], askingPrice = 150_000) => evaluate({ subject: SUBJECT, sales, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, ...money, askingPrice }, careful: true });
  const weak = run(town(3));
  assert.ok(weak.deal.lines, "worked out line by line");
  assert.equal(weak.arv.confidence, "LOW");
  // The resale the solver works from is the low end of the range, never the middle.
  assert.equal(weak.deal.arv, weak.arv.low);
  assert.ok(weak.arv.low < weak.arv.point);
  const fromLow = evaluateDeal(weak.arv.low, { ...weak.deal.terms!, askingPrice: 150_000 });
  const fromMiddle = evaluateDeal(weak.arv.point, { ...weak.deal.terms!, askingPrice: 150_000 });
  assert.deepEqual([weak.deal.maxAllowableOffer, weak.deal.profit], [fromLow.maxAllowableOffer, fromLow.profit]);
  assert.ok(weak.deal.maxAllowableOffer < fromMiddle.maxAllowableOffer);
  const gated = withGate(weak);
  assert.equal(gated.deal.verdict, "CHECK THE COMPS");
  // Deal Studio opens on the low end and reproduces the itemised deal; a live deal there is never a GO.
  const s = studioBase(gated);
  assert.ok(s.editable);
  if (s.editable) {
    assert.equal(s.resale, weak.arv.low);
    const live = liveNumbers(s.rehab, s.resale, s.inputs);
    assert.ok(Math.abs(live.deal.profit - gated.deal.profit) <= 1 && Math.abs(live.deal.maxAllowableOffer - gated.deal.maxAllowableOffer) <= 1);
    assert.notEqual(liveReport(gated, liveNumbers(s.rehab, s.resale, { ...s.inputs, purchase: 1_000 }).deal, { demo: false }).deal.verdict, "GO");
  }
  // The save's recompute: an itemised deal holds together on its own terms; altered, it does not. An old six-number
  // deal holds together on its six numbers.
  const carried = (r: Report) => JSON.parse(JSON.stringify(r)) as Report;
  assert.equal(dealHoldsTogether(carried(gated).deal), true);
  assert.equal(dealHoldsTogether({ ...carried(gated).deal, profit: gated.deal.profit + 5 }), false);
  assert.equal(dealHoldsTogether({ ...carried(gated).deal, verdict: "GO", profit: -1 }), false);
  const sixNumbers = evaluate({ subject: SUBJECT, sales: town(12), asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 } });
  assert.equal(sixNumbers.deal.lines, undefined);
  assert.equal(dealHoldsTogether(carried(sixNumbers).deal), true);
  // Treated as the other kind (its itemised terms stripped), the itemised deal does not reproduce: the kind is the deal's own.
  const { money: _m, house: _h, moneyFrom: _f, monthsRule: _r, ...rough } = gated.deal.terms!;
  void _m;
  void _h;
  void _f;
  void _r;
  assert.equal(dealHoldsTogether({ ...carried(gated).deal, terms: rough as typeof gated.deal.terms }), false);
});
