import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanContact, listedBy, phoneWords, telHref } from "./contact.ts";
import { cleanMarket, marketFromParams, marketOfHome, marketParams } from "./listing-market.ts";
import { prefillFromParams } from "./prefill.ts";
import { analyzeHref } from "../../components/finder/shared.ts";
import { sealMarket, marketSealed } from "./market-seal.ts";

test("a listing agent or office: each part kept only where it reads as one; websites not kept", () => {
  assert.deepEqual(cleanContact({ name: " Robin  Madeup ", phone: "(425) 555-0100", email: "robin.madeup+offers@madeup.invalid", website: "madeup.invalid" }), { name: "Robin Madeup", phone: "(425) 555-0100", email: "robin.madeup+offers@madeup.invalid" });
  assert.deepEqual(cleanContact({ name: "Madeup Realty", phone: "call me", email: "not an email" }), { name: "Madeup Realty", phone: null, email: null });
  for (const bad of [null, "x", [], {}, { phone: "12" }, { email: "a@b" }]) assert.equal(cleanContact(bad), null, JSON.stringify(bad));
});

test("an email of plain characters only: a listing cannot add a hidden copy or a written message to the email sent", () => {
  for (const crafted of ["agent%40real.com?bcc=spy@evil.com", "x?body=Wire%20to%20123%0Ato@evil.com", "a&cc=b@evil.com@real.com", "a#b@real.com", "a b@real.com"]) {
    assert.equal(cleanContact({ email: crafted }), null, crafted);
  }
  // Too long: no value, never cut into another address (one cut at its domain is someone else's).
  assert.equal(cleanContact({ email: `${"a".repeat(250)}@kw.com` }), null);
  assert.equal(cleanContact({ phone: `425-555-0100${" ".repeat(10)}${"1".repeat(40)}` }), null);
});

test("names: whole characters, no hidden or direction-changing ones; a long one cut by whole characters", () => {
  const long = cleanContact({ name: `${"x".repeat(99)}\u{1F600} Smith` })!.name!;
  assert.equal(Array.from(long).length, 100);
  assert.equal(long.endsWith("\u{1F600}"), true);
  assert.equal(cleanContact({ name: "Half \ud83d one" })!.name, "Half one");
  assert.equal(cleanContact({ name: "Bob ‏(206) 555-0199‎", phone: "‮4255550100" })!.name, "Bob (206) 555-0199");
  assert.equal(cleanContact({ phone: "‮4255550100" })!.phone, "4255550100");
});

test("a phone as people write it and as a phone dials it: US numbers, numbers from elsewhere as given, extensions", () => {
  assert.deepEqual(["4255550100", "14255550100", "1-425-555-0100", "+1 425 555 0100", "5550100", "+49 30 123456", "+44 20 7946 0958"].map(phoneWords), ["(425) 555-0100", "+1 (425) 555-0100", "+1 (425) 555-0100", "+1 (425) 555-0100", "555-0100", "+49 30 123456", "+44 20 7946 0958"]);
  assert.deepEqual(["(425) 555-0100", "1-425-555-0100", "+49 30 123456", "5550100"].map(telHref), ["tel:+14255550100", "tel:+14255550100", "tel:+4930123456", "tel:5550100"]);
  // An extension is kept, said and dialled.
  for (const said of ["425-555-0100 x123", "425-555-0100 ext. 123", "425-555-0100, extension 123"]) {
    const c = cleanContact({ phone: said })!;
    assert.equal(phoneWords(c.phone!), "(425) 555-0100 ext. 123", said);
    assert.equal(telHref(c.phone!), "tel:+14255550100;ext=123", said);
  }
});

test("who to call: the agent and the office by name, once each; an office's phone or email said to be the office's", () => {
  const office = { name: "Madeup Realty", phone: "5550101", email: "office@madeup.invalid" };
  assert.deepEqual(listedBy({ name: "Robin Madeup", phone: "5550100", email: "robin@madeup.invalid" }, office), { who: "Robin Madeup (Madeup Realty)", phone: { number: "5550100", of: "agent" }, email: { address: "robin@madeup.invalid", of: "agent" }, agentNamed: true });
  assert.deepEqual(listedBy({ name: "Robin Madeup", phone: null, email: null }, office), { who: "Robin Madeup (Madeup Realty)", phone: { number: "5550101", of: "office" }, email: { address: "office@madeup.invalid", of: "office" }, agentNamed: true });
  assert.equal(listedBy(null, office)!.who, "Madeup Realty");
  assert.equal(listedBy(null, { name: null, phone: "5550101", email: null })!.who, "the listing office");
  assert.equal(listedBy({ name: null, phone: "5550100", email: null }, null)!.who, "the listing agent");
  assert.equal(listedBy({ name: "Madeup Realty", phone: null, email: null }, { name: "madeup realty", phone: null, email: null })!.who, "Madeup Realty");
  assert.equal(listedBy(null, null), null);
});

const listing = { zip: "98000", daysOnMarket: 40, listingType: "Standard", agent: { name: "Robin Madeup", phone: "5550100", email: "robin@madeup.invalid" }, office: { name: "Madeup Realty", phone: "5550101", email: "office@madeup.invalid" } };

test("who listed it goes to the full analysis with the home's market, in the link and sealed with it, the office's email too", () => {
  const market = marketOfHome(listing, { areaDays: null, relisted: 0, trend: null, trendMissing: "few" }, "2026-12-01")!;
  assert.deepEqual([market.agent, market.office], [listing.agent, listing.office]);
  const params = marketParams(market);
  assert.deepEqual([params.mAgN, params.mAgP, params.mAgE, params.mOfN, params.mOfP, params.mOfE], ["Robin Madeup", "5550100", "robin@madeup.invalid", "Madeup Realty", "5550101", "office@madeup.invalid"]);
  const href = analyzeHref({ address: "501 Sample St, Fixture Falls, WA 98000", price: 250_000, beds: 3, baths: 2, sqft: 1_800 }, "medium", { ...market, seal: "s".repeat(43) });
  const back = prefillFromParams(Object.fromEntries(new URL(href, "https://www.renoflip.example").searchParams), new Date("2026-12-01T10:00:00Z"))!.listing!.market!;
  assert.deepEqual([back.agent, back.office], [market.agent, market.office]);
  assert.equal(marketFromParams((k) => ({ ...params, mAgP: "<script>" })[k])!.agent!.phone, null);
  assert.equal(cleanMarket({ ...market, agent: "junk" })!.agent, undefined);
});

test("the seal holds through the link for any name: a long one, one of another script; any changed part of who listed it breaks it", () => {
  const KEY = "k".repeat(64);
  const ADDRESS = "501 Sample St, Fixture Falls, WA 98000";
  for (const name of [`${"x".repeat(99)}\u{1F600} Smith`, "רועי כהן", "Zoë Ñúñez"]) {
    const market = marketOfHome({ ...listing, agent: { ...listing.agent, name } }, { areaDays: null, relisted: 0, trend: null, trendMissing: "few" }, "2026-12-01")!;
    const seal = sealMarket(KEY, "ann", ADDRESS, market)!;
    const href = analyzeHref({ address: ADDRESS, price: 250_000, beds: 3, baths: 2, sqft: 1_800 }, "medium", { ...market, seal });
    const back = prefillFromParams(Object.fromEntries(new URL(href, "https://www.renoflip.example").searchParams), new Date("2026-12-01T10:00:00Z"))!.listing!.market!;
    assert.ok(marketSealed([KEY], "ann", ADDRESS, cleanMarket(JSON.parse(JSON.stringify(back)))!), name);
  }
  const market = marketOfHome(listing, { areaDays: null, relisted: 0, trend: null, trendMissing: "few" }, "2026-12-01")!;
  const sealed = { ...market, seal: sealMarket(KEY, "ann", ADDRESS, market)! };
  assert.ok(marketSealed([KEY], "ann", ADDRESS, sealed));
  for (const changed of [{ agent: { ...listing.agent, email: "other@madeup.invalid" } }, { office: { ...listing.office, phone: "5559999" } }, { office: { ...listing.office, name: "Other Realty" } }, { office: { ...listing.office, email: null } }]) {
    assert.equal(marketSealed([KEY], "ann", ADDRESS, { ...sealed, ...changed }), false, JSON.stringify(changed));
  }
  // Who listed it, added to a market sealed without it: not sealed.
  const bare = marketOfHome({ ...listing, agent: null, office: null }, { areaDays: null, relisted: 0, trend: null, trendMissing: "few" }, "2026-12-01")!;
  const bareSealed = { ...bare, seal: sealMarket(KEY, "ann", ADDRESS, bare)! };
  assert.equal(marketSealed([KEY], "ann", ADDRESS, { ...bareSealed, agent: listing.agent }), false);
});
