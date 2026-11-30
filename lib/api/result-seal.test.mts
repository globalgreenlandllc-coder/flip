import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, REAL_SALES_CONFIG, REAL_SALES_TIERS, evaluate, withGate } from "../engine/index.ts";
import type { PropertyFacts, Report, Sale } from "../engine/index.ts";
import { resultDigest, resultSealed, sealResult } from "./result-seal.ts";
import { NOT_SAVED, dealHoldsTogether, reportToStore, scenarioVerdictToday, verdictToday } from "../deals.ts";
import { liveNumbers, liveReport, studioBase, type StudioInputs } from "../engine/studio.ts";
import { dealStanding } from "../engine/deal-line.ts";
import { scenarioFor } from "./scenario.ts";

const ASOF = "2026-11-10";
const MILE = 1 / 69.0;
const SUBJECT: PropertyFacts = { id: "subject", lat: 47.1, lng: -122.3, submarket: "98000", sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null, condition: "dated" };
const daysBefore = (days: number) => new Date(Date.parse(`${ASOF}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
const sold = (n: number, over: Partial<Sale> = {}): Sale => ({ id: `sale-${n}`, address: `${100 + n} Sample St, Fixture Falls, WA 98000`, lat: SUBJECT.lat + (0.2 + (n % 5) * 0.05) * MILE, lng: SUBJECT.lng, submarket: "98000", sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null, condition: "unknown", price: 520_000 + (n % 4) * 5_000, saleDate: daysBefore(30 + n * 9), ...over });
const town = (count: number) => Array.from({ length: count }, (_, i) => sold(i));
/** A result as the analysis sends it on real sold prices: worked the careful way, through the gate. */
const analysed = (sales: Sale[], askingPrice = 150_000): Report => withGate(evaluate({ subject: SUBJECT, sales, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice }, careful: true }));
/** As the browser carries it: through JSON both ways. */
const carried = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const KEY = "a".repeat(64);
const OTHER_KEY = "b".repeat(64);
const SAVE = (report: Report, sealed: boolean) => reportToStore(carried(report), { real: true, sealed });

test("the seal: made for one person on one result, and it holds through the browser and back", () => {
  const r = analysed(town(12));
  const seal = sealResult(KEY, "ann", r)!;
  assert.match(seal, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(resultSealed([KEY], "ann", carried(r), seal), true);
  // Not someone else's, not under another key, not a seal that is not one.
  assert.equal(resultSealed([KEY], "bob", carried(r), seal), false);
  assert.equal(resultSealed([OTHER_KEY], "ann", carried(r), seal), false);
  assert.equal(resultSealed([OTHER_KEY, KEY], "ann", carried(r), seal), true, "a key read again is tried as well");
  for (const bad of [undefined, null, "", "x".repeat(43), 7, seal.slice(1)]) assert.equal(resultSealed([KEY], "ann", r, bad), false, String(bad));
});

test("the seal covers what the verdict rests on: any comparable sale, the value, the confidence, the deal's basis", () => {
  const r = analysed(town(12));
  const seal = sealResult(KEY, "ann", r)!;
  const changed: [string, Report][] = [
    ["a sale's price", { ...r, arv: { ...r.arv, comps: r.arv.comps.map((c, i) => (i === 0 ? { ...c, sale: { ...c.sale, price: c.sale.price + 1 } } : c)) } }],
    ["a sale's adjusted price", { ...r, arv: { ...r.arv, comps: r.arv.comps.map((c, i) => (i === 0 ? { ...c, adjustedPrice: c.adjustedPrice + 1 } : c)) } }],
    ["a sale more", { ...r, arv: { ...r.arv, comps: [...r.arv.comps, { ...r.arv.comps[0], sale: { ...r.arv.comps[0].sale, id: "new" } }] } }],
    ["the confidence", { ...r, arv: { ...r.arv, confidence: "HIGH" } }],
    ["the value", { ...r, arv: { ...r.arv, point: r.arv.point + 1 } }],
    ["the deal's resale", { ...r, deal: { ...r.deal, arv: r.deal.arv + 1 } }],
    ["the price", { ...r, deal: { ...r.deal, purchasePrice: r.deal.purchasePrice - 1 } }],
    ["the terms", { ...r, deal: { ...r.deal, terms: { ...r.deal.terms!, targetProfit: 1 } } }],
  ];
  for (const [what, report] of changed) assert.equal(resultSealed([KEY], "ann", report, seal), false, what);
  // What the seal does not cover (the words, the narrative) may differ without breaking it.
  assert.equal(resultSealed([KEY], "ann", { ...r, narrative: ["x"], deal: { ...r.deal, decidingFactor: "y" } }, seal), true);
  assert.equal(resultDigest({} as Report), null);
});

test("what is stored: the deal must hold together, and a GO on real sold prices needs solid comps AND this person's seal (the review's P1c–P1f)", () => {
  const solid = analysed(town(12));
  assert.equal(solid.deal.verdict, "GO");
  assert.equal(dealHoldsTogether(carried(solid).deal), true);
  // Sealed and solid: the GO is stored.
  const kept = SAVE(solid, true);
  assert.ok(kept.ok);
  if (kept.ok) assert.equal(kept.report.deal.verdict, "GO");
  // P1d: five made-up comps that agree with each other, unsealed (the server never read them): never a GO.
  const madeUp = SAVE(solid, false);
  assert.ok(madeUp.ok);
  if (madeUp.ok) assert.equal(madeUp.report.deal.verdict, "CHECK THE COMPS");
  // P1f: a real PASS with only its verdict changed to GO: refused, the numbers do not add up.
  const pass = analysed(town(12), 900_000);
  assert.equal(pass.deal.verdict, "PASS");
  assert.ok(pass.deal.profit < 0);
  assert.deepEqual(SAVE({ ...pass, deal: { ...pass.deal, verdict: "GO" } }, true), { ok: false, error: NOT_SAVED });
  // P1e: Medium comps with the profit and the offer set to $9,999,999: refused.
  assert.deepEqual(SAVE({ ...solid, deal: { ...solid.deal, profit: 9_999_999, maxAllowableOffer: 9_999_999 } }, true), { ok: false, error: NOT_SAVED });
  // …and one figure a dollar out is still the engine's; two dollars is not.
  assert.equal(SAVE({ ...solid, deal: { ...solid.deal, profit: solid.deal.profit + 0.9 } }, true).ok, true);
  assert.equal(SAVE({ ...solid, deal: { ...solid.deal, profit: solid.deal.profit + 2 } }, true).ok, false);
  // P1c: a Low result with one comp sent twice under a new id and the confidence set to MEDIUM: not a GO (the same
  // address twice is not two sales), and its seal would not check out either.
  const weak = analysed(town(4), 150_000);
  const raw = evaluate({ subject: SUBJECT, sales: town(4), asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 }, careful: true });
  assert.equal(weak.deal.verdict, "CHECK THE COMPS");
  const padded: Report = { ...raw, arv: { ...raw.arv, confidence: "MEDIUM", lowBecause: [], comps: [...raw.arv.comps, { ...raw.arv.comps[0], sale: { ...raw.arv.comps[0].sale, id: "sale-copy" } }] } };
  for (const sealed of [true, false]) {
    const stored = SAVE(padded, sealed);
    assert.ok(stored.ok);
    if (stored.ok) assert.notEqual(stored.report.deal.verdict, "GO", `sealed: ${sealed}`);
  }
  assert.equal(resultSealed([KEY], "ann", padded, sealResult(KEY, "ann", raw)), false);
  // A demo is stored as it is, but its deal must hold together too.
  assert.equal(reportToStore(carried(solid), { real: false, sealed: false }).ok, true);
  assert.equal(reportToStore(carried({ ...solid, deal: { ...solid.deal, profit: 1 } }), { real: false, sealed: false }).ok, false);
  // A deal that keeps no terms, or a report with no deal: refused, never an error.
  const { terms: _t, ...noTerms } = solid.deal;
  void _t;
  assert.equal(SAVE({ ...solid, deal: noTerms as Report["deal"] }, true).ok, false);
  for (const odd of [{}, { deal: {} }, { deal: { verdict: "GO" } }, null]) assert.doesNotThrow(() => reportToStore(odd as unknown as Report, { real: true, sealed: true }));
});

/** A stored report worked again as Deal Studio works it (components/report/studio.tsx): its verdict at these inputs. */
function studioAt(stored: Report, change: (x: StudioInputs) => StudioInputs = (x) => x) {
  const base = studioBase(stored);
  assert.ok(base.editable);
  if (!base.editable) throw new Error("not editable");
  const live = liveNumbers(base.rehab, base.resale, change(base.inputs), stored.deal.purchasePrice);
  return { base, deal: liveReport(stored, live.deal, { demo: false }).deal };
}
const NOW = new Date("2026-11-30T12:00:00Z");
const stored = (report: Report, sealed: boolean): Report => {
  const kept = SAVE(report, sealed);
  if (!kept.ok) throw new Error(kept.error);
  return carried(kept.report);
};

test("a result saved without its seal is never a GO again: not on the deal page, in Deal Studio, in a kept scenario or on Home (the review's probes B and D)", () => {
  const solid = analysed(town(12));
  assert.equal(solid.deal.verdict, "GO");
  assert.equal(solid.arv.confidence, "MEDIUM");
  // Sealed: stored as GO, unmarked, and a GO in Deal Studio at its own inputs (the mark is what decides, below).
  const sealedOne = stored(solid, true);
  assert.equal(sealedOne.deal.verdict, "GO");
  assert.equal(sealedOne.arv.unconfirmed, undefined);
  assert.equal(studioAt(sealedOne).deal.verdict, "GO");

  // Probe B: the same Medium GO saved unsealed. Stored as CHECK THE COMPS and marked; worked again, never a GO.
  const b = stored(solid, false);
  assert.equal(b.deal.verdict, "CHECK THE COMPS");
  assert.equal(b.arv.unconfirmed, "seal");
  assert.deepEqual(b.deal.withheld?.map((r) => r.code), ["NOT_SEALED"]);
  assert.match(b.deal.decidingFactor, /Check the comps before you offer: this result could not be checked against the analysis RenoFlip ran when it was saved/);
  const atOwn = studioAt(b);
  assert.equal(atOwn.deal.verdict, "CHECK THE COMPS", "Deal Studio at the deal's own inputs");
  assert.deepEqual(atOwn.deal.withheld?.map((r) => r.code), ["NOT_SEALED"], "the reason once, not twice");
  assert.equal(dealStanding(atOwn.deal), "comps");
  const cheaper = (x: StudioInputs) => ({ ...x, purchase: 100_000 });
  assert.equal(studioAt(b, cheaper).deal.verdict, "CHECK THE COMPS", "Deal Studio at a lower price");
  // A scenario kept with it (worked on the server from the stored report): its snapshot, which Home and the export read.
  const kept = scenarioFor(b, cheaper(atOwn.base.inputs), { demo: false, now: NOW });
  assert.ok(kept.ok && kept.scenario);
  if (kept.ok && kept.scenario) assert.equal(kept.scenario.snapshot.verdict, "CHECK THE COMPS");
  // The list's and Home's verdict today, and an old scenario's CHECK FIRST read by today's rule.
  assert.equal(verdictToday(JSON.stringify({ report: b })), "CHECK THE COMPS");
  assert.deepEqual(scenarioVerdictToday({ report: b, scenario: { snapshot: { verdict: "CHECK FIRST" } } } as never), { verdict: "CHECK THE COMPS", why: null });

  // Probe D: a result that says CHECK THE COMPS with a MEDIUM claim, sent unsealed. It is seal-checked like any other,
  // stored marked, and never a GO when worked again.
  const d = stored({ ...solid, deal: { ...solid.deal, verdict: "CHECK THE COMPS" } }, false);
  assert.equal(d.deal.verdict, "CHECK THE COMPS");
  assert.equal(d.arv.unconfirmed, "seal");
  assert.equal(studioAt(d).deal.verdict, "CHECK THE COMPS");
  assert.equal(studioAt(d, cheaper).deal.verdict, "CHECK THE COMPS");
  const keptD = scenarioFor(d, cheaper(studioAt(d).base.inputs), { demo: false, now: NOW });
  assert.ok(keptD.ok && keptD.scenario);
  if (keptD.ok && keptD.scenario) assert.equal(keptD.scenario.snapshot.verdict, "CHECK THE COMPS");

  // Whatever the verdict: a Medium PASS saved unsealed is marked too, and a lower price in Deal Studio is no GO.
  const pass = stored(analysed(town(12), 900_000), false);
  assert.equal(pass.deal.verdict, "PASS");
  assert.equal(pass.arv.unconfirmed, "seal");
  assert.equal(studioAt(pass, cheaper).deal.verdict, "CHECK THE COMPS");

  // Sealed, but not solid by its own figures (one sale sent twice under a new id): marked "comps", the same way.
  const raw = evaluate({ subject: SUBJECT, sales: town(12), asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS, deal: { ...DEFAULT_DEAL_TERMS, askingPrice: 150_000 }, careful: true });
  const twice = stored({ ...raw, arv: { ...raw.arv, comps: [...raw.arv.comps, { ...raw.arv.comps[0], sale: { ...raw.arv.comps[0].sale, id: "sale-copy" } }] } }, true);
  assert.equal(twice.arv.unconfirmed, "comps");
  assert.notEqual(twice.deal.verdict, "GO");
  assert.notEqual(studioAt(twice, cheaper).deal.verdict, "GO");

  // A mark the browser sends is never the one kept: worked out on the server every time.
  assert.equal(stored({ ...solid, arv: { ...solid.arv, unconfirmed: "x" as never } }, false).arv.unconfirmed, "seal");
  assert.equal(stored({ ...solid, arv: { ...solid.arv, unconfirmed: "seal" } }, true).arv.unconfirmed, undefined);
  // A Low result is not marked: it is never a GO anyway, by its own reasons.
  const weak = stored(analysed(town(4)), false);
  assert.equal(weak.arv.confidence, "LOW");
  assert.equal(weak.arv.unconfirmed, undefined);
  assert.notEqual(studioAt(weak, cheaper).deal.verdict, "GO");
});
