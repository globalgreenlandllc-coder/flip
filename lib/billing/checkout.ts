/**
 * Starting a payment (2026-11-30). A signed-in person asks for a single report or the monthly plan; RenoFlip makes
 * sure they have a customer at Stripe (one, however many requests arrive together), that Stripe has a price for the
 * amount in force (a new amount is a new price: nothing is ever edited in place), and sends them to Stripe's own
 * checkout page. Nothing is granted here or on the page they come back to: only Stripe's signed event grants
 * (webhook.ts).
 *
 * Pure with respect to Stripe and the database: both are handed in.
 */
import type { PlanSettings } from "../plans/settings";
import { activeSubscription, type StripeMode } from "./rules";
import type { BillingStore } from "./store";
import type { Gateway } from "./stripe";

export type Started = { ok: true; url: string } | { ok: false; status: number; error: string };

export interface CheckoutDeps {
  store: BillingStore;
  gateway: Gateway;
  mode: StripeMode;
  /** Was this failure Stripe saying the price (or the customer) it was given does not exist? */
  missing(err: unknown, what: "price" | "customer"): boolean;
}

/** The person's customer at Stripe, made once. */
export async function customerFor(deps: CheckoutDeps, userId: string, email: string | null): Promise<string> {
  const have = await deps.store.customerOf(userId, deps.mode);
  if (have) return have;
  const made = await deps.gateway.createCustomer({ userId, email, mode: deps.mode });
  await deps.store.linkCustomer(userId, deps.mode, made);
  // Whichever was kept first is theirs.
  return (await deps.store.customerOf(userId, deps.mode)) ?? made;
}

/** The Stripe price for what is sold at the amount in force, made the first time that amount is asked for. */
export async function priceFor(deps: CheckoutDeps, kind: "plan" | "report", amountCents: number): Promise<string> {
  const have = await deps.store.priceFor(deps.mode, kind, amountCents);
  if (have) return have.stripePriceId;
  const productId = (await deps.store.productFor(deps.mode, kind)) ?? (await deps.gateway.createProduct({ kind, mode: deps.mode }));
  const priceId = await deps.gateway.createPrice({ kind, productId, amountCents, mode: deps.mode });
  return deps.store.savePrice({ mode: deps.mode, kind, amountCents, stripeProductId: productId, stripePriceId: priceId });
}

export async function startCheckout(deps: CheckoutDeps, p: { userId: string; email: string | null; kind: "plan" | "report"; origin: string; settings: PlanSettings; now: Date }): Promise<Started> {
  if (p.kind === "plan" && activeSubscription(await deps.store.subscriptionsOf(p.userId, deps.mode), p.now)) {
    return { ok: false, status: 409, error: "You already have the monthly plan. Manage it under Plan & billing." };
  }
  const amountCents = p.kind === "plan" ? p.settings.plan.priceCents : p.settings.report.priceCents;
  const customerId = await customerFor(deps, p.userId, p.email);
  const ask = (priceId: string) =>
    deps.gateway.createCheckout({
      kind: p.kind,
      customerId,
      priceId,
      userId: p.userId,
      credits: p.kind === "report" ? p.settings.report.analyses : 0,
      // Stripe fills in the session's id; the page it names shows what the webhook recorded, and grants nothing.
      successUrl: `${p.origin}/app/billing/done?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${p.origin}/app/billing?canceled=1`,
    });
  let priceId = await priceFor(deps, p.kind, amountCents);
  try {
    return { ok: true, url: (await ask(priceId)).url };
  } catch (err) {
    // The price RenoFlip remembered is gone at Stripe (another account's key was connected, or it was deleted there):
    // forgotten, made again, asked once more.
    if (!deps.missing(err, "price")) throw err;
    await deps.store.forgetPrice(priceId);
    priceId = await priceFor(deps, p.kind, amountCents);
    return { ok: true, url: (await ask(priceId)).url };
  }
}

/** Stripe's own page for the person's card, invoices and cancelling. */
export async function openPortal(deps: CheckoutDeps, p: { userId: string; origin: string }): Promise<Started> {
  const customerId = await deps.store.customerOf(p.userId, deps.mode);
  if (!customerId) return { ok: false, status: 404, error: "There is nothing to manage yet: you have not bought anything." };
  return { ok: true, url: await deps.gateway.createPortal({ customerId, returnUrl: `${p.origin}/app/billing` }) };
}
