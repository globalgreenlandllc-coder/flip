import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryBillingStore } from "./store.ts";
import { APP_MARK, handleEvent, type StripeEvent, type WebhookDeps } from "./webhook.ts";
import { activeSubscription } from "./rules.ts";

const NOW = Math.floor(new Date("2026-12-01T10:00:00Z").getTime() / 1000);
const DAY = 86_400;
let made = 0;
const ev = (type: string, object: unknown, created = NOW, livemode = false): StripeEvent => ({ id: `evt_${++made}`, type, created, livemode, data: { object } });
const deps = (over: Partial<WebhookDeps> = {}): WebhookDeps & { cancelled: string[] } => {
  const cancelled: string[] = [];
  return { cancelled, cancelSubscription: async (id) => void cancelled.push(id), refundFirstInvoice: async () => {}, ...over };
};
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
  assert.equal(store.subs[0].lastPaymentFailedAt?.getTime(), (NOW + 30 * DAY) * 1000);
  assert.ok(activeSubscription(store.subs, at(NOW + 30 * DAY + 3600)));
  // The retry is paid: the month moves on from the invoice's own line, even before the subscription's event says so.
  await handleEvent(store, ev("invoice.paid", { id: "in_2", parent: { subscription_details: { subscription: "sub_1" } }, lines: { data: [{ period: { start: NOW + 30 * DAY, end: NOW + 60 * DAY } }] } }, NOW + 31 * DAY), deps());
  assert.deepEqual([store.subs[0].periodStart.getTime(), store.subs[0].periodEnd.getTime(), store.subs[0].lastPaymentFailedAt], [(NOW + 30 * DAY) * 1000, (NOW + 60 * DAY) * 1000, null]);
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
    const event = why === "refund" ? ev("charge.refunded", { id: "ch_plan", refunded: true, payment_intent: "pi_plan", customer: "cus_ann" }, NOW + DAY) : ev("charge.dispute.created", { id: "dp_1", charge: "ch_plan", payment_intent: "pi_plan" }, NOW + DAY);
    assert.equal((await handleEvent(store, event, d)).outcome, "applied");
    assert.equal(activeSubscription(store.subs, at(NOW + DAY + 1)), null, why);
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
  // The refund's own event (Stripe sends it) resolves to the second plan: the plan kept is not touched.
  await handleEvent(store, ev("charge.refunded", { id: "ch_b", refunded: true, payment_intent: "pi_b", customer: "cus_ann" }, NOW + 10), deps({ paymentContext: planPayment(NOW, "sub_b") }));
  assert.equal(activeSubscription(store.subs, at(NOW + 60))?.stripeSubscriptionId, "sub_a");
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
  assert.deepEqual((await store.attention("test", at(NOW + 2 * DAY))).disputed.map((x) => [x.userId, x.what]), [["ann", "the monthly plan"]]);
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
