import { test } from "node:test";
import assert from "node:assert/strict";
import { pageGallery, zpidFromUrl, GALLERY_MAX_WIDTH, THIN_GALLERY } from "./page-gallery.ts";
import { parseFetchedListing, parseListingHtml, MAX_LISTING_PHOTOS, photoKey, withGallery } from "./fetch-listing.ts";

// Made-up homes and photos in the shape of a Zillow page (2026-11-29). No page was copied: the hosts are .example and
// the photo identities are invented.
const HOST = "https://photos.zillowstatic.example/fp/";
const hash = (home: number, n: number) => `${home}${String(n).padStart(4, "0")}`.padStart(32, "b");
const LINK = "https://www.zillow.example/homedetails/1420-Stand-Ave-Seattle-WA-98101/77001_zpid/";

function photo(home: number, n: number, widths = [800, 1024, 1344, 1536]) {
  const name: Record<number, string> = { 800: "d_d", 1024: "o_a", 1344: "uncropped_scaled_within_1344_1008", 1536: "uncropped_scaled_within_1536_1152", 2048: "uncropped_scaled_within_2048_1536" };
  return { caption: "", mixedSources: { jpeg: widths.map((w) => ({ url: `${HOST}${hash(home, n)}-${name[w]}.jpg`, width: w })), webp: widths.map((w) => ({ url: `${HOST}${hash(home, n)}-${name[w]}.webp`, width: w })) } };
}
const taken = (home: number, n: number) => `${HOST}${hash(home, n)}-uncropped_scaled_within_1536_1152.jpg`;

/** A page of home 77001 with `count` photos in its data and the first five as tags, and whatever else is asked. */
function zillowPage(count: number, extra: { answers?: Record<string, unknown>; pageZpid?: number | null; tags?: string } = {}) {
  const answers = {
    ...(extra.answers ?? {}),
    'ForSalePriorityQuery{"zpid":77001}': { property: { zpid: 77001, photoCount: count, originalPhotos: Array.from({ length: count }, (_, i) => photo(77001, i + 1)), responsivePhotos: [] } },
  };
  const data = { props: { pageProps: { componentProps: { gdpClientCache: JSON.stringify(answers), ...(extra.pageZpid === null ? {} : { zpid: extra.pageZpid ?? 77001 }) } } } };
  const tags = extra.tags ?? [`<meta property="og:image" content="${HOST}${hash(77001, 1)}-cc_ft_1536.jpg">`, ...Array.from({ length: Math.min(5, count) }, (_, i) => `<img src="${HOST}${hash(77001, i + 1)}-d_d.jpg">`)].join("");
  return `<html><head><title>1420 Stand Ave, Seattle, WA 98101 | Zillow</title></head><body><div>$549,000</div>${tags}<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`;
}

test("the home's link names it: .../<zpid>_zpid/", () => {
  assert.equal(zpidFromUrl(LINK), "77001");
  assert.equal(zpidFromUrl("https://www.zillow.example/homedetails/77001_zpid"), "77001");
  assert.equal(zpidFromUrl("https://www.zillow.example/homes/1420-Stand-Ave_rb/"), null);
  assert.equal(zpidFromUrl("https://www.zillow.example/homedetails/x/0_zpid/"), null);
  assert.equal(zpidFromUrl("not a link"), null);
});

test("a page that shows five of its home's thirteen photos gives all thirteen, in the page's order, the five first", () => {
  const html = zillowPage(13);
  const before = parseListingHtml(LINK, html.replace(/<script id="__NEXT_DATA__"[\s\S]*<\/script>/, "")).photos;
  assert.equal(before.length, 5);
  for (const read of [parseListingHtml(LINK, html), parseFetchedListing(LINK, html)]) {
    assert.deepEqual(read.photos, Array.from({ length: 13 }, (_, i) => taken(77001, i + 1)));
    // The five the tags gave are still there, in the same order, now in the size taken.
    assert.deepEqual(read.photos.slice(0, 5).map((u) => u.split("/fp/")[1].slice(0, 32)), before.map((u) => u.split("/fp/")[1].slice(0, 32)));
  }
});

test("only the home the page is about: other homes in the cache, and a link naming another home, give nothing of theirs", () => {
  const nearby = { 'NearbyQuery{"zpid":77002}': { property: { zpid: 77002, originalPhotos: [photo(77002, 1), photo(77002, 2)] } } };
  const withNearby = parseListingHtml(LINK, zillowPage(3, { answers: nearby })).photos;
  assert.deepEqual(withNearby, [taken(77001, 1), taken(77001, 2), taken(77001, 3)]);
  // The link names 77002; the page says it is 77001 and holds 77002 among its others: neither home's photos come from the data.
  const other = "https://www.zillow.example/homedetails/x/77002_zpid/";
  const mixed = parseListingHtml(other, zillowPage(3, { answers: nearby })).photos;
  assert.ok(!mixed.some((u) => u.includes(hash(77002, 1))));
  assert.equal(pageGallery(zillowPage(3, { answers: nearby }), other).length, 0);
  // A link without a zpid: the page's own word decides. Neither: nothing.
  assert.equal(pageGallery(zillowPage(3), "https://www.zillow.example/homes/x_rb/").length, 3);
  assert.equal(pageGallery(zillowPage(3, { pageZpid: null }), "https://www.zillow.example/homes/x_rb/").length, 0);
});

test("the size taken: the largest JPEG no wider than 1536, else the narrowest; WebP never", () => {
  const html = (widths: number[]) =>
    `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { componentProps: { zpid: 77001, gdpClientCache: JSON.stringify({ q: { property: { zpid: 77001, originalPhotos: [photo(77001, 1, widths)] } } }) } } } })}</script>`;
  assert.match(pageGallery(html([800, 1024, 1536, 2048]), LINK)[0], /within_1536_1152\.jpg$/);
  assert.match(pageGallery(html([2048]), LINK)[0], /within_2048_1536\.jpg$/);
  assert.match(pageGallery(html([800]), LINK)[0], /d_d\.jpg$/);
  assert.equal(GALLERY_MAX_WIDTH, 1536);
});

test("a cache cut short, data that is not JSON, or no data at all: the page's tags, as before", () => {
  const whole = zillowPage(8);
  const tagsOnly = parseListingHtml(LINK, whole.replace(/<script id="__NEXT_DATA__"[\s\S]*<\/script>/, "")).photos;
  const cut = whole.replace(/("gdpClientCache":")(.*?)(",")/, (_m, a, b, c) => a + b.slice(0, Math.floor(b.length / 2)) + c);
  assert.notEqual(cut, whole);
  assert.deepEqual(parseListingHtml(LINK, cut).photos, tagsOnly);
  assert.deepEqual(parseListingHtml(LINK, whole.replace('type="application/json">', 'type="application/json">window.x=')).photos, tagsOnly);
});

test("more photos than are read: the first sixteen", () => {
  const photos = parseListingHtml(LINK, zillowPage(40)).photos;
  assert.equal(photos.length, MAX_LISTING_PHOTOS);
  assert.deepEqual(photos, Array.from({ length: 16 }, (_, i) => taken(77001, i + 1)));
});

test("page data built to be slow or huge is read in time, and gives no more than a listing's photos", () => {
  const shapes: Record<string, string> = {
    "endless brackets in the data": `<script id="__NEXT_DATA__">${"[".repeat(2_000_000)}</script>`,
    "endless brackets in the cache": `<script id="__NEXT_DATA__">{"props":{"pageProps":{"componentProps":{"zpid":77001,"gdpClientCache":"${"[".repeat(1_900_000)}"}}}}</script>`,
    "data larger than any page's": `<script id="__NEXT_DATA__">{"a":"${"x".repeat(3_000_000)}"}</script>`,
    "an unclosed data script": `<script id="__NEXT_DATA__">{"props":` + "x".repeat(2_000_000),
    "thousands of data scripts": `<script id="__NEXT_DATA__">{}</script>`.repeat(40_000),
    "a hundred thousand photos": `<script id="__NEXT_DATA__">${JSON.stringify({ zpid: 77001, apiCache: { q: { property: { zpid: 77001, photos: Array.from({ length: 100_000 }, (_, i) => ({ url: `${HOST}${hash(77001, i)}-p_f.jpg` })) } } } })}</script>`,
    "a cache of a hundred thousand answers": `<script id="__NEXT_DATA__">${JSON.stringify({ zpid: 77001, apiCache: Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`q${i}`, { property: { zpid: i } }])) })}</script>`,
    "data nested deep": `<script id="__NEXT_DATA__">${'{"a":'.repeat(50_000)}1${"}".repeat(50_000)}</script>`,
  };
  for (const [name, html] of Object.entries(shapes)) {
    const started = process.hrtime.bigint();
    const info = parseListingHtml(LINK, html);
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(ms < 1_500, `${name}: ${Math.round(ms)} ms`);
    assert.ok(info.photos.length <= MAX_LISTING_PHOTOS, name);
  }
});

test("a gallery of five or more, or at least as long as the page's photos, is the answer; a thin shorter one comes first and the page's other photos follow", () => {
  assert.equal(THIN_GALLERY, 5);
  const g = (n: number) => `${HOST}${hash(77001, n)}-uncropped_scaled_within_1536_1152.jpg`;
  const t = (n: number) => `${HOST}${hash(77001, n)}-d_d.jpg`;
  const nearby = `${HOST}${hash(77002, 1)}-p_e.jpg`;
  assert.deepEqual(withGallery([], [t(1), t(2)], photoKey), [t(1), t(2)]);
  assert.deepEqual(withGallery([g(1), g(2), g(3)], [t(1), t(2)], photoKey), [g(1), g(2), g(3)]);
  // As many: the gallery alone, even where the page shows a photo the gallery does not have (another home's card).
  assert.deepEqual(withGallery([g(1), g(2)], [t(1), nearby], photoKey), [g(1), g(2)]);
  // Thin and fewer: the gallery's photo in its own size, then the page's others, each photo once.
  assert.deepEqual(withGallery([g(1)], [t(1), t(2), t(3), t(2)], photoKey), [g(1), t(2), t(3)]);
  // Five or more is not thin: alone, however many the page shows.
  const five = [1, 2, 3, 4, 5].map(g);
  assert.deepEqual(withGallery(five, [1, 2, 3, 4, 5, 6, 7, 8].map(t), photoKey), five);
  // The second review's page: 13 in the data, 6 of the home's photos shown and 12 nearby homes' cards. The 13, alone.
  const thirteen = Array.from({ length: 13 }, (_, i) => g(i + 1));
  const cards = Array.from({ length: 12 }, (_, i) => `${HOST}${hash(77002 + i, 1)}-p_e.jpg`);
  assert.deepEqual(withGallery(thirteen, [...[1, 2, 3, 4, 5, 6].map(t), ...cards], photoKey), thirteen);
});

test("the second review's page, read whole: a gallery of 13 beside 6 shown photos and 12 nearby cards gives the 13 and no card", () => {
  const cards = Array.from({ length: 12 }, (_, i) => `<img src="${HOST}${hash(77002 + i, 1)}-p_e.jpg" alt="Nearby home">`).join("");
  const html = zillowPage(13, { tags: [...Array.from({ length: 6 }, (_, i) => `<img src="${HOST}${hash(77001, i + 1)}-d_d.jpg">`), cards].join("") });
  for (const read of [parseListingHtml(LINK, html), parseFetchedListing(LINK, html)]) {
    assert.deepEqual(read.photos, Array.from({ length: 13 }, (_, i) => taken(77001, i + 1)));
    assert.ok(!read.photos.some((u) => /p_e\.jpg$/.test(u)));
  }
});

test("the reviewer's page: data that lists one photo, a page that shows five, gives all five, the data's first", () => {
  const data = { props: { pageProps: { componentProps: { zpid: 77001, gdpClientCache: JSON.stringify({ q: { property: { zpid: 77001, originalPhotos: [photo(77001, 1)] } } }) } } } };
  const html = `<html><body>${Array.from({ length: 5 }, (_, i) => `<img src="${HOST}${hash(77001, i + 1)}-d_d.jpg">`).join("")}<script id="__NEXT_DATA__">${JSON.stringify(data)}</script></body></html>`;
  assert.deepEqual(parseListingHtml(LINK, html).photos, [taken(77001, 1), ...[2, 3, 4, 5].map((n) => `${HOST}${hash(77001, n)}-d_d.jpg`)]);
});
