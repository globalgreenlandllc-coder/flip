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
  billing.addPurchase({ userId: "ann", mode: "live", kind: "report", credits, amountCents: 1000, status: "paid", stripeSessionId: id, stripePaymentIntentId: `pi_${id}`, createdAt: at, expiresAt: new Date(at.getTime() + 365 * DAY) });
async function run(store: UsageStore, limits: Parameters<typeof admit>[1], at: Date, outcome: "ok" | "free" | "started" = "ok") {
  const gate = await admit(store, limits, { userId: "ann", kind: "analyze", at });
  if (gate.ok && outcome !== "started") await store.finish(gate.runId, { status: outcome });
  return gate;
}

test("no plan (2026-12-01): the free first analysis for life, no month; the offers always carry the prices, open or not", () => {
  const p = personPlan({ settings, subs: [], admin: false, now: T, buying: closed, env: {} });
  assert.deepEqual([p.plan, p.usage.monthlyAnalyses, p.usage.first, p.usage.period, p.pictures.monthlyPictures, p.pictures.monthlyStaging, p.pictures.period], ["free", 0, 1, undefined, 10, 5, undefined]);
  // Nothing on sale: the offers are still there with their prices, marked not open (Choose how to continue says so).
  assert.deepEqual(p.usage.offers, { href: "/app/billing", report: { price: "$10", analyses: 1 }, plan: { price: "$129", analyses: 20 }, open: false, test: false });
  // On sale: open.
  const o = personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage.offers;
  assert.deepEqual(o, { href: "/app/billing", report: { price: "$10", analyses: 1 }, plan: { price: "$129", analyses: 20 }, open: true, test: false });
});

test("a subscriber: the plan's numbers over their own billing cycle, no free first analysis, and only a single analysis is offered", () => {
  const p = personPlan({ settings, subs: [sub()], admin: false, now: T, buying: open, env: {} });
  assert.deepEqual([p.plan, p.usage.monthlyAnalyses, p.usage.plan, p.usage.first, p.pictures.monthlyPictures, p.pictures.monthlyStaging], ["plan", 20, "plan", undefined, 40, 5]);
  assert.deepEqual(p.usage.period, { start: sub().periodStart, end: sub().periodEnd });
  assert.deepEqual(p.pictures.period, p.usage.period);
  assert.equal(p.usage.offers?.plan, null);
  assert.equal(p.usage.offers?.report?.price, "$10");
  // A quota an admin changed reaches the subscriber at once: the numbers are the settings in force.
  const more = personPlan({ settings: resolveSettings({ "plan.analyses": 30, "plan.pictures": 60 }, {}), subs: [sub()], admin: false, now: T, buying: open, env: {} });
  assert.deepEqual([more.usage.monthlyAnalyses, more.pictures.monthlyPictures], [30, 60]);
  // A plan that gives no access (cancelled, unpaid, refunded for this period) is no plan.
  for (const over of [{ status: "canceled" }, { status: "unpaid" }, { revokedAt: new Date(T.getTime() - DAY) }]) assert.equal(personPlan({ settings, subs: [sub(over)], admin: false, now: T, buying: open, env: {} }).plan, "free");
  // Past the paid cycle with no word of the renewal yet: the same cycle goes on being counted, through its days of
  // grace. A new one opens only once it is paid for (the re-check of 2026-11-30).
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

test("the order of use without a plan: the free first analysis, then single analyses bought, oldest purchase first", async () => {
  const { billing, store } = stores();
  const limits = { ...personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage, analysesPerWindow: 99, attemptsPerWindow: 99 };
  await report(billing, 1, new Date(T.getTime() - 2 * DAY), "cs_old");
  await report(billing, 2, new Date(T.getTime() - DAY), "cs_new");
  // The first is the free one: no credit is touched.
  const first = await run(store, limits, T);
  assert.deepEqual(first.ok && [first.usage.usedFirst, first.usage.usedCredit, first.usage.first], [true, undefined, { allowance: 1, used: 1 }]);
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: T }), 3);
  // The second, third and fourth each take a single analysis, the oldest purchase's first.
  const second = await run(store, limits, new Date(T.getTime() + 2000));
  assert.deepEqual(second.ok && [second.usage.usedCredit, second.usage.usedFirst, second.usage.credits], [true, undefined, 2]);
  assert.deepEqual(billing.purchases.map((p) => p.used), [1, 0]);
  await run(store, limits, new Date(T.getTime() + 3000));
  await run(store, limits, new Date(T.getTime() + 4000));
  assert.deepEqual(billing.purchases.map((p) => p.used), [1, 2]);
  // The fifth: nothing left. Turned away, with how to continue, and it leaves no run and takes nothing.
  const fifth = await run(store, limits, new Date(T.getTime() + 5000));
  assert.equal(fifth.ok, false);
  if (!fifth.ok) {
    assert.equal(fifth.reason, "monthly");
    assert.equal(fifth.message, "Your free analysis is used. Your saved reports stay open, and Quick numbers still works. Choose how to continue under Plan & billing: a single listing analysis for $10, or the monthly plan, $129 for 20 analyses each billing cycle.");
    assert.deepEqual([fifth.usage.first, fifth.usage.credits, fifth.usage.offers?.href, fifth.usage.offers?.open], [{ allowance: 1, used: 1 }, 0, "/app/billing", true]);
  }
  assert.deepEqual(await usageSummary(store, limits, "ann", new Date(T.getTime() + 10_000)), { used: 0, limit: 0, resetsOn: "2027-01-01", first: { allowance: 1, used: 1 } });
});

test("a subscriber's allowance is their billing cycle: runs before it began do not count, and it says when it renews", async () => {
  const { usage, store } = stores();
  const s = sub();
  const limits = { ...personPlan({ settings, subs: [s], admin: false, now: T, buying: open, env: {} }).usage, analysesPerWindow: 99, attemptsPerWindow: 99 };
  // Four runs earlier in the calendar month, before the billing cycle began: not this cycle's.
  for (let i = 0; i < 4; i++) usage.runs.push({ id: `before_${i}`, userId: "ann", kind: "analyze", source: null, at: new Date(s.periodStart.getTime() - (i + 1) * 3600_000), outcome: { status: "ok" } });
  for (let i = 0; i < 20; i++) assert.equal((await run(store, limits, new Date(T.getTime() + i * 1000))).ok, true, `run ${i + 1}`);
  const over = await run(store, limits, new Date(T.getTime() + 60_000));
  assert.equal(over.ok, false);
  if (!over.ok) {
    assert.match(over.message, /^You have used all 20 analyses of this billing cycle\. The count starts again on January 4\./);
    assert.match(over.message, /Choose how to continue under Plan & billing: a single listing analysis for \$10\.$/);
    assert.deepEqual([over.usage.used, over.usage.limit, over.usage.resetsOn, over.usage.plan], [20, 20, "2027-01-04", "plan"]);
  }
});

test("a burst at the edge never overspends: one free analysis and one single analysis, two runs on them, the rest turned away", async () => {
  const { usage, billing, store } = stores();
  const limits = { ...personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage, analysesPerWindow: 99, attemptsPerWindow: 99 };
  await report(billing, 1);
  // Ten at once: exactly two get in, one on the free analysis and one on the single analysis.
  const gates = await Promise.all(Array.from({ length: 10 }, (_, i) => admit(store, limits, { userId: "ann", kind: "analyze", at: new Date(T.getTime() + 100 + i) })));
  assert.equal(gates.filter((g) => g.ok).length, 2);
  assert.equal(gates.filter((g) => g.ok && g.usage.usedFirst).length, 1);
  assert.equal(gates.filter((g) => g.ok && g.usage.usedCredit).length, 1);
  assert.deepEqual([billing.purchases[0].used, billing.uses.filter((u) => !u.returned).length, usage.firsts.length], [1, 1, 1]);
  assert.equal(usage.runs.length, 2);
  // Without anything bought, a burst lets exactly the free analysis through.
  const b = stores();
  const none = await Promise.all(Array.from({ length: 12 }, (_, i) => admit(b.store, limits, { userId: "ann", kind: "analyze", at: new Date(T.getTime() + i) })));
  assert.equal(none.filter((g) => g.ok).length, 1);
});

test("a run with no result gives its single analysis back (2026-12-01): a failure, no answer from the AI, turned away by another limit, or died in flight", async () => {
  const { usage, billing, store } = stores();
  const limits = personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage;
  await report(billing, 1);
  await run(store, limits, T);
  // Ends "free" (the listing site blocked, no photos): the single analysis is theirs again.
  assert.equal((await run(store, limits, new Date(T.getTime() + 10), "free")).ok, true);
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: T }), 1);
  // Ends "failed" (the AI answered, then RenoFlip's side failed): theirs again too, so trying again is not a second charge.
  const failed = await admit(store, limits, { userId: "ann", kind: "analyze", at: new Date(T.getTime() + 15) });
  assert.equal(failed.ok && failed.usage.usedCredit, true);
  if (failed.ok) await store.finish(failed.runId, { status: "failed" });
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: T }), 1);
  // Turned away by the day's ceiling after the credit was taken: given back, and the summary says one left.
  const daily = await run(store, { ...limits, dailyAnalysesAll: 1 }, new Date(T.getTime() + 20));
  assert.equal(daily.ok, false);
  assert.deepEqual(!daily.ok && [daily.reason, daily.usage.credits], ["daily", 1]);
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: T }), 1);
  // Died in flight (never finished): after a quarter of an hour it no longer counts, and the next run takes the credit back first.
  const died = await run(store, limits, new Date(T.getTime() + 30), "started");
  assert.equal(died.ok && died.usage.usedCredit, true);
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: T }), 0);
  const later = await run(store, limits, new Date(T.getTime() + 20 * 60_000));
  assert.equal(later.ok && later.usage.usedCredit, true);
  assert.deepEqual([billing.purchases[0].used, billing.uses.filter((u) => u.returned).length], [1, 4]);
  assert.equal(usage.firsts.filter((f) => f.status === "used").length, 1);
});

test("single analyses that are refunded, expired or of the other mode are not there to use", async () => {
  const { billing, store } = stores();
  const limits = personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).usage;
  await report(billing, 1, new Date(T.getTime() - 400 * DAY), "cs_expired");
  await report(billing, 1, T, "cs_refunded");
  await billing.endPurchase(billing.purchases[1].id, "refunded", T);
  await billing.addPurchase({ userId: "ann", mode: "test", kind: "report", credits: 5, amountCents: 1000, status: "paid", stripeSessionId: "cs_test", stripePaymentIntentId: null, createdAt: T, expiresAt: new Date(T.getTime() + 365 * DAY) });
  assert.equal((await run(store, limits, T)).ok, true);
  assert.equal((await run(store, limits, new Date(T.getTime() + 10))).ok, false);
});

test("with no Stripe key the usage record is exactly what it was: nothing bought is asked for; after the free analysis, how to continue, not open yet", async () => {
  const usage = new MemoryUsageStore();
  const store = usageWithCredits(usage, new MemoryBillingStore(usage), null);
  assert.equal(store, usage);
  const limits = personPlan({ settings, subs: [], admin: false, now: T, buying: closed, env: {} }).usage;
  assert.equal((await run(store, limits, T)).ok, true);
  const over = await run(store, limits, new Date(T.getTime() + 10));
  assert.equal(!over.ok && over.message, "Your free analysis is used. Your saved reports stay open, and Quick numbers still works. Choose how to continue: a single listing analysis for $10, or the monthly plan, $129 for 20 analyses each billing cycle. Buying is not open yet; it will be under Plan & billing.");
});

test("pictures follow the plan: 40 and 5 in the billing cycle, 10 and 5 a calendar month without one", async () => {
  const pics = new MemoryPictureStore();
  const free = personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} }).pictures;
  for (let i = 0; i < 10; i++) {
    const g = await admitPicture(pics, free, { userId: "ann", kind: "picture", at: new Date(T.getTime() + i) });
    if (g.ok) await pics.finish(g.runId, { status: "ok" });
  }
  const over = await admitPicture(pics, free, { userId: "ann", kind: "picture", at: new Date(T.getTime() + 100) });
  assert.equal(over.ok, false);
  assert.match(!over.ok ? over.message : "", /You have used all 10 renovation pictures for this month\. The count starts again on January 1\..*The monthly plan \(\$129\) gives 40 renovation pictures and 5 staged ones each billing cycle: see Plan & billing\.$/);
  // Nothing on sale: the pictures' message offers nothing (Plan & billing would say buying is not open).
  const closedPics = personPlan({ settings, subs: [], admin: false, now: T, buying: closed, env: {} }).pictures;
  assert.equal(closedPics.offer, undefined);
  // The same person subscribes: the plan's numbers, counted from the billing cycle's start.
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
  assert.match(!over.ok ? over.message : "", /^You have used all 20 analyses of the billing cycle you paid for, and the payment for the next one did not go through\. Update your card under Plan & billing/);
  // Three days after the failure: no plan.
  assert.equal(personPlan({ settings, subs: [s], admin: false, now: new Date(failedAt.getTime() + 3 * DAY + 1), buying: open, env: {} }).plan, "free");
});

test("after a plan ended this month, its pictures count from when it ended; analyses go to the free first one (runs on the plan took none), then single analyses", async () => {
  const { usage, billing, store } = stores();
  const ended = new Date("2026-12-15T00:00:00Z");
  const now = new Date("2026-12-20T12:00:00Z");
  // Twelve runs on the plan, Dec 2 to Dec 13; the plan was cancelled at the end of its cycle, Dec 15.
  for (let i = 0; i < 12; i++) usage.runs.push({ id: `on_plan_${i}`, userId: "ann", kind: "analyze", source: null, at: new Date(Date.UTC(2026, 11, 2 + i)), outcome: { status: "ok" } });
  const gone = sub({ status: "canceled", cancelAtPeriodEnd: true, periodStart: new Date("2026-11-15T00:00:00Z"), periodEnd: ended, eventAt: ended });
  assert.equal(planEndedAt([gone], now)?.toISOString(), ended.toISOString());
  await report(billing, 1, now);
  const free = personPlan({ settings, subs: [gone], admin: false, now, buying: open, env: {} });
  assert.deepEqual([free.plan, free.usage.period, free.pictures.period?.start.toISOString(), free.pictures.period?.end.toISOString()], ["free", undefined, ended.toISOString(), "2027-01-01T00:00:00.000Z"]);
  // Runs on a plan never take the free analysis (d6520f5's rule; the runtime marking of the review of 2026-12-01 is
  // gone): what the page says and what Analyze does agree. The reviewer's case: a plan run, the plan ended, the page says
  // "available", and Analyze runs on the free analysis.
  const page = await usageSummary(store, free.usage, "ann", now);
  assert.deepEqual(page.first, { allowance: 1, used: 0 });
  const g = await run(store, free.usage, now);
  assert.deepEqual([g.ok, g.ok && g.usage.usedFirst, g.ok && g.usage.usedCredit], [true, true, undefined]);
  assert.equal(await billing.creditsLeft({ userId: "ann", mode: "live", at: now }), 1);
  assert.deepEqual(usage.firsts.map((f) => f.status), ["used"]);
  const after = await usageSummary(store, free.usage, "ann", now);
  assert.deepEqual(after.first, { allowance: 1, used: 1 });
  const h = await run(store, free.usage, new Date(now.getTime() + 1000));
  assert.equal(h.ok && h.usage.usedCredit, true);
  // A plan that never gave anything (never paid, a duplicate) changes nothing; nor does one that ended last month.
  assert.equal(planEndedAt([sub({ status: "incomplete_expired", eventAt: ended })], now), null);
  assert.equal(planEndedAt([sub({ duplicateOf: "x", status: "canceled", eventAt: ended })], now), null);
  assert.equal(planEndedAt([sub({ status: "canceled", cancelAtPeriodEnd: true, periodEnd: new Date("2026-11-20T00:00:00Z"), eventAt: new Date("2026-11-20T00:00:00Z") })], now), null);
});

test("pictures without a plan set above the paid plan's (by a project setting) are never enforced so: the paid plan gets the larger number", () => {
  const s = resolveSettings({}, { FLIP_MONTHLY_PICTURES: "60" });
  assert.deepEqual([s.free.pictures, s.plan.pictures], [60, 60]);
  const p = personPlan({ settings: s, subs: [sub()], admin: false, now: T, buying: open, env: { FLIP_MONTHLY_PICTURES: "60" } });
  assert.equal(p.pictures.monthlyPictures, 60);
});

test("two tabs (the review of 2026-12-01): A holds the free analysis, B runs on a single analysis bought, A fails: the free one comes back, and B's paid run takes nothing of it", async () => {
  const s = stores();
  await report(s.billing, 1, T);
  const free = personPlan({ settings, subs: [], admin: false, now: T, buying: open, env: {} });
  const a = await admit(s.store, free.usage, { userId: "ann", kind: "analyze", at: T });
  assert.equal(a.ok && a.usage.usedFirst, true);
  const b = await admit(s.store, free.usage, { userId: "ann", kind: "analyze", at: new Date(T.getTime() + 1000) });
  assert.deepEqual([b.ok, b.ok && b.usage.usedCredit, b.ok && b.usage.usedFirst], [true, true, undefined]);
  if (b.ok) await s.store.finish(b.runId, { status: "ok" });
  if (a.ok) await s.store.finish(a.runId, { status: "failed" });
  // The page and Analyze agree: the free analysis is the person's again.
  const later = new Date(T.getTime() + 60_000);
  assert.deepEqual((await usageSummary(s.store, free.usage, "ann", later)).first, { allowance: 1, used: 0 });
  const c = await admit(s.store, free.usage, { userId: "ann", kind: "analyze", at: later });
  assert.equal(c.ok && c.usage.usedFirst, true);
  assert.equal(await s.billing.creditsLeft({ userId: "ann", mode: "live", at: later }), 0);
});
