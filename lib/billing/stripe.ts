/**
 * Stripe itself: the key, the mode it works in, and the few calls RenoFlip makes, behind one small interface
 * (Gateway) so the rules can be tested without it.
 *
 * The secret key (STRIPE_SECRET_KEY) and the webhook's signing secret (STRIPE_WEBHOOK_SECRET) live only in the
 * project's settings: never in the database, never on a page, never in a log.
 *
 * STRIPE_API_BASE exists for tests alone (a stand-in Stripe on this machine). It is honoured only when BOTH hold: the
 * key is a TEST key, and the address is this machine itself (http://127.0.0.1:port or http://localhost:port). With a
 * live key, or any other address, it is ignored and Stripe's own API is used, and Admin → Payments says in red that
 * the setting is there and was ignored. So a production site cannot be pointed at somebody else's server by this
 * setting, and a stand-in can never be handed a live key.
 */
import Stripe from "stripe";
import { isRestrictedKey, keyMode, type SoldKind, type StripeMode } from "./rules";
export type { SoldKind } from "./rules";
import { APP_MARK } from "./webhook";

export interface StandIn {
  host: string;
  port: number;
  protocol: "http";
}

export interface StripeConfig {
  key: string;
  mode: StripeMode;
  webhookSecret: string | null;
  /** A stand-in Stripe on this machine, for tests. Null in every real deployment. */
  standIn: StandIn | null;
  /** STRIPE_API_BASE is set but was not honoured (a live key, or an address that is not this machine). */
  baseIgnored: boolean;
}

function standInOf(base: string | undefined, mode: StripeMode): { standIn: StandIn | null; ignored: boolean } {
  const b = base?.trim();
  if (!b) return { standIn: null, ignored: false };
  try {
    const u = new URL(b);
    const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (mode === "test" && local && u.protocol === "http:" && u.port) return { standIn: { host: u.hostname, port: Number(u.port), protocol: "http" }, ignored: false };
  } catch {
    /* not an address: ignored */
  }
  return { standIn: null, ignored: true };
}

/** What the project's settings say of Stripe. Null: no key, or one that is not a Stripe secret key. */
export function stripeConfig(env: Record<string, string | undefined> = process.env): StripeConfig | null {
  const key = env.STRIPE_SECRET_KEY?.trim();
  const mode = keyMode(key);
  if (!key || !mode) return null;
  const { standIn, ignored } = standInOf(env.STRIPE_API_BASE, mode);
  return { key, mode, webhookSecret: env.STRIPE_WEBHOOK_SECRET?.trim() || null, standIn, baseIgnored: ignored };
}

/** A key is set that is not a Stripe secret key (a publishable key pasted by mistake, say): for the admin page to say so. */
export const keyLooksWrong = (env: Record<string, string | undefined> = process.env) => Boolean(env.STRIPE_SECRET_KEY?.trim()) && keyMode(env.STRIPE_SECRET_KEY) === null;

/** What is wrong with the key that is set, in words for Admin → Payments; null when it is a usable one or none is set. */
export function keyProblem(env: Record<string, string | undefined> = process.env): string | null {
  if (!keyLooksWrong(env)) return null;
  if (isRestrictedKey(env.STRIPE_SECRET_KEY)) return "Set, but it is a restricted key (rk_). RenoFlip needs the standard secret key (sk_test_ or sk_live_): its webhook must read and change subscriptions, invoices, charges and refunds. Nothing can be bought until it is replaced.";
  return "Set, but it is not a Stripe secret key (it starts with sk_test_ or sk_live_)";
}

let made: { for: string; client: Stripe } | null = null;

/**
 * The client for a config: one per key and address, eight seconds a call at most, and one retry on a network failure
 * or a conflict (safe: everything RenoFlip creates at Stripe carries an idempotency key, so a retry returns the same
 * thing; a 409 for a key still in use by a double click resolves to the first request's answer).
 */
export function stripeClient(config: StripeConfig): Stripe {
  const id = `${config.key}|${config.standIn ? `${config.standIn.host}:${config.standIn.port}` : ""}`;
  if (made?.for === id) return made.client;
  const client = new Stripe(config.key, { maxNetworkRetries: 1, timeout: 8_000, appInfo: { name: "RenoFlip" }, ...(config.standIn ? { host: config.standIn.host, port: config.standIn.port, protocol: config.standIn.protocol } : {}) });
  made = { for: id, client };
  return client;
}

/** Anything that looks like a key, whole or shortened ("rk_live_****abCd"), is taken out of a message. */
export const withoutKeys = (text: string) => text.replace(/\b(?:sk|rk|pk|whsec)_[A-Za-z0-9_*.]+/g, "[key]").replace(/\*{4,}[A-Za-z0-9]{0,8}/g, "[key]");

/** Stripe's own word on what went wrong, short and with nothing secret in it: for a log line or an admin's eyes. */
export function stripeProblem(err: unknown): { status: number | null; code: string | null; message: string } {
  if (err instanceof Stripe.errors.StripeError) {
    const message = err instanceof Stripe.errors.StripeConnectionError ? "Stripe could not be reached." : err instanceof Stripe.errors.StripeAuthenticationError ? "Stripe did not accept the secret key." : (err.message ?? "Stripe refused the request.");
    return { status: err.statusCode ?? null, code: err.code ?? err.type ?? null, message: withoutKeys(message).slice(0, 240) };
  }
  return { status: null, code: null, message: "Stripe could not be asked." };
}

const isMissing = (err: unknown) => err instanceof Stripe.errors.StripeInvalidRequestError && err.code === "resource_missing";
export const missing = (err: unknown, what: "price" | "customer" | "configuration") => isMissing(err) && ((err as Stripe.errors.StripeInvalidRequestError).param ?? "").includes(what);
/** A second request with an idempotency key still in use (a double click on a first purchase): ask again in a moment. */
export const keyInUse = (err: unknown) => err instanceof Stripe.errors.StripeError && err.statusCode === 409;

export interface CheckoutAsk {
  kind: SoldKind;
  customerId: string;
  priceId: string;
  userId: string;
  /** What a report gives, kept with the payment so the grant is what was sold. */
  credits: number;
  /** ZIP codes: the ones this payment opens, kept with the payment; one of the price for each. */
  zips?: string[];
  successUrl: string;
  cancelUrl: string;
  /** When the checkout page stops taking payment (seconds): half an hour, so a page opened before selling was switched off cannot be paid a day later. */
  expiresAt: number;
  /** The same person pressing Buy twice within the same minute gets the same page. */
  idempotencyKey: string;
}

/** Where a payment belongs: see webhook.ts PaymentContext. */
export interface PaymentPlace {
  customer: string | null;
  paymentIntent: string | null;
  subscription: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
}

/** The calls RenoFlip makes of Stripe. */
export interface Gateway {
  /** `fresh`: a word that makes a new customer even within a day of the last one (the stored one is gone at Stripe). */
  createCustomer(p: { userId: string; email: string | null; mode: StripeMode; fresh?: string }): Promise<string>;
  createProduct(p: { kind: SoldKind; mode: StripeMode }): Promise<string>;
  /**
   * Give a product made before the name it has now (the single report was renamed "RenoFlip single listing analysis"
   * on 2026-12-01): what Checkout shows comes from the product. Asked when a new price is made on a product kept from
   * before. Absent (a test's Stripe): not asked.
   */
  nameProduct?(p: { productId: string; kind: SoldKind }): Promise<void>;
  createPrice(p: { kind: SoldKind; productId: string; amountCents: number; mode: StripeMode }): Promise<string>;
  createCheckout(p: CheckoutAsk): Promise<{ id: string; url: string }>;
  /** The billing portal's configuration: exactly what RenoFlip handles (cancel at the month's end, the card, invoices). */
  createPortalConfiguration(p: { mode: StripeMode }): Promise<string>;
  createPortal(p: { customerId: string; returnUrl: string; configuration: string | null }): Promise<string>;
  account(): Promise<{ name: string | null; chargesEnabled: boolean; detailsSubmitted: boolean }>;
  paymentContext(p: { charge: string | null; paymentIntent: string | null }): Promise<PaymentPlace | null>;
  /** Stop a subscription. Already stopped, or gone: done. */
  cancelSubscription(stripeSubscriptionId: string): Promise<void>;
  /** Refund the subscription's own first paid invoice (the one that started it). Already refunded, or nothing paid: done. */
  refundFirstInvoice(stripeSubscriptionId: string): Promise<void>;
  /**
   * A subscription as Stripe has it now, as the plain object its events carry, with its latest invoice expanded (so
   * whether the month it is in is paid is known). Null: Stripe has no such subscription.
   */
  subscription(stripeSubscriptionId: string): Promise<unknown | null>;
}

const NAMES = { plan: "RenoFlip monthly plan", report: "RenoFlip single listing analysis", zip: "RenoFlip ZIP-code search (one ZIP code, 7 days)" } as const;

/**
 * The ways to pay a checkout page may offer, all settling at once: cards (with Apple Pay and Google Pay, which are
 * cards), Cash App Pay and Amazon Pay; for a single analysis or ZIP codes also Klarna and Affirm (pay later; the seller is paid at
 * once). Affirm and Klarna are not offered for the monthly plan. Stripe shows only those switched on in the account and
 * eligible for the amount, so Affirm, with its higher minimum, simply does not appear at $10. Not Link: it texts a
 * returning Link user a code before the card form shows (the owner, 2026-12-01: the card should appear right away).
 */
export function instantWays(kind: SoldKind): readonly ("card" | "cashapp" | "amazon_pay" | "klarna" | "affirm")[] {
  return kind === "plan" ? ["card", "cashapp", "amazon_pay"] : ["card", "cashapp", "amazon_pay", "klarna", "affirm"];
}
type O = Record<string, unknown>;
const o = (v: unknown): O | null => (v && typeof v === "object" ? (v as O) : null);
const id = (v: unknown): string | null => (typeof v === "string" ? v : typeof o(v)?.id === "string" ? (o(v)?.id as string) : null);
const at = (v: unknown): Date | null => (typeof v === "number" && v > 0 ? new Date(v * 1000) : null);
const subscriptionOfInvoice = (inv: O): string | null => {
  const line = o((o(inv.lines)?.data as unknown[] | undefined)?.[0]);
  return id(o(o(inv.parent)?.subscription_details)?.subscription) ?? id(inv.subscription) ?? id(line?.subscription) ?? id(o(o(line?.parent)?.subscription_item_details)?.subscription);
};

export function stripeGateway(config: StripeConfig): Gateway {
  const stripe = stripeClient(config);
  return {
    // Idempotency keys: two requests of the same person at once make one customer, one product, one price.
    async createCustomer(p) {
      const c = await stripe.customers.create({ ...(p.email ? { email: p.email } : {}), metadata: { app: APP_MARK, userId: p.userId } }, { idempotencyKey: `renoflip:customer:${p.mode}:${p.userId}${p.fresh ? `:${p.fresh}` : ""}` });
      return c.id;
    },
    async createProduct(p) {
      const made = await stripe.products.create({ name: NAMES[p.kind], metadata: { app: APP_MARK, kind: p.kind } }, { idempotencyKey: `renoflip:product:${p.mode}:${p.kind}` });
      return made.id;
    },
    async nameProduct(p) {
      await stripe.products.update(p.productId, { name: NAMES[p.kind] });
    },
    async createPrice(p) {
      const made = await stripe.prices.create(
        { product: p.productId, currency: "usd", unit_amount: p.amountCents, ...(p.kind === "plan" ? { recurring: { interval: "month" as const } } : {}), metadata: { app: APP_MARK, kind: p.kind } },
        { idempotencyKey: `renoflip:price:${p.mode}:${p.kind}:${p.amountCents}:${p.productId}` },
      );
      return made.id;
    },
    async createCheckout(p) {
      const meta = { app: APP_MARK, userId: p.userId, kind: p.kind };
      const session = await stripe.checkout.sessions.create(
        {
          mode: p.kind === "plan" ? "subscription" : "payment",
          customer: p.customerId,
          client_reference_id: p.userId,
          line_items: [{ price: p.priceId, quantity: p.kind === "zip" ? Math.max(1, p.zips?.length ?? 1) : 1 }],
          // Ways to pay that settle at once (the owner, 2026-12-01: "it should offer multiple ways"): no bank debit or
          // transfer that settles days later and could make a plan active before the money arrives. Stripe offers only
          // the ones that are both on in the account's Payment methods settings and right for this page (currency,
          // amount, one payment or a plan); the rest of this list it leaves out, so none can make the page fail.
          allowed_payment_method_types: [...instantWays(p.kind)],
          // RenoFlip is the seller (the Terms, the refund policy and the webhook's refunds say so), not Stripe as merchant
          // of record. Said on every page, so an account where Stripe turns Managed Payments on by default still works:
          // with it on, Stripe refuses a list of ways to pay with a 400 (seen on the live account, 2026-12-01).
          managed_payments: { enabled: false },
          // No Link on the page at all: with Link a returning Link user gets a "Confirm it's you" text code before the
          // card form. Turning Link off in the dashboard did not hide it from these pages; this does.
          wallet_options: { link: { display: "never" } },
          expires_at: p.expiresAt,
          metadata: { ...meta, credits: String(p.credits), ...(p.kind === "zip" && p.zips?.length ? { zips: p.zips.join(",") } : {}) },
          ...(p.kind === "plan"
            ? { subscription_data: { metadata: meta } }
            : { payment_intent_data: { metadata: p.kind === "zip" && p.zips?.length ? { ...meta, zips: p.zips.join(",") } : meta, ...(p.kind === "zip" && p.zips?.length ? { description: `RenoFlip Find deals: ZIP code${p.zips.length === 1 ? "" : "s"} ${p.zips.join(", ")}, open 7 days` } : {}) } }),
          success_url: p.successUrl,
          cancel_url: p.cancelUrl,
        },
        { idempotencyKey: p.idempotencyKey },
      );
      if (!session.url) throw new Error("Stripe gave no checkout address");
      return { id: session.id, url: session.url };
    },
    async createPortalConfiguration(p) {
      const made = await stripe.billingPortal.configurations.create(
        {
          name: "RenoFlip",
          features: {
            // Cancelling ends the plan at the end of the month paid for: what the pricing page promises.
            subscription_cancel: { enabled: true, mode: "at_period_end", proration_behavior: "none" },
            payment_method_update: { enabled: true },
            invoice_history: { enabled: true },
            // Nothing RenoFlip does not handle: no switching plans, no quantities, no pausing, no editing the customer.
            subscription_update: { enabled: false },
            customer_update: { enabled: false },
          },
        },
        { idempotencyKey: `renoflip:portal-config:${p.mode}:v1` },
      );
      return made.id;
    },
    async createPortal(p) {
      return (await stripe.billingPortal.sessions.create({ customer: p.customerId, return_url: p.returnUrl, ...(p.configuration ? { configuration: p.configuration } : {}) })).url;
    },
    async account() {
      const a = await stripe.accounts.retrieveCurrent();
      return { name: a.business_profile?.name ?? a.settings?.dashboard?.display_name ?? null, chargesEnabled: a.charges_enabled === true, detailsSubmitted: a.details_submitted === true };
    },
    async paymentContext(p) {
      let paymentIntent = p.paymentIntent;
      let customer: string | null = null;
      if (p.charge) {
        try {
          const c = await stripe.charges.retrieve(p.charge);
          customer = id(c.customer);
          paymentIntent ??= id(c.payment_intent);
        } catch (err) {
          if (!isMissing(err)) throw err;
        }
      }
      if (!paymentIntent) return customer ? { customer, paymentIntent: null, subscription: null, periodStart: null, periodEnd: null } : null;
      // Which invoice this payment paid, and so which plan and which month (charges no longer name their invoice).
      const paid = await stripe.invoicePayments.list({ payment: { type: "payment_intent", payment_intent: paymentIntent }, expand: ["data.invoice"], limit: 1 });
      const invoice = o(paid.data[0]?.invoice);
      const period = o(o((o(invoice?.lines)?.data as unknown[] | undefined)?.[0])?.period);
      return {
        customer: customer ?? id(invoice?.customer),
        paymentIntent,
        subscription: invoice ? subscriptionOfInvoice(invoice) : null,
        periodStart: at(period?.start),
        periodEnd: at(period?.end),
      };
    },
    async cancelSubscription(subId) {
      try {
        await stripe.subscriptions.cancel(subId);
      } catch (err) {
        // Gone, or stopped already: what was asked for is so.
        if (isMissing(err) || (err instanceof Stripe.errors.StripeInvalidRequestError && /cancel/i.test(err.message ?? ""))) return;
        throw err;
      }
    },
    async refundFirstInvoice(subId) {
      // This subscription's own first paid invoice: the one that started it ("subscription_create"), or, should none be
      // listed as such, its oldest paid one. Every page is read (a plan that went on for years has many), to a bound.
      let first: Stripe.Invoice | null = null;
      let seen = 0;
      for await (const invoice of stripe.invoices.list({ subscription: subId, status: "paid", limit: 100 })) {
        if (invoice.billing_reason === "subscription_create") {
          first = invoice;
          break;
        }
        if (!first || invoice.created < first.created) first = invoice;
        if (++seen >= 500) break;
      }
      if (!first?.id) return;
      const payments = await stripe.invoicePayments.list({ invoice: first.id, status: "paid", limit: 1 });
      const paymentIntent = id(payments.data[0]?.payment?.payment_intent);
      if (!paymentIntent) return;
      try {
        await stripe.refunds.create({ payment_intent: paymentIntent, reason: "duplicate", metadata: { app: APP_MARK, why: "second plan of the same person" } }, { idempotencyKey: `renoflip:refund-duplicate:${subId}` });
      } catch (err) {
        if (err instanceof Stripe.errors.StripeInvalidRequestError && err.code === "charge_already_refunded") return;
        throw err;
      }
    },
    async subscription(subId) {
      try {
        return await stripe.subscriptions.retrieve(subId, { expand: ["latest_invoice"] });
      } catch (err) {
        if (isMissing(err)) return null;
        throw err;
      }
    },
  };
}

export { Stripe };
