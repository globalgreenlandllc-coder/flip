import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_TRIES, canonicalHome, homeLinks, linkForHome, linksForHome, readZillowByAddress, zillowSearchUrl, type PageFetch } from "./zillow-read.ts";

// Made-up homes and photos in the shape of Zillow's pages (2026-11-30). No page was copied: the photo host is .example
// and the homes, prices and identities are invented.
const HOST = "https://photos.zillowstatic.example/fp/";
const HOME = { address: "1420 Stand Ave, Seattle, WA 98101", price: 549_000 };
const LINK = "https://www.zillow.com/homedetails/1420-Stand-Ave-Seattle-WA-98101/77001_zpid/";
const OTHER = "https://www.zillow.com/homedetails/1422-Stand-Ave-Seattle-WA-98101/77002_zpid/";

const photo = (zpid: number, n: number) => ({ caption: "", mixedSources: { jpeg: [{ url: `${HOST}${zpid}-${n}-uncropped_scaled_within_1536_1152.jpg`, width: 1536 }] } });

/** A home's own page: its canonical link, its title, its price, and its whole gallery in the page's data. */
function homePage(o: { zpid?: number; title?: string; price?: string; photos?: number; canonical?: string | null } = {}) {
  const zpid = o.zpid ?? 77001;
  const answers = { [`ForSalePriorityQuery{"zpid":${zpid}}`]: { property: { zpid, originalPhotos: Array.from({ length: o.photos ?? 9 }, (_, i) => photo(zpid, i + 1)) } } };
  const data = { props: { pageProps: { componentProps: { zpid, gdpClientCache: JSON.stringify(answers) } } } };
  const canonical = o.canonical === null ? "" : `<link rel="canonical" href="${o.canonical ?? LINK}">`;
  return `<html><head><title>${o.title ?? "1420 Stand Ave, Seattle, WA 98101 | Zillow"}</title>${canonical}</head><body><div>${o.price ?? "$549,000"}</div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`;
}

/** A search page: no canonical home, its results' links written with escaped slashes in its data. */
function searchPage(links: string[]) {
  const results = links.map((l, i) => ({ zpid: 77001 + i, detailUrl: l, address: "x" }));
  return `<html><head><title>Seattle WA Real Estate | Zillow</title><link rel="canonical" href="https://www.zillow.com/seattle-wa/"></head><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { searchPageState: { cat1: { searchResults: { listResults: results } } } } } }).replace(/\//g, "\\/")}</script></body></html>`;
}

/** The browser button, answering each link from `pages` (anything else: no answer), and what it was asked. */
function button(pages: Record<string, string | "hang">) {
  const asked: string[] = [];
  const fetchPage: PageFetch = async (url) => {
    asked.push(url);
    const page = pages[url];
    if (page === "hang") return new Promise(() => {});
    return page === undefined ? { ok: false } : { ok: true, html: page };
  };
  return { asked, fetchPage };
}

test("Zillow's search link for an address, as 'See on Zillow' has it", () => {
  assert.equal(zillowSearchUrl("1420 Stand Ave, Seattle, WA 98101"), "https://www.zillow.com/homes/1420-Stand-Ave-Seattle-WA-98101_rb/");
  assert.equal(zillowSearchUrl("12 Elm St #4, Kent, WA 98030"), "https://www.zillow.com/homes/12-Elm-St-4-Kent-WA-98030_rb/");
});

test("the search opens the home's own page: its photos, from that page alone, as a reading through the browser", async () => {
  const b = button({ [zillowSearchUrl(HOME.address)]: homePage() });
  const got = await readZillowByAddress(HOME, b.fetchPage);
  assert.ok("listing" in got, JSON.stringify(got));
  assert.equal(got.listing.url, LINK);
  assert.equal(got.listing.photos.length, 9);
  assert.ok(got.listing.photos.every((u) => u.startsWith(`${HOST}77001-`)));
  assert.equal(got.listing.read?.via, "browser");
  assert.deepEqual(b.asked, [zillowSearchUrl(HOME.address)]);
});

test("a search page: the home's own link among its results, by the address the link spells, and that page", async () => {
  const html = searchPage([OTHER, LINK]);
  assert.deepEqual(homeLinks(html), [OTHER, LINK]);
  assert.equal(linkForHome(html, HOME.address), LINK);
  assert.equal(canonicalHome(html), null);
  const b = button({ [zillowSearchUrl(HOME.address)]: html, [LINK]: homePage() });
  const got = await readZillowByAddress(HOME, b.fetchPage);
  assert.ok("listing" in got, JSON.stringify(got));
  assert.deepEqual([got.listing.url, got.listing.photos.length, b.asked], [LINK, 9, [zillowSearchUrl(HOME.address), LINK]]);
});

test("a page that is not this home, or not at this price, or has no photos, is not used, and says why", async () => {
  const cases: [string, string, RegExp][] = [
    ["another house's page", homePage({ zpid: 77002, canonical: OTHER, title: "1422 Stand Ave, Seattle, WA 98101 | Zillow" }), /not this home: it is for another house \(1422 Stand Ave/],
    ["this house at another price", homePage({ price: "$420,000" }), /not this home: it gives another price \(\$420,000, not \$549,000\)/],
    ["this house with no photos", homePage({ photos: 0 }), /showed no photos/],
  ];
  for (const [name, page, why] of cases) {
    const got = await readZillowByAddress(HOME, button({ [zillowSearchUrl(HOME.address)]: page }).fetchPage);
    assert.ok("why" in got, name);
    assert.match(got.why, why, name);
  }
  // A search page without the home among its results: nothing else is fetched.
  const b = button({ [zillowSearchUrl(HOME.address)]: searchPage([OTHER]) });
  const none = await readZillowByAddress(HOME, b.fetchPage);
  assert.deepEqual([none, b.asked.length], [{ why: "Zillow's search did not show this home" }, 1]);
  // The result's link opens a page that says it is another home.
  const swapped = await readZillowByAddress(HOME, button({ [zillowSearchUrl(HOME.address)]: searchPage([LINK]), [LINK]: homePage({ zpid: 77002, canonical: OTHER }) }).fetchPage);
  assert.deepEqual(swapped, { why: "the page Zillow showed is another home's" });
  // A check page shown to the browser.
  const check = await readZillowByAddress(HOME, button({ [zillowSearchUrl(HOME.address)]: `<html><head><link rel="canonical" href="${LINK}"></head><body>Press &amp; Hold to confirm you are a human. px-captcha</body></html>` }).fetchPage);
  assert.ok("why" in check);
});

test("the read is bounded in time: a button that does not answer leaves it in time, with a reason", async () => {
  const b = button({ [zillowSearchUrl(HOME.address)]: "hang" });
  const began = Date.now();
  const got = await readZillowByAddress(HOME, b.fetchPage, { budgetMs: 300 });
  // Under the budget, nothing is asked; with a little budget, one ask that runs out.
  assert.ok(Date.now() - began < 2_000);
  assert.ok("why" in got);
  const slow = await readZillowByAddress(HOME, b.fetchPage, { budgetMs: 900 });
  assert.deepEqual(slow, { why: "Zillow did not answer your browser in time" });
  // A button that fails outright is the same: no page, a reason.
  assert.deepEqual(await readZillowByAddress(HOME, async () => { throw new Error("gone"); }), { why: "Zillow did not answer your browser in time" });
  // One that answers that Zillow turned it away (its check page, a 403): said as that.
  assert.deepEqual(await readZillowByAddress(HOME, button({}).fetchPage), { why: "Zillow turned your browser away" });
});

test("near twins on a search page: the link whose unit matches is tried first, and a wrong page is passed over for the next", async () => {
  const APT = { address: "1420 Stand Ave Apt 4, Seattle, WA 98101", price: 549_000 };
  const apt3 = "https://www.zillow.com/homedetails/1420-Stand-Ave-APT-3-Seattle-WA-98101/77003_zpid/";
  const apt4 = "https://www.zillow.com/homedetails/1420-Stand-Ave-APT-4-Seattle-WA-98101/77004_zpid/";
  // Apt 3 comes first in the page; both spell the number, the street's first word and the zip.
  const page = searchPage([apt3, apt4]);
  assert.deepEqual(linksForHome(page, APT.address), [apt4, apt3]);
  assert.equal(linkForHome(page, APT.address), apt4);
  const b = button({ [zillowSearchUrl(APT.address)]: page, [apt4]: homePage({ zpid: 77004, canonical: apt4, title: "1420 Stand Ave APT 4, Seattle, WA 98101 | Zillow" }) });
  const got = await readZillowByAddress(APT, b.fetchPage);
  assert.ok("listing" in got, JSON.stringify(got));
  assert.deepEqual([got.listing.url, b.asked], [apt4, [zillowSearchUrl(APT.address), apt4]]);

  // NE and SE at the same number: the one whose directions match first.
  const NE = { address: "2422 126th Ave NE, Bellevue, WA 98005", price: 1_499_000 };
  const se = "https://www.zillow.com/homedetails/2422-126th-Ave-SE-Bellevue-WA-98005/48987688_zpid/";
  const ne = "https://www.zillow.com/homedetails/2422-126th-Ave-NE-Bellevue-WA-98005/48987687_zpid/";
  assert.deepEqual(linksForHome(searchPage([se, ne]), NE.address), [ne, se]);

  // Two links the address alone cannot tell apart: the first page says it is another unit, so the next is tried.
  const twin = "https://www.zillow.com/homedetails/1420-Stand-Ave-Seattle-WA-98101/77009_zpid/";
  const b2 = button({ [zillowSearchUrl(HOME.address)]: searchPage([twin, LINK]), [twin]: homePage({ zpid: 77009, canonical: twin, title: "1420 Stand Ave #B, Seattle, WA 98101 | Zillow" }), [LINK]: homePage() });
  const second = await readZillowByAddress(HOME, b2.fetchPage);
  assert.ok("listing" in second, JSON.stringify(second));
  assert.deepEqual([second.listing.url, b2.asked], [LINK, [zillowSearchUrl(HOME.address), twin, LINK]]);

  // Never more than MAX_TRIES pages, and the last reason is said when none is this home's.
  const many = [1, 2, 3, 4].map((n) => `https://www.zillow.com/homedetails/1420-Stand-Ave-Seattle-WA-98101/7710${n}_zpid/`);
  const pages: Record<string, string> = { [zillowSearchUrl(HOME.address)]: searchPage(many) };
  for (const [i, link] of many.entries()) pages[link] = homePage({ zpid: 77101 + i, canonical: link, title: `1420 Stand Ave #${i + 1}, Seattle, WA 98101 | Zillow` });
  const b3 = button(pages);
  const none = await readZillowByAddress(HOME, b3.fetchPage);
  assert.equal(b3.asked.length, 1 + MAX_TRIES);
  assert.ok("why" in none && /not this home: it is not this home's unit/.test(none.why), JSON.stringify(none));
});
