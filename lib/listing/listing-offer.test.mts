import { test } from "node:test";
import assert from "node:assert/strict";
import { listingOffer, type ListingOffer } from "./listing-offer.ts";
import { offerAdvice, offerLine } from "../engine/offer-advice.ts";
import type { OfferSignals } from "../engine/offer-advice.ts";
import type { ListingInfo } from "./fetch-listing.ts";
import type { HistoryEvent } from "./price-history.ts";

const ev = (date: string, kind: HistoryEvent["kind"], price: number | null = null): HistoryEvent => ({ date, kind, price });
/** Made-up: listed at $610,000, three sales fell through, cut twice to $565,000, 140 days on Zillow. */
const listing: ListingInfo = {
  url: "https://www.zillow.example/homedetails/1420-Stand-Ave-Seattle-WA-98101/77001_zpid/",
  host: "zillow.example",
  fetched: true,
  price: 565_000,
  photos: [],
  facts: { daysOnMarket: { value: 140, source: "text", seen: "140 days on Zillow" }, status: { value: "Active", source: "text" } },
  history: {
    source: "data",
    events: [
      ev("2019-07-01", "sold", 402_000),
      ev("2026-06-30", "listed", 610_000),
      ev("2026-07-15", "pending"),
      ev("2026-07-30", "listed", 610_000),
      ev("2026-08-01", "price", 580_000),
      ev("2026-08-20", "pending", 580_000),
      ev("2026-09-05", "listed", 580_000),
      ev("2026-09-20", "pending"),
      ev("2026-10-01", "removed"),
      ev("2026-10-10", "listed", 565_000),
    ],
  },
};
const input = { listing, maxOffer: 600_000, value: { arv: 640_000, repair: 70_000 }, asOf: "2026-12-01" };
const signals = (o: ListingOffer | null): OfferSignals => {
  assert.ok(o && "signals" in o, JSON.stringify(o));
  return o.signals;
};

test("a full analysis: the listing's asking price, its page's days on the market and history over the past year; the trend read elsewhere", () => {
  const s = signals(listingOffer(input));
  assert.deepEqual([s.asking, s.daysOnMarket, s.listingType, s.pendings, s.relisted, s.cuts, s.relistedSpan, s.trend, s.trendMissing], [565_000, 140, null, 3, 0, { count: 2, from: 610_000 }, "past-year", null, "elsewhere"]);
  const a = offerAdvice(s)!;
  // Pending 3: +5%; days 140 (no other homes to compare): +3%; cuts 2: +2%; asking 88% of the resale: nothing; room 2% = 12%.
  assert.deepEqual(a.reasons.map((r) => [r.code, r.adds]), [["pending", 0.05], ["days", 0.03], ["cuts", 0.02], ["room", 0.02]]);
  assert.equal(a.open, 497_000);
  assert.equal(a.reasons[2].words, "Price cut twice, from $610,000 to $565,000");
  assert.deepEqual(a.unknown, ["where sold prices nearby are going (see Find deals for its zip code)"]);
  assert.equal(offerLine(a), "Open at $497,000 (12% under asking) · never above $600,000");
});

test("the asking price is the listing's, whatever price was typed to analyse; a cut only beside the price the history ends at", () => {
  // The function never sees a typed price: the listing's is the asking price.
  assert.equal(signals(listingOffer(input)).asking, 565_000);
  // A page whose price is newer than its history (it asks $549,000; its history ends at $565,000): no cut is put beside it.
  assert.equal(signals(listingOffer({ ...input, listing: { ...listing, price: 549_000 } })).cuts, null);
  // No asking price on the listing: nothing to open from.
  assert.equal(listingOffer({ ...input, listing: { ...listing, price: undefined } }), null);
});

test("what is not said: the person's own resale as 'what similar homes sold for', a listing under contract or sold, long days of new construction", () => {
  // The caller gives no value where the resale is the person's own: no "asks a lot" reason at all.
  assert.equal(signals(listingOffer({ ...input, value: null })).value, null);
  for (const status of ["Pending", "Active under contract", "Sold", "Off market", "Contingent"]) {
    assert.deepEqual(listingOffer({ ...input, listing: { ...listing, facts: { ...listing.facts, status: { value: status, source: "text" } } } }), { notFor: status.toLowerCase(), from: "status" }, status);
  }
  // No status line: the price history's last entry says it, a price agreed in escrow after a contract included.
  const ending = (...events: HistoryEvent[]) => listingOffer({ ...input, listing: { ...listing, facts: { daysOnMarket: listing.facts!.daysOnMarket }, history: { source: "data", events: [ev("2026-06-30", "listed", 600_000), ...events] } } });
  assert.deepEqual(ending(ev("2026-10-01", "pending")), { notFor: "under contract", from: "history" });
  assert.deepEqual(ending(ev("2026-10-01", "pending"), ev("2026-10-20", "price", 590_000)), { notFor: "under contract", from: "history" });
  assert.deepEqual(ending(ev("2026-10-01", "pending"), ev("2026-11-01", "sold", 590_000)), { notFor: "sold", from: "history" });
  assert.deepEqual(ending(ev("2026-10-01", "removed")), { notFor: "off the market", from: "history" });
  assert.ok("signals" in ending(ev("2026-10-01", "price", 565_000))!);
  // A loose status reading (from running text) is not believed.
  assert.ok("signals" in listingOffer({ ...input, listing: { ...listing, facts: { ...listing.facts, status: { value: "Pending", source: "text", loose: true } } } })!);
  const built = signals(listingOffer({ ...input, listing: { ...listing, history: undefined, facts: { ...listing.facts, yearBuilt: { value: 2026, source: "text" } } } }));
  assert.equal(built.listingType, "New Construction");
  assert.deepEqual(offerAdvice(built)!.reasons.map((r) => r.code), ["room"]);
  const short = signals(listingOffer({ ...input, listing: { ...listing, details: [{ label: "Special conditions", value: "Short Sale" }] } }));
  assert.equal(short.listingType, "Short Sale");
  assert.equal(signals(listingOffer({ ...input, listing: { ...listing, details: [{ label: "New construction", value: "No" }] } })).listingType, null);
});

test("no history read, a loose days reading: each said as not known", () => {
  const plain = signals(listingOffer({ ...input, listing: { ...listing, history: undefined, facts: { daysOnMarket: { value: 140, source: "text", loose: true } } } }));
  assert.deepEqual([plain.daysOnMarket, plain.pendings, plain.relisted, plain.cuts], [null, null, null, null]);
  assert.deepEqual(offerAdvice(plain)!.unknown, ["how long it has been on the market", "its listing history", "where sold prices nearby are going (see Find deals for its zip code)"]);
});

test("the zip code's statistics, where the analysis read them, go into where to open, and are said to be RentCast's of their month", () => {
  const zipMarket = { zip: "98101", month: "2026-11", label: "single-family homes", days: { median: 54, homes: 117 }, supply: { now: 117, yearAgo: 84, daysNow: 54, daysAgo: 45 }, asking: null };
  const o = listingOffer({ ...input, zipMarket });
  const s = signals(o);
  assert.deepEqual(s.zipMarket, zipMarket);
  assert.deepEqual(o && "fromZip" in o ? o.fromZip : null, { zip: "98101", month: "2026-11" });
  const a = offerAdvice(s)!;
  assert.ok(a.reasons.some((r) => r.code === "supply" && r.words.startsWith("117 single-family homes listed in 98101 in November, 39% more than a year before (84), and they stayed on the market longer")));
  // The page's 140 days, weighed against the zip code's month (a page's count can start again on a relisting: fewer days, never more).
  assert.ok(a.reasons.some((r) => r.code === "days" && r.words === "On the market 140 days, 2.6 times as long as the 117 single-family homes listed in 98101 in November (54 days in the middle)"));
});
