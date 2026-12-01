import { test } from "node:test";
import assert from "node:assert/strict";
import { MOST_ROOM, offerAdvice, offerLine, openWords, type OfferSignals } from "./offer-advice.ts";

/** A home asking $845,000, Most to pay $951,370, with nothing that says the seller may take less. */
const base: OfferSignals = {
  asking: 845_000,
  maxOffer: 951_370.4,
  daysOnMarket: 20,
  listingType: "Standard",
  areaDays: { homes: 12, median: 34 },
  relisted: 0,
  value: { arv: 1_279_278, repair: 91_890 },
  trend: { zip: "98296", change: -0.01, sales: 60, clear: false },
};
const codes = (s: OfferSignals) => offerAdvice(s)?.reasons.map((r) => r.code);

test("with nothing that says the seller may take less: 2% under asking, rounded down to the thousand, nothing unknown", () => {
  const a = offerAdvice(base)!;
  assert.equal(a.open, 828_000);
  assert.deepEqual(codes(base), ["room"]);
  assert.deepEqual(a.unknown, []);
  assert.equal(a.ceiling, 951_370);
  assert.equal(offerLine(a), "Open at $828,000 (2% under asking) · never above $951,370");
  assert.equal(openWords(a), "Open at $828,000 · 2% under asking");
});

test("the owner's example: long on the market, relisted, asking about what finished homes sold for, prices falling", () => {
  const s: OfferSignals = { ...base, daysOnMarket: 81, relisted: 2, value: { arv: 860_000, repair: 91_890 }, trend: { zip: "98296", change: -0.06, sales: 80, clear: true } };
  const a = offerAdvice(s)!;
  // 2.4x the zip's 34 days: +3%; relisted twice: +4%; asking 98% of the value: +3%; down 6%: half, +3%; room 2% = 15%.
  assert.equal(a.open, Math.floor((845_000 * (1 - MOST_ROOM)) / 1_000) * 1_000);
  assert.deepEqual(a.reasons.map((r) => [r.code, r.adds]), [["relisted", 0.04], ["days", 0.03], ["asks", 0.03], ["falling", 0.03], ["room", 0.02]]);
  const words = Object.fromEntries(a.reasons.map((r) => [r.code, r.words]));
  assert.equal(words.relisted, "Taken off the market and listed again twice in the year before this listing (the record does not say why: a sale that fell through, or a listing withdrawn or expired)");
  assert.equal(words.falling, "Sold prices a square foot in 98296: the last six months came in 6% under the six months before (80 sales; part of a half year's change can be the season)");
  // A steep fall adds 3% at most.
  assert.equal(offerAdvice({ ...base, trend: { zip: "98296", change: -0.2, sales: 80, clear: true } })!.reasons[0].adds, 0.03);
  assert.equal(words.days, "On the market 81 days, 2.4 times as long as the other 12 homes for sale in its zip code (34 days in the middle)");
  assert.equal(words.asks, "Asking $845,000, close to what similar homes sold for ($860,000), with $91,890 of repair still to do");
});

test("days on the market: 30 days at least, against the other homes when there are five; 90 days with fewer; not for new construction or a short sale", () => {
  assert.deepEqual(codes({ ...base, daysOnMarket: 50 }), ["room"]); // 1.47 times: under 1.5
  assert.equal(offerAdvice({ ...base, daysOnMarket: 51 })!.reasons[0].adds, 0.02);
  assert.equal(offerAdvice({ ...base, daysOnMarket: 68 })!.reasons[0].adds, 0.03);
  assert.equal(offerAdvice({ ...base, daysOnMarket: 102 })!.reasons[0].adds, 0.05);
  // A zip code where homes go in a week: 21 days is three times as long, but under 30 days says nothing.
  assert.deepEqual(codes({ ...base, daysOnMarket: 21, areaDays: { homes: 12, median: 7 } }), ["room"]);
  const few = { ...base, areaDays: { homes: 4, median: 10 } };
  assert.deepEqual(codes({ ...few, daysOnMarket: 89 }), ["room"]);
  assert.equal(offerAdvice({ ...few, daysOnMarket: 120 })!.reasons[0].words, "On the market 120 days, about 4 months");
  assert.deepEqual(codes({ ...base, daysOnMarket: 150, listingType: "New Construction" }), ["room"]);
  assert.deepEqual(codes({ ...base, daysOnMarket: 150, listingType: "Short Sale" }), ["room"]);
  assert.deepEqual(offerAdvice({ ...base, daysOnMarket: null })!.unknown, ["how long it has been on the market"]);
});

test("pending and back is said where a listing page says it, instead of 'listed again'; price cuts with their figures", () => {
  const a = offerAdvice({ ...base, relisted: 0, pendings: 3, cuts: { count: 2, from: 899_000 } })!;
  assert.deepEqual(a.reasons.map((r) => [r.code, r.adds]), [["pending", 0.05], ["cuts", 0.02], ["room", 0.02]]);
  assert.equal(a.reasons[0].words, "Went under contract and came back on the market 3 times in the past year: those sales fell through");
  assert.equal(offerAdvice({ ...base, pendings: 1, relisted: 0 })!.reasons[0].words, "Went under contract and came back on the market once in the past year: the sale fell through");
  // A listing page's history: a listing pulled and listed again is said beside the sales that fell through, over the past year.
  const both = offerAdvice({ ...base, pendings: 1, relisted: 1, relistedSpan: "past-year" })!;
  assert.deepEqual(both.reasons.map((r) => r.code), ["pending", "relisted", "room"]);
  assert.equal(both.reasons[1].words, "Taken off the market and listed again once in the past year (the page does not say why: withdrawn, expired, or listed afresh to start its days on the market again)");
  // Pending sales read, the rest of the history not: nothing said as not known about it.
  assert.deepEqual(offerAdvice({ ...base, pendings: 2, relisted: null })!.unknown, []);
  assert.deepEqual(offerAdvice({ ...base, trend: null, trendMissing: "elsewhere" })!.unknown, ["where sold prices nearby are going (see Find deals for its zip code)"]);
  assert.equal(a.reasons[1].words, "Price cut twice, from $899,000 to $845,000");
  assert.equal(offerAdvice({ ...base, relisted: 5 })!.reasons[0].adds, 0.04);
  // The history not read: said as not known, never as nothing there.
  const notRead = offerAdvice({ ...base, relisted: null })!;
  assert.deepEqual(notRead.unknown, ["its listing history"]);
  assert.deepEqual(notRead.reasons.map((r) => r.code), ["room"]);
});

test("asking a lot: 95% of the value the page shows or more, said with the same figures; under it, nothing", () => {
  assert.deepEqual(codes({ ...base, value: { arv: 900_000, repair: 50_000 } }), ["room"]); // 93.9%
  const close = offerAdvice({ ...base, value: { arv: 880_000, repair: 50_000 } })!;
  assert.deepEqual([close.reasons[0].code, close.reasons[0].adds], ["asks", 0.03]);
  const over = offerAdvice({ ...base, value: { arv: 800_000, repair: 50_000 } })!;
  assert.deepEqual([over.reasons[0].code, over.reasons[0].adds], ["asks", 0.05]);
  assert.equal(over.reasons[0].words, "Asking $845,000, 6% more than what similar homes sold for ($800,000), with $50,000 of repair still to do");
  assert.match(offerAdvice({ ...base, value: { arv: 845_000, repair: 50_000 } })!.reasons[0].words, /^Asking \$845,000, as much as what similar homes sold for/);
});

test("the trend: said only past its usual ups and downs; a rising one is a reason against; too few sales is not known", () => {
  assert.deepEqual(codes({ ...base, trend: { zip: "98296", change: -0.08, sales: 30, clear: false } }), ["room"]);
  const rising = offerAdvice({ ...base, trend: { zip: "98296", change: 0.07, sales: 90, clear: true } })!;
  assert.deepEqual(rising.reasons.map((r) => [r.code, r.adds]), [["rising", -0.01], ["room", 0.02]]);
  assert.equal(rising.open, Math.floor((845_000 * 0.99) / 1_000) * 1_000);
  assert.ok(rising.reasons.find((r) => r.code === "rising")!.words.endsWith("the seller has less reason to bargain"));
  assert.deepEqual(offerAdvice({ ...base, trend: null })!.unknown, ["where sold prices nearby are going (too few sales)"]);
  assert.deepEqual(offerAdvice({ ...base, trend: null, trendMissing: "zip" })!.unknown, ["where sold prices nearby are going (its zip code is not given)"]);
});

test("never above Most to pay: where the target allows a little less, the opening offer is 2% under it, and the target is the first reason", () => {
  const a = offerAdvice({ ...base, maxOffer: 810_000.9 })!;
  assert.equal(a.open, 793_000); // 2% under $810,000, down to the thousand
  assert.equal(a.longShot, false);
  assert.equal(a.beyond, false);
  assert.equal(a.marketOpen, 828_000);
  assert.equal(a.reasons[0].words, "Your target leaves no more than $810,000: above it the deal does not make your profit");
  assert.equal(offerLine(a), "Open at $793,000 (6% under asking) · never above $810,000");
  // Most to pay just above where the signals would open: still 2% under it, with room to come up to it.
  const near = offerAdvice({ ...base, maxOffer: 840_000 })!;
  assert.deepEqual([near.open, near.marketOpen, near.longShot, near.reasons[0].code], [823_000, 828_000, false, "target"]);
  // Far above: the signals' own figure, and no target reason.
  assert.deepEqual([offerAdvice(base)!.open, offerAdvice(base)!.reasons[0].code], [828_000, "room"]);
});

test("a target that needs far more off than the signals support is a long shot; past 35% no realistic offer reaches it", () => {
  const a = offerAdvice({ ...base, maxOffer: 700_000.9 })!;
  assert.deepEqual([a.open, a.longShot, a.beyond, a.marketOpen], [700_000, true, false, 828_000]);
  assert.equal(offerLine(a), "Your target needs $700,000 or less (17% under asking); what says the seller may take less supports about $828,000 (2% under asking): an offer at your number is a long shot");
  assert.equal(openWords(a), "Needs $700,000 · 17% under asking · a long shot");
  // Within five points of what the signals support: still an opening offer, under the ceiling.
  assert.equal(offerAdvice({ ...base, maxOffer: 790_000 })!.longShot, false);
  assert.equal(offerAdvice({ ...base, maxOffer: 780_000 })!.longShot, true);
  // Needs 99.6% off: no price at all (and never said as "100% off").
  const far = offerAdvice({ ...base, maxOffer: 3_000 })!;
  assert.equal(far.beyond, true);
  assert.equal(openWords(far), "Your target needs 99% off: no realistic offer reaches it");
  assert.match(offerLine(far), /^Your target needs \$3,000 or less, 99% under asking: no seller is likely to take that; what says the seller may take less supports about \$828,000/);
});

test("rounding: to the thousand from $200,000, $500 from $100,000, $100 under that; no opening offer of nothing", () => {
  assert.equal(offerAdvice({ ...base, asking: 120_000, maxOffer: null })!.open, 117_500);
  assert.equal(offerAdvice({ ...base, asking: 30_000, maxOffer: null })!.open, 29_400);
  assert.equal(offerAdvice({ ...base, asking: 60_000, maxOffer: null })!.open, 58_800);
  assert.equal(offerAdvice({ ...base, asking: 90, maxOffer: null }), null);
});

test("no price reaches the target, or nothing to value it with", () => {
  assert.equal(offerAdvice({ ...base, maxOffer: -5_000 }), null);
  assert.equal(offerAdvice({ ...base, maxOffer: 0.4 }), null);
  const free = offerAdvice({ ...base, maxOffer: null })!;
  assert.equal(free.ceiling, null);
  assert.equal(offerLine(free), "Open at $828,000 (2% under asking)");
  assert.equal(offerAdvice({ ...base, asking: 0 }), null);
});

const zm = (over: Partial<NonNullable<OfferSignals["zipMarket"]>> = {}): NonNullable<OfferSignals["zipMarket"]> => ({ zip: "98000", month: "2026-11", label: "single-family homes", days: { median: 54, homes: 117 }, supply: null, asking: null, ...over });

test("the zip code's statistics: days against its same-type homes listed in the last finished month (the season in them)", () => {
  const a = offerAdvice({ ...base, daysOnMarket: 120, zipMarket: zm() })!;
  assert.deepEqual([a.reasons[0].code, a.reasons[0].adds], ["days", 0.03]);
  assert.equal(a.reasons[0].words, "On the market 120 days, 2.2 times as long as the 117 single-family homes listed in 98000 in November (54 days in the middle)");
  // In May, when homes go in 18 days, 40 days is long; the search's own homes (34 days) would say nothing.
  assert.equal(offerAdvice({ ...base, daysOnMarket: 40, zipMarket: zm({ month: "2026-05", days: { median: 18, homes: 139 } }) })!.reasons[0].adds, 0.03);
  assert.deepEqual(codes({ ...base, daysOnMarket: 40 }), ["room"]);
  assert.deepEqual(codes({ ...base, daysOnMarket: 25, zipMarket: zm({ days: { median: 8, homes: 139 } }) }), ["room"]);
  assert.deepEqual(codes({ ...base, daysOnMarket: 150, listingType: "New Construction", zipMarket: zm() }), ["room"]);
});

test("homes listed against a year before: more AND slower to sell, sellers have more competition (+1%); fewer and faster, less; else nothing", () => {
  const more = offerAdvice({ ...base, zipMarket: zm({ supply: { now: 117, yearAgo: 84, daysNow: 54, daysAgo: 45 } }) })!;
  assert.deepEqual([more.reasons[0].code, more.reasons[0].adds], ["supply", 0.01]);
  assert.equal(more.reasons[0].words, "117 single-family homes listed in 98000 in November, 39% more than a year before (84), and they stayed on the market longer (54 days in the middle against 45): sellers have more competition");
  // A day's difference in a middle of listings' days says nothing (5 days and a tenth at least).
  assert.deepEqual(codes({ ...base, zipMarket: zm({ supply: { now: 117, yearAgo: 84, daysNow: 54, daysAgo: 53 } }) }), ["room"]);
  assert.deepEqual(codes({ ...base, zipMarket: zm({ supply: { now: 117, yearAgo: 84, daysNow: 70, daysAgo: 66 } }) }), ["room"]);
  // More listed, but selling faster (more turnover, not more competition): nothing.
  assert.deepEqual(codes({ ...base, zipMarket: zm({ supply: { now: 117, yearAgo: 84, daysNow: 40, daysAgo: 45 } }) }), ["room"]);
  const fewer = offerAdvice({ ...base, zipMarket: zm({ supply: { now: 60, yearAgo: 90, daysNow: 20, daysAgo: 30 } }) })!;
  assert.deepEqual(fewer.reasons.map((r) => [r.code, r.adds]), [["supply", -0.01], ["room", 0.02]]);
  assert.match(fewer.reasons[0].words, /33% fewer than a year before \(90\), and they went faster \(20 days in the middle against 30\): sellers have less competition$/);
  // Within a count's own ups and downs (30 against 39: under twice the square root of 69): nothing.
  assert.deepEqual(codes({ ...base, zipMarket: zm({ supply: { now: 30, yearAgo: 39, daysNow: 20, daysAgo: 30 } }) }), ["room"]);
  assert.deepEqual(codes({ ...base, zipMarket: zm({ supply: { now: 100, yearAgo: 90, daysNow: 60, daysAgo: 30 } }) }), ["room"]);
});

test("asking prices against a year before: only where sold prices give no trend, only from 8%; said as asking prices, not sales", () => {
  const noTrend = { ...base, trend: null };
  const falling = offerAdvice({ ...noTrend, zipMarket: zm({ asking: { change: -0.1 } }) })!;
  assert.deepEqual([falling.reasons[0].code, falling.reasons[0].adds], ["asking", 0.02]);
  assert.equal(falling.reasons[0].words, "Asking prices a square foot for single-family homes listed in 98000, November against a year before: 10% lower (asking prices, not sales)");
  assert.deepEqual(offerAdvice({ ...noTrend, zipMarket: zm({ asking: { change: 0.09 } }) })!.reasons.map((r) => [r.code, r.adds]), [["asking", -0.01], ["room", 0.02]]);
  assert.deepEqual(codes({ ...noTrend, zipMarket: zm({ asking: { change: -0.06 } }) }), ["room"]);
  assert.deepEqual(codes({ ...base, zipMarket: zm({ asking: { change: -0.1 } }) }), ["room"]);
});

test("the market-wide reasons add 3% at most together: sold prices falling take it first, then homes listed", () => {
  const supply = { now: 117, yearAgo: 84, daysNow: 54, daysAgo: 45 };
  const both = offerAdvice({ ...base, trend: { zip: "98296", change: -0.08, sales: 80, clear: true }, zipMarket: zm({ supply }) })!;
  assert.deepEqual(both.reasons.filter((r) => r.code === "falling" || r.code === "supply").map((r) => [r.code, r.adds]), [["falling", 0.03]]);
  const some = offerAdvice({ ...base, trend: { zip: "98296", change: -0.05, sales: 80, clear: true }, zipMarket: zm({ supply }) })!;
  assert.deepEqual(some.reasons.filter((r) => r.code === "falling" || r.code === "supply").map((r) => [r.code, r.adds]), [["falling", 0.025], ["supply", 0.005]]);
});
