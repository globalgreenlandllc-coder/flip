import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_TERMS, HEATS, REAL_SALES_CONFIG, REAL_SALES_TIERS, REPAIR_CONDITION, byPromise, gateReasons, heatOf, heatShown, screenListing, screenLowWords } from "./index.ts";
import type { PropertyFacts, Report, Sale, ScreenResult } from "./index.ts";
import { carefulResale, weakComps } from "./confidence.ts";
import { screenStanding } from "./deal-line.ts";

const ASOF = "2026-11-10";
const MILE = 1 / 69.0;
const HOME: PropertyFacts = { id: "home", lat: 47.1, lng: -122.3, submarket: "98000", sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null, condition: "dated" };
const daysBefore = (days: number) => new Date(Date.parse(`${ASOF}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
const sale = (n: number, price = 520_000): Sale => ({ id: `s${n}`, address: `${100 + n} Sample St`, lat: HOME.lat + (0.1 + (n % 5) * 0.05) * MILE, lng: HOME.lng, submarket: "98000", sqft: 1_800, lotSqft: 7_200, beds: 3, baths: 2, yearBuilt: 1984, garage: null, condition: "unknown", price, saleDate: daysBefore(30 + n * 9) });
const TOWN = Array.from({ length: 12 }, (_, i) => sale(i));
const terms = { ...DEFAULT_DEAL_TERMS, targetProfit: 60_000 };
const screen = (askingPrice: number, over: Partial<PropertyFacts> = {}, sales = TOWN) =>
  screenListing({ subject: { ...HOME, ...over }, askingPrice, sales, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS.slice(0, 3), terms });

test("a repair level stands for the full analysis's own rates for a house in that condition", () => {
  assert.deepEqual(REPAIR_CONDITION, { light: "average", medium: "dated", heavy: "distressed" });
  for (const [level, [low, likely, high]] of [["light", [18, 25, 35]], ["medium", [30, 42, 60]], ["heavy", [55, 75, 100]]] as const) {
    const r = screen(250_000, { condition: REPAIR_CONDITION[level] });
    assert.deepEqual(r.rehab, { low: low * 1_800, likely: likely * 1_800, high: high * 1_800 }, level);
  }
});

test("hot is the target reached at the asking price; warm is some profit short of it; cold is none", () => {
  const atTarget = screen(100_000);
  const offer = Math.floor(atTarget.maxOffer!);
  // At the most that can be paid for the target, it is reached; a thousand dollars more, and it is not.
  const hot = screen(offer);
  const warm = screen(offer + 1_000);
  assert.equal(hot.heat, "hot");
  assert.ok(hot.profit! >= 60_000 && hot.profit! < 60_100, `${hot.profit}`);
  assert.equal(warm.heat, "warm");
  assert.ok(warm.profit! > 0 && warm.profit! < 60_000);
  const cold = screen(600_000);
  assert.equal(cold.heat, "cold");
  assert.ok(cold.profit! <= 0);
  // The most that can be paid does not depend on what is asked.
  assert.equal(Math.round(warm.maxOffer!), Math.round(hot.maxOffer!));
  // The worst case is worse than the base.
  assert.ok(hot.worstCaseProfit! < hot.profit!);
});

test("with nothing sold near it a home cannot be valued, and says so instead of guessing", () => {
  const r = screen(250_000, {}, []);
  assert.deepEqual([r.heat, r.arv, r.profit, r.maxOffer, r.worstCaseProfit], ["unknown", null, null, null, null]);
  const far = screen(250_000, { lat: HOME.lat + 5 * MILE });
  assert.equal(far.heat, "unknown");
});

test("the value is what homes like it sold for around it, and says how sure it is", () => {
  const r = screen(250_000);
  assert.ok(r.arv && r.arv.point > 500_000 && r.arv.point < 540_000, `${r.arv?.point}`);
  assert.equal(r.arv!.confidence, "MEDIUM", "never HIGH on sales of unknown condition");
  assert.deepEqual([r.arv!.comps, r.arv!.radiusMiles], [8, 0.5]);
  const few = screen(250_000, {}, TOWN.slice(0, 3));
  assert.deepEqual([few.arv!.confidence, few.arv!.lowBecause], ["LOW", ["few"]]);
});

test("the most promising first: hot, warm, cold, then what could not be valued, and within each the most profit first", () => {
  const home = (heat: ScreenResult["heat"], profit: number | null) => ({ screen: { heat, profit } as ScreenResult, name: `${heat} ${profit}` });
  const sorted = [home("cold", -5), home("unknown", null), home("hot", 70), home("warm", 10), home("hot", 90), home("warm", 40), home("cold", -50)].sort(byPromise);
  assert.deepEqual(sorted.map((h) => h.name), ["hot 90", "hot 70", "warm 40", "warm 10", "cold -5", "cold -50", "unknown null"]);
});

test("hot is the target reached to the dollar: a profit equal to the target is hot, a cent less is warm, nothing is cold", () => {
  assert.equal(heatOf(60_000, 60_000), "hot");
  assert.equal(heatOf(59_999.99, 60_000), "warm");
  assert.equal(heatOf(0.01, 60_000), "warm");
  assert.equal(heatOf(0, 60_000), "cold");
  assert.equal(heatOf(-5, 60_000), "cold");
});

test("asked for, a screen lists the sales its value was drawn from; a whole area's first look does not", () => {
  const listed = screenListing({ subject: HOME, askingPrice: 250_000, sales: TOWN, asOf: ASOF, config: REAL_SALES_CONFIG, tiers: REAL_SALES_TIERS.slice(0, 3), terms, withComps: true });
  assert.equal(listed.comps?.length, listed.arv?.comps);
  assert.ok(listed.comps!.every((c) => c.address && c.price > 0 && /^\d{4}-\d{2}-\d{2}$/.test(c.saleDate) && c.distanceMiles <= 0.5 && c.adjustedPrice > 0));
  assert.equal(screen(250_000).comps, undefined);
});

// ── Weak comparable sales: "Check the comps", never hot (2026-11-30, the owner's decision) ───────────────────────────

/** Three sales a quarter of a mile off, all high: a value from them is Low ("few"), and its low end still leaves a profit. */
const THREE_HIGH = [sale(0, 700_000), sale(1, 720_000), sale(2, 745_000)];

test("a home whose target is reached only on weak comparable sales is 'check', never hot: worked from the low end, the reason kept", () => {
  const r = screen(400_000, {}, THREE_HIGH);
  assert.equal(r.arv!.confidence, "LOW");
  assert.deepEqual(r.arv!.lowBecause, ["few"]);
  assert.equal(r.careful, true, "worked from the low end of the range");
  assert.ok(r.profit! >= 60_000, `the low end still reaches the target: ${r.profit}`);
  assert.equal(r.heat, "check");
  assert.equal(typeof r.arv!.spreadPct, "number", "how far apart the sales lie is kept, for the reason");
  assert.deepEqual(screenLowWords(r.arv), ["only 3 comparable sales"]);
  // Its colour says the same: amber "Check the comps", never green.
  assert.equal(screenStanding(r, 400_000, 60_000), "comps");
  // Short of the target on weak sales: warm, as on solid ones; no profit: cold.
  assert.equal(screen(r.maxOffer! + 20_000, {}, THREE_HIGH).heat, "warm");
  assert.equal(screen(900_000, {}, THREE_HIGH).heat, "cold");
  // The same home on solid sales, at a price that reaches the target, is hot.
  assert.equal(screen(100_000).heat, "hot");
});

test("one rule for weak comparable sales: the result's CHECK THE COMPS (gate), the low end it is worked from, and Find deals' 'check'", () => {
  const arv = (confidence: string) => ({ confidence, comps: [], spreadPct: 0.3, criteriaUsed: { radiusMiles: 1, months: 12 }, lowBecause: confidence === "LOW" ? ["few"] : [], low: 400_000 });
  for (const confidence of ["HIGH", "MEDIUM", "LOW", "own", undefined]) {
    const a = arv(confidence as string);
    const report = { deal: { verdict: "GO", resaleBasis: "comps" }, arv: a } as unknown as Report;
    const gated = gateReasons(report).some((r) => r.code === "LOW_CONFIDENCE");
    assert.equal(weakComps(a), confidence === "LOW", String(confidence));
    assert.equal(gated, weakComps(a), `the gate says weak on ${confidence} exactly where the rule does`);
    assert.equal(heatOf(70_000, 60_000, weakComps(a)), weakComps(a) ? "check" : "hot", String(confidence));
    assert.equal(heatShown({ heat: "hot", arv: a }), weakComps(a) ? "check" : "hot", String(confidence));
    assert.equal(carefulResale(a as never, 500_000) !== null, weakComps(a), String(confidence));
  }
});

test("a screen kept or sent before the rule reads by it: hot on weak sales is 'check'; an unknown heat, or none, is 'unknown'; nothing throws", () => {
  // As kept before 2026-11-30: no spreadPct, no target, heat "hot" on a Low value.
  const old = { heat: "hot", arv: { point: 720_000, low: 705_000, high: 740_000, confidence: "LOW", lowBecause: ["few", "apart"], comps: 3, radiusMiles: 1, months: 12 }, rehab: { low: 0, likely: 0, high: 0 }, profit: 90_000, worstCaseProfit: 20_000, maxOffer: 450_000, careful: true };
  assert.equal(heatShown(old), "check");
  assert.deepEqual(screenLowWords(old.arv as never), ["only 3 comparable sales", "comparable sales are far apart in price"]);
  assert.equal(heatShown({ ...old, arv: { ...old.arv, confidence: "MEDIUM" } }), "hot");
  assert.equal(heatShown({ heat: "check", arv: null }), "check");
  for (const odd of [null, undefined, {}, { heat: "boiling" }, { heat: 3 }, { heat: "hot", arv: null }, { heat: "hot", arv: "LOW" }]) {
    assert.doesNotThrow(() => heatShown(odd as never));
  }
  assert.equal(heatShown(null), "unknown");
  assert.equal(heatShown({ heat: "boiling" }), "unknown");
  assert.equal(heatShown({ heat: "hot", arv: null }), "hot");
  // Reasons this code does not know, or none, say nothing; a value that is not Low has no reason to be checked.
  assert.deepEqual(screenLowWords({ confidence: "LOW", comps: 2, radiusMiles: 1, months: 12, lowBecause: ["mystery", 4] }), []);
  assert.deepEqual(screenLowWords({ confidence: "LOW", comps: 2, radiusMiles: 1, months: 12 }), []);
  assert.deepEqual(screenLowWords({ confidence: "MEDIUM", comps: 6, radiusMiles: 1, months: 12, lowBecause: ["few"] }), []);
  assert.deepEqual(screenLowWords(null), []);
  assert.deepEqual(screenLowWords({ confidence: "LOW", comps: 9, spreadPct: 0.382, radiusMiles: 2.5, months: 18, lowBecause: ["apart", "wide"] }), ["comparable sales are 38% apart in price", "comparable sales looked for as far as 2.5 miles away and 18 months back"]);
});

test("the most promising first: hot, then the ones to check the comps of, warm, cold, unknown; a kept 'hot' on weak sales sorts as 'check'", () => {
  const home = (heat: string, profit: number | null, confidence = "MEDIUM") => ({ screen: { heat, profit, arv: profit === null ? null : { confidence } } as unknown as ScreenResult, name: `${heat}${confidence === "LOW" ? "-low" : ""} ${profit}` });
  const sorted = [home("warm", 40), home("check", 95, "LOW"), home("hot", 70), home("unknown", null), home("hot", 120, "LOW"), home("cold", -5), home("hot", 90)].sort(byPromise);
  assert.deepEqual(sorted.map((h) => h.name), ["hot 90", "hot 70", "hot-low 120", "check-low 95", "warm 40", "cold -5", "unknown null"]);
  assert.deepEqual(HEATS, ["hot", "check", "warm", "cold", "unknown"]);
});
