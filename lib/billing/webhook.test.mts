import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryBillingStore } from "./store.ts";
import { APP_MARK, handleEvent as handle, type StripeEvent, type WebhookDeps } from "./webhook.ts";
import { activeSubscription } from "./rules.ts";
import { runTasks, type TaskGateway } from "./tasks.ts";

const NOW = Math.floor(new Date("2026-12-01T10:00:00Z").getTime() / 1000);
const DAY = 86_400;
let made = 0;
const ev = (type: string, object: unknown, created = NOW, livemode = false): StripeEvent => ({ id: `evt_${++made}`, type, created, livemode, data: { object } });
type Deps = WebhookDeps & TaskGateway & { cancelled: string[]; steps: string[] };
const deps = (over: Partial<WebhookDeps & TaskGateway> = {}): Deps => {
  const cancelled: string[] = [];
  const steps: string[] = [];
  return { cancelled, steps, cancelSubscription: async (id) => void (cancelled.push(id), steps.push(`cancel ${id}`)), refundFirstInvoice: async (id) => void steps.push(`refund ${id}`), ...over };
};
/** As the route does it: the event handled and answered, then the tasks of its mode run (on the event's own clock). */
async function handleEvent(store: MemoryBillingStore, event: StripeEvent, d: Deps) {
  const done = await handle(store, event, d);
  await runTasks(store, d, { mode: event.livemode ? "live" : "test", limit: 5, now: () => new Date(event.created * 1000) });
  return done;
}
/** A payment of the plan's month starting at `start` (seconds), as Stripe places it. */
const planPayment = (start: number, sub = "sub_1") => async () => ({ customer: "cus_ann", paymentIntent: "pi_plan", subscription: sub, periodStart: new Date(start * 1000), periodEnd: new Date((start + 30 * DAY) * 1000) });
const reportSession = (over: Record<string, unknown> = {}) => ({ id: "cs_test_report1", mode: "payment", payment_status: "paid", payment_intent: "pi_1", customer: "cus_ann", client_reference_id: "ann", amount_total: 900, metadata: { app: APP_MARK, userId: "ann", kind: "report", credits: "1" }, ...over });
const subscription = (over: Record<string, unknown> = {}) => ({
  id: "sub_1",
  customer: "cus_ann",
  status: "active",
  cancel_at_period_end: false,
  metadata: { app: APP_MARK, userId: "ann" },
  items: { data: [{ current_period_start: NOW, current_period_end: NOW + 30 * DAY, price: { id: "price_plan", unit_amount: 3900 } }] },
  ...over,
});
const at = (seconds: number) => new Date(seconds * 1000);

test("a paid report grants its credits, once, and remembers whose customer it is", async () => {
  const store = new MemoryBillingStore();
  assert.deepEqual(await handleEvent(store, ev("checkout.session.completed", reportSession()), deps()), { outcome: "applied" });
  const [p] = store.purchases;
  assert.deepEqual([p.userId, p.mode, p.credits, p.used, p.amountCents, p.status, p.stripePaymentIntentId], ["ann", "test", 1, 0, 900, "paid", "pi_1"]);
  // Good for twelve months.
  assert.equal(p.expiresAt.toISOString(), "2027-12-01T10:00:00.000Z");
  assert.equal(await store.customerOf("ann", "test"), "cus_ann");
  // The same session in another event (a re-send under a new id) grants nothing more.
  assert.deepEqual(await handleEvent(store, ev("checkout.session.completed", reportSession()), deps()), { outcome: "ignored" });
  assert.equal(store.purchases.length, 1);
  // What a report gives is what was sold, within bounds.
  await handleEvent(store, ev("checkout.session.completed", reportSession({ id: "cs_test_report2", payment_intent: "pi_2", metadata: { app: APP_MARK, userId: "ann", kind: "report", credits: "3" } })), deps());
  await handleEvent(store, ev("checkout.session.completed", reportSession({ id: "cs_test_report3", payment_intent: "pi_3", metadata: { app: APP_MARK, userId: "ann", kind: "report", credits: "9999" } })), deps());
  assert.deepEqual(store.purchases.map((x) => x.credits), [1, 3, 20]);
});

test("not paid yet grants nothing; the later 'payment succeeded' does", async () => {
  const store = new MemoryBillingStore();
  assert.equal((await handleEvent(store, ev("checkout.session.completed", reportSession({ payment_status: "unpaid" })), deps())).outcome, "ignored");
  assert.equal(store.purchases.length, 0);
  assert.equal((await handleEvent(store, ev("checkout.session.async_payment_succeeded", reportSession()), deps())).outcome, "applied");
  assert.equal(store.purchases.length, 1);
});

test("the same event delivered twice, even at the same moment, is applied once", async () => {
  const store = new MemoryBillingStore();
  const event = ev("checkout.session.completed", reportSession());
  const outcomes = await Promise.all(Array.from({ length: 12 }, () => handleEvent(store, event, deps())));
  assert.equal(outcomes.filter((o) => o.outcome === "applied").length, 1);
  assert.equal(outcomes.filter((o) => o.outcome === "duplicate").length, 11);
  assert.equal(store.purchases.length, 1);
  assert.equal(store.events.length, 1);
});

test("a handling that fails keeps nothing, the event's id included, so the next delivery starts clean", async () => {
  const store = new MemoryBillingStore();
  const event = ev("checkout.session.completed", reportSession());
  let fail = true;
  const add = store.addPurchase.bind(store);
  store.addPurchase = async (p) => {
    await add(p);
    if (fail) throw new Error("the database went away");
  };
  await assert.rejects(handleEvent(store, event, deps()));
  assert.deepEqual([store.purchases.length, store.events.length, store.customers.length], [0, 0, 0]);
  fail = false;
  assert.equal((await handleEvent(store, event, deps())).outcome, "applied");
  assert.equal(store.purchases.length, 1);
});

test("another product's events on the same Stripe account are ignored", async () => {
  const store = new MemoryBillingStore();
  // A checkout RenoFlip did not start: no mark, or another app's.
  for (const metadata of [{}, { app: "another-product", userId: "ann", kind: "report" }, { userId: "ann", kind: "report" }]) {
    assert.equal((await handleEvent(store, ev("checkout.session.completed", reportSession({ id: `cs_test_other${made}`, metadata })), deps())).outcome, "ignored");
  }
  // A subscription of a customer RenoFlip does not know, with no mark.
  assert.equal((await handleEvent(store, ev("customer.subscription.created", subscription({ id: "sub_other", customer: "cus_stranger", metadata: {} })), deps())).outcome, "ignored");
  // A refund and a dispute of somebody else's payment.
  const stranger = deps({ paymentContext: async () => ({ customer: "cus_stranger", paymentIntent: "pi_stranger", subscription: null, periodStart: null, periodEnd: null }) });
  assert.equal((await handleEvent(store, ev("charge.refunded", { id: "ch_x", refunded: true, payment_intent: "pi_stranger", customer: "cus_stranger" }), stranger)).outcome, "ignored");
  assert.equal((await handleEvent(store, ev("charge.dispute.created", { id: "dp_x", charge: "ch_x", payment_intent: "pi_stranger" }), stranger)).outcome, "ignored");
  assert.equal((await handleEvent(store, ev("payment_intent.succeeded", { id: "pi_any" }), deps())).outcome, "ignored");
  assert.deepEqual([store.purchases.length, store.subs.length, store.customers.length], [0, 0, 0]);
});

test("the plan follows its subscription: on, renewed, payment failed and retried, then over", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("customer.subscription.created", subscription({ status: "incomplete" })), deps());
  assert.equal(activeSubscription(store.subs, at(NOW)), null);
  await handleEvent(store, ev("customer.subscription.updated", subscription(), NOW + 5), deps());
  const sub = store.subs[0];
  assert.deepEqual([sub.userId, sub.mode, sub.status, sub.priceCents, sub.stripePriceId, sub.periodEnd.getTime()], ["ann", "test", "active", 3900, "price_plan", (NOW + 30 * DAY) * 1000]);
  assert.ok(activeSubscription(store.subs, at(NOW + DAY)));
  // A renewal that fails: noted, and access stays while Stripe retries (past_due).
  await handleEvent(store, ev("invoice.payment_failed", { id: "in_2", subscription: "sub_1" }, NOW + 30 * DAY), deps());
  await handleEvent(store, ev("customer.subscription.updated", subscription({ status: "past_due" }), NOW + 30 * DAY + 1), deps());
  assert.equal(store.subs[0].paymentFailedAt?.getTime(), (NOW + 30 * DAY) * 1000);
  assert.ok(activeSubscription(store.subs, at(NOW + 30 * DAY + 3600)));
  // The retry is paid: the month moves on from the invoice's own line, even before the subscription's event says so.
  await handleEvent(store, ev("invoice.paid", { id: "in_2", parent: { subscription_details: { subscription: "sub_1" } }, lines: { data: [{ period: { start: NOW + 30 * DAY, end: NOW + 60 * DAY } }] } }, NOW + 31 * DAY), deps());
  assert.deepEqual([store.subs[0].periodStart.getTime(), store.subs[0].periodEnd.getTime(), store.subs[0].paymentFailedAt, store.subs[0].paidThrough?.getTime()], [(NOW + 30 * DAY) * 1000, (NOW + 60 * DAY) * 1000, null, (NOW + 60 * DAY) * 1000]);
  // Stripe gives up on a later renewal: unpaid, then deleted. Access ends.
  await handleEvent(store, ev("customer.subscription.updated", subscription({ status: "unpaid" }), NOW + 62 * DAY), deps());
  assert.equal(activeSubscription(store.subs, at(NOW + 62 * DAY)), null);
  await handleEvent(store, ev("customer.subscription.deleted", subscription({ status: "canceled" }), NOW + 63 * DAY), deps());
  assert.equal(store.subs[0].status, "canceled");
  assert.equal(store.subs.length, 1);
});

test("events out of order: an older one arriving late changes nothing, and nothing revives an ended plan", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("customer.subscription.updated", subscription({ cancel_at_period_end: true }), NOW + 100), deps());
  // The creation, made earlier, arrives after.
  assert.equal((await handleEvent(store, ev("customer.subscription.created", subscription({ status: "incomplete" }), NOW), deps())).outcome, "ignored");
  assert.deepEqual([store.subs[0].status, store.subs[0].cancelAtPeriodEnd], ["active", true]);
  await handleEvent(store, ev("customer.subscription.deleted", subscription({ status: "canceled" }), NOW + 200), deps());
  // "Active" again: older, made in the same second, and (wrongly) newer. None brings it back.
  for (const created of [NOW + 150, NOW + 200, NOW + 300]) assert.equal((await handleEvent(store, ev("customer.subscription.updated", subscription(), created), deps())).outcome, "ignored");
  assert.equal(store.subs[0].status, "canceled");
  // A paid invoice for it does not move an ended plan's month either.
  await handleEvent(store, ev("invoice.paid", { subscription: "sub_1", lines: { data: [{ period: { start: NOW + 30 * DAY, end: NOW + 60 * DAY } }] } }, NOW + 400), deps());
  assert.equal(store.subs[0].periodEnd.getTime(), (NOW + 30 * DAY) * 1000);
});

test("a subscription's billing month is read wherever the API version puts it", async () => {
  const store = new MemoryBillingStore();
  // The older shape: on the subscription itself, with `plan`.
  await handleEvent(store, ev("customer.subscription.created", { id: "sub_old", customer: "cus_ann", status: "active", metadata: { app: APP_MARK, userId: "ann" }, current_period_start: NOW, current_period_end: NOW + 30 * DAY, plan: { id: "price_old", amount: 3900 } }), deps());
  assert.deepEqual([store.subs[0].periodEnd.getTime(), store.subs[0].priceCents], [(NOW + 30 * DAY) * 1000, 3900]);
  // A subscription of a customer RenoFlip already knows needs no mark (one the owner made by hand in Stripe).
  await handleEvent(store, ev("customer.subscription.created", subscription({ id: "sub_gift", metadata: {} }), NOW + 1), deps());
  assert.equal(store.subs.find((s) => s.stripeSubscriptionId === "sub_gift")?.userId, "ann");
});

test("a refund in full takes an unused report credit back; a used one stays used; a part refund changes nothing", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("checkout.session.completed", reportSession({ metadata: { app: APP_MARK, userId: "ann", kind: "report", credits: "3" } })), deps());
  store.purchases[0].used = 1;
  assert.equal((await handleEvent(store, ev("charge.refunded", { id: "ch_1", refunded: false, amount_refunded: 300, payment_intent: "pi_1", customer: "cus_ann" }), deps())).outcome, "ignored");
  assert.equal(await store.creditsLeft({ userId: "ann", mode: "test", at: at(NOW) }), 2);
  assert.equal((await handleEvent(store, ev("charge.refunded", { id: "ch_1", refunded: true, payment_intent: "pi_1", customer: "cus_ann" }, NOW + 60), deps())).outcome, "applied");
  const p = store.purchases[0];
  assert.deepEqual([p.status, p.credits, p.used, p.endedAt?.getTime()], ["refunded", 1, 1, (NOW + 60) * 1000]);
  assert.equal(await store.creditsLeft({ userId: "ann", mode: "test", at: at(NOW + 61) }), 0);
});

test("a plan refunded in full, or disputed, ends at once and is stopped at Stripe; a new period paid for is a new one", async () => {
  for (const why of ["refund", "dispute"] as const) {
    const store = new MemoryBillingStore();
    const d = deps({ paymentContext: planPayment(NOW) });
    await handleEvent(store, ev("customer.subscription.created", subscription()), d);
    assert.ok(activeSubscription(store.subs, at(NOW + DAY)));
    // ZIP codes of theirs: one opened from this cycle's allowance, one from the cycle before, one bought, the free one.
    const zipPass = (zip: string, source: "plan" | "purchase" | "free", from: number) => store.addZipPass({ userId: "ann", mode: source === "free" ? "free" : "test", zip, source, purchaseId: source === "purchase" ? "pur_zip" : null, startsAt: at(from), until: at(from + 7 * DAY), endedAt: null, searchedAt: at(from), failedAt: null });
    await zipPass("98001", "plan", NOW + 3600);
    await zipPass("98002", "plan", NOW - 2 * DAY);
    await zipPass("98003", "purchase", NOW + 3600);
    await zipPass("98004", "free", NOW + 3600);
    const event = why === "refund" ? ev("charge.refunded", { id: "ch_plan", refunded: true, payment_intent: "pi_plan", customer: "cus_ann" }, NOW + DAY) : ev("charge.dispute.created", { id: "dp_1", charge: "ch_plan", payment_intent: "pi_plan" }, NOW + DAY);
    assert.equal((await handleEvent(store, event, d)).outcome, "applied");
    assert.equal(activeSubscription(store.subs, at(NOW + DAY + 1)), null, why);
    // The cycle taken back closes the ZIP code its allowance opened, and nothing else of theirs.
    assert.deepEqual(store.zipPasses.map((p) => [p.zip, p.endedAt?.getTime() ?? null]), [["98001", (NOW + DAY) * 1000], ["98002", null], ["98003", null], ["98004", null]], why);
    // Stopped at Stripe by its task, run right after the event.
    assert.deepEqual([store.subs[0].revokedFor, d.cancelled, store.tasks.map((t) => [t.kind, Boolean(t.doneAt)])], [why, ["sub_1"], [["cancel_subscription", true]]]);
    // Stripe's own "still active" a moment later does not undo it for this period.
    await handleEvent(store, ev("customer.subscription.updated", subscription(), NOW + DAY + 5), d);
    assert.equal(activeSubscription(store.subs, at(NOW + DAY + 6)), null, why);
    // Stopping it at Stripe may fail: the record stands all the same, and the task waits to be tried again.
    const store2 = new MemoryBillingStore();
    const d2 = deps({ paymentContext: planPayment(NOW), cancelSubscription: async () => Promise.reject(new Error("Stripe is down")) });
    await handleEvent(store2, ev("customer.subscription.created", subscription()), d2);
    await handleEvent(store2, why === "refund" ? ev("charge.refunded", { id: "ch_plan", refunded: true, customer: "cus_ann" }, NOW + DAY) : ev("charge.dispute.created", { id: "dp_2", charge: "ch_plan" }, NOW + DAY), d2);
    assert.equal(activeSubscription(store2.subs, at(NOW + DAY + 1)), null, why);
    assert.deepEqual(store2.tasks.map((t) => [t.kind, t.doneAt, t.attempts, t.lastError]), [["cancel_subscription", null, 1, "Stripe is down"]]);
    // If Stripe then bills the next month all the same, that month is theirs.
    await handleEvent(store2, ev("customer.subscription.updated", subscription({ items: { data: [{ current_period_start: NOW + 30 * DAY, current_period_end: NOW + 60 * DAY, price: { id: "price_plan", unit_amount: 3900 } }] } }), NOW + 30 * DAY), d2);
    assert.ok(activeSubscription(store2.subs, at(NOW + 31 * DAY)), why);
  }
});

test("a disputed report: its unused credit is taken back without asking Stripe whose charge it was", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("checkout.session.completed", reportSession()), deps());
  let asked = 0;
  const d = deps({ paymentContext: async () => (asked++, null) });
  assert.equal((await handleEvent(store, ev("charge.dispute.created", { id: "dp_3", charge: "ch_1", payment_intent: "pi_1" }), d)).outcome, "applied");
  assert.deepEqual([store.purchases[0].status, store.purchases[0].credits, asked], ["disputed", 0, 0]);
});

test("test and live are kept apart: an event's own mode says which record it writes", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("checkout.session.completed", reportSession(), NOW, false), deps());
  await handleEvent(store, ev("checkout.session.completed", reportSession({ id: "cs_live_1", payment_intent: "pi_live", customer: "cus_ann_live" }), NOW, true), deps());
  assert.equal(await store.creditsLeft({ userId: "ann", mode: "test", at: at(NOW) }), 1);
  assert.equal(await store.creditsLeft({ userId: "ann", mode: "live", at: at(NOW) }), 1);
  assert.deepEqual([await store.customerOf("ann", "test"), await store.customerOf("ann", "live")], ["cus_ann", "cus_ann_live"]);
});

// ---- the review of 2026-11-30 ----

test("B1: the same second, out of order: an event's own copy of 'created' never replaces what is kept", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("customer.subscription.updated", subscription({ status: "active" }), NOW), deps());
  const late = await handleEvent(store, ev("customer.subscription.created", subscription({ status: "incomplete" }), NOW), deps());
  assert.equal(late.outcome, "ignored");
  assert.equal(store.subs[0].status, "active");
  assert.ok(activeSubscription(store.subs, at(NOW + 60)));
  // An older "created" (a second earlier) is ignored for the same reason as any older event.
  assert.equal((await handleEvent(store, ev("customer.subscription.created", subscription({ status: "incomplete" }), NOW - 1), deps())).outcome, "ignored");
});

test("B1: every subscription event keeps what Stripe says NOW, so the order the events arrive in stops mattering", async () => {
  // Stripe's state moves on; events about it arrive in any order and each one asks.
  let stripeNow: Record<string, unknown> = subscription({ status: "incomplete" });
  let clock = NOW * 1000;
  const d = deps({ subscription: async () => stripeNow, now: () => (clock += 10) });
  const store = new MemoryBillingStore();
  const created = ev("customer.subscription.created", subscription({ status: "incomplete" }), NOW);
  const updated = ev("customer.subscription.updated", subscription({ status: "active" }), NOW + 2);
  stripeNow = subscription({ status: "active" });
  // The newer event is handled first, then the older: both ask Stripe, which says "active".
  await handleEvent(store, updated, d);
  await handleEvent(store, created, d);
  assert.equal(store.subs[0].status, "active");
  // A "created" whose copy says "incomplete" heals a row an earlier answer left "incomplete" as soon as Stripe is asked.
  const stuck = new MemoryBillingStore();
  await handleEvent(stuck, ev("customer.subscription.created", subscription({ status: "incomplete" }), NOW), deps());
  assert.equal(stuck.subs[0].status, "incomplete");
  await handleEvent(stuck, ev("invoice.paid", { id: "in_1", subscription: "sub_1", lines: { data: [{ period: { start: NOW, end: NOW + 30 * DAY } }] } }, NOW + 1), d);
  assert.equal(stuck.subs[0].status, "active");
});

test("B1: an answer older than what is kept never replaces it; a deletion racing an update ends the plan", async () => {
  const store = new MemoryBillingStore();
  let answer: Record<string, unknown> = subscription({ status: "active" });
  // Two handlings ask Stripe at t=100 and t=200; the later answer lands first.
  const at100 = deps({ subscription: async () => subscription({ status: "active" }), now: () => NOW * 1000 + 100 });
  const at200 = deps({ subscription: async () => answer, now: () => NOW * 1000 + 200 });
  answer = subscription({ status: "canceled" });
  await handleEvent(store, ev("customer.subscription.deleted", subscription({ status: "canceled" }), NOW + 1), at200);
  const stale = await handleEvent(store, ev("customer.subscription.updated", subscription({ status: "active" }), NOW), at100);
  assert.equal(stale.outcome, "ignored");
  assert.equal(store.subs[0].status, "canceled");
  // And from the events' own copies: deletion then a late "active" update, in either order of arrival.
  for (const order of [0, 1]) {
    const s = new MemoryBillingStore();
    const pair = [ev("customer.subscription.updated", subscription({ status: "active" }), NOW + 5), ev("customer.subscription.deleted", subscription({ status: "canceled" }), NOW + 6)];
    for (const e of order ? pair.reverse() : pair) await handleEvent(s, e, deps());
    assert.equal(s.subs[0].status, "canceled", `order ${order}`);
  }
});

test("S3: a second plan of the same person gives nothing, and is cancelled and its first payment refunded at Stripe", async () => {
  const store = new MemoryBillingStore();
  const refunded: string[] = [];
  const d = deps({ refundFirstInvoice: async (id) => void refunded.push(id) });
  await handleEvent(store, ev("customer.subscription.created", subscription({ id: "sub_a" }), NOW), d);
  await handleEvent(store, ev("customer.subscription.created", subscription({ id: "sub_b" }), NOW + 5), d);
  const b = store.subs.find((x) => x.stripeSubscriptionId === "sub_b");
  assert.equal(b?.duplicateOf, "sub_a");
  assert.equal(activeSubscription(store.subs, at(NOW + 60))?.stripeSubscriptionId, "sub_a");
  assert.deepEqual([refunded, d.cancelled], [["sub_b"], ["sub_b"]]);
  assert.deepEqual(store.tasks.map((t) => [t.kind, t.stripeSubscriptionId, Boolean(t.doneAt)]), [["cancel_duplicate", "sub_b", true]]);
  // A ZIP code the person opened from their plan's allowance this cycle (the review of 2026-12-02).
  await store.addZipPass({ userId: "ann", mode: "test", zip: "98001", source: "plan", purchaseId: null, startsAt: at(NOW + 6), until: at(NOW + 6 + 7 * DAY), endedAt: null, searchedAt: at(NOW + 6), failedAt: null });
  // The refund's own event (Stripe sends it) resolves to the second plan: the plan kept is not touched.
  await handleEvent(store, ev("charge.refunded", { id: "ch_b", refunded: true, payment_intent: "pi_b", customer: "cus_ann" }, NOW + 10), deps({ paymentContext: planPayment(NOW, "sub_b") }));
  assert.equal(activeSubscription(store.subs, at(NOW + 60))?.stripeSubscriptionId, "sub_a");
  // …and neither is what its allowance opened: the duplicate's refund closes no ZIP code of theirs.
  assert.deepEqual(store.zipPasses.map((p) => [p.zip, p.endedAt]), [["98001", null]]);
  // Shown on Admin -> Payments.
  assert.deepEqual((await store.attention("test", at(NOW + 60))).duplicates, [{ userId: "ann", stripeSubscriptionId: "sub_b", duplicateOf: "sub_a", done: true, lastError: null }]);
  // A plan the person had before, now over, is not "another plan".
  const later = new MemoryBillingStore();
  await handleEvent(later, ev("customer.subscription.created", subscription({ id: "sub_old", status: "canceled" }), NOW), deps());
  await handleEvent(later, ev("customer.subscription.created", subscription({ id: "sub_new" }), NOW + 5), deps());
  assert.deepEqual(later.subs.map((x) => x.duplicateOf), [null, null]);
});

test("S4: a task that fails is kept and tried again on the next event until it is done", async () => {
  const store = new MemoryBillingStore();
  let down = true;
  const d = deps({ paymentContext: planPayment(NOW), cancelSubscription: async () => (down ? Promise.reject(new Error("Stripe is down")) : undefined) });
  await handleEvent(store, ev("customer.subscription.created", subscription()), d);
  await handleEvent(store, ev("charge.dispute.created", { id: "dp_1", charge: "ch_plan", payment_intent: "pi_plan" }, NOW + DAY), d);
  assert.deepEqual(store.tasks.map((t) => [t.doneAt, t.attempts]), [[null, 1]]);
  assert.deepEqual((await store.attention("test", at(NOW + DAY))).failing.map((t) => t.lastError), ["Stripe is down"]);
  // Any later event runs the waiting tasks.
  down = false;
  await handleEvent(store, ev("payment_intent.created", { id: "pi_other" }, NOW + DAY + 60), d);
  assert.ok(store.tasks[0].doneAt);
  assert.equal(store.tasks[0].attempts, 2);
  // The person with a dispute is listed and may not buy again.
  assert.equal(await store.hasDispute("ann", "test"), true);
  assert.deepEqual((await store.attention("test", at(NOW + 2 * DAY))).disputed.map((x) => [x.userId, x.what, x.stripeDisputeId]), [["ann", "plan", "dp_1"]]);
});

test("S6: a full refund of an older month changes nothing now; of the month it is in, ends that month", async () => {
  const store = new MemoryBillingStore();
  const d = deps();
  // The plan is in its third month.
  await handleEvent(store, ev("customer.subscription.created", subscription({ items: { data: [{ current_period_start: NOW + 60 * DAY, current_period_end: NOW + 90 * DAY, price: { id: "price_plan", unit_amount: 3900 } }] } }), NOW + 60 * DAY), d);
  const old = await handleEvent(store, ev("charge.refunded", { id: "ch_m1", refunded: true, payment_intent: "pi_m1", customer: "cus_ann" }, NOW + 61 * DAY), deps({ paymentContext: planPayment(NOW) }));
  assert.equal(old.outcome, "ignored");
  assert.ok(activeSubscription(store.subs, at(NOW + 61 * DAY + 5)));
  assert.deepEqual([store.tasks.length, d.cancelled.length], [0, 0]);
  const current = await handleEvent(store, ev("charge.refunded", { id: "ch_m3", refunded: true, payment_intent: "pi_m3", customer: "cus_ann" }, NOW + 62 * DAY), deps({ paymentContext: planPayment(NOW + 60 * DAY) }));
  assert.equal(current.outcome, "applied");
  assert.equal(activeSubscription(store.subs, at(NOW + 62 * DAY + 5)), null);
  // A dispute of an older month keeps the month that is paid for, but stops the person buying again.
  const s2 = new MemoryBillingStore();
  await handleEvent(s2, ev("customer.subscription.created", subscription({ items: { data: [{ current_period_start: NOW + 60 * DAY, current_period_end: NOW + 90 * DAY, price: { id: "p", unit_amount: 3900 } }] } }), NOW + 60 * DAY), d);
  await handleEvent(s2, ev("charge.dispute.created", { id: "dp_old", charge: "ch_m1", payment_intent: "pi_m1" }, NOW + 61 * DAY), deps({ paymentContext: planPayment(NOW) }));
  assert.ok(activeSubscription(s2.subs, at(NOW + 61 * DAY + 5)));
  assert.equal(await s2.hasDispute("ann", "test"), true);
});

test("a full refund that arrives before its purchase is recorded is applied the moment the purchase is", async () => {
  const store = new MemoryBillingStore();
  await store.linkCustomer("ann", "test", "cus_ann");
  const early = await handleEvent(store, ev("charge.refunded", { id: "ch_1", refunded: true, payment_intent: "pi_1", customer: "cus_ann" }, NOW), deps({ paymentContext: async () => ({ customer: "cus_ann", paymentIntent: "pi_1", subscription: null, periodStart: null, periodEnd: null }) }));
  assert.equal(early.outcome, "applied");
  assert.deepEqual(store.tasks.map((t) => [t.kind, t.paymentIntent, t.reason]), [["reversal", "pi_1", "refund"]]);
  await handleEvent(store, ev("checkout.session.completed", reportSession(), NOW + 2), deps());
  assert.deepEqual([store.purchases[0].status, store.purchases[0].credits, await store.creditsLeft({ userId: "ann", mode: "test", at: at(NOW + 3) })], ["refunded", 0, 0]);
  assert.ok(store.tasks[0].doneAt);
  // Not shown as a stray once it found its purchase; a stray one an hour on is.
  assert.equal((await store.attention("test", at(NOW + 7200))).strayReversals.length, 0);
});

test("a report checkout that cost nothing (a 100% code) grants nothing", async () => {
  const store = new MemoryBillingStore();
  assert.equal((await handleEvent(store, ev("checkout.session.completed", reportSession({ payment_status: "no_payment_required", amount_total: 0 })), deps())).outcome, "ignored");
  assert.equal(store.purchases.length, 0);
});

// ---- the re-check of 2026-11-30 ----

/** A Stripe whose subscriptions can be changed between events: the webhook asks it, as in production. */
function stripeNow() {
  const subs = new Map<string, Record<string, unknown>>();
  let clock = NOW * 1000;
  const d = deps({ subscription: async (id) => subs.get(id) ?? null, now: () => clock });
  return { subs, d, at: (s: number) => (clock = s * 1000) };
}
const planAt = (id: string, created: number, start: number, over: Record<string, unknown> = {}) =>
  subscription({ id, created, items: { data: [{ current_period_start: start, current_period_end: start + 30 * DAY, price: { id: "price_plan", unit_amount: 3900 } }] }, ...over });

test("S3-a (the reviewer's probe): a plan past due beyond its grace blocks a second plan; if one is bought all the same and the first recovers, the newer is the duplicate", async () => {
  const { startCheckout } = await import("./checkout.ts");
  const { resolveSettings } = await import("../plans/settings.ts");
  const store = new MemoryBillingStore();
  const w = stripeNow();
  // Plan 1, made a month ago; at NOW it renews and the payment fails.
  w.subs.set("sub_1", planAt("sub_1", NOW - 30 * DAY, NOW - 30 * DAY));
  w.at(NOW - 30 * DAY + 5);
  await handleEvent(store, ev("customer.subscription.created", { id: "sub_1" }, NOW - 30 * DAY + 5), w.d);
  w.subs.set("sub_1", planAt("sub_1", NOW - 30 * DAY, NOW, { status: "past_due" }));
  w.at(NOW + 3600);
  await handleEvent(store, ev("invoice.payment_failed", { id: "in_2", subscription: "sub_1" }, NOW + 3600), w.d);
  // Four days on the grace is over: nothing is given, and the plan is NOT sold again (Stripe's retry may still go through).
  const t4 = at(NOW + 4 * DAY);
  assert.equal(activeSubscription(store.subs, t4), null);
  const gateway = { createCustomer: async () => "cus_ann", createProduct: async () => "prod", createPrice: async () => "price_plan", createCheckout: async () => ({ id: "cs_test_x", url: "https://checkout.stripe.test/x" }), createPortalConfiguration: async () => "bpc", createPortal: async () => "https://portal", account: async () => ({ name: null, chargesEnabled: true, detailsSubmitted: true }), paymentContext: async () => null, cancelSubscription: async () => {}, refundFirstInvoice: async () => {}, subscription: async () => null };
  const refused = await startCheckout({ store, gateway, mode: "test", missing: () => false }, { userId: "ann", email: null, kind: "plan", origin: "https://www.renoflip.app", settings: resolveSettings({}, {}), now: t4 });
  assert.deepEqual([refused.ok, !refused.ok && refused.status, !refused.ok && refused.portal], [false, 409, true]);
  // A second plan is paid all the same (a checkout page opened before the block), and then Stripe's retry of plan 1 succeeds.
  w.subs.set("sub_2", planAt("sub_2", NOW + 4 * DAY, NOW + 4 * DAY));
  w.at(NOW + 4 * DAY + 60);
  await handleEvent(store, ev("customer.subscription.created", { id: "sub_2" }, NOW + 4 * DAY + 60), { ...w.d, subscription: async () => w.subs.get("sub_2") ?? null });
  w.subs.set("sub_1", planAt("sub_1", NOW - 30 * DAY, NOW));
  w.at(NOW + 5 * DAY);
  await handleEvent(store, ev("invoice.paid", { id: "in_2", subscription: "sub_1", lines: { data: [{ period: { start: NOW, end: NOW + 30 * DAY } }] } }, NOW + 5 * DAY), w.d);
  // One plan gives access, the older; the newer is marked, cancelled at Stripe FIRST, then its own payment refunded.
  const t5 = at(NOW + 5 * DAY + 60);
  assert.deepEqual(store.subs.filter((s) => activeSubscription([s], t5)).map((s) => s.stripeSubscriptionId), ["sub_1"]);
  assert.equal(store.subs.find((s) => s.stripeSubscriptionId === "sub_2")?.duplicateOf, "sub_1");
  assert.deepEqual(w.d.steps, ["cancel sub_2", "refund sub_2"]);
});

test("S3-b (the reviewer's probe): the duplicate is the newer plan by when Stripe made it, whatever order the events are handled in", async () => {
  for (const order of ["newer first", "older first"]) {
    const store = new MemoryBillingStore();
    const w = stripeNow();
    w.subs.set("sub_old", planAt("sub_old", NOW, NOW));
    w.subs.set("sub_new", planAt("sub_new", NOW + 60, NOW + 60));
    const ids = order === "newer first" ? ["sub_new", "sub_old"] : ["sub_old", "sub_new"];
    for (const id of ids) {
      w.at(NOW + 600);
      await handleEvent(store, ev("customer.subscription.updated", { id }, NOW + 61), { ...w.d, subscription: async () => w.subs.get(id) ?? null });
    }
    assert.deepEqual(store.subs.map((s) => [s.stripeSubscriptionId, s.duplicateOf]).sort(), [["sub_new", "sub_old"], ["sub_old", null]], order);
    assert.deepEqual(w.d.steps, ["cancel sub_new", "refund sub_new"], order);
  }
  // Made in the same second: the one Stripe named first is kept, whichever arrives first.
  const tie = new MemoryBillingStore();
  await handleEvent(tie, ev("customer.subscription.created", planAt("sub_b", NOW, NOW)), deps());
  await handleEvent(tie, ev("customer.subscription.created", planAt("sub_a", NOW, NOW)), deps());
  assert.deepEqual(tie.subs.map((s) => [s.stripeSubscriptionId, s.duplicateOf]), [["sub_b", "sub_a"], ["sub_a", null]]);
});

test("a new billing month opens only once it is paid: Stripe moves the plan on an hour before it takes the money", async () => {
  const { personPlan } = await import("./allowance.ts");
  const { resolveSettings } = await import("../plans/settings.ts");
  const { buying } = await import("./rules.ts");
  const settings = resolveSettings({}, {});
  const open = buying({ mode: "test", selling: false, admin: false });
  const store = new MemoryBillingStore();
  const w = stripeNow();
  // A month ago: made and paid.
  w.subs.set("sub_1", planAt("sub_1", NOW - 30 * DAY, NOW - 30 * DAY, { latest_invoice: { id: "in_1", status: "paid", lines: { data: [{ period: { start: NOW - 30 * DAY, end: NOW } }] } } }));
  w.at(NOW - 30 * DAY + 5);
  await handleEvent(store, ev("customer.subscription.created", { id: "sub_1" }, NOW - 30 * DAY + 5), w.d);
  assert.equal(store.subs[0].paidThrough?.getTime(), NOW * 1000);
  // The renewal: Stripe has moved the plan to the new month, still "active"; its invoice is open, not paid.
  w.subs.set("sub_1", planAt("sub_1", NOW - 30 * DAY, NOW, { latest_invoice: { id: "in_2", status: "open", lines: { data: [{ period: { start: NOW, end: NOW + 30 * DAY } }] } } }));
  w.at(NOW + 5);
  await handleEvent(store, ev("customer.subscription.updated", { id: "sub_1" }, NOW + 5), w.d);
  const p = personPlan({ settings, subs: store.subs, admin: false, now: at(NOW + 60), buying: open, env: {} });
  // Still on the plan, but counted over the month that WAS paid for, and marked as waiting for the payment.
  assert.deepEqual([p.plan, p.usage.period?.start.getTime(), p.usage.renewing], ["plan", (NOW - 30 * DAY) * 1000, true]);
  // An hour on, the payment goes through: the new month is the one counted.
  w.subs.set("sub_1", planAt("sub_1", NOW - 30 * DAY, NOW, { latest_invoice: { id: "in_2", status: "paid", lines: { data: [{ period: { start: NOW, end: NOW + 30 * DAY } }] } } }));
  w.at(NOW + 3600);
  await handleEvent(store, ev("invoice.paid", { id: "in_2", subscription: "sub_1", lines: { data: [{ period: { start: NOW, end: NOW + 30 * DAY } }] } }, NOW + 3600), w.d);
  const q = personPlan({ settings, subs: store.subs, admin: false, now: at(NOW + 3700), buying: open, env: {} });
  assert.deepEqual([q.usage.period?.start.getTime(), q.usage.renewing], [NOW * 1000, undefined]);
  // Without asking Stripe at all (its events alone), the invoice.paid opens the month just the same.
  const bare = new MemoryBillingStore();
  await handleEvent(bare, ev("customer.subscription.created", planAt("sub_1", NOW - 30 * DAY, NOW - 30 * DAY), NOW - 30 * DAY), deps());
  await handleEvent(bare, ev("customer.subscription.updated", planAt("sub_1", NOW - 30 * DAY, NOW), NOW + 5), deps());
  assert.equal(personPlan({ settings, subs: bare.subs, admin: false, now: at(NOW + 60), buying: open, env: {} }).usage.renewing, true);
  await handleEvent(bare, ev("invoice.paid", { id: "in_2", subscription: "sub_1", lines: { data: [{ period: { start: NOW, end: NOW + 30 * DAY } }] } }, NOW + 3600), deps());
  assert.equal(personPlan({ settings, subs: bare.subs, admin: false, now: at(NOW + 3700), buying: open, env: {} }).usage.renewing, undefined);
});

test("the days of grace count from the FIRST failed payment of the month: Stripe's later retries do not start them again", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("customer.subscription.created", planAt("sub_1", NOW - 30 * DAY, NOW - 30 * DAY), NOW - 30 * DAY), deps());
  await handleEvent(store, ev("customer.subscription.updated", planAt("sub_1", NOW - 30 * DAY, NOW, { status: "past_due" }), NOW + 5), deps());
  for (const day of [0, 2, 4]) await handleEvent(store, ev("invoice.payment_failed", { id: "in_2", subscription: "sub_1" }, NOW + 3600 + day * DAY), deps());
  assert.equal(store.subs[0].paymentFailedAt?.getTime(), (NOW + 3600) * 1000);
  assert.equal(activeSubscription(store.subs, at(NOW + 3600 + 3 * DAY + 1)), null);
  // A failure that arrives late but happened earlier still counts as the first.
  await handleEvent(store, ev("invoice.payment_failed", { id: "in_2", subscription: "sub_1" }, NOW + 1800), deps());
  assert.equal(store.subs[0].paymentFailedAt?.getTime(), (NOW + 1800) * 1000);
  // Paid: cleared, and the next month's first failure counts afresh.
  await handleEvent(store, ev("invoice.paid", { id: "in_2", subscription: "sub_1", lines: { data: [{ period: { start: NOW, end: NOW + 30 * DAY } }] } }, NOW + 5 * DAY), deps());
  assert.equal(store.subs[0].paymentFailedAt, null);
});

test("S4-a (the reviewer's probe): a dispute is its own record: a full refund of a later month does not clear it; only an admin does, and it stays on record", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("customer.subscription.created", planAt("sub_1", NOW, NOW)), deps());
  const old = deps({ paymentContext: async () => ({ customer: "cus_ann", paymentIntent: "pi_old", subscription: "sub_1", periodStart: at(NOW - 60 * DAY), periodEnd: at(NOW - 30 * DAY) }) });
  await handleEvent(store, ev("charge.dispute.created", { id: "dp_old", charge: "ch_old", payment_intent: "pi_old" }, NOW + DAY), old);
  assert.equal(await store.hasDispute("ann", "test"), true);
  const current = deps({ paymentContext: planPayment(NOW) });
  await handleEvent(store, ev("charge.refunded", { id: "ch_cur", refunded: true, payment_intent: "pi_cur", customer: "cus_ann" }, NOW + 2 * DAY), current);
  assert.deepEqual([store.subs[0].revokedFor, await store.hasDispute("ann", "test")], ["refund", true]);
  // The same dispute's event again is the same record.
  await handleEvent(store, ev("charge.dispute.created", { id: "dp_old", charge: "ch_old", payment_intent: "pi_old" }, NOW + DAY), old);
  assert.equal(store.disputes.length, 1);
  assert.equal(await store.clearDisputes("ann", "test", "Owner", at(NOW + 3 * DAY)), 1);
  assert.equal(await store.hasDispute("ann", "test"), false);
  const seen = await store.attention("test", at(NOW + 3 * DAY));
  assert.deepEqual([seen.disputed.length, seen.cleared.map((d) => [d.stripeDisputeId, d.what, d.clearedBy])], [0, [["dp_old", "plan", "Owner"]]]);
});

test("a refund and a dispute of the same payment not recorded yet make one reversal; the dispute is recorded all the same", async () => {
  const store = new MemoryBillingStore();
  await store.linkCustomer("ann", "test", "cus_ann");
  const ctx = deps({ paymentContext: async () => ({ customer: "cus_ann", paymentIntent: "pi_9", subscription: null, periodStart: null, periodEnd: null }) });
  await Promise.all([handleEvent(store, ev("charge.refunded", { id: "ch_9", refunded: true, payment_intent: "pi_9", customer: "cus_ann" }), ctx), handleEvent(store, ev("charge.dispute.created", { id: "dp_9", charge: "ch_9", payment_intent: "pi_9" }), ctx)]);
  assert.deepEqual([store.tasks.filter((t) => t.kind === "reversal").length, store.disputes.map((d) => d.what)], [1, ["payment"]]);
});

// ── ZIP codes bought (2026-12-02, zip-pass.ts) ───────────────────────────────
/** The notice handled at the moment it was made (or at `seconds`): a pass runs from when it is recorded. */
const onTime = (seconds = NOW, over: Partial<WebhookDeps & TaskGateway> = {}) => deps({ now: () => seconds * 1000, ...over });
const zipSession = (over: Record<string, unknown> = {}) => ({ id: "cs_test_zip1", mode: "payment", payment_status: "paid", payment_intent: "pi_zip1", customer: "cus_ann", client_reference_id: "ann", amount_total: 3000, metadata: { app: APP_MARK, userId: "ann", kind: "zip", credits: "2", zips: "98000,98001" }, ...over });

test("ZIP codes paid for: one purchase, one pass a ZIP code open for 7 days from the payment, once; never an analysis credit", async () => {
  const store = new MemoryBillingStore();
  assert.deepEqual(await handleEvent(store, ev("checkout.session.completed", zipSession()), onTime()), { outcome: "applied" });
  const [p] = store.purchases;
  assert.deepEqual([p.userId, p.mode, p.kind, p.credits, p.used, p.amountCents, p.status], ["ann", "test", "zip", 2, 2, 3000, "paid"]);
  assert.deepEqual(store.zipPasses.map((z) => [z.userId, z.mode, z.zip, z.source, z.purchaseId, z.startsAt.toISOString(), z.until.toISOString(), z.endedAt]), [
    ["ann", "test", "98000", "purchase", p.id, "2026-12-01T10:00:00.000Z", "2026-12-08T10:00:00.000Z", null],
    ["ann", "test", "98001", "purchase", p.id, "2026-12-01T10:00:00.000Z", "2026-12-08T10:00:00.000Z", null],
  ]);
  // Not an analysis: no credit is left, and none can be taken from it, even with its count of uses wiped (were the
  // kinds not told apart, this is what would hand out two analyses).
  assert.equal(await store.creditsLeft({ userId: "ann", mode: "test", at: at(NOW + 60) }), 0);
  const usage = { runs: [{ id: "run_1", userId: "ann", kind: "analyze", at: at(NOW + 60), outcome: { status: "ok" as const } }] };
  const wiped = new MemoryBillingStore(usage);
  await handleEvent(wiped, ev("checkout.session.completed", zipSession()), onTime());
  wiped.purchases[0].used = 0;
  assert.equal(await wiped.creditsLeft({ userId: "ann", mode: "test", at: at(NOW + 60) }), 0);
  assert.equal(await wiped.settle({ userId: "ann", mode: "test", runId: "run_1", at: at(NOW + 60), periodStart: at(NOW - DAY), quota: 0, startedSince: at(NOW - DAY) }), "none");
  assert.equal(wiped.purchases[0].used, 0);
  // The same session again (a re-send under a new id): nothing more.
  assert.deepEqual(await handleEvent(store, ev("checkout.session.completed", zipSession()), onTime()), { outcome: "ignored" });
  assert.equal(store.purchases.length, 1);
  assert.equal(store.zipPasses.length, 2);
});

test("a ZIP code paid for again while it is open runs on from where it ends; not paid, or naming no ZIP code, opens nothing", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("checkout.session.completed", zipSession({ metadata: { app: APP_MARK, userId: "ann", kind: "zip", zips: "98000" } })), onTime());
  await handleEvent(store, ev("checkout.session.completed", zipSession({ id: "cs_test_zip2", payment_intent: "pi_zip2", metadata: { app: APP_MARK, userId: "ann", kind: "zip", zips: "98000" } }), NOW + 2 * DAY), onTime());
  assert.deepEqual(store.zipPasses.map((z) => [z.startsAt.toISOString().slice(0, 10), z.until.toISOString().slice(0, 10)]), [["2026-12-01", "2026-12-08"], ["2026-12-08", "2026-12-15"]]);
  const none = new MemoryBillingStore();
  assert.equal((await handleEvent(none, ev("checkout.session.completed", zipSession({ payment_status: "unpaid" })), onTime())).outcome, "ignored");
  for (const zips of ["", "9800", "98000,abc", "98000,98001,98002,98003,98004,98005"]) {
    assert.equal((await handleEvent(none, ev("checkout.session.completed", zipSession({ id: `cs_test_bad${zips.length}`, payment_intent: `pi_bad${zips.length}`, metadata: { app: APP_MARK, userId: "ann", kind: "zip", zips } })), onTime())).outcome, "ignored", zips);
  }
  assert.equal(none.purchases.length, 0);
  assert.equal(none.zipPasses.length, 0);
});

test("a refund or a dispute of a ZIP-code payment closes its ZIP codes; a dispute also stops the person buying", async () => {
  for (const why of ["refund", "dispute"] as const) {
    const store = new MemoryBillingStore();
    await handleEvent(store, ev("checkout.session.completed", zipSession()), onTime());
    const event = why === "refund" ? ev("charge.refunded", { id: "ch_zip", refunded: true, payment_intent: "pi_zip1", customer: "cus_ann" }, NOW + DAY) : ev("charge.dispute.created", { id: "dp_zip", charge: "ch_zip", payment_intent: "pi_zip1" }, NOW + DAY);
    assert.equal((await handleEvent(store, event, onTime(NOW + DAY))).outcome, "applied", why);
    assert.equal(store.purchases[0].status, why === "refund" ? "refunded" : "disputed");
    assert.deepEqual(store.zipPasses.map((z) => z.endedAt?.toISOString()), ["2026-12-02T10:00:00.000Z", "2026-12-02T10:00:00.000Z"], why);
    assert.equal(await store.hasDispute("ann", "test"), why === "dispute");
    if (why === "dispute") assert.equal(store.disputes[0].what, "zip");
  }
  // The refund that arrives before the purchase is recorded: applied when it is.
  const late = new MemoryBillingStore();
  await late.linkCustomer("ann", "test", "cus_ann");
  await handleEvent(late, ev("charge.refunded", { id: "ch_zip", refunded: true, payment_intent: "pi_zip1", customer: "cus_ann" }, NOW - 10), onTime(NOW - 10, { paymentContext: async () => ({ customer: "cus_ann", paymentIntent: "pi_zip1", subscription: null, periodStart: null, periodEnd: null }) }));
  await handleEvent(late, ev("checkout.session.completed", zipSession()), onTime());
  assert.equal(late.purchases[0].status, "refunded");
  assert.ok(late.zipPasses.every((z) => z.endedAt !== null));
});

test("a notice that arrives days late costs no days: the ZIP codes run from when they are recorded", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("checkout.session.completed", zipSession({ metadata: { app: APP_MARK, userId: "ann", kind: "zip", zips: "98000" } })), onTime(NOW + 3 * DAY));
  assert.deepEqual(store.zipPasses.map((z) => [z.startsAt.toISOString().slice(0, 10), z.until.toISOString().slice(0, 10)]), [["2026-12-04", "2026-12-11"]]);
  assert.equal(store.purchases[0].createdAt.toISOString().slice(0, 10), "2026-12-01");
});

test("a part refund of a ZIP-code payment changes nothing, as for any payment: every ZIP code it opened stays open", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("checkout.session.completed", zipSession()), onTime());
  assert.equal((await handleEvent(store, ev("charge.refunded", { id: "ch_zip", refunded: false, amount_refunded: 1500, payment_intent: "pi_zip1", customer: "cus_ann" }, NOW + DAY), onTime(NOW + DAY))).outcome, "ignored");
  assert.equal(store.purchases[0].status, "paid");
  assert.ok(store.zipPasses.every((z) => z.endedAt === null));
});

test("the same ZIP code paid twice, the first payment refunded: the second one's days start then, not a week later", async () => {
  const store = new MemoryBillingStore();
  const one = (id: string, pi: string) => zipSession({ id, payment_intent: pi, amount_total: 1500, metadata: { app: APP_MARK, userId: "ann", kind: "zip", zips: "98103" } });
  await handleEvent(store, ev("checkout.session.completed", one("cs_test_twice1", "pi_twice1")), onTime());
  await handleEvent(store, ev("checkout.session.completed", one("cs_test_twice2", "pi_twice2"), NOW + 60), onTime(NOW + 60));
  assert.deepEqual(store.zipPasses.map((z) => z.startsAt.toISOString().slice(0, 10)), ["2026-12-01", "2026-12-08"]);
  await handleEvent(store, ev("charge.refunded", { id: "ch_twice1", refunded: true, payment_intent: "pi_twice1", customer: "cus_ann" }, NOW + DAY), onTime(NOW + DAY));
  const [first, second] = store.zipPasses;
  assert.equal(first.endedAt?.toISOString(), "2026-12-02T10:00:00.000Z");
  assert.deepEqual([second.endedAt, second.startsAt.toISOString(), second.until.toISOString()], [null, "2026-12-02T10:00:00.000Z", "2026-12-09T10:00:00.000Z"]);
  // Open to them now, by the door's own reading.
  const { openUntil } = await import("./zip-pass.ts");
  assert.equal(openUntil(store.zipPasses, "98103", at(NOW + DAY + 60), "test")?.toISOString(), "2026-12-09T10:00:00.000Z");
});
