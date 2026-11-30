import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveSettings } from "../plans/settings.ts";
import { readPlan, storedPictureLimits, type PlanReadDeps } from "./plan-read.ts";
import type { Sub } from "./rules.ts";

const T = new Date("2026-12-10T12:00:00Z");
const DAY = 86_400_000;
const stored: Sub = { id: "row1", userId: "ann", mode: "test", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_ann", status: "active", stripePriceId: "price_1", priceCents: 3900, periodStart: new Date(T.getTime() - 5 * DAY), periodEnd: new Date(T.getTime() + 25 * DAY), cancelAtPeriodEnd: false, revokedAt: null, revokedFor: null, paymentFailedAt: null, duplicateOf: null, stripeCreatedAt: new Date(T.getTime() - 5 * DAY), paidPeriodStart: null, paidThrough: null, eventAt: T };

/** A reader whose Stripe refresh is counted, and (when `hang`) never answers. */
function deps(o: { hang?: boolean } = {}) {
  const asked = { refresh: 0 };
  const d: PlanReadDeps = {
    settings: async () => resolveSettings({}, {}),
    mode: () => "test",
    isAdmin: async () => false,
    subscriptions: async () => [stored],
    refresh: () => (asked.refresh++, o.hang ? new Promise<boolean>(() => {}) : Promise.resolve(false)),
  };
  return { d, asked };
}

test("the picture path reads the plan as stored and never asks Stripe, however slow Stripe is (the check of 2026-11-30)", async () => {
  const { d, asked } = deps({ hang: true });
  const limits = await Promise.race([storedPictureLimits(d)("ann", T), new Promise<"waited">((r) => setTimeout(() => r("waited"), 500))]);
  assert.notEqual(limits, "waited", "the picture path waited on Stripe");
  // The subscriber's own pictures, from what is stored.
  assert.deepEqual(limits !== "waited" && [limits.monthlyPictures, limits.monthlyStaging, limits.period?.start.getTime()], [40, 5, stored.periodStart.getTime()]);
  assert.equal(asked.refresh, 0);
});

test("the analysis and the pages still refresh a plan that may be stale; a plan that cannot be read is the free plan", async () => {
  const { d, asked } = deps();
  assert.equal((await readPlan(d, "ann", T, { refresh: true })).plan, "plan");
  assert.equal(asked.refresh, 1);
  const broken: PlanReadDeps = { ...d, subscriptions: async () => Promise.reject(new Error("the database went away")) };
  assert.equal((await storedPictureLimits(broken)("ann", T)).monthlyPictures, 10);
});

test("both picture routes (the drawing and the look-up) take their limits from the stored-plan path, not from a refreshing one", () => {
  const route = readFileSync(new URL("../../app/api/v1/pictures/route.ts", import.meta.url), "utf8");
  assert.equal(route.match(/limits: \(userId\) => myPictureLimits\(userId\)/g)?.length, 2);
  assert.doesNotMatch(route, /myPlan\b/);
});
