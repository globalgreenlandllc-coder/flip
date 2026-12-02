import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveSettings } from "../plans/settings.ts";
import { BLOCKED_WORDS, CHECKOUT_LIFE_S, openPortal, startCheckout, type CheckoutDeps } from "./checkout.ts";
import { MemoryBillingStore } from "./store.ts";
import type { CheckoutAsk, Gateway } from "./stripe.ts";

const T = new Date("2026-12-10T12:00:00Z");
const DAY = 86_400_000;
const settings = resolveSettings({}, {});

/** A Stripe that counts what it is asked. Like the real one, the same idempotency key gives the same thing. */
function fakeStripe() {
  const made = { customers: [] as string[], products: [] as string[], prices: [] as { id: string; amount: number; kind: string; product: string }[], sessions: [] as CheckoutAsk[], portals: [] as { customerId: string; returnUrl: string; configuration: string | null }[], configs: [] as string[] };
  const gone = new Set<string>();
  const goneCustomers = new Set<string>();
  const goneConfigs = new Set<string>();
  const once = new Map<string, string>();
  const sessionsByKey = new Map<string, { id: string; url: string }>();
  const keyed = (key: string, make: () => string) => once.get(key) ?? (once.set(key, make()), once.get(key)!);
  const gateway: Gateway = {
    createCustomer: async (p) => keyed(`c:${p.mode}:${p.userId}:${p.fresh ?? ""}`, () => { const id = `cus_${p.userId}${p.fresh ? "_2" : ""}`; made.customers.push(id); return id; }),
    createProduct: async (p) => keyed(`p:${p.mode}:${p.kind}`, () => (made.products.push(`prod_${p.kind}`), `prod_${p.kind}`)),
    createPrice: async (p) => keyed(`pr:${p.mode}:${p.kind}:${p.amountCents}:${gone.size}`, () => (made.prices.push({ id: `price_${p.kind}_${p.amountCents}_${gone.size}`, amount: p.amountCents, kind: p.kind, product: p.productId }), made.prices.at(-1)!.id)),
    createCheckout: async (p) => {
      if (gone.has(p.priceId)) throw Object.assign(new Error("No such price"), { missingPrice: true });
      if (goneCustomers.has(p.customerId)) throw Object.assign(new Error("No such customer"), { missingCustomer: true });
      const have = sessionsByKey.get(p.idempotencyKey);
      if (have) return have;
      made.sessions.push(p);
      const session = { id: `cs_test_${made.sessions.length}`, url: `https://checkout.stripe.test/pay/${made.sessions.length}` };
      sessionsByKey.set(p.idempotencyKey, session);
      return session;
    },
    createPortalConfiguration: async () => { const id = `bpc_${made.configs.length + 1}`; made.configs.push(id); return id; },
    createPortal: async (p) => {
      if (goneCustomers.has(p.customerId)) throw Object.assign(new Error("No such customer"), { missingCustomer: true });
      if (p.configuration && goneConfigs.has(p.configuration)) throw Object.assign(new Error("No such configuration"), { missingConfig: true });
      made.portals.push(p);
      return "https://billing.stripe.test/session/1";
    },
    account: async () => ({ name: "Test", chargesEnabled: true, detailsSubmitted: true }),
    paymentContext: async () => null,
    cancelSubscription: async () => {},
    refundFirstInvoice: async () => {},
    subscription: async () => null,
  };
  return { gateway, made, gone, goneCustomers, goneConfigs };
}
const deps = (store: MemoryBillingStore, gateway: Gateway): CheckoutDeps => ({
  store,
  gateway,
  mode: "test",
  missing: (err, what) => {
    const e = err as { missingPrice?: boolean; missingCustomer?: boolean; missingConfig?: boolean };
    return what === "price" ? e.missingPrice === true : what === "customer" ? e.missingCustomer === true : e.missingConfig === true;
  },
  keyInUse: (err) => (err as { keyInUse?: boolean }).keyInUse === true,
  pause: async () => {},
});
const ask = (kind: "plan" | "report", over: Partial<{ userId: string; origin: string }> = {}) => ({ userId: "ann", email: "ann@people.test", kind, origin: "https://www.example-flip.app", settings, now: T, ...over });

test("a report: one customer, one product, one price for the amount, and a checkout that names the person and what was sold", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  const started = await startCheckout(deps(store, gateway), ask("report"));
  assert.deepEqual(started, { ok: true, url: "https://checkout.stripe.test/pay/1" });
  const minute = Math.floor(T.getTime() / 60_000);
  assert.deepEqual(made.sessions[0], { kind: "report", customerId: "cus_ann", priceId: "price_report_1000_0", userId: "ann", credits: 1, successUrl: "https://www.example-flip.app/app/billing/done?kind=report&session_id={CHECKOUT_SESSION_ID}", cancelUrl: "https://www.example-flip.app/app/billing?canceled=1", expiresAt: minute * 60 + 32 * 60, idempotencyKey: `renoflip:checkout:test:ann:report:price_report_1000_0:cus_ann:${minute}` });
  // Again a minute later: nothing is made twice but the page.
  await startCheckout(deps(store, gateway), { ...ask("report"), now: new Date(T.getTime() + 60_000) });
  assert.deepEqual([made.customers.length, made.products.length, made.prices.length, made.sessions.length], [1, 1, 1, 2]);
});

test("many requests at once still make one customer and one price", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  const all = await Promise.all(Array.from({ length: 8 }, () => startCheckout(deps(store, gateway), ask("plan"))));
  assert.equal(all.every((s) => s.ok), true);
  assert.deepEqual([made.customers.length, made.products.length, made.prices.length, store.customers.length, store.prices.length], [1, 1, 1, 1, 1]);
  assert.equal(new Set(made.sessions.map((s) => `${s.customerId}|${s.priceId}`)).size, 1);
});

test("a new price is a new Stripe price: the old one is never edited, and each amount has its own", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  await startCheckout(deps(store, gateway), ask("plan"));
  const dearer = resolveSettings({ "plan.priceCents": 8900 }, {});
  await startCheckout(deps(store, gateway), { ...ask("plan", { userId: "bob" }), settings: dearer });
  assert.deepEqual(made.prices.map((p) => [p.kind, p.amount, p.product]), [["plan", 12900, "prod_plan"], ["plan", 8900, "prod_plan"]]);
  assert.deepEqual(made.sessions.map((s) => s.priceId), ["price_plan_12900_0", "price_plan_8900_0"]);
  // Back to $129: the price made for it the first time is used again.
  await startCheckout(deps(store, gateway), ask("plan", { userId: "cat" }));
  assert.equal(made.prices.length, 2);
  assert.equal(made.sessions[2].priceId, "price_plan_12900_0");
  assert.equal(made.products.length, 1);
});

test("a price Stripe no longer has is forgotten, made again and asked once more", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made, gone } = fakeStripe();
  await startCheckout(deps(store, gateway), ask("report"));
  gone.add("price_report_1000_0");
  const again = await startCheckout(deps(store, gateway), ask("report"));
  assert.equal(again.ok, true);
  assert.equal(made.sessions.at(-1)?.priceId, "price_report_1000_1");
  assert.deepEqual(store.prices.map((p) => p.stripePriceId), ["price_report_1000_1"]);
  // Any other failure is not swallowed.
  const broken: Gateway = { ...gateway, createCheckout: async () => Promise.reject(new Error("Stripe is down")) };
  await assert.rejects(startCheckout(deps(store, broken), ask("report")), /Stripe is down/);
});

test("someone already on the plan is not sold it twice; they may still buy a report", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  await store.putSubscription({ userId: "ann", mode: "test", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_ann", status: "active", stripePriceId: "price_x", priceCents: 3900, periodStart: new Date(T.getTime() - DAY), periodEnd: new Date(T.getTime() + 29 * DAY), cancelAtPeriodEnd: false, stripeCreatedAt: T, eventAt: T });
  assert.deepEqual(await startCheckout(deps(store, gateway), ask("plan")), { ok: false, status: 409, error: "You already have the monthly plan. Manage it under Plan & billing." });
  assert.equal(made.sessions.length, 0);
  assert.equal((await startCheckout(deps(store, gateway), ask("report"))).ok, true);
});

test("the billing portal opens for the person's own customer, and for nobody without one", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  assert.deepEqual(await openPortal(deps(store, gateway), { userId: "ann", origin: "https://www.example-flip.app" }), { ok: false, status: 404, error: "There is nothing to manage yet: you have not bought anything." });
  await store.linkCustomer("ann", "test", "cus_ann");
  await store.linkCustomer("bob", "test", "cus_bob");
  assert.deepEqual(await openPortal(deps(store, gateway), { userId: "ann", origin: "https://www.example-flip.app" }), { ok: true, url: "https://billing.stripe.test/session/1" });
  assert.deepEqual(made.portals, [{ customerId: "cus_ann", returnUrl: "https://www.example-flip.app/app/billing", configuration: "bpc_1" }]);
});

// ---- the review of 2026-11-30 ----

test("a double click in the same minute gets the same checkout page; a 409 for a key in use is asked again", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  const [a, b] = await Promise.all([startCheckout(deps(store, gateway), ask("report")), startCheckout(deps(store, gateway), ask("report"))]);
  assert.deepEqual([a, b, made.sessions.length], [{ ok: true, url: "https://checkout.stripe.test/pay/1" }, { ok: true, url: "https://checkout.stripe.test/pay/1" }, 1]);
  let busy = 1;
  const once: Gateway = { ...gateway, createCustomer: async (p) => (busy-- > 0 ? Promise.reject(Object.assign(new Error("in use"), { keyInUse: true })) : gateway.createCustomer(p)) };
  assert.equal((await startCheckout(deps(new MemoryBillingStore(), once), ask("report", { userId: "bob" }))).ok, true);
});

test("S4: a person with a disputed payment may not buy again, and is told to get in touch", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  await store.addPurchase({ userId: "ann", mode: "test", kind: "report", credits: 1, amountCents: 900, status: "paid", stripeSessionId: "cs_1", stripePaymentIntentId: "pi_1", createdAt: T, expiresAt: new Date(T.getTime() + 365 * DAY) });
  await store.endPurchase(store.purchases[0].id, "disputed", T);
  await store.addDispute({ userId: "ann", mode: "test", stripeDisputeId: "dp_1", paymentIntent: "pi_1", what: "report", at: T });
  for (const kind of ["report", "plan"] as const) assert.deepEqual(await startCheckout(deps(store, gateway), ask(kind)), { ok: false, status: 403, error: "A payment on your account was disputed, so buying is paused until we have reviewed it. Please write to info@renoflip.app to sort it out." });
  assert.equal(made.sessions.length, 0);
  // Only an admin clears it; then buying is open again, and the dispute stays on record.
  assert.equal(await store.clearDisputes("ann", "test", "Owner", T), 1);
  assert.equal((await startCheckout(deps(store, gateway), ask("report"))).ok, true);
  assert.deepEqual(store.disputes.map((d) => [d.stripeDisputeId, d.clearedBy]), [["dp_1", "Owner"]]);
});

test("S3: the plan is not sold while an earlier plan payment is still open; the way out is the billing portal", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  for (const status of ["incomplete", "unpaid"]) {
    store.subs = [];
    await store.putSubscription({ userId: "ann", mode: "test", stripeSubscriptionId: "sub_open", stripeCustomerId: "cus_ann", status, stripePriceId: null, priceCents: 3900, periodStart: T, periodEnd: new Date(T.getTime() + 30 * DAY), cancelAtPeriodEnd: false, stripeCreatedAt: T, eventAt: T });
    const r = await startCheckout(deps(store, gateway), ask("plan"));
    assert.deepEqual(r, { ok: false, status: 409, portal: true, error: "A payment for your monthly plan is still open. Finish it or cancel it under Manage billing, then try again." }, status);
  }
  // A report is still for sale to them; an ended plan blocks nothing.
  assert.equal((await startCheckout(deps(store, gateway), ask("report"))).ok, true);
  store.subs[0].status = "incomplete_expired";
  assert.equal((await startCheckout(deps(store, gateway), ask("plan"))).ok, true);
  assert.equal(made.sessions.length, 2);
});

test("S5: a remembered customer Stripe no longer has is forgotten and made again, once", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made, goneCustomers } = fakeStripe();
  await startCheckout(deps(store, gateway), ask("report"));
  goneCustomers.add("cus_ann");
  const again = await startCheckout(deps(store, gateway), { ...ask("report"), now: new Date(T.getTime() + 120_000) });
  assert.equal(again.ok, true);
  assert.deepEqual([made.customers, await store.customerOf("ann", "test"), made.sessions.at(-1)?.customerId], [["cus_ann", "cus_ann_2"], "cus_ann_2", "cus_ann_2"]);
  // Not twice: a second "no such customer" in the same request is an error, said plainly by the route.
  goneCustomers.add("cus_ann_2");
  const twice: Gateway = { ...gateway, createCustomer: async () => "cus_ann_2" };
  await assert.rejects(startCheckout(deps(store, twice), { ...ask("report"), now: new Date(T.getTime() + 240_000) }));
  // In the portal: forgotten, and nothing to manage.
  const p = new MemoryBillingStore();
  await p.linkCustomer("cat", "test", "cus_cat");
  goneCustomers.add("cus_cat");
  assert.deepEqual(await openPortal(deps(p, gateway), { userId: "cat", origin: "https://www.example-flip.app" }), { ok: false, status: 404, error: "There is nothing to manage yet: you have not bought anything." });
  assert.equal(await p.customerOf("cat", "test"), null);
});

test("the billing portal uses RenoFlip's own configuration: made once per mode, made again if Stripe lost it", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made, goneConfigs } = fakeStripe();
  await store.linkCustomer("ann", "test", "cus_ann");
  await openPortal(deps(store, gateway), { userId: "ann", origin: "https://www.example-flip.app" });
  await openPortal(deps(store, gateway), { userId: "ann", origin: "https://www.example-flip.app" });
  assert.deepEqual([made.configs, made.portals.map((p) => p.configuration)], [["bpc_1"], ["bpc_1", "bpc_1"]]);
  goneConfigs.add("bpc_1");
  assert.equal((await openPortal(deps(store, gateway), { userId: "ann", origin: "https://www.example-flip.app" })).ok, true);
  assert.deepEqual([made.configs, made.portals.at(-1)?.configuration, store.portal.test], [["bpc_1", "bpc_2"], "bpc_2", "bpc_2"]);
});

// ---- the re-check of 2026-11-30 ----

test("S3 (re-check): a plan past due beyond its days of grace, or being stopped at Stripe, still blocks a new plan; the way out is Manage billing", async () => {
  const { gateway, made } = fakeStripe();
  const plan = (over: Record<string, unknown>) => ({ userId: "ann", mode: "test" as const, stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_ann", status: "active", stripePriceId: null, priceCents: 3900, periodStart: new Date(T.getTime() - 10 * DAY), periodEnd: new Date(T.getTime() + 20 * DAY), cancelAtPeriodEnd: false, stripeCreatedAt: new Date(T.getTime() - 40 * DAY), eventAt: T, ...over });
  // Past due, the failure five days ago: it gives nothing now, and Stripe may still take the retry.
  const late = new MemoryBillingStore();
  await late.putSubscription(plan({ status: "past_due" }));
  await late.patchSubscription("sub_1", { paymentFailedAt: new Date(T.getTime() - 5 * DAY) });
  assert.deepEqual(await startCheckout(deps(late, gateway), ask("plan")), { ok: false, status: 409, portal: true, error: BLOCKED_WORDS.past_due });
  // Refunded this month and not yet stopped at Stripe (its task is waiting).
  const closing = new MemoryBillingStore();
  await closing.putSubscription(plan({}));
  await closing.patchSubscription("sub_1", { revokedAt: new Date(T.getTime() - DAY), revokedFor: "refund" });
  assert.deepEqual(await startCheckout(deps(closing, gateway), ask("plan")), { ok: false, status: 409, portal: true, error: BLOCKED_WORDS.closing });
  // A report is still for sale to both; nothing was opened for the plan.
  assert.equal((await startCheckout(deps(late, gateway), ask("report"))).ok, true);
  assert.deepEqual(made.sessions.map((x) => x.kind), ["report"]);
});

test("the checkout page closes more than thirty minutes on, however late in the minute it is asked", async () => {
  const { gateway, made } = fakeStripe();
  for (const second of [0, 30, 59.999]) {
    const now = new Date(Math.floor(T.getTime() / 60_000) * 60_000 + second * 1000);
    await startCheckout(deps(new MemoryBillingStore(), gateway), { ...ask("report"), now });
    const left = made.sessions.at(-1)!.expiresAt - now.getTime() / 1000;
    assert.ok(left > 31 * 60 && left <= CHECKOUT_LIFE_S, `${second}: ${left}`);
  }
});

test("ZIP codes: one price for a ZIP code, as many of it as there are ZIP codes, named with the payment; leaving goes back to the search", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  const started = await startCheckout(deps(store, gateway), { ...ask("report"), kind: "zip", zips: ["98000", "98001"] });
  assert.equal(started.ok, true);
  assert.deepEqual(made.prices.map((p) => [p.kind, p.amount, p.product]), [["zip", settings.zip.priceCents, "prod_zip"]]);
  const s = made.sessions[0];
  assert.deepEqual([s.kind, s.credits, s.zips, s.successUrl, s.cancelUrl], ["zip", 2, ["98000", "98001"], "https://www.example-flip.app/app/billing/done?kind=zip&session_id={CHECKOUT_SESSION_ID}&zips=98000%2C98001", "https://www.example-flip.app/app/find?zips=98000%2C98001"]);
  // Other ZIP codes in the same minute are another checkout; the same ones, the same page.
  await startCheckout(deps(store, gateway), { ...ask("report"), kind: "zip", zips: ["98002"] });
  await startCheckout(deps(store, gateway), { ...ask("report"), kind: "zip", zips: ["98000", "98001"] });
  assert.equal(made.sessions.length, 2);
  // None named: nothing is asked of Stripe.
  const none = await startCheckout(deps(store, gateway), { ...ask("report"), kind: "zip", zips: [] });
  assert.deepEqual([none.ok, !none.ok && none.status], [false, 400]);
  assert.equal(made.sessions.length, 2);
  // Someone on the monthly plan buys them like anyone: the plan does not include them.
  store.subs.push({ id: "s1", userId: "ann", mode: "test", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_ann", status: "active", priceCents: 12900, periodStart: new Date(T.getTime() - DAY), periodEnd: new Date(T.getTime() + 29 * DAY), cancelAtPeriodEnd: false, eventAt: T, revokedAt: null, revokedFor: null, paymentFailedAt: null, duplicateOf: null, paidPeriodStart: null, paidThrough: null, createdAt: T } as never);
  assert.equal((await startCheckout(deps(store, gateway), { ...ask("report"), kind: "zip", zips: ["98003"] })).ok, true);
});
