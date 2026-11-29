import { test } from "node:test";
import assert from "node:assert/strict";
import { BODIES, GALLERY_HOME, HOUSES, WAYS, faults, galleryPages, pages, previews, type Reader } from "./corpus-pages.mts";
import { parseFetchedListing, parseListingHtml, parsePastedListing } from "./fetch-listing.ts";
import { prefillFromParams } from "./prefill.ts";

/**
 * Generated listing pages with known answers.
 *
 * The reader's other tests are single pages, each written after something
 * went wrong on a page like it. That was not enough: a rule added for one
 * page quietly changed what was read on others (an asking price skipped for
 * a neighbour's, a similar home's bedrooms taken for the house's, the
 * house's own price box taken for another home's card). So this reads
 * ordinary pages built out of small parts in every combination
 * (corpus-pages.mts), every way a page arrives. The price, the beds, the
 * baths, the living area, the address and the year built each have to be the
 * house's own, or absent where the page does not state it. Never another
 * home's, and never missing where the page does state it. And what a page
 * says only of the homes it goes on to show (how long one has been listed)
 * is not read at all.
 *
 * The parts are written by hand in the way listing sites lay their pages
 * out. No site was read to make them, so this says nothing about how well
 * the reader does on real pages: only that it does not mix houses up, or
 * lose the house, on pages built like these.
 *
 * `npm test` reads a spread of about 6,800 of the pages. To read all 20.4
 * million (several hours in one process): FLIP_CORPUS=full npm test.
 * One house and one kind of page at a time, in twelve processes side by
 * side, it takes about half an hour:
 *   FLIP_CORPUS=full npx tsx --test --test-name-pattern="Graham.*plain" lib/listing/corpus.test.mts
 */
const EVERY = process.env.FLIP_CORPUS === "full" ? 1 : 3001;

const reader: Reader = {
  pasted: (text) => parsePastedListing("", text),
  button: (text) => prefillFromParams({ listing: "https://www.windfall.example/listing/2301234", text })!.listing,
  fetched: (url, html) => parseFetchedListing(url, html),
  server: (url, html) => parseListingHtml(url, html),
};

for (const [h, house] of HOUSES.entries())
  for (const [b, body] of BODIES.entries())
    test(`generated pages for ${house.address}, ${body} page: every field is the house's own`, () => {
      const preview = previews(house, body);
      const found: string[] = [];
      let read = 0;
      // A different spread for each house and kind of page.
      for (const page of pages(house, body, EVERY, ((h * BODIES.length + b) * 97) % EVERY)) {
        for (const [name, way] of Object.entries(WAYS)) {
          read++;
          for (const fault of faults(house, body, page, way, way.read(reader, page, preview))) {
            if (found.length < 12) found.push(`${name}: ${fault.field} ${fault.kind === "missing" ? "not read" : `read as ${JSON.stringify(fault.value)}`}  [${page.name}]`);
          }
        }
      }
      assert.ok(read >= 2_500, `only ${read} readings were made`);
      assert.deepEqual(found, []);
    });

/**
 * The home's photo gallery in the page's data (2026-11-29; page-gallery.ts): generated pages in every combination of
 * where the data stands, which list and sizes the photos come in, how many there are, where the page says which home
 * it is, what else the cache holds and whether the data is whole (corpus-pages.mts galleryPages). Read every way a
 * page with its data reaches the reader, each must give exactly the home's photos, in the page's order, in the size
 * taken (the largest JPEG no wider than 1536, else the narrowest), at most 16, and never another home's. A page whose
 * data cannot be used (no home named, a link and a page naming two homes, data cut short or not JSON) reads exactly as
 * the same page without its data. `npm test` reads a spread; FLIP_CORPUS=full reads all 81,600 (a minute or two).
 */
const GALLERY_EVERY = process.env.FLIP_CORPUS === "full" ? 1 : 37;
const GALLERY_WAYS: Record<string, (link: string, html: string) => string[]> = {
  "the server": (link, html) => parseListingHtml(link, html).photos,
  "the browser's own fetch": (link, html) => parseFetchedListing(link, html).photos,
  "a pasted page's source, with its link": (link, html) => parsePastedListing(html, "$549,000\n4 bd 3 ba 2,340 sqft\n13013 224th St E, Graham, WA 98338", link).photos,
};

test("generated gallery pages: the home's own photos, all of them, in order, in the size taken, and no other home's", () => {
  const found: string[] = [];
  let read = 0;
  let galleries = 0;
  for (const page of galleryPages(GALLERY_EVERY, 5)) {
    if (page.gallery) galleries++;
    for (const [name, way] of Object.entries(GALLERY_WAYS)) {
      read++;
      const got = way(page.link, page.html);
      const want = page.gallery ?? way(page.link, page.tagsOnly);
      if (JSON.stringify(got) !== JSON.stringify(want) && found.length < 8) found.push(`${name}: got ${got.length} [${got.slice(0, 2).join(" ")}…], want ${want.length} [${want.slice(0, 2).join(" ")}…]  [${page.name}]`);
      // Whatever the page, a photo of the home next door is never taken from its data.
      if (page.gallery && got.some((u) => !u.includes(GALLERY_HOME)) && found.length < 8) found.push(`${name}: another home's photo  [${page.name}]`);
    }
  }
  assert.ok(read >= 6_000 || process.env.FLIP_CORPUS === "full", `only ${read} readings were made`);
  assert.ok(galleries > 0);
  assert.deepEqual(found, []);
});
