import { test } from "node:test";
import assert from "node:assert/strict";
import { homeMarket, median, othersDays, trendOf, zipCeiling, zipDays } from "./market-signals.ts";
import { listingFrom, periodsFrom, relistings, type ListingRecord } from "./rentcast.ts";

const listing = (over: Partial<ListingRecord>): ListingRecord => ({ id: "l1", address: "1 A St, Town, WA 98000", lat: 47, lng: -122, zip: "98000", city: "Town", state: "WA", propertyType: "Single Family", sqft: 2_000, lotSqft: 6_000, beds: 3, baths: 2, yearBuilt: 1990, price: 600_000, listingType: "Standard", listedDate: "2026-09-10", daysOnMarket: 81, mlsName: null, mlsNumber: null, ...over });

test("the middle of a list: odd, even, none", () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
});

test("days on the market: each zip code's homes once, and a home is compared with the others, itself left out", () => {
  const m = zipDays([listing({ id: "a", daysOnMarket: 10 }), listing({ id: "b", daysOnMarket: 30 }), listing({ id: "c", daysOnMarket: 90 }), listing({ id: "c", daysOnMarket: 90 }), listing({ id: "d", daysOnMarket: null }), listing({ id: "e", zip: "98001", daysOnMarket: 5 })]);
  assert.deepEqual(m.get("98000")?.map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(othersDays(m.get("98000"), "c"), { homes: 2, median: 20 });
  assert.deepEqual(othersDays(m.get("98000"), "zz"), { homes: 3, median: 30 });
  assert.equal(othersDays(m.get("98001"), "e"), null);
  assert.equal(othersDays(undefined, "a"), null);
});

/** A steady stream of numbers in [0, 1), the same each run. */
function steady(seed: number) {
  let x = seed;
  return () => ((x = (x * 16807) % 2147483647) / 2147483647);
}
const asOf = "2026-12-01";
const daysBack = (d: number) => new Date(Date.parse(asOf) - d * 86_400_000).toISOString().slice(0, 10);

test("the trend: the last six months against the six before; said clear only past the usual ups and downs (ten sales a half at least)", () => {
  // A flat market, prices a square foot scattered 15% either way: across many draws it is almost never called clear.
  let clear = 0;
  for (let run = 0; run < 200; run++) {
    const r = steady(run + 7);
    const sales = Array.from({ length: 80 }, (_, i) => ({ price: 2_000 * 400 * (1 + (r() - 0.5) * 0.3), sqft: 2_000, saleDate: daysBack(1 + ((i * 4.5) % 360)) }));
    const t = trendOf(sales, asOf)!;
    if (t.clear) clear++;
  }
  assert.ok(clear <= 10, `${clear} of 200 flat markets were called clear`);
  // A real fall of 10% on the same scatter: called clear.
  const r = steady(42);
  const fell = Array.from({ length: 80 }, (_, i) => {
    const d = 1 + ((i * 4.5) % 360);
    return { price: 2_000 * (d <= 182 ? 360 : 400) * (1 + (r() - 0.5) * 0.3), sqft: 2_000, saleDate: daysBack(d) };
  });
  const t = trendOf(fell, asOf)!;
  assert.ok(t.clear && t.change < -0.06 && t.change > -0.14, JSON.stringify(t));
  // Too few in a half, or older than a year: no trend at all.
  assert.equal(trendOf(fell.filter((s) => Date.parse(s.saleDate) >= Date.parse(daysBack(182))), asOf), null);
  assert.equal(trendOf(fell.map((s) => ({ ...s, saleDate: "2024-01-01" })), asOf), null);
  assert.equal(trendOf(fell, "not a day"), null);
});

test("a listing's history as periods, and the times it came off the market and back in the year before this listing", () => {
  const history = {
    "2021-03-01": { event: "Sale Listing", price: 450_000, listedDate: "2021-03-01", removedDate: "2021-04-02", daysOnMarket: 32 },
    "2026-03-01": { event: "Sale Listing", price: 650_000, listedDate: "2026-03-01", removedDate: "2026-04-20", daysOnMarket: 50 },
    "2026-05-10": { event: "Sale Listing", price: 630_000, listedDate: "2026-05-10", removedDate: "2026-07-01", daysOnMarket: 52 },
    "2026-09-10": { event: "Sale Listing", price: 600_000, listedDate: "2026-09-10", removedDate: null, daysOnMarket: 81 },
    "2025-01-01": { event: "Rental Listing", price: 3_000, listedDate: "2025-01-01" },
    junk: "not an entry",
  };
  const periods = periodsFrom(history);
  assert.deepEqual(periods.map((p) => [p.listed, p.removed, p.price]), [["2021-03-01", "2021-04-02", 450_000], ["2026-03-01", "2026-04-20", 650_000], ["2026-05-10", "2026-07-01", 630_000], ["2026-09-10", null, 600_000]]);
  // The 2021 listing (a sale to the present owner, say) is years before: not counted.
  assert.equal(relistings(periods, "2026-09-10"), 2);
  assert.equal(relistings([], "2026-09-10"), 0);
  assert.equal(relistings(undefined, null), 0);
  assert.deepEqual(periodsFrom(null), []);
  const l = listingFrom({ id: "x", formattedAddress: "1 A St, Town, WA 98000", latitude: 47, longitude: -122, price: 600_000, listedDate: "2026-09-10", daysOnMarket: 81, history })!;
  assert.equal(l.periods?.length, 4);
  assert.equal(relistings(l.periods, l.listedDate), 2);
  // A period that ended in the home's own recorded sale (within 120 days after it ended): not "taken off the market".
  assert.equal(relistings(periods, "2026-09-10", 365, ["2026-07-20"]), 1);
  // Only the last period before the sale ended in it: the March one was followed by the May listing.
  assert.equal(relistings(periods, "2026-09-10", 365, ["2026-05-01"]), 1);
  // A sale recorded before the period ended, or long after it: still counted.
  assert.equal(relistings(periods, "2026-09-10", 365, ["2026-04-01"]), 2);
  assert.equal(relistings(periods, "2026-09-10", 365, ["2026-11-25"]), 2);
});

test("a home's market from what the search read; a listing kept from before its history was read: not known", () => {
  const l = listing({ id: "me", periods: periodsFrom({ "2026-03-01": { event: "Sale Listing", listedDate: "2026-03-01", removedDate: "2026-04-20", price: 650_000 } }) });
  const days = new Map([["98000", [{ id: "me", days: 81 }, { id: "a", days: 20 }, { id: "b", days: 40 }]]]);
  assert.deepEqual(homeMarket({ listing: l, zipDays: days, trend: { change: -0.05, sales: 60, clear: true } }), { areaDays: { homes: 2, median: 30 }, relisted: 1, trend: { zip: "98000", change: -0.05, sales: 60, clear: true } });
  // Its own sale after that period: the period ended in it.
  assert.equal(homeMarket({ listing: l, zipDays: days, trend: null, ownSales: ["2026-05-15"] }).relisted, 0);
  const kept = listing({ id: "me" });
  assert.equal(homeMarket({ listing: kept, zipDays: days, trend: null }).relisted, null);
  // A history with no period at all: not known, never "never relisted".
  assert.equal(homeMarket({ listing: listing({ id: "me", periods: [] }), zipDays: days, trend: null }).relisted, null);
  // Held to the bounds a full analysis keeps: twenty relistings at most; a half-year swing of more than half is no trend.
  const many = listing({ id: "me", periods: Array.from({ length: 25 }, (_, i) => ({ listed: `2026-0${1 + Math.floor(i / 5)}-${String(1 + (i % 5) * 5).padStart(2, "0")}`, removed: `2026-0${1 + Math.floor(i / 5)}-${String(3 + (i % 5) * 5).padStart(2, "0")}`, price: 600_000, days: 2 })) });
  assert.equal(homeMarket({ listing: many, zipDays: days, trend: null }).relisted, 20);
  const swing = homeMarket({ listing: l, zipDays: days, trend: { change: -0.55, sales: 40, clear: true } });
  assert.deepEqual([swing.trend, swing.trendMissing], [null, "few"]);
  // Why the trend is not known.
  assert.equal(homeMarket({ listing: l, zipDays: days, trend: null }).trendMissing, "few");
  const noZip = homeMarket({ listing: listing({ id: "me", zip: null }), zipDays: days, trend: { change: -0.05, sales: 60, clear: true } });
  assert.deepEqual([noZip.trend, noZip.trendMissing, noZip.areaDays], [null, "zip", null]);
});

test("the ceiling for a home's size: the top tenth a square foot of its zip code's sold homes within a quarter of its size, over the year", () => {
  const r = steady(11);
  // 40 sold homes of 1,500–2,500 sq ft in the zip, $300–$420 a square foot, over the year.
  const sales = Array.from({ length: 40 }, (_, i) => {
    const sqft = 1_500 + Math.round(r() * 1_000);
    return { submarket: "98000", sqft, price: Math.round(sqft * (300 + r() * 120)), saleDate: daysBack(5 + i * 8), condition: "unknown" as const };
  });
  const c = zipCeiling(sales, "98000", 2_000, asOf)!;
  assert.ok(c, "a ceiling");
  assert.deepEqual([c.lo, c.hi], [1_500, 2_500]);
  assert.equal(c.value, Math.round(c.perSqft * 2_000));
  assert.ok(c.perSqft > 380 && c.perSqft <= 420, String(c.perSqft));
  assert.equal(c.sales, 40);
  // Homes of other sizes, another zip code, sales over a year old, and a deed far from the rest change nothing.
  const others = [
    ...Array.from({ length: 20 }, (_, i) => ({ submarket: "98000", sqft: 700, price: 700 * 900, saleDate: daysBack(10 + i), condition: "unknown" as const })),
    ...Array.from({ length: 20 }, (_, i) => ({ submarket: "98001", sqft: 2_000, price: 2_000 * 800, saleDate: daysBack(10 + i), condition: "unknown" as const })),
    ...Array.from({ length: 20 }, (_, i) => ({ submarket: "98000", sqft: 2_000, price: 2_000 * 800, saleDate: daysBack(400 + i), condition: "unknown" as const })),
    { submarket: "98000", sqft: 2_000, price: 2_000 * 5_000, saleDate: daysBack(3), condition: "unknown" as const },
  ];
  const again = zipCeiling([...sales, ...others], "98000", 2_000, asOf)!;
  assert.equal(again.perSqft, c.perSqft);
  assert.equal(again.sales, 40);
  // Fewer than ten of its size: none.
  assert.equal(zipCeiling(sales.slice(0, 9), "98000", 2_000, asOf), null);
  assert.equal(zipCeiling(sales, "98000", 0, asOf), null);
  assert.equal(zipCeiling(sales, "not a zip", 2_000, asOf), null);
});

test("a Find deals home carries its ceiling in its market; none where there is none", () => {
  const ceiling = { value: 800_000, perSqft: 400, sales: 24, lo: 1_500, hi: 2_500 };
  assert.deepEqual(homeMarket({ listing: listing({}), zipDays: new Map(), trend: null, ceiling }).ceiling, ceiling);
  assert.equal("ceiling" in homeMarket({ listing: listing({}), zipDays: new Map(), trend: null, ceiling: null }), false);
});
