import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import zlib from "node:zlib";
import { ZILLOW_GALLERY_SOURCE } from "./zillow-gallery-script.ts";
import { pageGallery } from "./page-gallery.ts";
import { parseListingHtml, photoKey, withGallery } from "./fetch-listing.ts";
import { galleryPages, GALLERY_LINK } from "./corpus-pages.mts";
import { bookmarkletCode } from "../../components/app/bookmarklet.tsx";

const EXTENSION = new URL("../../extension/", import.meta.url);
const read = (name: string) => fs.readFileSync(new URL(name, EXTENSION), "utf8");

/** The text of a page's data script, as document.getElementById(...).textContent gives it in a browser. */
function dataScript(html: string): { id: string; text: string } | null {
  const m = html.match(/<script id=["']?(__NEXT_DATA__|hdpApolloPreloadedData)["']?[^>]*>([\s\S]*?)<\/script>/i);
  return m ? { id: m[1].toLowerCase() === "__next_data__" ? "__NEXT_DATA__" : "hdpApolloPreloadedData", text: m[2] } : null;
}

/** A listing page as the button sees it: its data script, its <img>s, its text, its link. What it opens is caught. */
function fakePage(page: { link: string; html: string }) {
  const data = dataScript(page.html);
  const images = [...page.html.matchAll(/<img src="([^"]+)"/g)].map((m) => ({ currentSrc: m[1], src: m[1] }));
  const opened: string[] = [];
  const clicks: (() => void)[] = [];
  const document = {
    getElementById: (id: string) => (data && id === data.id ? { textContent: data.text } : null),
    images,
    body: { innerText: "$549,000 4 bd 3 ba 2,340 sqft 13013 224th St E, Graham, WA 98338", appendChild: () => {} },
    createElement: () => ({ style: {}, addEventListener: (_type: string, fn: () => void) => clicks.push(fn) }),
  };
  const context = vm.createContext({ document, location: { href: page.link }, window: { open: (url: string) => opened.push(url) }, URL, URLSearchParams, console });
  return { context, opened, clicks };
}

/** The photos a query string the button opened hands over. */
const handedOver = (url: string) => (new URL(url).searchParams.get("photos") ?? "").split(",").filter(Boolean);

test("the extension's zillow-gallery.js is exactly the shared source the bookmark uses, and loads before the button", () => {
  assert.ok(read("zillow-gallery.js").endsWith(`${ZILLOW_GALLERY_SOURCE}\n`), "extension/zillow-gallery.js must end with ZILLOW_GALLERY_SOURCE as it stands");
  const manifest = JSON.parse(read("manifest.json"));
  const listing = manifest.content_scripts.find((c: { js: string[] }) => c.js.includes("content-listing.js"));
  assert.deepEqual(listing.js, ["zillow-gallery.js", "content-listing.js"]);
  assert.equal(manifest.version, "0.4.1");
  // Version 0.4.1 (2026-11-30, the owner's "ok"): no "tabs" permission, which Chrome words as "Read your browsing
  // history". background.js only opens, reads (by "scripting" and the host permission) and closes its own tab, by id.
  assert.deepEqual(manifest.permissions, ["scripting"]);
  assert.doesNotMatch(read("manifest.json"), /"tabs"/);
  assert.doesNotMatch(read("background.js"), /tabs\.query|tab\.url|tab\.title|\.pendingUrl/);
  // Called RenoFlip, opening and working on www.renoflip.app (the old vercel.app address still works).
  assert.equal(manifest.name, "RenoFlip");
  const app = manifest.content_scripts.find((c: { js: string[] }) => c.js.includes("content-app.js"));
  for (const host of ["https://www.renoflip.app/*", "https://renoflip.app/*", "https://flip-nu-five.vercel.app/*"]) assert.ok(app.matches.includes(host), host);
  // The app's pages need no host permission (content scripts run from their matches; background.js fetches the portals
  // only), and the shipped extension does not run on a developer's localhost.
  for (const host of manifest.host_permissions) assert.match(host, /^https:\/\/\*\.(zillow|redfin|realtor|trulia)\.com\/\*$/, host);
  assert.ok(!app.matches.some((h: string) => /localhost/.test(h)));
  assert.match(read("content-listing.js"), /const APP = "https:\/\/www\.renoflip\.app";/);
  assert.match(read("content-listing.js"), /"Analyze in RenoFlip"/);
  for (const name of ["manifest.json", "content-listing.js"]) assert.doesNotMatch(read(name), /Analyze in flip|"flip"|in flip\b/, name);
  // The README names the old card ("flip") only to say how to find it.
  assert.doesNotMatch(read("README.md"), /Analyze in flip|# flip|in flip\b/);
  assert.doesNotMatch(ZILLOW_GALLERY_SOURCE, /`|\$\{/);
});

test("the button's reader and the app's reader take the same gallery from every kind of generated page", () => {
  const context = vm.createContext({ URL });
  vm.runInContext(ZILLOW_GALLERY_SOURCE, context);
  const button = context.renoflipZillowGallery as (text: string, url: string) => string[];
  let compared = 0;
  const found: string[] = [];
  for (const page of galleryPages(53, 11)) {
    const data = dataScript(page.html);
    if (!data) continue;
    compared++;
    // Arrays made inside the sandbox are compared by their contents.
    const got = [...button(data.text, page.link)];
    const want = pageGallery(page.html, page.link);
    if (JSON.stringify(got) !== JSON.stringify(want) && found.length < 6) found.push(`got ${got.length}, want ${want.length}  [${page.name}]`);
  }
  assert.ok(compared > 1_000, `only ${compared} pages`);
  assert.deepEqual(found, []);
});

test("the extension's button hands over the whole gallery, up to 30, and the page's own photos where the page has no data for the home", () => {
  const pages = [...galleryPages(1, 0)];
  const pick = (name: RegExp) => pages.find((p) => name.test(p.name))!;
  const run = (page: { link: string; html: string }) => {
    const { context, opened, clicks } = fakePage(page);
    vm.runInContext(read("zillow-gallery.js"), context);
    vm.runInContext(read("content-listing.js"), context);
    assert.equal(clicks.length, 1);
    clicks[0]();
    assert.equal(opened.length, 1);
    assert.match(opened[0], /^https:\/\/www\.renoflip\.app\/app\?/);
    // A query string a server takes: Vercel's limit is 14 KB for the whole address.
    assert.ok(opened[0].length < 14_000, `${opened[0].length} characters`);
    return { photos: handedOver(opened[0]), listing: new URL(opened[0]).searchParams.get("listing") };
  };
  const thirteen = pick(/^next data, the cache as a string \| originalPhotos \| sizes: up to 1536 \| 13 photos \| home: in the link and the page \| also: a nearby home's answer first \| tags: a cover photo and the first five in a strip \| whole$/);
  const got = run(thirteen);
  assert.deepEqual(got.photos, thirteen.gallery);
  assert.equal(got.listing, GALLERY_LINK);
  // Forty photos: thirty go in the query (the app reads sixteen of them).
  const forty = pick(/^next data, the cache as a string \| originalPhotos \| sizes: up to 1536 \| 40 photos \| home: in the link and the page \| also: nothing else \| tags: a cover photo and the first five in a strip \| whole$/);
  assert.equal(run(forty).photos.length, 30);
  // The link names another home than the page: the photos the page shows, as before.
  const other = pick(/home: the link names another home than the page \| also: nothing else \| tags: a cover photo and the first five in a strip \| whole$/);
  assert.deepEqual(run(other).photos, [...other.html.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]));
  // No page data at all (Redfin, a page that has none).
  assert.deepEqual(run({ link: thirteen.link, html: thirteen.tagsOnly }).photos, [...thirteen.tagsOnly.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]));
});

test("the Send to RenoFlip bookmark hands over the same gallery, and the page's own photos where there is no data", () => {
  const pages = [...galleryPages(1, 0)];
  const thirteen = pages.find((p) => /^older page data, its cache as a string \| responsivePhotos \| sizes: up to 2048, wider than taken \| 13 photos \| home: in the page only \| also: the home's answer twice \| tags: a nearby home's card photo too \| whole$/.test(p.name))!;
  const code = bookmarkletCode("https://www.renoflip.app");
  assert.ok(code.startsWith("javascript:"));
  const run = (page: { link: string; html: string }) => {
    const { context, opened } = fakePage(page);
    vm.runInContext(decodeURIComponent(code.slice("javascript:".length)), context);
    assert.equal(opened.length, 1);
    assert.match(opened[0], /^https:\/\/www\.renoflip\.app\/app\/analyze\?listing=/);
    return handedOver(opened[0]);
  };
  assert.deepEqual(run(thirteen), thirteen.gallery);
  assert.deepEqual(run({ link: thirteen.link, html: thirteen.tagsOnly }), [...thirteen.tagsOnly.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]));
});

/** The files in a zip, by name (stored or deflated entries; enough for the extension's own zip). */
function unzip(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataAt, dataAt + size);
    out.set(name, (method === 8 ? zlib.inflateRawSync(raw) : raw).toString("utf8"));
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

test("the extension the app offers for download (public/flip-extension.zip) is the extension folder as it stands", () => {
  const files = unzip(fs.readFileSync(new URL("../../public/flip-extension.zip", import.meta.url)));
  const folder = fs.readdirSync(EXTENSION).filter((f) => !f.startsWith("."));
  assert.deepEqual([...files.keys()].sort(), folder.sort());
  for (const name of folder) assert.equal(files.get(name), read(name), `${name} differs: rebuild the zip (cd extension && zip -X ../public/flip-extension.zip *)`);
});

test("the button's rule for a short gallery is the app's: the same answer for every mix of gallery and page photos", () => {
  const context = vm.createContext({ URL });
  vm.runInContext(ZILLOW_GALLERY_SOURCE, context);
  const merge = context.renoflipWithGallery as (g: string[], s: string[], cap: number) => string[];
  const link = (home: number, n: number, size: string) => `https://photos.zillowstatic.example/fp/${String(home * 100 + n).padStart(32, "c")}-${size}.jpg`;
  // mulberry32: a small generator that covers every length (a plain multiply in doubles loses its low bits).
  let seed = 7;
  const next = (k: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % k;
  };
  let alone = 0;
  let thin = 0;
  for (let round = 0; round < 3_000; round++) {
    const gallery = Array.from({ length: next(10) }, () => link(1, next(12), "uncropped_scaled_within_1536_1152"));
    const shown = Array.from({ length: next(20) }, () => link(next(3) === 0 ? 2 + next(12) : 1, next(12), "d_d"));
    const tags = [...new Set(shown)];
    // The app's rule, its own way of saying which photo is which, cut to the cap the button uses.
    const once = gallery.filter((u, i, all) => all.findIndex((v) => photoKey(v) === photoKey(u)) === i);
    const app = withGallery(once, tags, photoKey).slice(0, 30);
    assert.deepEqual([...merge(gallery, tags, 30)], app, JSON.stringify({ gallery, tags }));
    if (once.length >= 5 && tags.length > once.length) alone++;
    else if (once.length > 0 && once.length < 5 && tags.length > once.length) thin++;
  }
  // Both sides of the threshold were met many times.
  assert.ok(alone > 300 && thin > 300, JSON.stringify({ alone, thin }));
});

test("the app, the extension's button and the bookmark give the same photos for every page whose data names the home", () => {
  const code = decodeURIComponent(bookmarkletCode("https://www.renoflip.app").slice("javascript:".length));
  let compared = 0;
  const found: string[] = [];
  for (const page of galleryPages(29, 3)) {
    if (!page.gallery) continue;
    compared++;
    const app = parseListingHtml(page.link, page.html).photos;
    const ext = fakePage(page);
    vm.runInContext(read("zillow-gallery.js"), ext.context);
    vm.runInContext(read("content-listing.js"), ext.context);
    ext.clicks[0]();
    const bm = fakePage(page);
    vm.runInContext(code, bm.context);
    const button = handedOver(ext.opened[0]).slice(0, 16);
    const bookmark = handedOver(bm.opened[0]).slice(0, 16);
    if ((JSON.stringify(button) !== JSON.stringify(app) || JSON.stringify(bookmark) !== JSON.stringify(app)) && found.length < 6) found.push(`app ${app.length}, button ${button.length}, bookmark ${bookmark.length}  [${page.name}]`);
  }
  assert.ok(compared > 500, `only ${compared} pages`);
  assert.deepEqual(found, []);
});
