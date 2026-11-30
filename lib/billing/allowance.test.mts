import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryUsageStore, admit, usageSummary, type UsageStore } from "../usage/limits.ts";
import { MemoryPictureStore, admitPicture, pictureAllowance } from "../usage/pictures.ts";
import { resolveSettings } from "../plans/settings.ts";
import { periodOf, personPlan, planEndedAt } from "./allowance.ts";
import { buying, type Sub } from "./rules.ts";
import { MemoryBillingStore } from "./store.ts";
import { usageWithCredits } from "./usage.ts";

const DAY = 86_400_000;
const T = new Date("2026-12-10T12:00:00Z");
const settings = resolveSettings({}, {});
const open = buying({ mode: "live", selling: true, admin: false });
const closed = buying({ mode: null, selling: false, admin: false });
/** A plan in its first month (made when that month began) unless the test says otherwise. */
const sub = (over: Partial<Sub> = {}): Sub => {
  const periodStart = over.periodStart ?? new Date(T.getTime() - 5 * DAY);
  return { id: "row1", userId: "ann", mode: "live", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_ann", status: "active", stripePriceId: "price_1", priceCents: 3900, periodStart, periodEnd: new Date(T.getTime() + 25 * DAY), cancelAtPeriodEnd: false, revokedAt: null, revokedFor: null, paymentFailedAt: null, duplicateOf: null, stripeCreatedAt: periodStart, paidPeriodStart: null, paidThrough: null, eventAt: T, ...over };
};

function stores() {
  const usage = new MemoryUsageStore();
  const billing = new MemoryBillingStore(usage);
  const store: UsageStore = usageWithCredits(usage, billing, "live");
  return { usage, billing, store };
}
const report = (billing: MemoryBillingStore, credits: number, at = T, id = `cs_${Math.random().toString(36).slice(2)}`) =>
  billing.addPurchase({ userId: "ann", mode: "live", kind: "report", credits, amountCents: 900, status: "paid", stripeSessionId: id, stripePaymentIntentId: `pi_${id}`, createdAt: at, expiresAt: new Date(at.getTime() + 365 * DAY) });
async function run(store: UsageStore, limits: Parameters<typeof admit>[1], at: Date, outcome: "ok" | "free" | "started" = "ok") {
  const gate = await admit(store, limits, { userId: "ann", kind: "analyze", at });
  if (gate.ok && outcome !== "started") await store.finish(gate.runId, { status: outcome });
  return gate;
}

test("the free plan: the free numbers over the calendar month; nothing offered where nothing is on sale", () => {
  const p = personPlan({ settings, subs: [], admin: false, now: T, buying: closed, env: {} });
  assert.deepEqual([p.plan, p.usage.monthlyAnalyses, p.usage.period, p.usage.offers, p.pictures.monthlyPictures, p.pictures.monthlyStaging, p.pictures.period], ["free", 5, undefined, undefined, 10, 5, undefined]);
  // On sale: a report and the plan are offered.
  const o = personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage.offers;
  assert.deepEqual(o, { href: "/app/billing", report: { price: "$9", analyses: 1 }, plan: { price: "$39", analyses: 20 }, test: false });
});

test("a subscriber: the plan's numbers over their own billing month, and only a report is offered", () => {
  const p = personPlan({ settings, subs: [sub()], admin: false, now: T, buying: open, env: {} });
  assert.deepEqual([p.plan, p.usage.monthlyAnalyses, p.usage.plan, p.pictures.monthlyPictures, p.pictures.monthlyStaging], ["plan", 20, "plan", 40, 5]);
  assert.deepEqual(p.usage.period, { start: sub().periodStart, end: sub().periodEnd });
  assert.deepEqual(p.pictures.period, p.usage.period);
  assert.equal(p.usage.offers?.plan, null);
  assert.equal(p.usage.offers?.report?.price, "$9");
  // A quota an admin changed reaches the subscriber at once: the numbers are the settings in force.
  const more = personPlan({ settings: resolveSettings({ "plan.analyses": 30, "plan.pictures": 60 }, {}), subs: [sub()], admin: false, now: T, buying: open, env: {} });
  assert.deepEqual([more.usage.monthlyAnalyses, more.pictures.monthlyPictures], [30, 60]);
  // A plan that gives no access (cancelled, unpaid, refunded for this period) is the free plan.
  for (const over of [{ status: "canceled" }, { status: "unpaid" }, { revokedAt: new Date(T.getTime() - DAY) }]) assert.equal(personPlan({ settings, subs: [sub(over)], admin: false, now: T, buying: open, env: {} }).plan, "free");
  // Past the paid month with no word of the renewal yet: the same month goes on being counted, through its days of
  // grace. A new month opens only once it is paid for (the re-check of 2026-11-30).
  const late = sub({ periodStart: new Date(T.getTime() - 31 * DAY), periodEnd: new Date(T.getTime() - DAY) });
  assert.deepEqual(periodOf(late, T), { start: late.periodStart, end: new Date(late.periodEnd.getTime() + 3 * DAY), unpaid: false });
});

test("an admin never has less than the admin's own month, whatever they bought", () => {
  assert.equal(personPlan({ settings, subs: [], admin: true, now: T, buying: closed, env: {} }).usage.monthlyAnalyses, 200);
  assert.equal(personPlan({ settings, subs: [sub()], admin: true, now: T, buying: closed, env: {} }).usage.monthlyAnalyses, 200);
  assert.equal(personPlan({ settings, subs: [], admin: true, now: T, buying: closed, env: { FLIP_ADMIN_MONTHLY_ANALYSES: "50" } }).usage.monthlyAnalyses, 50);
  // A test key: an admin is offered the plans, marked test.
  assert.equal(personPlan({ settings, subs: [], admin: true, now: T, buying: buying({ mode: "test", selling: false, admin: true }), env: {} }).usage.offers?.test, true);
});

test("the order of use: the period's own allowance first, then report credits, oldest purchase first", async () => {
  const { billing, store } = stores();
  const limits = { ...personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage, analysesPerWindow: 99, attemptsPerWindow: 99 };
  await report(billing, 1, new Date(T.getTime() - 2 * DAY), "cs_old");
  await report(billing, 2, new Date(T.getTime() - DAY), "cs_new");
  // Five on the free month: no credit is touched.
  for (let i = 0; i < 5; i++) {
    const g = await run(store, limits, new Date(T.getTime() + i * 1000));
    assert.equal(g.ok, true);
    assert.equal(g.ok && g.usage.usedCredit, undefined);
  }
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: T }), 3);
  // The sixth, seventh and eighth each take a credit, the oldest purchase's first.
  const sixth = await run(store, limits, new Date(T.getTime() + 6000));
  assert.deepEqual(sixth.ok && [sixth.usage.usedCredit, sixth.usage.used, sixth.usage.limit, sixth.usage.credits], [true, 5, 5, 2]);
  assert.deepEqual(billing.purchases.map((p) => p.used), [1, 0]);
  await run(store, limits, new Date(T.getTime() + 7000));
  await run(store, limits, new Date(T.getTime() + 8000));
  assert.deepEqual(billing.purchases.map((p) => p.used), [1, 2]);
  // The ninth: nothing left. Turned away, with the offers, and it leaves no run and takes no credit.
  const ninth = await run(store, limits, new Date(T.getTime() + 9000));
  assert.equal(ninth.ok, false);
  if (!ninth.ok) {
    assert.equal(ninth.reason, "monthly");
    assert.match(ninth.message, /You have used all 5 analyses for this month\. The count starts again on January 1\..*You can buy one more report for \$9, or start the monthly plan \(\$39 for 20 analyses a month\) under Plan & billing\.$/);
    assert.deepEqual([ninth.usage.used, ninth.usage.limit, ninth.usage.credits, ninth.usage.offers?.href], [5, 5, 0, "/app/billing"]);
  }
  // Where the month stands, for a page: five of five, the credit runs not counted as the month's own.
  assert.deepEqual(await usageSummary(store, limits, "ann", new Date(T.getTime() + 10_000)), { used: 5, limit: 5, resetsOn: "2027-01-01" });
});

test("a subscriber's month is their billing month: runs before it began do not count, and it says when it starts again", async () => {
  const { usage, store } = stores();
  const s = sub();
  const limits = { ...personPlan({ settings, subs: [s], admin: false, now: T, buying: open, env: {} }).usage, analysesPerWindow: 99, attemptsPerWindow: 99 };
  // Four runs earlier in the calendar month, before the billing month began: the free plan's, not this period's.
  for (let i = 0; i < 4; i++) usage.runs.push({ id: `before_${i}`, userId: "ann", kind: "analyze", source: null, at: new Date(s.periodStart.getTime() - (i + 1) * 3600_000), outcome: { status: "ok" } });
  for (let i = 0; i < 20; i++) assert.equal((await run(store, limits, new Date(T.getTime() + i * 1000))).ok, true, `run ${i + 1}`);
  const over = await run(store, limits, new Date(T.getTime() + 60_000));
  assert.equal(over.ok, false);
  if (!over.ok) {
    assert.match(over.message, /^You have used all 20 analyses of this billing month\. The count starts again on January 4\./);
    assert.match(over.message, /You can buy one more report for \$9 under Plan & billing\.$/);
    assert.deepEqual([over.usage.used, over.usage.limit, over.usage.resetsOn, over.usage.plan], [20, 20, "2027-01-04", "plan"]);
  }
});

test("a burst at the edge of the allowance never overspends: one credit, one run on it, the rest turned away", async () => {
  const { usage, billing, store } = stores();
  const limits = { ...personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage, analysesPerWindow: 99, attemptsPerWindow: 99 };
  await report(billing, 1);
  for (let i = 0; i < 4; i++) await run(store, limits, new Date(T.getTime() + i));
  // Ten at once with one run of the month and one credit left: exactly two get in.
  const gates = await Promise.all(Array.from({ length: 10 }, (_, i) => admit(store, limits, { userId: "ann", kind: "analyze", at: new Date(T.getTime() + 100 + i) })));
  assert.equal(gates.filter((g) => g.ok).length, 2);
  assert.equal(gates.filter((g) => g.ok && g.usage.usedCredit).length, 1);
  assert.deepEqual([billing.purchases[0].used, billing.uses.filter((u) => !u.returned).length], [1, 1]);
  assert.equal(usage.runs.length, 6);
  // Without any credit, a burst at the edge lets exactly the allowance through.
  const b = stores();
  const none = await Promise.all(Array.from({ length: 12 }, (_, i) => admit(b.store, limits, { userId: "ann", kind: "analyze", at: new Date(T.getTime() + i) })));
  assert.equal(none.filter((g) => g.ok).length, 5);
});

test("a run that was not paid for gives its credit back: no answer from the AI, turned away by another limit, or died in flight", async () => {
  const { usage, billing, store } = stores();
  const limits = personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage;
  await report(billing, 1);
  for (let i = 0; i < 5; i++) await run(store, limits, new Date(T.getTime() + i));
  // Ends "free" (the listing site blocked, no photos): the credit is theirs again.
  assert.equal((await run(store, limits, new Date(T.getTime() + 10), "free")).ok, true);
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: T }), 1);
  // Turned away by the day's ceiling after the credit was taken: given back, and the summary says one left.
  const daily = await run(store, { ...limits, dailyAnalysesAll: 5 }, new Date(T.getTime() + 20));
  assert.equal(daily.ok, false);
  assert.deepEqual(!daily.ok && [daily.reason, daily.usage.credits, daily.usage.used], ["daily", 1, 5]);
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: T }), 1);
  // Died in flight (never finished): after a quarter of an hour it no longer counts, and the next run takes the credit back first.
  const died = await run(store, limits, new Date(T.getTime() + 30), "started");
  assert.equal(died.ok && died.usage.usedCredit, true);
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: T }), 0);
  const later = await run(store, limits, new Date(T.getTime() + 20 * 60_000));
  assert.equal(later.ok && later.usage.usedCredit, true);
  assert.deepEqual([billing.purchases[0].used, billing.uses.filter((u) => u.returned).length, usage.runs.length], [1, 3, 8]);
});

test("credits that are refunded, expired or of the other mode are not there to use", async () => {
  const { billing, store } = stores();
  const limits = personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage;
  await report(billing, 1, new Date(T.getTime() - 400 * DAY), "cs_expired");
  await report(billing, 1, T, "cs_refunded");
  await billing.endPurchase(billing.purchases[1].id, "refunded", T);
  await billing.addPurchase({ userId: "ann", mode: "test", kind: "report", credits: 5, amountCents: 900, status: "paid", stripeSessionId: "cs_test", stripePaymentIntentId: null, createdAt: T, expiresAt: new Date(T.getTime() + 365 * DAY) });
  for (let i = 0; i < 5; i++) await run(store, limits, new Date(T.getTime() + i));
  assert.equal((await run(store, limits, new Date(T.getTime() + 10))).ok, false);
});

test("with no Stripe key the usage record is exactly what it was: no credits asked, the free plan's refusal", async () => {
  const usage = new MemoryUsageStore();
  const store = usageWithCredits(usage, new MemoryBillingStore(usage), null);
  assert.equal(store, usage);
  const limits = personPlan({ settings, subs: [], admin: false, now: T, buying: closed, env: {} }).usage;
  for (let i = 0; i < 5; i++) await run(store, limits, new Date(T.getTime() + i));
  const over = await run(store, limits, new Date(T.getTime() + 10));
  assert.equal(!over.ok && over.message, "You have used all 5 analyses for this month. The count starts again on January 1. Quick numbers and your saved deals still work.");
});

test("pictures follow the plan: 40 and 5 in the billing month, the free plan's 10 and 5 in the calendar month", async () => {
  const pics = new MemoryPictureStore();
  const free = personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).pictures;
  for (let i = 0; i < 10; i++) {
    const g = await admitPicture(pics, free, { userId: "ann", kind: "picture", at: new Date(T.getTime() + i) });
    if (g.ok) await pics.finish(g.runId, { status: "ok" });
  }
  const over = await admitPicture(pics, free, { userId: "ann", kind: "picture", at: new Date(T.getTime() + 100) });
  assert.equal(over.ok, false);
  assert.match(!over.ok ? over.message : "", /You have used all 10 renovation pictures for this month\. The count starts again on January 1\..*The monthly plan \(\$39\) gives 40 renovation pictures and 5 staged ones a month: see Plan & billing\.$/);
  // The same person subscribes: the plan's numbers, counted from the billing month's start.
  const s = sub({ periodStart: new Date(T.getTime() + 200), periodEnd: new Date(T.getTime() + 30 * DAY) });
  const paid = personPlan({ settings, subs: [s], admin: false, now: new Date(T.getTime() + 300), buying: open, env: {} }).pictures;
  const again = await admitPicture(pics, paid, { userId: "ann", kind: "picture", at: new Date(T.getTime() + 400) });
  assert.equal(again.ok, true);
  const allowance = await pictureAllowance(pics, paid, "ann", new Date(T.getTime() + 500));
  assert.deepEqual([allowance.picture, allowance.stage.limit, allowance.resetsOn], [{ used: 1, limit: 40 }, 5, "2027-01-09"]);
});

// ---- the review of 2026-11-30 ----

test("S2: past due, no fresh month: what was left of the paid month, the refusal says why, and it lasts three days after the failure", async () => {
  const { usage, store } = stores();
  const failedAt = new Date(T.getTime() - DAY);
  // Stripe moved the month on (the unpaid one began two days ago); the paid one before it had 12 runs.
  const s = sub({ status: "past_due", periodStart: new Date(T.getTime() - 2 * DAY), periodEnd: new Date(T.getTime() + 28 * DAY), paymentFailedAt: failedAt, stripeCreatedAt: new Date(T.getTime() - 32 * DAY) });
  for (let i = 0; i < 12; i++) usage.runs.push({ id: `paid_month_${i}`, userId: "ann", kind: "analyze", source: null, at: new Date(T.getTime() - (10 + i) * DAY / 2), outcome: { status: "ok" } });
  const p = personPlan({ settings, subs: [s], admin: false, now: T, buying: open, env: {} });
  assert.deepEqual([p.plan, p.usage.monthlyAnalyses, p.usage.pastDue], ["plan", 20, true]);
  // Counted from the start of the month paid for, not the unpaid one.
  assert.equal(p.usage.period?.start.getTime(), s.periodStart.getTime() - 30 * DAY);
  const limits = { ...p.usage, analysesPerWindow: 99, attemptsPerWindow: 99 };
  let ok = 0;
  for (let i = 0; i < 12; i++) if ((await run(store, limits, new Date(T.getTime() + i * 1000))).ok) ok++;
  assert.equal(ok, 8);
  const over = await run(store, limits, new Date(T.getTime() + 60_000));
  assert.match(!over.ok ? over.message : "", /^You have used all 20 analyses of the month you paid for, and the payment for the next one did not go through\. Update your card under Plan & billing/);
  // Three days after the failure: the free plan.
  assert.equal(personPlan({ settings, subs: [s], admin: false, now: new Date(failedAt.getTime() + 3 * DAY + 1), buying: open, env: {} }).plan, "free");
});

test("the free month after a plan ended this month counts from when it ended: runs made on the plan do not use it up", async () => {
  const { usage, billing, store } = stores();
  const ended = new Date("2026-12-15T00:00:00Z");
  const now = new Date("2026-12-20T12:00:00Z");
  // Twelve runs on the plan, Dec 2 to Dec 13; the plan was cancelled at the end of its month, Dec 15.
  for (let i = 0; i < 12; i++) usage.runs.push({ id: `on_plan_${i}`, userId: "ann", kind: "analyze", source: null, at: new Date(Date.UTC(2026, 11, 2 + i)), outcome: { status: "ok" } });
  const gone = sub({ status: "canceled", cancelAtPeriodEnd: true, periodStart: new Date("2026-11-15T00:00:00Z"), periodEnd: ended, eventAt: ended });
  assert.equal(planEndedAt([gone], now)?.toISOString(), ended.toISOString());
  await report(billing, 1, now);
  const free = personPlan({ settings, subs: [gone], admin: false, now, buying: open, env: {} });
  assert.deepEqual([free.plan, free.usage.period?.start.toISOString(), free.usage.period?.end.toISOString()], ["free", ended.toISOString(), "2027-01-01T00:00:00.000Z"]);
  // The first run after the plan is the free month's, not the credit's.
  const g = await run(store, free.usage, now);
  assert.deepEqual([g.ok, g.ok && g.usage.usedCredit, g.usage.used], [true, undefined, 1]);
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: now }), 1);
  // A plan that never gave anything (never paid, a duplicate) changes nothing; nor does one that ended last month.
  assert.equal(planEndedAt([sub({ status: "incomplete_expired", eventAt: ended })], now), null);
  assert.equal(planEndedAt([sub({ duplicateOf: "x", status: "canceled", eventAt: ended })], now), null);
  assert.equal(planEndedAt([sub({ status: "canceled", cancelAtPeriodEnd: true, periodEnd: new Date("2026-11-20T00:00:00Z"), eventAt: new Date("2026-11-20T00:00:00Z") })], now), null);
});

test("a free plan set above the paid one (by a project setting) is never enforced so: the paid plan gets the free number", () => {
  const s = resolveSettings({}, { FLIP_MONTHLY_ANALYSES: "40" });
  assert.deepEqual([s.free.analyses, s.plan.analyses], [40, 40]);
  const p = personPlan({ settings: s, subs: [sub()], admin: false, now: T, buying: open, env: { FLIP_MONTHLY_ANALYSES: "40" } });
  assert.equal(p.usage.monthlyAnalyses, 40);
});
