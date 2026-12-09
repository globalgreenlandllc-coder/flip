import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_CANDIDATES, RESOLVE_MS, createResolver, estatelyCandidates, type PageReader } from "./resolve.ts";
import { parseListingHtml } from "./fetch-listing.ts";
import { estatelyHtml, type EstatelyFixture } from "./estately-fixtures.mts";

const HOME = "4821 Orchard Loop Rd, Fixture Falls, WA 98000";
const BASE = "https://www.estately.com/listings/info/";
const ROAD = `${BASE}4821-orchard-loop-road-fixture-falls-wa-98000`;

/** Estately as a set of pages by their links: a page that is there is read as the app reads it; any other link answers 404. */
function site(pages: Record<string, EstatelyFixture | string>, clock?: { now: number; each: number }) {
  const asked: string[] = [];
  const fetchPage: PageReader = async (url) => {
    asked.push(url);
    if (clock) clock.now += clock.each;
    const page = pages[url];
    if (page === undefined) return { info: { url, host: "estately.com", fetched: false, note: "estately.com returned 404.", photos: [] }, html: null };
    const html = typeof page === "string" ? page : estatelyHtml(page);
    return { info: { ...parseListingHtml(url, html), read: { at: "2026-12-08T10:00:00.000Z", via: "server" } }, html };
  };
  return { asked, resolve: createResolver({ fetchPage, ...(clock ? { now: () => clock.now } : {}) }) };
}

test("the listing's page is found by the address, with its photos and its own word that it is for sale now", async () => {
  const s = site({ [ROAD]: { photos: 35 } });
  const found = (await s.resolve(HOME, "zillow.com"))!;
  // The street as written is not there ("rd"): the next way of writing it is ("road").
  assert.deepEqual(s.asked, [`${BASE}4821-orchard-loop-rd-fixture-falls-wa-98000`, ROAD]);
  assert.deepEqual([found.photos.length, found.price, found.address], [16, 250_000, "4821 Orchard Loop Road, Fixture Falls, WA 98000"]);
  assert.deepEqual(found.readFrom, { host: "estately.com", url: ROAD, reason: "zillow.com blocked the server, so the same MLS listing was read from Estately.", current: true, status: "Active" });
});

test("an earlier, sold listing of the address is never the answer: the listing now is the page it names", async () => {
  const NOW = `${ROAD}--1`;
  const s = site({
    [ROAD]: { status: "Sold", soldDate: "2026-03-23T00:00:00.000-07:00", price: 240_000, photos: 1, others: ["/listings/info/4821-orchard-loop-road-fixture-falls-wa-98000--1"] },
    [NOW]: { status: "Active", price: 379_900, photos: 37 },
  });
  const found = (await s.resolve(HOME, "zillow.com"))!;
  assert.deepEqual([found.readFrom.url, found.readFrom.current, found.price, found.photos.length], [NOW, true, 379_900, 16]);
  // A sold listing that names no other, or only other sold ones: nothing is found, and its old photos are not handed over.
  const alone = site({ [ROAD]: { status: "Sold", soldDate: "2026-03-23", price: 240_000, photos: 20 } });
  assert.equal(await alone.resolve(HOME, "zillow.com"), null);
  const both = site({ [ROAD]: { status: "Sold", soldDate: "2026-03-23", others: ["/listings/info/x--1"] }, [`${BASE}x--1`]: { status: "Off Market" } });
  assert.equal(await both.resolve(HOME, "zillow.com"), null);
  assert.equal(both.asked.includes(`${BASE}x--1`), true);
  // Nor a page it names that is a rental of the home, or whose status is a word not known to mean "the listing now".
  for (const other of [{ status: "For Rent", price: 2_500 }, { status: "Active", rental: true, price: 2_500 }, { status: "Something New" }, { status: "Temporarily Off Market" }]) {
    const named = site({ [ROAD]: { status: "Sold", soldDate: "2026-03-23", others: ["/listings/info/x--1"] }, [`${BASE}x--1`]: other });
    assert.equal(await named.resolve(HOME, "zillow.com"), null, JSON.stringify(other));
  }
});

test("only a listing's own page, for this house, with photos", async () => {
  // Asked for a home it does not have, the site answers with another kind of page under the same link: no listing data.
  const area = site({ [ROAD]: `<html><head><title>Homes for sale in Fixture Falls, WA 98000</title></head><body><h1>4 Other Avenue, Fixture Falls, WA 98000</h1><img src="https://images.estately.net/other-home.jpg"></body></html>` });
  assert.equal(await area.resolve(HOME, "zillow.com"), null);
  // A listing's page whose own data says it is another house.
  const other = site({ [ROAD]: { street: "4823 Orchard Loop Road" } });
  assert.equal(await other.resolve(HOME, "zillow.com"), null);
  // Another zip code, and a listing with no photos at all.
  assert.equal(await site({ [ROAD]: { zip: "98001" } }).resolve(HOME, "zillow.com"), null);
  assert.equal(await site({ [ROAD]: { photos: 0 } }).resolve(HOME, "zillow.com"), null);
  // A status the page gives in a word not known here: not taken (it may be anything).
  assert.equal(await site({ [ROAD]: { status: "Something New" } }).resolve(HOME, "zillow.com"), null);
  // Pending is still the home's listing now, and is said in its own word.
  assert.deepEqual((await site({ [ROAD]: { status: "Pending" } }).resolve(HOME, "zillow.com"))!.readFrom.status, "Pending");
  // Its data does not say which house it is (no zip code in it): the address in the page's text is not taken for it.
  assert.equal(await site({ [ROAD]: estatelyHtml({}).replace('"zip":"98000"', '"zip":null') }).resolve(HOME, "zillow.com"), null);
  // Another street at the same number, in the same zip code.
  assert.equal(await site({ [ROAD]: { street: "4821 Maple Street" } }).resolve(HOME, "zillow.com"), null);
  // A listing with two photos of its own, followed on its page by other listings' cards: only its own two are its photos.
  const cards = Array.from({ length: 6 }, (_, i) => `<img src="https://images.estately.net/another-listing-${i}.jpg">`).join("");
  const thin = (await site({ [ROAD]: estatelyHtml({ photos: 2 }).replace("</body>", `${cards}</body>`) }).resolve(HOME, "zillow.com"))!;
  assert.deepEqual(thin.photos, ["https://images.estately.net/139_NWM1_0_1700000000.jpg", "https://images.estately.net/139_NWM1_1_1700000000.jpg"]);
  // The address the data gives is the page's: a nearby home's, read off the page's text, does not stand in for it.
  const nearby = site({ [ROAD]: estatelyHtml({ photos: 6 }).replace("<h1>4821 Orchard Loop Road, Fixture Falls, WA 98000</h1>", "<h1>4 Other Avenue, Fixture Falls, WA 98000</h1>") });
  assert.equal((await nearby.resolve(HOME, "zillow.com"))!.address, "4821 Orchard Loop Road, Fixture Falls, WA 98000");
});

test("the ways an address is written: the street's kind short and in full, and the city's name the other way; never more than a few links", () => {
  const c = estatelyCandidates("12 Oak Ave N, Saint Fixture, WA 98000");
  assert.deepEqual(c, [
    `${BASE}12-oak-ave-n-saint-fixture-wa-98000`,
    `${BASE}12-oak-avenue-n-saint-fixture-wa-98000`,
    `${BASE}12-oak-ave-n-st-fixture-wa-98000`,
    `${BASE}12-oak-avenue-n-st-fixture-wa-98000`,
  ]);
  assert.deepEqual(estatelyCandidates("12 Oak Ave, St. Charles, MO 63301").filter((u) => u.includes("saint-charles")).length, 2);
  for (const address of ["12 Oak Street, Fort Mount Saint Town, WA 98000", "8208 243rd Street Ct E, Graham, WA 98338"]) assert.equal(estatelyCandidates(address).length <= MAX_CANDIDATES, true, address);
  assert.deepEqual(estatelyCandidates("12 Oak Ave, Tacoma, WA"), []);
});

test("a look does not go on past its time: no page is asked for once it has passed, and each page is given only the time that is left", async () => {
  const clock = { now: 0, each: RESOLVE_MS };
  const s = site({ [ROAD]: { photos: 5 } }, clock);
  // The first link took all the time there was: the second, where the listing is, is not asked.
  assert.equal(await s.resolve(HOME, "zillow.com"), null);
  assert.equal(s.asked.length, 1);
  // Each page's own time: ten seconds at most, and less once less is left.
  const given: number[] = [];
  let now = 0;
  const slow = createResolver({ now: () => now, fetchPage: async (url, timeoutMs) => { given.push(timeoutMs); now += 9_000; return { info: { url, host: "estately.com", fetched: false, note: "404", photos: [] }, html: null }; } });
  assert.equal(await slow(HOME, "zillow.com"), null);
  assert.deepEqual(given, [10_000, RESOLVE_MS - 9_000]);
  // The pages a sold listing names are within the same time: the listing now is not asked for once it has passed.
  const late = { now: 0, each: RESOLVE_MS / 2 };
  const named = site({ [ROAD]: { status: "Sold", soldDate: "2026-03-23", others: ["/listings/info/x--1"] }, [`${BASE}x--1`]: { status: "Active" } }, late);
  assert.equal(await named.resolve(HOME, "zillow.com"), null);
  assert.equal(named.asked.includes(`${BASE}x--1`), false);
});
