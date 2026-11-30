/**
 * What Stripe's events mean for RenoFlip (2026-11-30). This is the ONLY place access is given or taken away: a page
 * the browser comes back to after paying shows what this has recorded and grants nothing itself.
 *
 * The events handled, and what each does:
 *   checkout.session.completed                 a report paid for: its credits are granted (once, by the session's id).
 *   checkout.session.async_payment_succeeded   the same, for a payment that settled later.
 *   customer.subscription.created / updated    the plan as Stripe has it: status, billing month, price. Kept only if
 *                                              it is newer than what is held; an ended plan is never revived.
 *   customer.subscription.deleted              the plan is over.
 *   invoice.paid                               a renewal is paid: the billing month moves on.
 *   invoice.payment_failed                     noted, for the person's billing page. Access follows the status.
 *   charge.refunded                            refunded in full: an unused report credit is taken back; a plan ends at once.
 *   charge.dispute.created                     the same, at once, without waiting for the dispute's outcome.
 *
 * Whose event it is: every checkout RenoFlip starts carries `app: "renoflip"` and the person's account in its
 * metadata (checkout.ts), on the session, on the subscription and on the payment. A Stripe account shared with
 * another product sends that product's events here too: anything not marked RenoFlip's, and not about a customer or
 * payment RenoFlip already knows, is "ignored".
 *
 * Pure with respect to Stripe: the event arrives already verified (the route checks the signature against the raw
 * body), and the two things that need Stripe itself are handed in.
 */
import { creditExpiry, isEndedStatus, type StripeMode } from "./rules";
import type { BillingStore, BillingTx } from "./store";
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

export interface WebhookDeps {
  /** The customer a charge belongs to, asked of Stripe: a dispute names its charge and nothing else. Null: no customer. */
  customerOfCharge(chargeId: string): Promise<string | null>;
  /** Stop a subscription at Stripe so it is not billed again. After the record is kept; a failure here is logged, not fatal. */
  cancelSubscription(stripeSubscriptionId: string): Promise<void>;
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

async function onSubscription(tx: BillingTx, event: StripeEvent, mode: StripeMode): Promise<"applied" | "ignored"> {
  const o = obj(event.data.object);
  const s = o && readSubscription(o);
  if (!s?.id || !s.customer || !s.status) return "ignored";
  const at = new Date(event.created * 1000);
  const held = await tx.subscriptionByStripeId(s.id);
  // Whose it is: a subscription RenoFlip already holds, one its own checkout made, or one of a customer it knows.
  const marked = s.metadata.app === APP_MARK ? str(s.metadata.userId) : null;
  const userId = held?.userId ?? marked ?? (await tx.userOfCustomer(s.customer))?.userId ?? null;
  if (!userId) return "ignored";
  if (held) {
    // An older event arriving late changes nothing, and nothing brings an ended plan back: not a late event, not one
    // Stripe made in the same second.
    if (event.created * 1000 < held.eventAt.getTime()) return "ignored";
    if (isEndedStatus(held.status) && !isEndedStatus(s.status)) return "ignored";
  }
  await tx.linkCustomer(userId, mode, s.customer);
  // The billing month. An API version that says it nowhere this knows leaves what is held, or a month from the start.
  const periodStart = s.periodStart ?? held?.periodStart ?? s.startedAt ?? at;
  const periodEnd = s.periodEnd ?? held?.periodEnd ?? new Date(periodStart.getTime() + MONTH_MS);
  if (!s.periodStart || !s.periodEnd) console.warn("[billing] a subscription event gave no billing period; kept what was held", { type: event.type });
  await tx.putSubscription({
    userId,
    mode,
    stripeSubscriptionId: s.id,
    stripeCustomerId: s.customer,
    status: event.type === "customer.subscription.deleted" && !isEndedStatus(s.status) ? "canceled" : s.status,
    stripePriceId: s.priceId ?? held?.stripePriceId ?? null,
    priceCents: s.priceCents ?? held?.priceCents ?? null,
    periodStart,
    periodEnd,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    eventAt: at,
  });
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
  // "paid", or (for a session completed without money owed) "no_payment_required". "unpaid" waits for the later event.
  if (o.payment_status !== "paid" && o.payment_status !== "no_payment_required") return "ignored";
  if (await tx.purchaseBySession(sessionId)) return "ignored";
  const credits = Math.min(20, Math.max(1, Math.round(Number(meta.credits)) || 1));
  const at = new Date(event.created * 1000);
  await tx.addPurchase({
    userId,
    mode,
    kind: "report",
    credits,
    amountCents: num(o.amount_total) ?? 0,
    status: "paid",
    stripeSessionId: sessionId,
    stripePaymentIntentId: idOf(o.payment_intent),
    createdAt: at,
    expiresAt: creditExpiry(at, REPORT_CREDIT_MONTHS),
  });
  return "applied";
}

/** The subscription an invoice is for, wherever the API version says it. */
function invoiceSubscription(o: Obj): string | null {
  const parent = obj(obj(o.parent)?.subscription_details);
  const line = obj((obj(o.lines)?.data as unknown[] | undefined)?.[0]);
  const lineParent = obj(obj(line?.parent)?.subscription_item_details);
  return idOf(o.subscription) ?? idOf(parent?.subscription) ?? idOf(line?.subscription) ?? idOf(lineParent?.subscription);
}

async function onInvoice(tx: BillingTx, event: StripeEvent): Promise<"applied" | "ignored"> {
  const o = obj(event.data.object);
  const subId = o && invoiceSubscription(o);
  const held = subId ? await tx.subscriptionByStripeId(subId) : null;
  if (!o || !held) return "ignored";
  const at = new Date(event.created * 1000);
  if (event.type === "invoice.payment_failed") {
    await tx.patchSubscription(held.stripeSubscriptionId, { lastPaymentFailedAt: at });
    return "applied";
  }
  // Paid: the month it pays for, from the invoice's own line, moves the period on if it is a later one. (The
  // subscription's own event says the same; this holds when that one is late or lost.)
  const period = obj(obj((obj(o.lines)?.data as unknown[] | undefined)?.[0])?.period);
  const start = seconds(period?.start);
  const end = seconds(period?.end);
  const later = start !== null && end !== null && end.getTime() > held.periodEnd.getTime() && !isEndedStatus(held.status);
  await tx.patchSubscription(held.stripeSubscriptionId, { lastPaymentFailedAt: null, ...(later ? { periodStart: start, periodEnd: end } : {}) });
  return "applied";
}

/** Take back what a refunded or disputed payment bought. Returns the subscription to stop at Stripe, if one was ended. */
async function takeBack(tx: BillingTx, why: "refund" | "dispute", at: Date, paymentIntent: string | null, customer: string | null): Promise<{ outcome: "applied" | "ignored"; cancel: string | null }> {
  const purchase = paymentIntent ? await tx.purchaseByPaymentIntent(paymentIntent) : null;
  if (purchase) {
    await tx.endPurchase(purchase.id, why === "refund" ? "refunded" : "disputed", at);
    return { outcome: "applied", cancel: null };
  }
  // Not a report RenoFlip knows: a payment of the plan, if the customer is one of RenoFlip's with a plan running.
  if (!customer || !(await tx.userOfCustomer(customer))) return { outcome: "ignored", cancel: null };
  const subs = (await tx.subscriptionsOfCustomer(customer)).filter((s) => !isEndedStatus(s.status)).sort((a, b) => b.periodEnd.getTime() - a.periodEnd.getTime());
  const sub = subs[0];
  if (!sub) return { outcome: "ignored", cancel: null };
  await tx.patchSubscription(sub.stripeSubscriptionId, { revokedAt: at, revokedFor: why });
  return { outcome: "applied", cancel: sub.stripeSubscriptionId };
}

export type Handled = { outcome: "applied" | "ignored" | "duplicate" };

/**
 * Handle one verified event. Everything it changes is one transaction with the note that the event was handled
 * (store.once), so two deliveries at the same moment change things once, and a failure changes nothing.
 */
export async function handleEvent(store: BillingStore, event: StripeEvent, deps: WebhookDeps): Promise<Handled> {
  const mode: StripeMode = event.livemode ? "live" : "test";
  // A dispute names only its charge: the customer is asked of Stripe before the transaction, not inside it.
  let disputeCustomer: string | null = null;
  if (event.type === "charge.dispute.created") {
    const o = obj(event.data.object);
    const known = idOf(o?.payment_intent) ? await store.purchaseByPaymentIntent(idOf(o?.payment_intent)!) : null;
    const charge = idOf(o?.charge);
    if (!known && charge) disputeCustomer = await deps.customerOfCharge(charge);
  }
  const after: { cancel: string | null } = { cancel: null };
  const outcome = await store.once({ id: event.id, type: event.type, mode, stripeCreated: new Date(event.created * 1000) }, async (tx) => {
    const at = new Date(event.created * 1000);
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        return onCheckout(tx, event, mode);
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        return onSubscription(tx, event, mode);
      case "invoice.paid":
      case "invoice.payment_failed":
        return onInvoice(tx, event);
      case "charge.refunded": {
        const o = obj(event.data.object);
        // A part refund is the owner's goodwill, not the end of what was bought: only a refund in full takes it back.
        if (!o || o.refunded !== true) return "ignored";
        const done = await takeBack(tx, "refund", at, idOf(o.payment_intent), idOf(o.customer));
        after.cancel = done.cancel;
        return done.outcome;
      }
      case "charge.dispute.created": {
        const o = obj(event.data.object);
        if (!o) return "ignored";
        const done = await takeBack(tx, "dispute", at, idOf(o.payment_intent), disputeCustomer);
        after.cancel = done.cancel;
        return done.outcome;
      }
      default:
        return "ignored";
    }
  });
  // The plan was ended here; at Stripe it is stopped too, so it does not bill again. If that cannot be done now the
  // record still stands (access is gone for the period), and the next bill, if Stripe takes one, opens a new period.
  if (outcome === "applied" && after.cancel) await deps.cancelSubscription(after.cancel).catch((err) => console.error("[billing] the subscription could not be stopped at Stripe", err instanceof Error ? err.name : err));
  return { outcome };
}
