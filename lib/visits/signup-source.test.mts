import { test } from "node:test";
import assert from "node:assert/strict";
import { MADE_WITHIN_MS, SIGNUP_SOURCE_FROM, SIGNUP_SOURCE_FROM_WORDS, UNKNOWN_AFTER_MS, UNKNOWN_SOURCE, factNow, factsFor, keepsSource, keptTag, signupPage, sourceFromVisit, sourceWords } from "./signup-source.ts";
import type { TrafficRow } from "../admin/traffic.ts";

const T = new Date("2026-12-01T18:00:00Z");
const at = (min: number) => new Date(T.getTime() + min * 60_000);

function row(min: number, path: string, more: Partial<TrafficRow> = {}): TrafficRow {
  return {
    createdAt: at(min),
    visitor: "fp1",
    own: false,
    path,
    referrer: null,
    country: "US",
    region: "WA",
    city: "Tacoma",
    lat: null,
    lng: null,
    signedIn: false,
    userId: null,
    device: "phone",
    browser: "Safari",
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    utmContent: null,
    clickFrom: null,
    adClick: false,
    ...more,
  };
}

test("the account's visit: the first signed-in page within a day of the account being made", () => {
  const made = at(3);
  const pages = [row(5, "/app", { signedIn: true, userId: "u1", visitor: "fpA" }), row(40, "/app/analyze", { signedIn: true, userId: "u1", visitor: "fpA" })];
  assert.equal(signupPage(pages, made)?.createdAt.getTime(), at(5).getTime());
  // A page from before the account (beyond the quarter hour a sign-up takes) or more than a day after it is not it.
  assert.equal(signupPage([row(-30, "/app", { signedIn: true, userId: "u1" })], made), null);
  assert.equal(signupPage([row(3 + MADE_WITHIN_MS / 60_000 + 1, "/app", { signedIn: true, userId: "u1" })], made), null);
  // A signed-out row is never the account's.
  assert.equal(signupPage([row(5, "/app")], made), null);
});

test("where an account came from: the campaign of its visit before signing up, never a page after", () => {
  const pages = [
    row(0, "/", { utmSource: "facebook", utmMedium: "paid_social", utmCampaign: "Decks Nov", clickFrom: "facebook", referrer: "l.facebook.com" }),
    row(1, "/sign-up"),
    row(4, "/app", { signedIn: true, userId: "u1" }),
    // After the first signed-in page: the person using the app, not where they came from.
    row(9, "/app/find", { signedIn: true, userId: "u1", utmSource: "google", utmCampaign: "later" }),
  ];
  const fact = sourceFromVisit(pages, pages[2]);
  assert.deepEqual(
    { how: fact.how, platform: fact.platform, label: fact.label, ad: fact.ad, campaign: fact.utmCampaign, medium: fact.utmMedium, click: fact.clickFrom, adClick: fact.adClick, referrer: fact.referrer, landing: fact.landingPath, first: fact.firstSeenAt?.getTime() },
    { how: "visit", platform: "facebook", label: "Facebook", ad: true, campaign: "Decks Nov", medium: "paid_social", click: "facebook", adClick: false, referrer: "l.facebook.com", landing: "/", first: at(0).getTime() },
  );
  assert.equal(sourceWords(fact), "Facebook · “Decks Nov” · ad");
});

test("no tags: the other site that sent the visit, else Direct", () => {
  const fromSite = [row(0, "/", { referrer: "biggerpockets.com" }), row(2, "/app", { signedIn: true, userId: "u1" })];
  assert.equal(sourceWords(sourceFromVisit(fromSite, fromSite[1])), "biggerpockets.com");
  const direct = [row(0, "/sign-up"), row(2, "/app", { signedIn: true, userId: "u1" })];
  const fact = sourceFromVisit(direct, direct[1]);
  assert.deepEqual([fact.platform, sourceWords(fact), fact.landingPath], ["direct", "Direct", "/sign-up"]);
  // A paid-only click id with no tags is an ad from that network, and the id itself is never there to keep.
  const google = [row(0, "/", { clickFrom: "google", adClick: true }), row(1, "/app", { signedIn: true, userId: "u1" })];
  assert.equal(sourceWords(sourceFromVisit(google, google[1])), "Google · ad");
  assert.equal(JSON.stringify(sourceFromVisit(google, google[1])).includes("gclid"), false);
});

test("nothing to read: kept as unknown only once the account is old enough, else nothing yet", () => {
  const made = at(0);
  assert.equal(factNow(null, [], made, at(60)), null, "a new account's first page may still be on its way");
  assert.deepEqual(factNow(null, [], made, new Date(made.getTime() + UNKNOWN_AFTER_MS + 1)), UNKNOWN_SOURCE);
  assert.equal(sourceWords(UNKNOWN_SOURCE), null);
  assert.equal(sourceWords(null), null);
});

test("a visit kept before sign-in pages were left out: back from Google's sign-in is not from Google", () => {
  // Visits counted before 2026-12-01 kept accounts.google.com as the site that sent the first signed-in page.
  const pages = [row(0, "/sign-up"), row(3, "/app", { signedIn: true, userId: "u1", referrer: "accounts.google.com" })];
  const fact = sourceFromVisit(pages, pages[1]);
  assert.deepEqual([fact.platform, sourceWords(fact), fact.referrer], ["direct", "Direct", null]);
  // A real site before it still counts.
  const fromSite = [row(0, "/", { referrer: "biggerpockets.com" }), row(3, "/app", { signedIn: true, userId: "u1", referrer: "accounts.google.com" })];
  assert.deepEqual([sourceWords(sourceFromVisit(fromSite, fromSite[1])), sourceFromVisit(fromSite, fromSite[1]).referrer], ["biggerpockets.com", "biggerpockets.com"]);
});

test("a campaign tag that could be a person's is not kept: an address, an id, a phone number", () => {
  for (const bad of ["555-123-4567", "(555) 123 4567", "call 5551234567", "me@example.com", "a1b2c3d4e5f6g7h8i9"]) assert.equal(keptTag(bad), null, bad);
  for (const good of ["Spring Flips", "spring-sale-2026-decks", "Video 12", "fall-2026"]) assert.equal(keptTag(good), good, good);
  assert.equal(keptTag("x".repeat(150))?.length, 100);
  assert.equal(keptTag(null), null);
  const pages = [row(0, "/", { utmSource: "facebook", utmMedium: "paid_social", utmCampaign: "555-123-4567", utmContent: "Video 1" }), row(2, "/app", { signedIn: true, userId: "u1" })];
  const fact = sourceFromVisit(pages, pages[1]);
  assert.deepEqual([fact.label, fact.utmCampaign, fact.utmContent, sourceWords(fact)], ["Facebook", null, "Video 1", "Facebook · ad"]);
  // A source named only by a tag that could be a person's is not named.
  const odd = [row(0, "/", { utmSource: "555-123-4567" }), row(2, "/app", { signedIn: true, userId: "u1" })];
  assert.deepEqual([sourceFromVisit(odd, odd[1]).label, sourceFromVisit(odd, odd[1]).utmSource], [null, null]);
});

test("kept only for accounts made from December 1, 2026 (UTC) on", () => {
  assert.equal(SIGNUP_SOURCE_FROM.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(SIGNUP_SOURCE_FROM_WORDS, "December 1, 2026");
  assert.equal(keepsSource(new Date("2026-11-30T23:59:59Z")), false);
  assert.equal(keepsSource(new Date("2026-12-01T00:00:00Z")), true);
});

test("many accounts at once: the same facts as one at a time, from two reads", () => {
  const a1 = [row(0, "/", { visitor: "fpA", utmSource: "facebook", utmCampaign: "Spring Flips" }), row(2, "/app", { visitor: "fpA", signedIn: true, userId: "u1" })];
  const b1 = [row(10, "/", { visitor: "fpB", referrer: "google.com" }), row(12, "/app", { visitor: "fpB", signedIn: true, userId: "u2" })];
  const signedIn = [...a1, ...b1].filter((r) => r.signedIn);
  const facts = factsFor([{ id: "u1", createdAt: at(1) }, { id: "u2", createdAt: at(11) }, { id: "u3", createdAt: at(20) }], signedIn, [...a1, ...b1], at(30));
  assert.deepEqual([sourceWords(facts.get("u1")!), sourceWords(facts.get("u2")!), facts.get("u3")], ["Facebook · “Spring Flips”", "Google", null]);
});
