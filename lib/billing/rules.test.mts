import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIVE_STATUSES, PAST_DUE_GRACE_MS, RENEWAL_GRACE_MS, accessEnds, activeSubscription, buying, creditExpiry, keyMode, originAllowed, returnOrigin, siteOrigins, subscriptionActive, webhookAddress } from "./rules.ts";

const DAY = 86_400_000;
const T = new Date("2026-12-10T12:00:00Z");
const sub = (over: Partial<{ status: string; periodStart: Date; periodEnd: Date; revokedAt: Date | null; cancelAtPeriodEnd: boolean; lastPaymentFailedAt: Date | null; duplicateOf: string | null }> = {}) => ({ status: "active", periodStart: new Date(T.getTime() - 5 * DAY), periodEnd: new Date(T.getTime() + 25 * DAY), revokedAt: null, cancelAtPeriodEnd: false, lastPaymentFailedAt: new Date(T.getTime() - DAY), duplicateOf: null, ...over });

test("the mode is read from the key's own prefix, and anything else is not a Stripe secret key", () => {
  assert.equal(keyMode("sk_test_abc"), "test");
  assert.equal(keyMode("rk_test_abc"), "test");
  assert.equal(keyMode(" sk_live_abc "), "live");
  assert.equal(keyMode("rk_live_abc"), "live");
  for (const bad of ["pk_live_abc", "pk_test_abc", "whsec_abc", "sk_abc", "", undefined, null, "live"]) assert.equal(keyMode(bad), null, String(bad));
});

test("which statuses give the plan: active, trialing, past_due (Stripe's retry window); nothing else", () => {
  assert.deepEqual([...ACTIVE_STATUSES], ["active", "trialing", "past_due"]);
  for (const status of ["active", "trialing", "past_due"]) assert.equal(subscriptionActive(sub({ status }), T), true, status);
  for (const status of ["incomplete", "incomplete_expired", "unpaid", "canceled", "paused", ""]) assert.equal(subscriptionActive(sub({ status }), T), false, status);
});

test("a plan past its paid month counts for the days of grace and no longer; access taken back holds for its own period only", () => {
  const ended = sub({ periodStart: new Date(T.getTime() - 32 * DAY), periodEnd: new Date(T.getTime() - DAY) });
  assert.equal(subscriptionActive(ended, T), true);
  assert.equal(subscriptionActive(ended, new Date(ended.periodEnd.getTime() + RENEWAL_GRACE_MS)), false);
  // Refunded or disputed inside the period: gone at once.
  assert.equal(subscriptionActive(sub({ revokedAt: new Date(T.getTime() - DAY) }), T), false);
  // The next period, paid for again, is a new one.
  assert.equal(subscriptionActive(sub({ revokedAt: new Date(T.getTime() - 40 * DAY) }), T), true);
  // Among several, the active one whose month ends last.
  const a = { ...sub(), id: "a" };
  const b = { ...sub({ periodEnd: new Date(T.getTime() + 28 * DAY) }), id: "b" };
  const c = { ...sub({ status: "canceled", periodEnd: new Date(T.getTime() + 40 * DAY) }), id: "c" };
  assert.equal(activeSubscription([a, b, c], T)?.id, "b");
  assert.equal(activeSubscription([c], T), null);
});

test("who sees a way to buy: nobody without a key; admins alone on a test key or with selling off; everyone on a live key with selling on", () => {
  assert.deepEqual(buying({ mode: null, selling: true, admin: true }), { allowed: false, test: false, public: false });
  assert.deepEqual(buying({ mode: "test", selling: true, admin: false }), { allowed: false, test: true, public: false });
  assert.deepEqual(buying({ mode: "test", selling: false, admin: true }), { allowed: true, test: true, public: false });
  assert.deepEqual(buying({ mode: "live", selling: false, admin: false }), { allowed: false, test: false, public: false });
  assert.deepEqual(buying({ mode: "live", selling: false, admin: true }), { allowed: true, test: false, public: false });
  assert.deepEqual(buying({ mode: "live", selling: true, admin: false }), { allowed: true, test: false, public: true });
});

test("a report's credits run out twelve months after the purchase, to the day", () => {
  assert.equal(creditExpiry(new Date("2026-11-30T08:00:00Z"), 12).toISOString(), "2027-11-30T08:00:00.000Z");
});

test("the addresses a checkout may come back to are the site's own, never one a request names", () => {
  const vercel = { VERCEL_PROJECT_PRODUCTION_URL: "www.example-flip.app", VERCEL_URL: "flip-abc123.vercel.app", VERCEL_BRANCH_URL: "flip-git-x.vercel.app" };
  // The production name's www / bare-domain sibling is the site's too (the one redirects to the other).
  assert.deepEqual(siteOrigins(vercel), ["https://www.example-flip.app", "https://example-flip.app", "https://flip-git-x.vercel.app", "https://flip-abc123.vercel.app"]);
  // The request's own origin when it is one of the site's; else the site's main one. Never the stranger's.
  assert.equal(returnOrigin("https://flip-abc123.vercel.app", vercel), "https://flip-abc123.vercel.app");
  for (const evil of ["https://evil.example", "https://www.example-flip.app.evil.example", "https://wwww.example-flip.app", "https://www.www.example-flip.app", "http://www.example-flip.app", "https://www.example-flip.app@evil.example", "//evil.example", "javascript:alert(1)", "", null]) {
    assert.equal(returnOrigin(evil, vercel), "https://www.example-flip.app", String(evil));
    assert.equal(originAllowed(evil, vercel), false, String(evil));
  }
  assert.equal(originAllowed("https://www.example-flip.app", vercel), true);
  // A plain-http address the project lists is dropped unless it is this machine.
  assert.deepEqual(siteOrigins({ FLIP_BILLING_ORIGINS: "http://insecure.example, http://localhost:3487 https://extra.example" }), ["http://localhost:3487", "https://extra.example"]);
  // A machine with no names at all (a developer's, the stand): its own loopback address stands, and nothing else.
  assert.equal(returnOrigin("http://localhost:3487", {}), "http://localhost:3487");
  assert.equal(originAllowed("http://127.0.0.1:3487", {}), true);
  assert.equal(returnOrigin("https://evil.example", {}), null);
  assert.equal(originAllowed("https://evil.example", {}), false);
  // Once the site knows its own address, a loopback origin is nobody's.
  assert.equal(originAllowed("http://localhost:3000", vercel), false);
});

test("S1: Vercel names the bare domain while people are on www: buying works on both, FLIP_SITE_ORIGIN comes first, and the webhook address is on it", () => {
  const apex = { VERCEL_PROJECT_PRODUCTION_URL: "renoflip.app", VERCEL_URL: "flip-abc123.vercel.app" };
  assert.equal(originAllowed("https://www.renoflip.app", apex), true);
  assert.equal(originAllowed("https://renoflip.app", apex), true);
  assert.equal(returnOrigin("https://www.renoflip.app", apex), "https://www.renoflip.app");
  // Without the setting the webhook address is on the production name (which may redirect: the page says so).
  assert.equal(webhookAddress(apex), "https://renoflip.app/api/billing/stripe-webhook");
  const set = { ...apex, FLIP_SITE_ORIGIN: "https://www.renoflip.app" };
  assert.equal(siteOrigins(set)[0], "https://www.renoflip.app");
  assert.equal(webhookAddress(set), "https://www.renoflip.app/api/billing/stripe-webhook");
  // A vercel.app name has no sibling; a look-alike of either is nobody's.
  assert.equal(originAllowed("https://www.flip-abc123.vercel.app", apex), false);
  for (const evil of ["https://renoflip.app.evil.com", "https://evilrenoflip.app", "https://www.renoflip.app.", "http://www.renoflip.app", "null"]) assert.equal(originAllowed(evil, set), false, evil);
  assert.equal(webhookAddress({}), null);
});

test("S2: a past-due plan gives what is left of the paid month for three days after the failure, and no more", () => {
  const failed = new Date(T.getTime() - 2 * DAY);
  const pastDue = sub({ status: "past_due", periodStart: new Date(T.getTime() - 3 * DAY), periodEnd: new Date(T.getTime() + 27 * DAY), lastPaymentFailedAt: failed });
  assert.equal(accessEnds(pastDue), failed.getTime() + PAST_DUE_GRACE_MS);
  assert.equal(subscriptionActive(pastDue, T), true);
  assert.equal(subscriptionActive(pastDue, new Date(failed.getTime() + PAST_DUE_GRACE_MS)), false);
  // No failure on record: counted from the unpaid month's start.
  assert.equal(accessEnds(sub({ status: "past_due", lastPaymentFailedAt: null })), T.getTime() - 5 * DAY + PAST_DUE_GRACE_MS);
});

test("S8: a plan cancelled at the end of its month ends there: no days of grace", () => {
  const ending = sub({ cancelAtPeriodEnd: true, periodStart: new Date(T.getTime() - 30 * DAY), periodEnd: new Date(T.getTime() - 1_800_000) });
  assert.equal(subscriptionActive(ending, T), false);
  assert.equal(subscriptionActive({ ...ending, cancelAtPeriodEnd: false }, T), true);
  assert.equal(accessEnds(ending), ending.periodEnd.getTime());
  // A second plan of the same person gives nothing, whatever its status.
  assert.equal(subscriptionActive(sub({ duplicateOf: "sub_a" }), T), false);
});
