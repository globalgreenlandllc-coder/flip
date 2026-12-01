import { test } from "node:test";
import assert from "node:assert/strict";
import { MADE_WITHIN_MS, UNKNOWN_AFTER_MS, UNKNOWN_SOURCE, factNow, signupPage, sourceFromVisit, sourceWords } from "./signup-source.ts";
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
