/**
 * The billing API (2026-11-30), with everything it touches handed in (the routes under app/api plug in the session,
 * the database and Stripe):
 *
 *   POST /api/v1/billing/checkout   { kind: "report" | "plan" } or { kind: "zip", zips: ["98000", …] }  →  { url }   Stripe's checkout page
 *   POST /api/v1/billing/portal                                  →  { url }   Stripe's page for card, invoices, cancel
 *   GET  /api/v1/billing/status?session_id=…                     →  whether what was paid for has been recorded
 *   POST /api/billing/stripe-webhook                                          Stripe's signed events (webhook.ts)
 *
 * The first three need a signed-in person; a POST must also come from one of the site's own addresses (rules.ts).
 * Checkout and the portal are limited per person in the database (one atomic count per window, on every copy of the
 * server). The webhook needs no session: it needs Stripe's signature over the exact bytes received. It answers Stripe as
 * soon as the event is recorded; what is to be done at Stripe because of it (tasks.ts) runs after the answer has gone.
 */
import type { PlanSettings } from "../plans/settings";
import type { UsageSummary } from "../usage/limits";
import { openPortal, startCheckout, type CheckoutDeps } from "../billing/checkout";
import { refreshPlans, type Asked } from "../billing/refresh";
import { activeSubscription, buying, originAllowed, returnOrigin, type StripeMode } from "../billing/rules";
import type { BillingStore } from "../billing/store";
import type { Gateway, StripeConfig } from "../billing/stripe";
import { kick, runTasks } from "../billing/tasks";
import { handleEvent, type StripeEvent } from "../billing/webhook";
import { cleanZips, MAX_ZIPS_BOUGHT } from "../billing/zip-pass";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

export interface BillingApiDeps {
  userId(): Promise<string | null>;
  /** The person's own address, for the receipt. Null when there is none to give. */
  email(userId: string): Promise<string | null>;
  isAdmin(userId: string): Promise<boolean>;
  config(): StripeConfig | null;
  /** The plan settings; `fresh`: read now, not the half-minute memory (the Selling switch at the moment of buying). */
  settings(o?: { fresh?: boolean }): Promise<PlanSettings>;
  store: BillingStore;
  gateway(config: StripeConfig): Gateway;
  missing(err: unknown, what: "price" | "customer" | "configuration"): boolean;
  keyInUse?(err: unknown): boolean;
  /** One more of this person's requests of this kind in the current window, counted atomically; the count. Throws when it cannot count. */
  count(name: "checkout" | "portal", userId: string, windowMs: number, now: Date): Promise<number>;
  /** Stripe's word on a failure, with nothing secret in it. */
  problem(err: unknown): { status: number | null; code: string | null; message: string };
  usage(userId: string, now: Date): Promise<UsageSummary>;
  env(): Record<string, string | undefined>;
  now(): Date;
}

/** Checkout pages a person may open in ten minutes, and billing portal pages. */
export const STARTS_PER_WINDOW = 10;
export const PORTALS_PER_WINDOW = 20;
export const WINDOW_MS = 10 * 60_000;

const TOO_MANY = "That is a lot of tries in a few minutes. Give it a few minutes and try again.";

/** Over the limit (429), or the count could not be taken (503: nothing is opened that cannot be counted). Null: go on. */
async function limited(deps: BillingApiDeps, name: "checkout" | "portal", userId: string, most: number): Promise<Response | null> {
  try {
    if ((await deps.count(name, userId, WINDOW_MS, deps.now())) > most) return json({ error: TOO_MANY }, 429, { "retry-after": String(WINDOW_MS / 1000) });
    return null;
  } catch (err) {
    console.error(`[billing] the ${name} count could not be taken`, err instanceof Error ? err.name : err);
    return json({ error: "That could not be opened just now. Nothing was charged; try again in a minute." }, 503);
  }
}

/** Whoever asks, signed in and from the site itself, with a Stripe key connected and something on sale to them. */
async function buyer(deps: BillingApiDeps, req: Request): Promise<{ ok: false; res: Response } | { ok: true; userId: string; config: StripeConfig; origin: string; settings: PlanSettings; checkout: CheckoutDeps }> {
  const userId = await deps.userId();
  if (!userId) return { ok: false, res: json({ error: "Sign in to use the API." }, 401) };
  const env = deps.env();
  // A browser always says where a POST came from; a form on another site is not let through.
  if (!originAllowed(req.headers.get("origin"), env)) return { ok: false, res: json({ error: "Open RenoFlip at its own address to do this." }, 403) };
  const config = deps.config();
  if (!config) return { ok: false, res: json({ error: "Payments are not set up on this site yet." }, 503) };
  // The switch as it is now, not as it was half a minute ago: a page opened after selling is switched off is refused.
  const settings = await deps.settings({ fresh: true });
  if (!buying({ mode: config.mode, selling: settings.selling, admin: await deps.isAdmin(userId) }).allowed) return { ok: false, res: json({ error: "Nothing is on sale yet." }, 403) };
  const origin = returnOrigin(req.headers.get("origin"), env);
  if (!origin) return { ok: false, res: json({ error: "Payments are not set up on this site yet." }, 503) };
  return { ok: true, userId, config, origin, settings, checkout: { store: deps.store, gateway: deps.gateway(config), mode: config.mode, missing: deps.missing, keyInUse: deps.keyInUse } };
}

function failed(deps: BillingApiDeps, what: string, err: unknown): Response {
  const said = deps.problem(err);
  // Stripe's own words (keys taken out by stripeProblem): what to fix is in them, as with Managed Payments on 2026-12-01.
  console.error(`[billing] ${what} failed`, said.status, said.code, err instanceof Error ? err.name : "", said.message);
  return json({ error: "The payment page could not be opened just now. Nothing was charged; try again in a minute." }, 502);
}

export function createCheckoutHandler(deps: BillingApiDeps) {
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
    if (kind !== "report" && kind !== "plan" && kind !== "zip") return json({ error: 'Say what to buy: "report", "plan" or "zip".' }, 400);
    // ZIP codes to open in Find deals (lib/billing/zip-pass.ts): each a five-digit ZIP code, five at most.
    const zips = kind === "zip" ? cleanZips((body as { zips?: unknown }).zips) : null;
    if (kind === "zip" && !zips) return json({ error: `Say which ZIP codes to open: one to ${MAX_ZIPS_BOUGHT} five-digit ZIP codes.` }, 400);
    // The search they are bought for (its other ZIP codes too), to come back to; anything that is not ZIP codes is left out.
    const searchZips = kind === "zip" ? cleanZips((body as { searchZips?: unknown }).searchZips) : null;
    // A person pressing Buy over and over makes a checkout page each time: ten in ten minutes is plenty.
    const over = await limited(deps, "checkout", who.userId, STARTS_PER_WINDOW);
    if (over) return over;
    const now = deps.now();
    try {
      const started = await startCheckout(who.checkout, { userId: who.userId, email: await deps.email(who.userId).catch(() => null), kind, ...(zips ? { zips } : {}), ...(searchZips ? { searchZips } : {}), origin: who.origin, settings: who.settings, now });
      return started.ok ? json({ url: started.url, test: who.config.mode === "test" }) : json({ error: started.error, ...(started.portal ? { portal: true } : {}) }, started.status);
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
    const over = await limited(deps, "portal", userId, PORTALS_PER_WINDOW);
    if (over) return over;
    // Whoever has bought may always reach their own card, invoices and cancel, whatever the selling switch says now.
    try {
      const opened = await openPortal({ store: deps.store, gateway: deps.gateway(config), mode: config.mode, missing: deps.missing, keyInUse: deps.keyInUse }, { userId, origin });
      return opened.ok ? json({ url: opened.url }) : json({ error: opened.error }, opened.status);
    } catch (err) {
      return failed(deps, "the billing portal", err);
    }
  };
}

/**
 * Has what was paid for been recorded? Asked by the page the person lands on after Stripe's checkout, every two seconds,
 * until Stripe's event has arrived. A report waits for that very purchase (a subscriber buying one is not told it is
 * recorded because they have the plan); the plan waits for an active plan, and a plan still "incomplete" is asked of
 * Stripe once a minute meanwhile (refresh.ts). Nothing is granted here: paying is not proved by coming here.
 */
const statusAsked: Asked = new Map();

export function createStatusHandler(deps: BillingApiDeps) {
  return async function GET(req: Request): Promise<Response> {
    const userId = await deps.userId();
    if (!userId) return json({ error: "Sign in to use the API." }, 401);
    const config = deps.config();
    if (!config) return json({ error: "Payments are not set up on this site yet." }, 503);
    const query = new URL(req.url).searchParams;
    const sessionId = query.get("session_id") ?? "";
    const kind = query.get("kind") === "plan" ? "plan" : query.get("kind") === "report" ? "report" : query.get("kind") === "zip" ? "zip" : null;
    const now = deps.now();
    const purchase = /^cs_[A-Za-z0-9_]{6,200}$/.test(sessionId) ? await deps.store.purchaseBySession(sessionId) : null;
    // Only their own purchase says anything.
    const own = purchase && purchase.userId === userId && purchase.mode === config.mode ? purchase : null;
    const report = own?.kind === "report" ? own : null;
    // ZIP codes bought: the ones this payment opened, and until when (lib/billing/zip-pass.ts).
    const zipBought = own?.kind === "zip" ? own : null;
    const zipPasses = zipBought ? (await deps.store.zipPassesOf(userId)).filter((p) => p.purchaseId === zipBought.id) : [];
    let subs = await deps.store.subscriptionsOf(userId, config.mode);
    if (kind === "plan" && !activeSubscription(subs, now)) {
      const gateway = deps.gateway(config);
      if (await refreshPlans(deps.store, (id) => gateway.subscription(id), config.mode, subs, now, statusAsked)) subs = await deps.store.subscriptionsOf(userId, config.mode);
    }
    const plan = activeSubscription(subs, now);
    const landed = kind === "report" ? Boolean(report) : kind === "plan" ? Boolean(plan) : kind === "zip" ? Boolean(zipBought) : Boolean(report) || Boolean(plan) || Boolean(zipBought);
    return json({ landed, report: report ? { credits: report.credits, status: report.status } : null, zip: zipBought ? { status: zipBought.status, zips: zipPasses.map((p) => ({ zip: p.zip, until: p.until.toISOString(), open: !p.endedAt })) } : null, plan: plan ? { until: plan.periodEnd.toISOString().slice(0, 10) } : null, usage: await deps.usage(userId, now).catch(() => null), test: config.mode === "test" });
  };
}

export interface WebhookRouteDeps {
  config(): StripeConfig | null;
  /** Stripe's own check of the signature over the raw body, with its five minutes' tolerance. Throws when it does not hold. */
  verify(raw: string, signature: string, secret: string): StripeEvent;
  store: BillingStore;
  gateway(config: StripeConfig): Gateway;
  /** Run this once the answer has gone (Next's `after()`): nothing in it delays the answer to Stripe. */
  after(work: () => Promise<unknown>): void;
}

const MAX_EVENT_BYTES = 1_000_000;
/** Tasks run after one event: the ones it wrote, and a few due from before (one runner per copy of the server). */
const TASKS_AFTER_EVENT = 5;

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
      // The gateway is the webhook's way to ask Stripe what a plan or a payment is now (webhook.ts).
      const gateway = deps.gateway(config);
      const done = await handleEvent(deps.store, event, { subscription: (id) => gateway.subscription(id), paymentContext: (p) => gateway.paymentContext(p) });
      // After the answer: what this event (and earlier ones) left to do at Stripe, in this key's mode only. A failure is
      // kept on the task and tried again later; it never undoes what was recorded, and Stripe is not kept waiting for it.
      deps.after(() => kick(() => runTasks(deps.store, gateway, { mode: config.mode, limit: TASKS_AFTER_EVENT })));
      return json({ received: true, outcome: done.outcome });
    } catch (err) {
      // Not kept (store.once undoes it): Stripe sends it again.
      console.error("[billing] an event could not be handled", event.type, err instanceof Error ? err.name : err);
      return json({ error: "Could not be handled just now." }, 500);
    }
  };
}
