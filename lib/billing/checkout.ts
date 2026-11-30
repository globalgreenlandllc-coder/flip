/**
 * Starting a payment (2026-11-30). A signed-in person asks for a single report or the monthly plan; RenoFlip makes
 * sure they have a customer at Stripe (one, however many requests arrive together), that Stripe has a price for the
 * amount in force (a new amount is a new price: nothing is ever edited in place), and sends them to Stripe's own
 * checkout page. Nothing is granted here or on the page they come back to: only Stripe's signed event grants
 * (webhook.ts).
 *
 * Refused (the review of 2026-11-30): a person with a disputed payment (S4); the plan to someone who has it, or whose
 * earlier plan payment is still open at Stripe (S3: two open checkouts would make two plans, both billed).
 *
 * Pure with respect to Stripe and the database: both are handed in.
 */
import type { PlanSettings } from "../plans/settings";
import { activeSubscription, type StripeMode } from "./rules";
import type { BillingStore } from "./store";
import type { Gateway } from "./stripe";

export type Started = { ok: true; url: string } | { ok: false; status: number; error: string; portal?: true };

export interface CheckoutDeps {
  store: BillingStore;
  gateway: Gateway;
  mode: StripeMode;
  /** Was this failure Stripe saying the price, customer or portal configuration it was given does not exist? */
  missing(err: unknown, what: "price" | "customer" | "configuration"): boolean;
  /** Was this a 409 for an idempotency key still in use (the same person's other request is creating the same thing)? */
  keyInUse?(err: unknown): boolean;
  /** Wait (tests do not). */
  pause?(ms: number): Promise<void>;
}

/** A checkout page takes payment for half an hour (Stripe's shortest): long enough to pay, too short to pay a day later. */
export const CHECKOUT_LIFE_S = 31 * 60;

export const DISPUTED_WORDS = "A payment on your account was disputed, so buying is paused for now. Please contact RenoFlip to sort it out.";

/** The person's customer at Stripe, made once. */
export async function customerFor(deps: CheckoutDeps, userId: string, email: string | null, fresh?: string): Promise<string> {
  const have = await deps.store.customerOf(userId, deps.mode);
  if (have) return have;
  const made = await deps.gateway.createCustomer({ userId, email, mode: deps.mode, fresh });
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

/** Ask once more after a moment when the same person's other request holds the same idempotency key. */
async function patiently<T>(deps: CheckoutDeps, ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (err) {
    if (!deps.keyInUse?.(err)) throw err;
    await (deps.pause ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(800);
    return ask();
  }
}

export async function startCheckout(deps: CheckoutDeps, p: { userId: string; email: string | null; kind: "plan" | "report"; origin: string; settings: PlanSettings; now: Date }): Promise<Started> {
  if (await deps.store.hasDispute(p.userId, deps.mode)) return { ok: false, status: 403, error: DISPUTED_WORDS };
  if (p.kind === "plan") {
    const subs = await deps.store.subscriptionsOf(p.userId, deps.mode);
    if (activeSubscription(subs, p.now)) return { ok: false, status: 409, error: "You already have the monthly plan. Manage it under Plan & billing." };
    // A plan whose first payment is still open (needs the card confirmed), or that Stripe stopped billing: finished or
    // cancelled first, in the billing portal, so a second checkout cannot make a second plan.
    if (subs.some((s) => (s.status === "incomplete" || s.status === "unpaid") && !s.duplicateOf)) {
      return { ok: false, status: 409, portal: true, error: "A payment for your monthly plan is still open. Finish it or cancel it under Manage billing, then try again." };
    }
  }
  const amountCents = p.kind === "plan" ? p.settings.plan.priceCents : p.settings.report.priceCents;
  // The same person pressing Buy twice in the same minute gets the same checkout page (its idempotency key and its
  // closing time are both fixed by the minute, so the two requests are the same request to Stripe).
  const minute = Math.floor(p.now.getTime() / 60_000);
  const ask = (customerId: string, priceId: string) =>
    patiently(deps, () =>
      deps.gateway.createCheckout({
        kind: p.kind,
        customerId,
        priceId,
        userId: p.userId,
        credits: p.kind === "report" ? p.settings.report.analyses : 0,
        // Stripe fills in the session's id; the page it names shows what the webhook recorded, and grants nothing.
        successUrl: `${p.origin}/app/billing/done?kind=${p.kind}&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${p.origin}/app/billing?canceled=1`,
        expiresAt: minute * 60 + CHECKOUT_LIFE_S,
        idempotencyKey: `renoflip:checkout:${deps.mode}:${p.userId}:${p.kind}:${priceId}:${customerId}:${minute}`,
      }),
    );
  let customerId = await patiently(deps, () => customerFor(deps, p.userId, p.email));
  let priceId = await priceFor(deps, p.kind, amountCents);
  let fixed = false;
  for (;;) {
    try {
      return { ok: true, url: (await ask(customerId, priceId)).url };
    } catch (err) {
      if (fixed) throw err;
      fixed = true;
      if (deps.missing(err, "price")) {
        // The price RenoFlip remembered is gone at Stripe (another account's key was connected, or it was deleted
        // there): forgotten, made again, asked once more.
        await deps.store.forgetPrice(priceId);
        priceId = await priceFor(deps, p.kind, amountCents);
      } else if (deps.missing(err, "customer")) {
        // The customer RenoFlip remembered is gone at Stripe: forgotten, and a new one made (a fresh idempotency key,
        // or Stripe would hand back the gone one for a day), once (the review of 2026-11-30, S5).
        await deps.store.forgetCustomer(p.userId, deps.mode, customerId);
        customerId = await customerFor(deps, p.userId, p.email, `again-${p.now.getTime()}`);
      } else throw err;
    }
  }
}

/** The portal's configuration: made at Stripe once per mode, with exactly what RenoFlip handles (stripe.ts). */
async function portalConfiguration(deps: CheckoutDeps): Promise<string> {
  const have = await deps.store.portalConfig(deps.mode);
  if (have) return have;
  const made = await deps.gateway.createPortalConfiguration({ mode: deps.mode });
  await deps.store.savePortalConfig(deps.mode, made);
  return made;
}

/** Stripe's own page for the person's card, invoices and cancelling. */
export async function openPortal(deps: CheckoutDeps, p: { userId: string; origin: string }): Promise<Started> {
  const customerId = await deps.store.customerOf(p.userId, deps.mode);
  const none: Started = { ok: false, status: 404, error: "There is nothing to manage yet: you have not bought anything." };
  if (!customerId) return none;
  let configuration = await portalConfiguration(deps);
  for (let tries = 0; ; tries++) {
    try {
      return { ok: true, url: await deps.gateway.createPortal({ customerId, returnUrl: `${p.origin}/app/billing`, configuration }) };
    } catch (err) {
      if (tries > 0) throw err;
      if (deps.missing(err, "customer")) {
        // Gone at Stripe: there is nothing of theirs to manage there any more.
        await deps.store.forgetCustomer(p.userId, deps.mode, customerId);
        return none;
      }
      if (!deps.missing(err, "configuration")) throw err;
      await deps.store.savePortalConfig(deps.mode, null);
      configuration = await portalConfiguration(deps);
    }
  }
}
