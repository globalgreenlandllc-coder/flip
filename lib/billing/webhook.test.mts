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
  return { cancelled, customerOfCharge: async () => null, cancelSubscription: async (id) => void cancelled.push(id), ...over };
};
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
  assert.equal((await handleEvent(store, ev("charge.refunded", { id: "ch_x", refunded: true, payment_intent: "pi_stranger", customer: "cus_stranger" }), deps())).outcome, "ignored");
  assert.equal((await handleEvent(store, ev("charge.dispute.created", { id: "dp_x", charge: "ch_x", payment_intent: "pi_stranger" }), deps({ customerOfCharge: async () => "cus_stranger" }))).outcome, "ignored");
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
    const d = deps({ customerOfCharge: async (charge) => (charge === "ch_plan" ? "cus_ann" : null) });
    await handleEvent(store, ev("customer.subscription.created", subscription()), d);
    assert.ok(activeSubscription(store.subs, at(NOW + DAY)));
    const event = why === "refund" ? ev("charge.refunded", { id: "ch_plan", refunded: true, payment_intent: "pi_plan", customer: "cus_ann" }, NOW + DAY) : ev("charge.dispute.created", { id: "dp_1", charge: "ch_plan", payment_intent: "pi_plan" }, NOW + DAY);
    assert.equal((await handleEvent(store, event, d)).outcome, "applied");
    assert.equal(activeSubscription(store.subs, at(NOW + DAY + 1)), null, why);
    assert.deepEqual([store.subs[0].revokedFor, d.cancelled], [why, ["sub_1"]]);
    // Stripe's own "still active" a moment later does not undo it for this period.
    await handleEvent(store, ev("customer.subscription.updated", subscription(), NOW + DAY + 5), d);
    assert.equal(activeSubscription(store.subs, at(NOW + DAY + 6)), null, why);
    // Stopping it at Stripe may fail: the record stands all the same.
    const store2 = new MemoryBillingStore();
    const d2 = deps({ customerOfCharge: async () => "cus_ann", cancelSubscription: async () => Promise.reject(new Error("Stripe is down")) });
    await handleEvent(store2, ev("customer.subscription.created", subscription()), d2);
    await handleEvent(store2, why === "refund" ? ev("charge.refunded", { id: "ch_plan", refunded: true, customer: "cus_ann" }, NOW + DAY) : ev("charge.dispute.created", { id: "dp_2", charge: "ch_plan" }, NOW + DAY), d2);
    assert.equal(activeSubscription(store2.subs, at(NOW + DAY + 1)), null, why);
    // If Stripe then bills the next month all the same, that month is theirs.
    await handleEvent(store2, ev("customer.subscription.updated", subscription({ items: { data: [{ current_period_start: NOW + 30 * DAY, current_period_end: NOW + 60 * DAY, price: { id: "price_plan", unit_amount: 3900 } }] } }), NOW + 30 * DAY), d2);
    assert.ok(activeSubscription(store2.subs, at(NOW + 31 * DAY)), why);
  }
});

test("a disputed report: its unused credit is taken back without asking Stripe whose charge it was", async () => {
  const store = new MemoryBillingStore();
  await handleEvent(store, ev("checkout.session.completed", reportSession()), deps());
  let asked = 0;
  const d = deps({ customerOfCharge: async () => (asked++, "cus_ann") });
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
