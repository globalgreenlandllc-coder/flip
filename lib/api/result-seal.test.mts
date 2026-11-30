import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, REAL_SALES_CONFIG, REAL_SALES_TIERS, evaluate, withGate } from "../engine/index.ts";
import type { PropertyFacts, Report, Sale } from "../engine/index.ts";
import { resultDigest, resultSealed, sealResult } from "./result-seal.ts";
import { NOT_SAVED, dealHoldsTogether, reportToStore } from "../deals.ts";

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
