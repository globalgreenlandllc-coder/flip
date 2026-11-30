import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIVE_STATUSES, RENEWAL_GRACE_MS, activeSubscription, buying, creditExpiry, keyMode, originAllowed, returnOrigin, siteOrigins, subscriptionActive } from "./rules.ts";

const DAY = 86_400_000;
const T = new Date("2026-12-10T12:00:00Z");
const sub = (over: Partial<{ status: string; periodStart: Date; periodEnd: Date; revokedAt: Date | null }> = {}) => ({ status: "active", periodStart: new Date(T.getTime() - 5 * DAY), periodEnd: new Date(T.getTime() + 25 * DAY), revokedAt: null, ...over });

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
  assert.deepEqual(siteOrigins(vercel), ["https://www.example-flip.app", "https://flip-git-x.vercel.app", "https://flip-abc123.vercel.app"]);
  // The request's own origin when it is one of the site's; else the site's main one. Never the stranger's.
  assert.equal(returnOrigin("https://flip-abc123.vercel.app", vercel), "https://flip-abc123.vercel.app");
  for (const evil of ["https://evil.example", "https://www.example-flip.app.evil.example", "http://www.example-flip.app", "https://www.example-flip.app@evil.example", "//evil.example", "javascript:alert(1)", "", null]) {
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
