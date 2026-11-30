import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveSettings } from "../plans/settings.ts";
import { openPortal, startCheckout, type CheckoutDeps } from "./checkout.ts";
import { MemoryBillingStore } from "./store.ts";
import type { CheckoutAsk, Gateway } from "./stripe.ts";

const T = new Date("2026-12-10T12:00:00Z");
const DAY = 86_400_000;
const settings = resolveSettings({}, {});

/** A Stripe that counts what it is asked. Like the real one, the same idempotency key gives the same thing. */
function fakeStripe() {
  const made = { customers: [] as string[], products: [] as string[], prices: [] as { id: string; amount: number; kind: string; product: string }[], sessions: [] as CheckoutAsk[], portals: [] as { customerId: string; returnUrl: string }[] };
  const gone = new Set<string>();
  const once = new Map<string, string>();
  const keyed = (key: string, make: () => string) => once.get(key) ?? (once.set(key, make()), once.get(key)!);
  const gateway: Gateway = {
    createCustomer: async (p) => keyed(`c:${p.mode}:${p.userId}`, () => (made.customers.push(`cus_${p.userId}`), `cus_${p.userId}`)),
    createProduct: async (p) => keyed(`p:${p.mode}:${p.kind}`, () => (made.products.push(`prod_${p.kind}`), `prod_${p.kind}`)),
    createPrice: async (p) => keyed(`pr:${p.mode}:${p.kind}:${p.amountCents}:${gone.size}`, () => (made.prices.push({ id: `price_${p.kind}_${p.amountCents}_${gone.size}`, amount: p.amountCents, kind: p.kind, product: p.productId }), made.prices.at(-1)!.id)),
    createCheckout: async (p) => {
      if (gone.has(p.priceId)) throw Object.assign(new Error("No such price"), { missingPrice: true });
      made.sessions.push(p);
      return { id: `cs_test_${made.sessions.length}`, url: `https://checkout.stripe.test/pay/${made.sessions.length}` };
    },
    createPortal: async (p) => (made.portals.push(p), "https://billing.stripe.test/session/1"),
    account: async () => ({ name: "Test", chargesEnabled: true, detailsSubmitted: true }),
    customerOfCharge: async () => null,
    cancelSubscription: async () => {},
    subscription: async () => ({}),
  };
  return { gateway, made, gone };
}
const deps = (store: MemoryBillingStore, gateway: Gateway): CheckoutDeps => ({ store, gateway, mode: "test", missing: (err, what) => what === "price" && (err as { missingPrice?: boolean }).missingPrice === true });
const ask = (kind: "plan" | "report", over: Partial<{ userId: string; origin: string }> = {}) => ({ userId: "ann", email: "ann@people.test", kind, origin: "https://www.example-flip.app", settings, now: T, ...over });

test("a report: one customer, one product, one price for the amount, and a checkout that names the person and what was sold", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  const started = await startCheckout(deps(store, gateway), ask("report"));
  assert.deepEqual(started, { ok: true, url: "https://checkout.stripe.test/pay/1" });
  assert.deepEqual(made.sessions[0], { kind: "report", customerId: "cus_ann", priceId: "price_report_900_0", userId: "ann", credits: 1, successUrl: "https://www.example-flip.app/app/billing/done?session_id={CHECKOUT_SESSION_ID}", cancelUrl: "https://www.example-flip.app/app/billing?canceled=1" });
  // Again: nothing is made twice.
  await startCheckout(deps(store, gateway), ask("report"));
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
  const dearer = resolveSettings({ "plan.priceCents": 4900 }, {});
  await startCheckout(deps(store, gateway), { ...ask("plan", { userId: "bob" }), settings: dearer });
  assert.deepEqual(made.prices.map((p) => [p.kind, p.amount, p.product]), [["plan", 3900, "prod_plan"], ["plan", 4900, "prod_plan"]]);
  assert.deepEqual(made.sessions.map((s) => s.priceId), ["price_plan_3900_0", "price_plan_4900_0"]);
  // Back to $39: the price made for it the first time is used again.
  await startCheckout(deps(store, gateway), ask("plan", { userId: "cat" }));
  assert.equal(made.prices.length, 2);
  assert.equal(made.sessions[2].priceId, "price_plan_3900_0");
  assert.equal(made.products.length, 1);
});

test("a price Stripe no longer has is forgotten, made again and asked once more", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made, gone } = fakeStripe();
  await startCheckout(deps(store, gateway), ask("report"));
  gone.add("price_report_900_0");
  const again = await startCheckout(deps(store, gateway), ask("report"));
  assert.equal(again.ok, true);
  assert.equal(made.sessions.at(-1)?.priceId, "price_report_900_1");
  assert.deepEqual(store.prices.map((p) => p.stripePriceId), ["price_report_900_1"]);
  // Any other failure is not swallowed.
  const broken: Gateway = { ...gateway, createCheckout: async () => Promise.reject(new Error("Stripe is down")) };
  await assert.rejects(startCheckout(deps(store, broken), ask("report")), /Stripe is down/);
});

test("someone already on the plan is not sold it twice; they may still buy a report", async () => {
  const store = new MemoryBillingStore();
  const { gateway, made } = fakeStripe();
  await store.putSubscription({ userId: "ann", mode: "test", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_ann", status: "active", stripePriceId: "price_x", priceCents: 3900, periodStart: new Date(T.getTime() - DAY), periodEnd: new Date(T.getTime() + 29 * DAY), cancelAtPeriodEnd: false, eventAt: T });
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
  assert.deepEqual(made.portals, [{ customerId: "cus_ann", returnUrl: "https://www.example-flip.app/app/billing" }]);
});
