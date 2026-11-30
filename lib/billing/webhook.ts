/**
 * What Stripe's events mean for RenoFlip (2026-11-30). This is the ONLY place access is given or taken away: a page
 * the browser comes back to after paying shows what this has recorded and grants nothing itself.
 *
 * The events handled, and what each does:
 *   checkout.session.completed                 a report paid for: its credits are granted (once, by the session's id).
 *   checkout.session.async_payment_succeeded   the same, for a payment that settled later.
 *   customer.subscription.created / updated /  the plan as Stripe has it NOW: the event is only the reason to ask
 *     deleted                                  (stripe.ts subscription). What is kept is replaced only by something
 *                                              newer, under a lock on that subscription, so two events handled at the
 *                                              same moment cannot leave the older state (the review of 2026-11-30, B1).
 *   invoice.paid / invoice.payment_failed      the plan asked of Stripe again (a plan stuck "incomplete" heals here),
 *                                              then the paid month moves on, or the failure is noted.
 *   charge.refunded (in full)                  a report: its unused credit is taken back. A plan: only if the payment
 *   charge.dispute.created                     paid for the month it is in now, that month ends at once and the plan is
 *                                              stopped at Stripe (a task, tried until done). A refund of an older month
 *                                              changes nothing. A dispute also stops the person buying again.
 *
 * A second plan of the same person (two checkouts paid) gives nothing: it is marked as a duplicate and a task cancels
 * it at Stripe and refunds its first payment. A full refund or dispute of a payment whose purchase is not recorded yet
 * is kept as a "reversal" and applied the moment the purchase is.
 *
 * Whose event it is: every checkout RenoFlip starts carries `app: "renoflip"` and the person's account in its
 * metadata (checkout.ts), on the session, on the subscription and on the payment. A Stripe account shared with
 * another product sends that product's events here too: anything not marked RenoFlip's, and not about a customer or
 * payment RenoFlip already knows, is "ignored".
 *
 * Pure with respect to Stripe: the event arrives already verified (the route checks the signature against the raw
 * body), and what needs Stripe itself is handed in. Stripe is asked before the transaction, never inside it.
 */
import { creditExpiry, isActiveStatus, isEndedStatus, subscriptionActive, type StripeMode } from "./rules";
import type { BillingStore, BillingTx } from "./store";
import { runTasks, type TaskGateway } from "./tasks";
import { REPORT_CREDIT_MONTHS } from "../plans/settings";

export const APP_MARK = "renoflip";

/** The events the webhook is registered for, for the admin page's steps. */
export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.refunded",
  "charge.dispute.created",
] as const;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 && v.length < 300 ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** An id that may be given bare or as the expanded object. */
const idOf = (v: unknown): string | null => str(v) ?? str(obj(v)?.id);
const seconds = (v: unknown): Date | null => {
  const n = num(v);
  return n !== null && n > 0 ? new Date(n * 1000) : null;
};

export interface StripeEvent {
  id: string;
  type: string;
  /** Seconds. */
  created: number;
  livemode: boolean;
  data: { object: unknown };
}

/** Where a payment belongs, asked of Stripe (stripe.ts paymentContext). */
export interface PaymentContext {
  customer: string | null;
  paymentIntent: string | null;
  /** The subscription whose invoice this payment paid, and that invoice's billing month. Null: not a plan's payment. */
  subscription: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
}

export interface WebhookDeps extends TaskGateway {
  /**
   * What Stripe says of this subscription now, as the plain object its events carry. Null: Stripe has no such
   * subscription. Throws when Stripe cannot be asked: the event is then answered 500, and Stripe sends it again.
   * Absent (tests of the rules alone): the event's own copy is used, with the event's own time.
   */
  subscription?(id: string): Promise<unknown | null>;
  /** Where a charge or payment belongs. Throws when Stripe cannot be asked. Absent: a payment is placed by what RenoFlip recorded alone. */
  paymentContext?(p: { charge: string | null; paymentIntent: string | null }): Promise<PaymentContext | null>;
  /** The clock, for "when Stripe was asked" (ms). */
  now?(): number;
}

/** The parts of a subscription this keeps, read from whichever place the API version puts them. */
function readSubscription(o: Obj) {
  const item = obj((obj(o.items)?.data as unknown[] | undefined)?.[0]);
  const price = obj(item?.price) ?? obj(obj(o.plan));
  return {
    id: str(o.id),
    customer: idOf(o.customer),
    status: str(o.status),
    periodStart: seconds(o.current_period_start) ?? seconds(item?.current_period_start),
    periodEnd: seconds(o.current_period_end) ?? seconds(item?.current_period_end),
    startedAt: seconds(o.start_date) ?? seconds(o.created),
    cancelAtPeriodEnd: o.cancel_at_period_end === true || num(o.cancel_at) !== null,
    priceId: str(price?.id),
    priceCents: num(price?.unit_amount) ?? num(price?.amount),
    metadata: obj(o.metadata) ?? {},
  };
}

const MONTH_MS = 31 * 86_400_000;

/** A subscription's state to keep: what Stripe said when it was asked, or (when it could not be) an event's own copy. */
export interface SubscriptionState {
  object: unknown;
  /** When this was true: the moment Stripe was asked, or the event's own time. */
  at: Date;
  source: "stripe" | "event";
  /** The event that brought it, when it came from one. */
  type?: string;
}

/**
 * Keep what Stripe says of a subscription, if it is newer than what is kept. Under a lock on the subscription (and,
 * for the duplicate check, on the person's plans), so read, compare and write are one step.
 */
export async function applySubscription(tx: BillingTx, mode: StripeMode, state: SubscriptionState): Promise<"applied" | "ignored"> {
  const o = obj(state.object);
  const s = o && readSubscription(o);
  if (!s?.id || !s.customer || !s.status) return "ignored";
  await tx.lock(`sub:${s.id}`);
  const held = await tx.subscriptionByStripeId(s.id);
  // Whose it is: a subscription RenoFlip already holds, one its own checkout made, or one of a customer it knows.
  const marked = s.metadata.app === APP_MARK ? str(s.metadata.userId) : null;
  const userId = held?.userId ?? marked ?? (await tx.userOfCustomer(s.customer))?.userId ?? null;
  if (!userId) return "ignored";
  const at = state.at.getTime();
  if (held) {
    const heldAt = held.eventAt.getTime();
    // Something older arriving late changes nothing.
    if (at < heldAt) return "ignored";
    // The same moment: an event's own copy of "created" is the oldest state a subscription has, and never replaces
    // what is kept (Stripe makes "created" and the first "updated" in the same second).
    if (at === heldAt && state.source === "event" && state.type === "customer.subscription.created") return "ignored";
    // Nothing brings an ended plan back.
    if (isEndedStatus(held.status) && !isEndedStatus(s.status)) return "ignored";
  }
  await tx.linkCustomer(userId, mode, s.customer);
  // The billing month. An API version that says it nowhere this knows leaves what is held, or a month from the start.
  const periodStart = s.periodStart ?? held?.periodStart ?? s.startedAt ?? state.at;
  const periodEnd = s.periodEnd ?? held?.periodEnd ?? new Date(periodStart.getTime() + MONTH_MS);
  if (!s.periodStart || !s.periodEnd) console.warn("[billing] a subscription gave no billing period; kept what was held", { source: state.source });
  // An event's own copy of a deletion may still say "active"; what Stripe says when asked is taken as it is.
  const status = state.source === "event" && state.type === "customer.subscription.deleted" && !isEndedStatus(s.status) ? "canceled" : s.status;
  await tx.putSubscription({
    userId,
    mode,
    stripeSubscriptionId: s.id,
    stripeCustomerId: s.customer,
    status,
    stripePriceId: s.priceId ?? held?.stripePriceId ?? null,
    priceCents: s.priceCents ?? held?.priceCents ?? null,
    periodStart,
    periodEnd,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    eventAt: state.at,
  });
  // A second plan: this one becomes active while another of the person's already gives the plan (two checkouts paid).
  // It gives nothing, and is cancelled and refunded at Stripe. The person's plans are held while this is decided.
  const wasActive = held !== null && isActiveStatus(held.status) && !held.duplicateOf;
  if (isActiveStatus(status) && !wasActive && !held?.duplicateOf) {
    await tx.lock(`person:${mode}:${userId}`);
    const other = (await tx.subscriptionsOf(userId, mode)).find((x) => x.stripeSubscriptionId !== s.id && subscriptionActive(x, state.at));
    if (other) {
      await tx.patchSubscription(s.id, { duplicateOf: other.stripeSubscriptionId });
      await tx.addTask({ kind: "cancel_duplicate", userId, mode, stripeSubscriptionId: s.id, paymentIntent: null, reason: "duplicate" });
      console.warn("[billing] a second plan of the same person: it will be cancelled and refunded", { mode });
    }
  }
  return "applied";
}

async function onCheckout(tx: BillingTx, event: StripeEvent, mode: StripeMode): Promise<"applied" | "ignored"> {
  const o = obj(event.data.object);
  const meta = obj(o?.metadata) ?? {};
  const sessionId = str(o?.id);
  // Only a checkout RenoFlip started (checkout.ts marks it and names the person).
  const userId = meta.app === APP_MARK ? str(meta.userId) : null;
  if (!o || !sessionId || !userId) return "ignored";
  const customer = idOf(o.customer);
  if (customer) await tx.linkCustomer(userId, mode, customer);
  // A plan's access comes with its own subscription events; here only the customer is remembered.
  if (o.mode !== "payment" || meta.kind !== "report") return customer ? "applied" : "ignored";
  // Paid, or nothing. "no_payment_required" (a 100% discount) grants nothing: every price RenoFlip sells is at least
  // a dollar (lib/plans/settings.ts), so a session that cost nothing was not one of the owner's prices.
  if (o.payment_status !== "paid") {
    if (o.payment_status === "no_payment_required") console.warn("[billing] a report checkout completed with nothing paid; nothing was granted");
    return "ignored";
  }
  if (await tx.purchaseBySession(sessionId)) return "ignored";
  const credits = Math.min(20, Math.max(1, Math.round(Number(meta.credits)) || 1));
  const at = new Date(event.created * 1000);
  const paymentIntent = idOf(o.payment_intent);
  await tx.addPurchase({ userId, mode, kind: "report", credits, amountCents: num(o.amount_total) ?? 0, status: "paid", stripeSessionId: sessionId, stripePaymentIntentId: paymentIntent, createdAt: at, expiresAt: creditExpiry(at, REPORT_CREDIT_MONTHS) });
  // A full refund or a dispute of this payment that arrived before this did: applied now.
  const reversed = paymentIntent ? await tx.takeReversal(paymentIntent, at) : null;
  if (reversed) {
    const purchase = await tx.purchaseBySession(sessionId);
    if (purchase) await tx.endPurchase(purchase.id, reversed === "refund" ? "refunded" : "disputed", at);
  }
  return "applied";
}

/** The subscription an invoice is for, wherever the API version says it. */
function invoiceSubscription(o: Obj): string | null {
  const parent = obj(obj(o.parent)?.subscription_details);
  const line = obj((obj(o.lines)?.data as unknown[] | undefined)?.[0]);
  const lineParent = obj(obj(line?.parent)?.subscription_item_details);
  return idOf(o.subscription) ?? idOf(parent?.subscription) ?? idOf(line?.subscription) ?? idOf(lineParent?.subscription);
}

async function onInvoice(tx: BillingTx, event: StripeEvent, mode: StripeMode, fresh: SubscriptionState | null): Promise<"applied" | "ignored"> {
  const o = obj(event.data.object);
  const subId = o && invoiceSubscription(o);
  if (!o || !subId) return "ignored";
  // What Stripe says of the plan now, first: a plan left "incomplete" by events that crossed heals here.
  if (fresh) await applySubscription(tx, mode, fresh);
  await tx.lock(`sub:${subId}`);
  const held = await tx.subscriptionByStripeId(subId);
  if (!held) return "ignored";
  const at = new Date(event.created * 1000);
  if (event.type === "invoice.payment_failed") {
    await tx.patchSubscription(held.stripeSubscriptionId, { lastPaymentFailedAt: at });
    return "applied";
  }
  // Paid: the month it pays for, from the invoice's own line, moves the period on if it is a later one. (Stripe's own
  // word on the plan says the same; this holds when it could not be asked.)
  const period = obj(obj((obj(o.lines)?.data as unknown[] | undefined)?.[0])?.period);
  const start = seconds(period?.start);
  const end = seconds(period?.end);
  const later = start !== null && end !== null && end.getTime() > held.periodEnd.getTime() && !isEndedStatus(held.status);
  await tx.patchSubscription(held.stripeSubscriptionId, { lastPaymentFailedAt: null, ...(later ? { periodStart: start, periodEnd: end } : {}) });
  return "applied";
}

/** Take back what a refunded or disputed payment bought. */
async function takeBack(tx: BillingTx, mode: StripeMode, why: "refund" | "dispute", at: Date, paymentIntent: string | null, eventCustomer: string | null, ctx: PaymentContext | null): Promise<"applied" | "ignored"> {
  const purchase = paymentIntent ? await tx.purchaseByPaymentIntent(paymentIntent) : null;
  if (purchase) {
    await tx.endPurchase(purchase.id, why === "refund" ? "refunded" : "disputed", at);
    return "applied";
  }
  if (ctx?.subscription) {
    await tx.lock(`sub:${ctx.subscription}`);
    const held = await tx.subscriptionByStripeId(ctx.subscription);
    if (!held) return "ignored";
    // Only the billing month this payment paid for. A refund of an older month changes nothing now (the review of
    // 2026-11-30, S6); a dispute of one still stops the person buying again.
    const current = !ctx.periodEnd || ctx.periodEnd.getTime() > at.getTime();
    if (!current) {
      if (why !== "dispute") return "ignored";
      await tx.patchSubscription(held.stripeSubscriptionId, { revokedFor: "dispute" });
      return "applied";
    }
    await tx.patchSubscription(held.stripeSubscriptionId, { revokedAt: at, revokedFor: why });
    // Stopped at Stripe so it is not billed again: a task, written with this change and tried until it is done.
    if (!isEndedStatus(held.status)) await tx.addTask({ kind: "cancel_subscription", userId: held.userId, mode, stripeSubscriptionId: held.stripeSubscriptionId, paymentIntent: null, reason: why });
    return "applied";
  }
  // Neither a report RenoFlip recorded nor a plan's payment. A known customer's payment may be a report whose grant has
  // not arrived yet: kept, and applied when it does (onCheckout).
  const customer = ctx?.customer ?? eventCustomer;
  const owner = customer ? await tx.userOfCustomer(customer) : null;
  if (!paymentIntent || !owner) return "ignored";
  await tx.addTask({ kind: "reversal", userId: owner.userId, mode, stripeSubscriptionId: null, paymentIntent, reason: why });
  return "applied";
}

export type Handled = { outcome: "applied" | "ignored" | "duplicate" };

const SUBSCRIPTION_EVENTS = new Set(["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"]);

/**
 * Handle one verified event. Stripe is asked what it needs first (outside any transaction); then everything the event
 * changes is one transaction with the note that it was handled (store.once), so two deliveries at the same moment
 * change things once, and a failure changes nothing. Then the tasks at Stripe are run: this event's, and a few that
 * are waiting.
 */
export async function handleEvent(store: BillingStore, event: StripeEvent, deps: WebhookDeps): Promise<Handled> {
  const mode: StripeMode = event.livemode ? "live" : "test";
  const clock = deps.now ?? Date.now;
  const o = obj(event.data.object);
  const eventAt = new Date(event.created * 1000);

  /** The plan as Stripe has it now, or null (no way to ask, or Stripe has no such subscription: then the event's copy). */
  const askStripe = async (id: string | null): Promise<SubscriptionState | null> => {
    if (!id || !deps.subscription) return null;
    const at = new Date(clock());
    const now = await deps.subscription(id);
    return now ? { object: now, at, source: "stripe", type: event.type } : null;
  };
  let fresh: SubscriptionState | null = null;
  let ctx: PaymentContext | null = null;
  if (SUBSCRIPTION_EVENTS.has(event.type)) fresh = await askStripe(str(o?.id));
  else if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") fresh = o ? await askStripe(invoiceSubscription(o)) : null;
  else if ((event.type === "charge.refunded" && o?.refunded === true) || event.type === "charge.dispute.created") {
    const paymentIntent = idOf(o?.payment_intent);
    const known = paymentIntent ? await store.purchaseByPaymentIntent(paymentIntent) : null;
    const charge = event.type === "charge.refunded" ? str(o?.id) : idOf(o?.charge);
    if (!known && deps.paymentContext) ctx = await deps.paymentContext({ charge, paymentIntent });
  }

  const outcome = await store.once({ id: event.id, type: event.type, mode, stripeCreated: eventAt }, async (tx) => {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        return onCheckout(tx, event, mode);
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        return applySubscription(tx, mode, fresh ?? { object: event.data.object, at: eventAt, source: "event", type: event.type });
      case "invoice.paid":
      case "invoice.payment_failed":
        return onInvoice(tx, event, mode, fresh);
      case "charge.refunded":
        // A part refund is the owner's goodwill, not the end of what was bought: only a refund in full takes it back.
        if (!o || o.refunded !== true) return "ignored";
        return takeBack(tx, mode, "refund", eventAt, idOf(o.payment_intent), idOf(o.customer), ctx);
      case "charge.dispute.created":
        if (!o) return "ignored";
        return takeBack(tx, mode, "dispute", eventAt, idOf(o.payment_intent), ctx?.customer ?? null, ctx);
      default:
        return "ignored";
    }
  });
  // What is to be done at Stripe (a plan to stop, a duplicate to cancel and refund) is run now, and so are a few tasks
  // still waiting from before. A failure is kept on the task and tried again; it never undoes what was recorded.
  await runTasks(store, deps, { limit: 3, now: () => new Date(clock()) }).catch((err) => console.error("[billing] tasks could not be run", err instanceof Error ? err.name : err));
  return { outcome };
}
