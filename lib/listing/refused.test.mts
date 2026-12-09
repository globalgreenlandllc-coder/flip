/**
 * A listing link its site would not let the server read (2026-12-05): which house a link says it is (Homes.com now
 * too), and the home as the analysis takes it from the for-sale records.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LISTING_VIAS, addressFromUrl } from "./fetch-listing.ts";
import { isRefusedHome, refusedHome, refusedWhy, sameWriting, tidyAddress, wholeAddress } from "./refused.ts";

const NOW = new Date("2026-12-05T18:00:00.000Z");

test("a Homes.com link says which house it is, without its ZIP code; other pages of that site say nothing", () => {
  assert.equal(addressFromUrl("https://www.homes.com/property/8208-243rd-street-ct-e-graham-wa/x1y2z3/"), "8208 243rd Street Ct E, Graham, WA");
  assert.equal(addressFromUrl("https://www.homes.com/property/12-oak-ave-fort-worth-tx/k9d2/"), "12 Oak Ave, Fort Worth, TX");
  assert.equal(addressFromUrl("https://www.homes.com/property/12-oak-ave-tacoma-wa/k9d2"), "12 Oak Ave, Tacoma, WA");
  for (const not of ["https://www.homes.com/real-estate-agents/someone/", "https://www.homes.com/property/oak-ave-tacoma-wa/k9d2/", "https://www.homes.com/tacoma-wa/", "https://redf.in/AbC123"]) assert.equal(addressFromUrl(not), undefined, not);
  // Only on Homes.com, and only with a US state at the end: "/property/…" is a path of many sites, whose words are not an address.
  for (const not of ["https://example.com/property/3-bed-house-for-sale-in/123", "https://www.rightmove.co.uk/property/12-oak-hill-rd/abc", "https://nothomes.com/property/12-oak-ave-tacoma-wa/k9d2/", "https://www.homes.com/property/12-oak-hill-zz/abc/"]) assert.equal(addressFromUrl(not), undefined, not);
  // The sites read before are read as before.
  assert.equal(addressFromUrl("https://www.redfin.com/WA/Graham/8208-243rd-Street-Ct-E-98338/home/123"), "8208 243rd Street Ct E, Graham, WA 98338");
});

test("the home as the analysis takes it: the link kept, the records' address, price, size and rooms, no photos", () => {
  const home = refusedHome({ url: "https://www.homes.com/property/12-oak-ave-tacoma-wa/k9d2/", host: "homes.com", address: "12 Oak Ave, Tacoma, WA", record: { address: "12 Oak Ave, Tacoma, WA 98402", price: 450_000, beds: 3, baths: 2, sqft: 1_640 }, now: NOW });
  assert.deepEqual(
    { url: home.url, host: home.host, fetched: home.fetched, address: home.address, price: home.price, beds: home.beds, baths: home.baths, sqft: home.sqft, photos: home.photos, read: home.read },
    { url: "https://www.homes.com/property/12-oak-ave-tacoma-wa/k9d2/", host: "homes.com", fetched: false, address: "12 Oak Ave, Tacoma, WA 98402", price: 450_000, beds: 3, baths: 2, sqft: 1_640, photos: [], read: { at: NOW.toISOString(), via: "records" } },
  );
  assert.equal(isRefusedHome(home), true);
  assert.ok(LISTING_VIAS.includes("records"));
  assert.equal(home.facts?.price?.value, 450_000);
});

test("no record: the address the link said and nothing else; no address either: the form asks for both", () => {
  const noRecord = refusedHome({ url: "https://www.zillow.com/homedetails/x/1_zpid/", host: "zillow.com", address: "12 Oak Ave, Tacoma, WA 98402", record: null, now: NOW });
  assert.deepEqual([noRecord.address, noRecord.price, noRecord.beds, noRecord.photos], ["12 Oak Ave, Tacoma, WA 98402", undefined, undefined, []]);
  const nothing = refusedHome({ url: "https://redf.in/AbC123", host: "redf.in", address: "", record: null, now: NOW });
  assert.deepEqual([nothing.address, nothing.price, nothing.read?.via], [undefined, undefined, "records"]);
  // A figure that is not a home's (a price of 3, 40 bedrooms) is not taken from the records.
  const odd = refusedHome({ url: "", host: "zillow.com", address: "12 Oak Ave, Tacoma, WA 98402", record: { address: "12 Oak Ave, Tacoma, WA 98402", price: 3, beds: 400, baths: null, sqft: null }, now: NOW });
  assert.deepEqual([odd.price, odd.beds], [undefined, undefined]);
});

test("what the person's own browser had read of the page is kept and stands over the records", () => {
  const home = refusedHome({
    url: "https://www.zillow.com/homedetails/x/1_zpid/",
    host: "zillow.com",
    address: "12 Oak Ave, Tacoma, WA 98402",
    record: { address: "12 Oak Ave, Tacoma, WA 98402", price: 999_000, beds: 9, baths: 2, sqft: 1_640 },
    now: NOW,
    known: { url: "https://www.zillow.com/homedetails/x/1_zpid/", host: "zillow.com", fetched: true, address: "12 Oak Ave, Tacoma, WA 98402", price: 450_000, beds: 3, photos: ["https://photos.example/left-behind.jpg"], description: { text: "Sold as-is.", where: "page" } as never, read: { at: "2026-12-05T17:00:00.000Z", via: "paste" } },
  });
  assert.deepEqual([home.price, home.beds, home.baths, home.sqft, home.photos, home.fetched], [450_000, 3, 2, 1_640, [], false]);
  assert.deepEqual(home.read, { at: NOW.toISOString(), via: "records", with: ["paste"] });
  assert.ok(home.description);
});

test("the records' own writing of the address wins over the link's words: it has the ZIP code and the city", () => {
  // The link was read without its page: its words ran street and city together, and (Homes.com) gave no ZIP code.
  const linkSaid = { url: "https://www.homes.com/property/12-oak-ave-maple-hollow-wa/k9d2/", host: "homes.com", fetched: false, address: "12 Oak Ave Maple, Hollow, WA", photos: [], facts: { address: { value: "12 Oak Ave Maple, Hollow, WA", source: "link" as const } } };
  const home = refusedHome({ url: linkSaid.url, host: "homes.com", address: linkSaid.address, record: { address: "12 Oak Ave, Maple Hollow, WA 98000", price: 450_000, beds: 3, baths: 2, sqft: 1_640 }, now: NOW, known: linkSaid });
  assert.equal(home.address, "12 Oak Ave, Maple Hollow, WA 98000");
  assert.deepEqual(home.facts?.address, { value: "12 Oak Ave, Maple Hollow, WA 98000", source: "data" });
  // No record: the link's words stand, and the form is told the ZIP code is missing.
  const alone = refusedHome({ url: linkSaid.url, host: "homes.com", address: linkSaid.address, record: null, now: NOW, known: linkSaid });
  assert.equal(alone.address, "12 Oak Ave Maple, Hollow, WA");
  assert.deepEqual([wholeAddress(home.address), wholeAddress(alone.address)], [true, false]);
});

test("a whole address is a street, then a state and its ZIP code; a typed one is put in one form", () => {
  for (const yes of ["12 Oak Ave, Tacoma, WA 98402", "12 Oak Ave, Tacoma, WA 98402-1234", "12 Oak Ave, Tacoma WA 98402", "12 Oak Ave, Apt 3, Tacoma, WA 98402", "12 oak ave tacoma wa 98402"]) assert.equal(wholeAddress(yes), true, yes);
  // A ZIP code alone, a city with one, a street without its ZIP code, nothing: not a house's whole address.
  for (const no of ["13013", "Tacoma, WA 98402", "WA 98402", "12 Oak Ave, Tacoma, WA", "98402 Oak Ave, Tacoma, WA", "", undefined, null]) assert.equal(wholeAddress(no), false, String(no));
  assert.equal(tidyAddress("  12 Oak Ave,  Tacoma wa 98402 "), "12 Oak Ave, Tacoma, WA 98402");
  assert.equal(tidyAddress("12 Oak Ave, Apt 3, Tacoma, WA, 98402-1234"), "12 Oak Ave, Apt 3, Tacoma, WA 98402-1234");
});

test("why no photos were read, as the result says it", () => {
  assert.equal(refusedWhy("zillow.com"), "zillow.com would not let RenoFlip read the listing's page, so no photos were read.");
  assert.equal(refusedWhy(""), "The listing site would not let RenoFlip read the listing's page, so no photos were read.");
  assert.equal(isRefusedHome({ read: { at: "", via: "finder" } }), false);
  assert.equal(isRefusedHome(null), false);
});

test("an address written the same way: the same words and commas, whatever the case and spacing; never two empty ones", () => {
  assert.equal(sameWriting("12 Oak Ave, Tacoma, WA 98402", "12 oak ave ,  tacoma,WA   98402"), true);
  // Without the comma that says where the street ends, without its ZIP code, or with the street written another way:
  // another writing, and the listing is looked for again by it.
  assert.equal(sameWriting("12 Oak Ave, Tacoma, WA 98402", "12 Oak Ave Tacoma, WA 98402"), false);
  assert.equal(sameWriting("12 Oak Ave, Tacoma, WA 98402", "12 Oak Ave, Tacoma, WA"), false);
  assert.equal(sameWriting("12 Oak Ave, Tacoma, WA 98402", "12 Oak Avenue, Tacoma, WA 98402"), false);
  for (const none of [null, undefined, "", "  "]) assert.equal(sameWriting(none, none), false, String(none));
  assert.equal(sameWriting("12 Oak Ave, Tacoma, WA 98402", null), false);
});
