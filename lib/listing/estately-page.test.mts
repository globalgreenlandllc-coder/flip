import { test } from "node:test";
import assert from "node:assert/strict";
import { estatelyPage, isEstately, plainlyForSale } from "./estately-page.ts";
import { MAX_LISTING_PHOTOS, parseListingHtml } from "./fetch-listing.ts";
import { estatelyHtml } from "./estately-fixtures.mts";

test("an Estately listing page's own data: every photo in one size, whether it is for sale now, its price and address", () => {
  const page = estatelyPage(estatelyHtml({ photos: 35 }))!;
  // Every photo once, in the widest size offered that is not wider than the reading takes (900 of 900, 636, 320, 100).
  assert.equal(page.photos.length, 35);
  assert.deepEqual(page.photos.slice(0, 2), ["https://images.estately.net/139_NWM1_0_1700000000.jpg", "https://images.estately.net/139_NWM1_1_1700000000.jpg"]);
  assert.deepEqual([page.status, page.current, page.price, page.address, page.others], ["Active", true, 250_000, "4821 Orchard Loop Road, Fixture Falls, WA 98000", []]);
});

test("a listing that was sold or is off the market is not the listing now; the pages it names are kept; a word not known says nothing", () => {
  const sold = estatelyPage(estatelyHtml({ status: "Sold", soldDate: "2026-03-23T00:00:00.000-07:00", price: 240_000, others: ["/listings/info/4821-orchard-loop-road-fixture-falls-wa-98000--1"] }))!;
  assert.deepEqual([sold.current, sold.price, sold.others], [false, 240_000, ["/listings/info/4821-orchard-loop-road-fixture-falls-wa-98000--1"]]);
  for (const [status, current] of [["Active", true], ["Pending", true], ["Sale Pending", true], ["Contingent", true], ["Active Under Contract", true], ["Coming Soon", true], ["Back On Market", true], ["Off Market", false], ["Temporarily Off Market", false], ["Expired", false], ["Canceled", false], ["Cancelled", false], ["Withdrawn", false], ["Closed", false], ["Inactive", false], ["Hold", false], ["For Rent", false], ["Something New", null], ["", null]] as const) {
    assert.equal(estatelyPage(estatelyHtml({ status }))!.current, current, status);
  }
  // A rental of the home is never its sale listing, whatever its status.
  assert.equal(estatelyPage(estatelyHtml({ status: "Active", rental: true }))!.current, false);
  // "For sale", said plainly: not while an offer is taken, and not before it is on the market.
  for (const [status, plain] of [["Active", true], ["Back On Market", true], ["Price Change", true], ["Pending", false], ["Active Under Contract", false], ["Contingent", false], ["Coming Soon", false], ["Sold", false], ["", false]] as const) assert.equal(plainlyForSale(status), plain, status);
  // The status is said back as it is, so it is only ever a plain word or two.
  assert.equal(estatelyPage(estatelyHtml({ status: "Active<script>" }))!.status, null);
  // A sold date says it whatever the status word is.
  assert.equal(estatelyPage(estatelyHtml({ status: "Active", soldDate: "2026-03-23" }))!.current, false);
  // Only paths of Estately's own listing pages are kept, and only a few.
  const odd = estatelyPage(estatelyHtml({ others: ["https://evil.example/x", "/listings/info/../../admin", "/listings/info/a--1", "/listings/info/b--2", "/listings/info/c--3", "/listings/info/d--4"] }))!;
  assert.deepEqual(odd.others, ["/listings/info/a--1", "/listings/info/b--2", "/listings/info/c--3"]);
});

test("the address is the data's own, written as a name is: a city in capitals, a home on two lots", () => {
  assert.equal(estatelyPage(estatelyHtml({ street: "12 Oak Avenue N", city: "ST FIXTURE" }))!.address, "12 Oak Avenue N, St Fixture, WA 98000");
  assert.equal(estatelyPage(estatelyHtml({ street: "4821 4823 N Orchard Street", city: "FIXTURE FALLS" }))!.address, "4821-4823 N Orchard Street, Fixture Falls, WA 98000");
  // Two numbers that are not one lot after another are left as written; so is a house on a numbered road.
  assert.equal(estatelyPage(estatelyHtml({ street: "12 3400 Oak Street" }))!.address, "12 3400 Oak Street, Fixture Falls, WA 98000");
  assert.equal(estatelyPage(estatelyHtml({ street: "5 10 Mile Road" }))!.address, "5 10 Mile Road, Fixture Falls, WA 98000");
  // A city's name in its own letters.
  assert.equal(estatelyPage(estatelyHtml({ city: "Cañon City", state: "CO", zip: "81212" }))!.address, "4821 Orchard Loop Road, Cañon City, CO 81212");
  // A part missing, or words no address has: no address is claimed.
  assert.equal(estatelyPage(estatelyHtml({ zip: "" }))!.address, null);
  assert.equal(estatelyPage(estatelyHtml({ street: "<b>4821</b> Orchard" }))!.address, null);
});

test("photos come only from Estately's own photo host, each once; a page without the data, or with data in another shape, gives nothing", () => {
  const html = estatelyHtml({ photos: 3, extraImages: [[{ width: 900, url: "https://evil.example/x.jpg" }], [{ width: 900, url: "http://images.estately.net/plain.jpg" }], [{ width: 900, url: "https://images.estately.net/139_NWM1_0_1700000000.jpg" }], "not a photo", [{ width: "wide", url: "https://images.estately.net/odd.jpg" }]] });
  assert.equal(estatelyPage(html)!.photos.length, 3);
  // Wider than the reading takes: its narrowest size.
  const wide = estatelyHtml({ photos: 0, extraImages: [[{ width: 4000, url: "https://images.estately.net/huge.jpg" }, { width: 2400, url: "https://images.estately.net/big.jpg" }]] });
  assert.deepEqual(estatelyPage(wide)!.photos, ["https://images.estately.net/big.jpg"]);
  assert.equal(estatelyPage("<html><body>No such listing. Homes nearby…</body></html>"), null);
  assert.equal(estatelyPage(`<script type="application/json" data-component-name="ListingsInfoPage">{"pageData": [1, 2]}</script>`), null);
  assert.equal(estatelyPage(`<script type="application/json" data-component-name="ListingsInfoPage">{not json</script>`), null);
  assert.equal(estatelyPage(`<script type="application/json" data-component-name="ListingsInfoPage">${" ".repeat(1_600_000)}</script>`), null);
  // A page made to waste time (thousands of script tags that never close; the mark far from any tag) is put down at once.
  const began = Date.now();
  assert.equal(estatelyPage("<script ".repeat(500_000)), null);
  assert.equal(estatelyPage(`${"<script ".repeat(250_000)}data-component-name="ListingsInfoPage"`), null);
  assert.equal(estatelyPage(`<script>${"x".repeat(2_000)} data-component-name="ListingsInfoPage">{}</script>`), null);
  assert.equal(Date.now() - began < 1_000, true, `${Date.now() - began} ms`);
});

test("Estately's own pages only, by their web address", () => {
  for (const yes of ["https://www.estately.com/listings/info/a", "https://estately.com/x"]) assert.equal(isEstately(yes), true, yes);
  for (const no of ["http://www.estately.com/listings/info/a", "https://www.estately.com.evil.example/a", "https://evil.example/www.estately.com", "https://www.estately.com:8443/a", "not a link"]) assert.equal(isEstately(no), false, no);
});

test("the app's page reader takes the listing's photos from that data: the first of all of them, not the few its tags show", () => {
  const html = estatelyHtml({ photos: 35, shown: 7 });
  const read = parseListingHtml("https://www.estately.com/listings/info/4821-orchard-loop-road-fixture-falls-wa-98000", html);
  assert.equal(read.photos.length, MAX_LISTING_PHOTOS);
  assert.deepEqual(read.photos.slice(0, 3), [0, 1, 2].map((i) => `https://images.estately.net/139_NWM1_${i}_1700000000.jpg`));
  // The same page under another site's address is read by its tags, as any page: the data is Estately's word only on Estately.
  const elsewhere = parseListingHtml("https://listings.example/4821-orchard-loop-road", html);
  assert.equal(elsewhere.photos.length, 7);
});
