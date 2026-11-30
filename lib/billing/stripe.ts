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
import { keyMode, type StripeMode } from "./rules";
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

let made: { for: string; client: Stripe } | null = null;

/** The client for a config: one per key and address, eight seconds a call at most, no silent retries. */
export function stripeClient(config: StripeConfig): Stripe {
  const id = `${config.key}|${config.standIn ? `${config.standIn.host}:${config.standIn.port}` : ""}`;
  if (made?.for === id) return made.client;
  const client = new Stripe(config.key, { maxNetworkRetries: 1, timeout: 8_000, appInfo: { name: "RenoFlip" }, ...(config.standIn ? { host: config.standIn.host, port: config.standIn.port, protocol: config.standIn.protocol } : {}) });
  made = { for: id, client };
  return client;
}

/** Stripe's own word on what went wrong, short and with nothing secret in it: for a log line or an admin's eyes. */
export function stripeProblem(err: unknown): { status: number | null; code: string | null; message: string } {
  if (err instanceof Stripe.errors.StripeError) {
    const message = err instanceof Stripe.errors.StripeConnectionError ? "Stripe could not be reached." : err instanceof Stripe.errors.StripeAuthenticationError ? "Stripe did not accept the secret key." : (err.message ?? "Stripe refused the request.");
    return { status: err.statusCode ?? null, code: err.code ?? err.type ?? null, message: message.replace(/\b(sk|rk|whsec)_[A-Za-z0-9_]+/g, "[key]").slice(0, 240) };
  }
  return { status: null, code: null, message: "Stripe could not be asked." };
}

export const missing = (err: unknown, what: "price" | "customer") => err instanceof Stripe.errors.StripeInvalidRequestError && err.code === "resource_missing" && (err.param ?? "").includes(what);

export interface CheckoutAsk {
  kind: "plan" | "report";
  customerId: string;
  priceId: string;
  userId: string;
  /** What a report gives, kept with the payment so the grant is what was sold. */
  credits: number;
  successUrl: string;
  cancelUrl: string;
}

/** The calls RenoFlip makes of Stripe. */
export interface Gateway {
  createCustomer(p: { userId: string; email: string | null; mode: StripeMode }): Promise<string>;
  createProduct(p: { kind: "plan" | "report"; mode: StripeMode }): Promise<string>;
  createPrice(p: { kind: "plan" | "report"; productId: string; amountCents: number; mode: StripeMode }): Promise<string>;
  createCheckout(p: CheckoutAsk): Promise<{ id: string; url: string }>;
  createPortal(p: { customerId: string; returnUrl: string }): Promise<string>;
  account(): Promise<{ name: string | null; chargesEnabled: boolean; detailsSubmitted: boolean }>;
  customerOfCharge(chargeId: string): Promise<string | null>;
  cancelSubscription(stripeSubscriptionId: string): Promise<void>;
  /** A subscription as Stripe has it now, as the plain object its events carry. */
  subscription(stripeSubscriptionId: string): Promise<unknown>;
}

const NAMES = { plan: "RenoFlip monthly plan", report: "RenoFlip single report" } as const;

export function stripeGateway(config: StripeConfig): Gateway {
  const stripe = stripeClient(config);
  return {
    // Idempotency keys: two requests of the same person at once make one customer, one product, one price.
    async createCustomer(p) {
      const c = await stripe.customers.create({ ...(p.email ? { email: p.email } : {}), metadata: { app: APP_MARK, userId: p.userId } }, { idempotencyKey: `renoflip:customer:${p.mode}:${p.userId}` });
      return c.id;
    },
    async createProduct(p) {
      const made = await stripe.products.create({ name: NAMES[p.kind], metadata: { app: APP_MARK, kind: p.kind } }, { idempotencyKey: `renoflip:product:${p.mode}:${p.kind}` });
      return made.id;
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
      const session = await stripe.checkout.sessions.create({
        mode: p.kind === "plan" ? "subscription" : "payment",
        customer: p.customerId,
        client_reference_id: p.userId,
        line_items: [{ price: p.priceId, quantity: 1 }],
        metadata: { ...meta, credits: String(p.credits) },
        ...(p.kind === "plan" ? { subscription_data: { metadata: meta } } : { payment_intent_data: { metadata: meta } }),
        success_url: p.successUrl,
        cancel_url: p.cancelUrl,
      });
      if (!session.url) throw new Error("Stripe gave no checkout address");
      return { id: session.id, url: session.url };
    },
    async createPortal(p) {
      return (await stripe.billingPortal.sessions.create({ customer: p.customerId, return_url: p.returnUrl })).url;
    },
    async account() {
      const a = await stripe.accounts.retrieveCurrent();
      return { name: a.business_profile?.name ?? a.settings?.dashboard?.display_name ?? null, chargesEnabled: a.charges_enabled === true, detailsSubmitted: a.details_submitted === true };
    },
    async customerOfCharge(chargeId) {
      const c = await stripe.charges.retrieve(chargeId);
      return typeof c.customer === "string" ? c.customer : (c.customer?.id ?? null);
    },
    async cancelSubscription(id) {
      await stripe.subscriptions.cancel(id);
    },
    async subscription(id) {
      return stripe.subscriptions.retrieve(id);
    },
  };
}

export { Stripe };
