/**
 * The billing API (2026-11-30), with everything it touches handed in (the routes under app/api plug in the session,
 * the database and Stripe):
 *
 *   POST /api/v1/billing/checkout   { kind: "report" | "plan" }  →  { url }   Stripe's checkout page
 *   POST /api/v1/billing/portal                                  →  { url }   Stripe's page for card, invoices, cancel
 *   GET  /api/v1/billing/status?session_id=…                     →  whether what was paid for has been recorded
 *   POST /api/billing/stripe-webhook                                          Stripe's signed events (webhook.ts)
 *
 * The first three need a signed-in person; a POST must also come from one of the site's own addresses (rules.ts).
 * The webhook needs no session: it needs Stripe's signature over the exact bytes received.
 */
import type { PlanSettings } from "../plans/settings";
import type { UsageSummary } from "../usage/limits";
import { openPortal, startCheckout, type CheckoutDeps } from "../billing/checkout";
import { activeSubscription, buying, originAllowed, returnOrigin, type StripeMode } from "../billing/rules";
import type { BillingStore } from "../billing/store";
import type { Gateway, StripeConfig } from "../billing/stripe";
import { handleEvent, type StripeEvent } from "../billing/webhook";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

export interface BillingApiDeps {
  userId(): Promise<string | null>;
  /** The person's own address, for the receipt. Null when there is none to give. */
  email(userId: string): Promise<string | null>;
  isAdmin(userId: string): Promise<boolean>;
  config(): StripeConfig | null;
  settings(): Promise<PlanSettings>;
  store: BillingStore;
  gateway(config: StripeConfig): Gateway;
  missing(err: unknown, what: "price" | "customer"): boolean;
  /** Stripe's word on a failure, with nothing secret in it. */
  problem(err: unknown): { status: number | null; code: string | null; message: string };
  usage(userId: string, now: Date): Promise<UsageSummary>;
  env(): Record<string, string | undefined>;
  now(): Date;
}

const STARTS_PER_WINDOW = 10;
const WINDOW_MS = 10 * 60_000;

/** Whoever asks, signed in and from the site itself, with a Stripe key connected and something on sale to them. */
async function buyer(deps: BillingApiDeps, req: Request): Promise<{ ok: false; res: Response } | { ok: true; userId: string; config: StripeConfig; origin: string; settings: PlanSettings; checkout: CheckoutDeps }> {
  const userId = await deps.userId();
  if (!userId) return { ok: false, res: json({ error: "Sign in to use the API." }, 401) };
  const env = deps.env();
  // A browser always says where a POST came from; a form on another site is not let through.
  if (!originAllowed(req.headers.get("origin"), env)) return { ok: false, res: json({ error: "Open RenoFlip at its own address to do this." }, 403) };
  const config = deps.config();
  if (!config) return { ok: false, res: json({ error: "Payments are not set up on this site yet." }, 503) };
  const settings = await deps.settings();
  if (!buying({ mode: config.mode, selling: settings.selling, admin: await deps.isAdmin(userId) }).allowed) return { ok: false, res: json({ error: "Nothing is on sale yet." }, 403) };
  const origin = returnOrigin(req.headers.get("origin"), env);
  if (!origin) return { ok: false, res: json({ error: "Payments are not set up on this site yet." }, 503) };
  return { ok: true, userId, config, origin, settings, checkout: { store: deps.store, gateway: deps.gateway(config), mode: config.mode, missing: deps.missing } };
}

function failed(deps: BillingApiDeps, what: string, err: unknown): Response {
  const said = deps.problem(err);
  console.error(`[billing] ${what} failed`, said.status, said.code, err instanceof Error ? err.name : "");
  return json({ error: "The payment page could not be opened just now. Nothing was charged; try again in a minute." }, 502);
}

export function createCheckoutHandler(deps: BillingApiDeps) {
  // A person pressing Buy over and over makes a checkout page each time: ten in ten minutes is plenty. (Per copy of the server.)
  const starts = new Map<string, number[]>();
  return async function POST(req: Request): Promise<Response> {
    const who = await buyer(deps, req);
    if (!who.ok) return who.res;
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Body must be JSON." }, 400);
    }
    const kind = (body as { kind?: unknown } | null)?.kind;
    if (kind !== "report" && kind !== "plan") return json({ error: 'Say what to buy: "report" or "plan".' }, 400);
    const now = deps.now();
    const mine = (starts.get(who.userId) ?? []).filter((t) => now.getTime() - t < WINDOW_MS);
    if (mine.length >= STARTS_PER_WINDOW) return json({ error: "That is a lot of tries in a few minutes. Give it a few minutes and try again." }, 429, { "retry-after": "600" });
    starts.set(who.userId, [...mine, now.getTime()]);
    try {
      const started = await startCheckout(who.checkout, { userId: who.userId, email: await deps.email(who.userId).catch(() => null), kind, origin: who.origin, settings: who.settings, now });
      return started.ok ? json({ url: started.url, test: who.config.mode === "test" }) : json({ error: started.error }, started.status);
    } catch (err) {
      return failed(deps, "checkout", err);
    }
  };
}

export function createPortalHandler(deps: BillingApiDeps) {
  return async function POST(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to use the API." }, 401);
    const env = deps.env();
    if (!originAllowed(req.headers.get("origin"), env)) return json({ error: "Open RenoFlip at its own address to do this." }, 403);
    const config = deps.config();
    const origin = returnOrigin(req.headers.get("origin"), env);
    if (!config || !origin) return json({ error: "Payments are not set up on this site yet." }, 503);
    // Whoever has bought may always reach their own card, invoices and cancel, whatever the selling switch says now.
    try {
      const opened = await openPortal({ store: deps.store, gateway: deps.gateway(config), mode: config.mode, missing: deps.missing }, { userId, origin });
      return opened.ok ? json({ url: opened.url }) : json({ error: opened.error }, opened.status);
    } catch (err) {
      return failed(deps, "the billing portal", err);
    }
  };
}

/**
 * Has what was paid for been recorded? Asked by the page the person lands on after Stripe's checkout, every second or
 * two, until Stripe's event has arrived. It reads the record and changes nothing: paying is not proved by coming here.
 */
export function createStatusHandler(deps: BillingApiDeps) {
  return async function GET(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to use the API." }, 401);
    const config = deps.config();
    if (!config) return json({ error: "Payments are not set up on this site yet." }, 503);
    const sessionId = new URL(req.url).searchParams.get("session_id") ?? "";
    const now = deps.now();
    const purchase = /^cs_[A-Za-z0-9_]{6,200}$/.test(sessionId) ? await deps.store.purchaseBySession(sessionId) : null;
    // Only their own purchase says anything.
    const report = purchase && purchase.userId === userId && purchase.mode === config.mode ? purchase : null;
    const plan = activeSubscription(await deps.store.subscriptionsOf(userId, config.mode), now);
    return json({ landed: Boolean(report) || Boolean(plan), report: report ? { credits: report.credits, status: report.status } : null, plan: plan ? { until: plan.periodEnd.toISOString().slice(0, 10) } : null, usage: await deps.usage(userId, now).catch(() => null), test: config.mode === "test" });
  };
}

export interface WebhookRouteDeps {
  config(): StripeConfig | null;
  /** Stripe's own check of the signature over the raw body, with its five minutes' tolerance. Throws when it does not hold. */
  verify(raw: string, signature: string, secret: string): StripeEvent;
  store: BillingStore;
  gateway(config: StripeConfig): Gateway;
}

const MAX_EVENT_BYTES = 1_000_000;

export function createWebhookHandler(deps: WebhookRouteDeps) {
  return async function POST(req: Request): Promise<Response> {
    const config = deps.config();
    if (!config || !config.webhookSecret) return json({ error: "The webhook is not set up." }, 503);
    const signature = req.headers.get("stripe-signature");
    if (!signature) return json({ error: "No signature." }, 400);
    if (Number(req.headers.get("content-length") ?? 0) > MAX_EVENT_BYTES) return json({ error: "Too large." }, 413);
    // The exact bytes Stripe signed: read as text, never parsed and written out again.
    const raw = await req.text();
    if (raw.length > MAX_EVENT_BYTES) return json({ error: "Too large." }, 413);
    let event: StripeEvent;
    try {
      event = deps.verify(raw, signature, config.webhookSecret);
    } catch {
      return json({ error: "The signature does not check out." }, 400);
    }
    // An event of the other mode cannot carry this endpoint's signature; said plainly should one ever arrive.
    const mode: StripeMode = event.livemode ? "live" : "test";
    if (mode !== config.mode) return json({ error: "This event is not for the key that is connected." }, 400);
    try {
      const gateway = deps.gateway(config);
      const done = await handleEvent(deps.store, event, gateway);
      return json({ received: true, outcome: done.outcome });
    } catch (err) {
      // Not kept (store.once undoes it): Stripe sends it again.
      console.error("[billing] an event could not be handled", event.type, err instanceof Error ? err.name : err);
      return json({ error: "Could not be handled just now." }, 500);
    }
  };
}
