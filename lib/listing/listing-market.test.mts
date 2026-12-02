import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanMarket, marketFresh, marketFromParams, marketOfHome, marketParams, type ListingMarket } from "./listing-market.ts";
import { prefillFromParams } from "./prefill.ts";
import { adviceFor, analyzeHref, listingMarketOf } from "../../components/finder/shared.ts";
import { listingOffer, type ListingOffer } from "./listing-offer.ts";
import { offerAdvice, type OfferSignals } from "../engine/offer-advice.ts";
import { mergeListings } from "./subject.ts";
import { trendOf } from "../data/market-signals.ts";
import type { ListingInfo } from "./fetch-listing.ts";
import type { FoundHome } from "../data/deal-finder.ts";

const SEAL = "s".repeat(43);
const market: ListingMarket = { at: "2026-12-01", zip: "98000", daysOnMarket: 120, listingType: "Standard", areaDays: { homes: 6, median: 37 }, relisted: 2, trend: { change: -0.0812, sales: 80, clear: true }, seal: SEAL };
const home = { address: "501 Sample St, Fixture Falls, WA 98000", price: 249_900, beds: 3, baths: 2, sqft: 1_800 };
const fromLink = (href: string) => prefillFromParams(Object.fromEntries(new URL(href, "https://www.renoflip.example").searchParams), new Date("2026-12-01T10:00:00Z"));
const signals = (o: ListingOffer | null): OfferSignals => {
  assert.ok(o && "signals" in o, JSON.stringify(o));
  return o.signals;
};

/** A Find deals home as the search gives it (made up). */
const found = {
  listing: { id: "l501", address: home.address, zip: "98000", price: 249_900, daysOnMarket: 120, listingType: "Standard" },
  market: { areaDays: { homes: 6, median: 37 }, relisted: 2, trend: { zip: "98000", change: -0.0812, sales: 80, clear: true } },
  marketSeal: SEAL,
} as unknown as FoundHome;
const screen = { maxOffer: 300_000, arv: { point: 330_000 }, rehab: { likely: 50_000 } } as never;

test("end to end: Find deals' home, its link, the analysis page's listing: the same opening offer and the same reasons", () => {
  const inFinder = adviceFor(found, screen)!;
  const href = analyzeHref(home, "medium", listingMarketOf(found, "2026-12-01"));
  const listing = fromLink(href)!.listing!;
  assert.deepEqual(listing.market, market);
  const inAnalysis = offerAdvice(signals(listingOffer({ listing, maxOffer: 300_000, value: { arv: 330_000, repair: 50_000 }, asOf: "2026-12-01" })))!;
  assert.equal(inAnalysis.open, inFinder.open);
  assert.deepEqual(inAnalysis.reasons, inFinder.reasons);
  assert.deepEqual(inAnalysis.unknown, inFinder.unknown);
  // Without the server's seal there is no market to carry (the analysis would drop it), and the link carries none.
  assert.equal(listingMarketOf({ ...found, marketSeal: undefined }, "2026-12-01"), undefined);
  assert.equal(fromLink(analyzeHref(home, "medium", listingMarketOf({ ...found, marketSeal: undefined }, "2026-12-01")))!.listing!.market, undefined);
});

test("the trend is rounded where it is made, so a link carries Find deals' own figure", () => {
  const asOf = "2026-12-01";
  const back = (d: number) => new Date(Date.parse(asOf) - d * 86_400_000).toISOString().slice(0, 10);
  const sales = Array.from({ length: 40 }, (_, i) => ({ price: 2_000 * (i % 2 ? 370.137 : 400) * (1 + (i % 7) / 1_000), sqft: 2_000, saleDate: back(i < 20 ? 10 + i : 200 + i) }));
  const t = trendOf(sales, asOf)!;
  assert.equal(t.change, Math.round(t.change * 10_000) / 10_000);
  const m = marketOfHome({ zip: "98000", daysOnMarket: 40 }, { areaDays: null, relisted: 0, trend: { ...t } }, asOf)!;
  assert.equal(marketFromParams((k) => marketParams(m)[k])!.trend!.change, t.change);
});

test("a link can be typed by anyone: every figure held to its bounds, a bad one left out, no day no market", () => {
  const one = (q: Record<string, string>) => (k: string) => q[k];
  assert.equal(marketFromParams(one({ mZip: "98000" })), undefined);
  assert.equal(marketFromParams(one({ mAt: "2026-02-31" })), undefined);
  const bad = marketFromParams(one({ mAt: "2026-12-01", mZip: "980001", mDom: "-4", mType: "<script>", mDays: "0:37", mRel: "50", mTrend: "-0.9:80:1", mTm: "nonsense", mSeal: "short" }))!;
  assert.deepEqual(bad, { at: "2026-12-01", zip: null, daysOnMarket: null, listingType: null, areaDays: null, relisted: null, trend: null });
  assert.equal(marketFromParams(one({ mAt: "2026-12-01", mTrend: "0.1:80:yes" }))!.trend, null);
  assert.equal(marketFromParams(one({ mAt: "2026-12-01", mTrend: "0.1:12:1" }))!.trend, null);
  assert.equal(marketFromParams(one({ mAt: "2026-12-01", mDom: "1e9" }))!.daysOnMarket, null);
  assert.deepEqual(cleanMarket(market), market);
  assert.equal(cleanMarket({ ...market, at: 5 }), undefined);
  assert.equal(cleanMarket("junk"), undefined);
  assert.equal(marketParams({ ...market, trend: null, trendMissing: "zip" }).mTm, "zip");
});

test("a market stands for a week from its search, and never before it", () => {
  assert.ok(marketFresh({ at: "2026-12-01" }, "2026-12-01"));
  assert.ok(marketFresh({ at: "2026-12-01" }, "2026-12-08T20:00:00.000Z"));
  assert.ok(marketFresh({ at: "2026-12-01" }, "2026-12-08"));
  // The eighth day is past the week, as a day or as a moment.
  assert.ok(!marketFresh({ at: "2026-12-01" }, "2026-12-09"));
  assert.ok(!marketFresh({ at: "2026-12-01" }, "2026-12-09T00:30:00.000Z"));
  assert.ok(!marketFresh({ at: "2026-12-01" }, "2026-12-10"));
  assert.ok(!marketFresh({ at: "2026-12-05" }, "2026-12-01"));
  assert.ok(!marketFresh({ at: "2026-12-01" }, "not a day"));
});

const listing: ListingInfo = { url: "", host: "", fetched: true, address: home.address, price: 249_900, photos: [], read: { at: "2026-12-01T10:00:00.000Z", via: "finder" }, market };
const input = { listing, maxOffer: 300_000, value: { arv: 330_000, repair: 50_000 }, asOf: "2026-12-01" };

test("the market carried: what was used is said, with its day; an old one is not used at all", () => {
  const o = listingOffer(input);
  assert.ok(o && "signals" in o);
  assert.deepEqual(o.fromSearch, { at: "2026-12-01", used: ["its days against the other homes for sale in its zip code", "sold prices in its zip code", "its listing record"] });
  // Analysed ten days after the search: none of it, and its trend said as Find deals' to show.
  const late = listingOffer({ ...input, asOf: "2026-12-11" });
  assert.ok(late && "signals" in late);
  assert.equal(late.fromSearch, null);
  assert.deepEqual(offerAdvice(late.signals)!.unknown, ["how long it has been on the market", "its listing history", "where sold prices nearby are going (see Find deals for its zip code)"]);
});

test("the search's days are compared with the search's own homes; a page's days, another count, with none", () => {
  const withPage: ListingInfo = { ...listing, facts: { daysOnMarket: { value: 40, source: "text" } } };
  const s = signals(listingOffer({ ...input, listing: withPage }));
  assert.deepEqual([s.daysOnMarket, s.areaDays], [120, { homes: 6, median: 37 }]);
  // The search gave no days: the page's, against no other homes (the 90-day rule alone).
  const noDays = signals(listingOffer({ ...input, listing: { ...withPage, market: { ...market, daysOnMarket: null } } }));
  assert.deepEqual([noDays.daysOnMarket, noDays.areaDays], [40, null]);
});

test("listings pulled and listed again: a short page history does not wipe out what the search found, nor count a pending sale twice", () => {
  const short: ListingInfo = { ...listing, history: { source: "data", events: [{ date: "2026-08-01", kind: "listed", price: 249_900 }] } };
  const s = signals(listingOffer({ ...input, listing: short }));
  assert.deepEqual([s.relisted, s.relistedSpan], [2, "before-listing"]);
  // A history that speaks for the whole year: the page's.
  const whole: ListingInfo = { ...listing, history: { source: "data", events: [{ date: "2019-06-01", kind: "sold", price: 180_000 }, { date: "2026-08-01", kind: "listed", price: 249_900 }] } };
  assert.deepEqual([signals(listingOffer({ ...input, listing: whole })).relisted, signals(listingOffer({ ...input, listing: whole })).relistedSpan], [0, "past-year"]);
  // Pending sales of its own: the page's alone (RentCast's periods would count them again).
  const pending: ListingInfo = { ...listing, history: { source: "data", events: [{ date: "2026-08-01", kind: "listed", price: 249_900 }, { date: "2026-08-20", kind: "pending", price: null }, { date: "2026-09-05", kind: "listed", price: 249_900 }] } };
  const p = signals(listingOffer({ ...input, listing: pending }));
  assert.deepEqual([p.pendings, p.relisted, p.relistedSpan], [1, 0, "past-year"]);
});

test("why the trend is not known: the search's reason where it gave one, else Find deals' to show", () => {
  const unknownOf = (m: ListingMarket) => offerAdvice(signals(listingOffer({ ...input, listing: { ...listing, market: m } })))!.unknown;
  assert.deepEqual(unknownOf({ ...market, trend: null, trendMissing: "few" }), ["where sold prices nearby are going (too few sales)"]);
  assert.deepEqual(unknownOf({ ...market, trend: null }), ["where sold prices nearby are going (see Find deals for its zip code)"]);
  assert.deepEqual(unknownOf({ ...market, zip: null }), ["where sold prices nearby are going (its zip code is not given)"]);
});

test("the market goes with the listing when its Zillow page is read too", () => {
  const page: ListingInfo = { url: "https://www.zillow.example/homedetails/x/1_zpid/", host: "zillow.example", fetched: true, price: 249_900, photos: ["https://p.example/1.jpg"] };
  assert.deepEqual(mergeListings(listing, page).market, market);
  assert.deepEqual(mergeListings(page, listing).market, market);
});

test("the ceiling for the home's size goes with its market: in the link, sealed with it, and held to its shape", async () => {
  const { sealMarket, marketSealed } = await import("./market-seal.ts");
  const ceiling = { value: 720_000, perSqft: 400, sales: 24, lo: 1_350, hi: 2_250 };
  const m = marketOfHome({ zip: "98000", daysOnMarket: 40, listingType: "Standard" }, { areaDays: null, relisted: 0, trend: null, trendMissing: "few", ceiling }, "2026-12-01")!;
  assert.deepEqual(m.ceiling, ceiling);
  const params = marketParams(m);
  assert.equal(params.mCeil, "720000:400:24:1350:2250");
  assert.deepEqual(marketFromParams((k) => params[k])!.ceiling, ceiling);
  const KEY = "k".repeat(64);
  const sealed = { ...m, seal: sealMarket(KEY, "ann", home.address, m)! };
  assert.ok(marketSealed([KEY], "ann", home.address, sealed));
  assert.equal(marketSealed([KEY], "ann", home.address, { ...sealed, ceiling: { ...ceiling, value: 900_000, perSqft: 500 } }), false);
  assert.equal(marketSealed([KEY], "ann", home.address, { ...sealed, ceiling: undefined }), false);
  // Parts that do not agree, too few sales, sizes the wrong way round, a typed-in price: left out.
  for (const bad of [{ ...ceiling, value: 2_000_000 }, { ...ceiling, sales: 9 }, { ...ceiling, lo: 2_250, hi: 1_350 }, { ...ceiling, perSqft: 400.123 }, { ...ceiling, value: "720000" }]) {
    assert.equal(cleanMarket({ ...m, ceiling: bad })!.ceiling, undefined, JSON.stringify(bad));
  }
  assert.equal(marketFromParams((k) => ({ ...params, mCeil: "720000:400:24:1350" })[k])!.ceiling, undefined);
});
