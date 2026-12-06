/**
 * A home's own for-sale record by its address (2026-12-05): for a listing link its site will not let the server read.
 * One lookup of the person's, kept a day; the home itself or nothing; null, never an error, when it cannot be had.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryDataStore } from "./budget.ts";
import { createForSaleReader, forSaleKey, isAnAddress, isThatHome } from "./for-sale.ts";
import { TODAY, fakeRentcast, listing } from "./rentcast-fixtures.mts";

const SETTINGS = { key: "test-key", baseUrl: "https://api.test/v1", budget: { requests: 45, perPerson: 30, windowDays: 31 } };

function reader(listings: Record<string, unknown>[], rentcast: typeof SETTINGS | null = SETTINGS) {
  const api = fakeRentcast([], listings);
  const store = new MemoryDataStore();
  return { api, forSale: createForSaleReader({ rentcast: () => rentcast, store, now: () => TODAY, fetcher: api.fetch }) };
}

test("the home's for-sale record is found by its address: its asking price, size and rooms; asked once, then kept", async () => {
  const mine = listing(1, { asking: 250_000 });
  const address = String(mine.formattedAddress);
  const r = reader([mine, listing(2, { asking: 480_000 })]);
  const found = await r.forSale(address, "ann");
  assert.deepEqual([found?.address, found?.price, typeof found?.beds, typeof found?.sqft], [address, 250_000, "number", "number"]);
  // Asked as RentCast's sale listings take one home: by its address, active ones.
  const call = r.api.calls[0];
  assert.deepEqual([call.kind, call.params.address, call.params.status, r.api.calls.length], ["listings", address, "Active", 1]);
  // The second request of the same run asks nothing: the answer is kept.
  assert.equal((await r.forSale(address, "ann"))?.price, 250_000);
  assert.equal(r.api.calls.length, 1);
});

test("an address written without its ZIP code (a Homes.com link) finds the home, with the ZIP code the record gives", async () => {
  const mine = listing(1, { asking: 250_000 });
  const full = String(mine.formattedAddress);
  const r = reader([mine]);
  const found = await r.forSale(full.replace(/\s+\d{5}$/, ""), "ann");
  assert.equal(found?.address, full);
  assert.ok(!/\d{5}$/.test(String(r.api.calls[0].params.address)), "the address was asked for without its ZIP code");
});

test("no listing at that address, a record of another home, no data provider, or a provider that does not answer: null, never an error", async () => {
  const mine = listing(1, { asking: 250_000 });
  assert.equal(await reader([mine]).forSale("999 Nowhere Rd, Fixture Falls, WA 98000", "ann"), null);
  assert.equal(await reader([mine], null).forSale(String(mine.formattedAddress), "ann"), null);
  const down = reader([mine]);
  down.api.fail = { status: 500 };
  assert.equal(await down.forSale(String(mine.formattedAddress), "ann"), null);
  // Not an address at all: nothing is asked.
  const none = reader([mine]);
  assert.equal(await none.forSale("somewhere nice", "ann"), null);
  assert.equal(none.api.calls.length, 0);
});

test("which record is the home asked for: the same number, street, kind of street and unit, in the same place", () => {
  const home = { address: "4821 Orchard Loop Rd, Fixture Falls, WA 98000" };
  assert.equal(isThatHome("4821 Orchard Loop Rd, Fixture Falls, WA 98000", home), true);
  assert.equal(isThatHome("4821 orchard loop road, fixture falls, wa", home), true);
  // A link's words run street and city together, with the comma before the last word: still that home.
  assert.equal(isThatHome("4821 Orchard Loop Rd Fixture, Falls, WA 98000", home), true);
  assert.equal(isThatHome("4821 Orchard Loop Rd Fixture, Falls, WA", home), true);
  // Another number, street, kind of street, or place: not that home.
  assert.equal(isThatHome("4823 Orchard Loop Rd, Fixture Falls, WA 98000", home), false);
  assert.equal(isThatHome("482 Orchard Loop Rd, Fixture Falls, WA 98000", home), false);
  assert.equal(isThatHome("4821 Maple St, Fixture Falls, WA 98000", home), false);
  assert.equal(isThatHome("4821 Orchard Loop Ave, Fixture Falls, WA 98000", home), false);
  assert.equal(isThatHome("4821 Orchard Loop Rd, Elsewhere, WA 98111", home), false);
  // No ZIP code in the link (Homes.com): the same street in another city or state is another house.
  assert.equal(isThatHome("4821 Orchard Loop Rd, Fixture Falls, OR", home), false);
  assert.equal(isThatHome("4821 Orchard Loop Rd, Elsewhere, WA", home), false);
  // Another unit of the same building is another home, and so is the building without a unit.
  const condo = { address: "1200 Main St, Apt 4, Fixture Falls, WA 98000" };
  assert.equal(isThatHome("1200 Main St APT 4, Fixture Falls, WA 98000", condo), true);
  assert.equal(isThatHome("1200 Main St APT 7, Fixture Falls, WA 98000", condo), false);
  assert.equal(isThatHome("1200 Main St, Fixture Falls, WA 98000", condo), false);
  // Streets told apart by a compass word or by their name being one.
  assert.equal(isThatHome("12 E St NW, Fixture Falls, WA 98000", { address: "12 W St NW, Fixture Falls, WA 98000" }), false);
  assert.equal(isThatHome("500 North St, Fixture Falls, WA 98000", { address: "500 South St, Fixture Falls, WA 98000" }), false);
  assert.equal(isThatHome("no number here", home), false);
  assert.deepEqual([isAnAddress("N1234 County Rd, Smalltown, WI 54000"), isAnAddress("Orchard Loop Rd"), isAnAddress("")], [true, false, false]);
  // Kept under the house however its address is written; two houses never under one name.
  assert.equal(forSaleKey("4821  Orchard Loop Road, Fixture Falls, WA 98000"), forSaleKey("4821 orchard loop rd, fixture falls, wa 98000-1234"));
  assert.notEqual(forSaleKey("4821 Orchard Loop Rd, Fixture Falls, WA 98000"), forSaleKey("4823 Orchard Loop Rd, Fixture Falls, WA 98000"));
  assert.notEqual(forSaleKey("1200 Main St APT 4, Fixture Falls, WA 98000"), forSaleKey("1200 Main St APT 7, Fixture Falls, WA 98000"));
});

test("a provider that answers with another unit, or with a home the address does not pin down, gives nothing", async () => {
  const unit7 = { ...listing(1, { asking: 250_000 }), formattedAddress: "1200 Main St, Apt 7, Fixture Falls, WA 98000" };
  // The stand-in answers an address with every listing that begins with it, as a provider that places addresses can.
  const r = reader([unit7]);
  assert.equal(await r.forSale("1200 Main St", "ann"), null);
  assert.equal(r.api.calls.length, 1, "the provider was asked, and did answer with the listing");
  // Asked for by its own address, as a link writes it, that unit is found.
  assert.equal((await reader([unit7]).forSale("1200 Main St APT 7, Fixture Falls, WA 98000", "ann"))?.price, 250_000);
});
