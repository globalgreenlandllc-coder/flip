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
 *                                              then the month it paid for is recorded as paid (a new month's quota
 *                                              opens only then: rules.ts periodPaid), or the failure is noted (the
 *                                              first one of the month: the days of grace count from it).
 *   charge.refunded (in full)                  a report: its unused credit is taken back. A plan: only if the payment
 *   charge.dispute.created                     paid for the month it is in now, that month ends at once and the plan is
 *                                              stopped at Stripe (a task, tried until done). A refund of an older month
 *                                              changes nothing. A dispute is also kept as its own
 *                                              record, which stops the person buying until an admin clears it.
 *
 * Two plans of the same person that both give access (two checkouts paid, or an old plan whose retry went through
 * after a new one was bought): the NEWER one, by when Stripe made it, gives nothing. It is marked as a duplicate and a
 * task cancels it at Stripe and refunds its own first payment. This is checked on every change that leaves a plan
 * giving access, whatever order the events come in (the re-check of 2026-11-30). A full refund or dispute of a payment
 * whose purchase is not recorded yet is kept as a "reversal" and applied the moment the purchase is.
 *
 * Locks: a change takes the subscription's lock, then the person's, BEFORE it writes anything about either; every
 * write of a subscription's row happens under its person's lock. So no two changes ever wait on each other in a
 * circle.
 *
 * What is to be done at Stripe (tasks.ts) is not done here: the route runs the tasks after it has answered.
 *
 * Whose event it is: every checkout RenoFlip starts carries `app: "renoflip"` and the person's account in its
 * metadata (checkout.ts), on the session, on the subscription and on the payment. A Stripe account shared with
 * another product sends that product's events here too: anything not marked RenoFlip's, and not about a customer or
 * payment RenoFlip already knows, is "ignored".
 *
 * Pure with respect to Stripe: the event arrives already verified (the route checks the signature against the raw
 * body), and what needs Stripe itself is handed in. Stripe is asked before the transaction, never inside it.
 */
import { creditExpiry, isEndedStatus, subscriptionActive, type StripeMode, type Sub } from "./rules";
import type { BillingStore, BillingTx } from "./store";
import { REPORT_CREDIT_MONTHS } from "../plans/settings";
import { cleanZips, passPeriod } from "./zip-pass";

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

export interface WebhookDeps {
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

/** The billing month an invoice's (first) line is for. */
function linePeriod(invoice: Obj | null): { start: Date; end: Date } | null {
  const period = obj(obj((obj(invoice?.lines)?.data as unknown[] | undefined)?.[0])?.period);
  const start = seconds(period?.start);
  const end = seconds(period?.end);
  return start && end && end.getTime() > start.getTime() ? { start, end } : null;
}

/** The parts of a subscription this keeps, read from whichever place the API version puts them. */
function readSubscription(o: Obj) {
  const item = obj((obj(o.items)?.data as unknown[] | undefined)?.[0]);
  const price = obj(item?.price) ?? obj(obj(o.plan));
  // Its latest invoice, when Stripe was asked with it (stripe.ts subscription): the month it is for, if it is paid.
  const latest = obj(o.latest_invoice);
  return {
    id: str(o.id),
    customer: idOf(o.customer),
    status: str(o.status),
    periodStart: seconds(o.current_period_start) ?? seconds(item?.current_period_start),
    periodEnd: seconds(o.current_period_end) ?? seconds(item?.current_period_end),
    startedAt: seconds(o.start_date) ?? seconds(o.created),
    created: seconds(o.created) ?? seconds(o.start_date),
    cancelAtPeriodEnd: o.cancel_at_period_end === true || num(o.cancel_at) !== null,
    priceId: str(price?.id),
    priceCents: num(price?.unit_amount) ?? num(price?.amount),
    paidPeriod: latest && latest.status === "paid" ? linePeriod(latest) : null,
    metadata: obj(o.metadata) ?? {},
  };
}

/** Record a month as paid, if it is later than the last one recorded; a payment for the month the plan is in clears its failure. */
async function recordPaid(tx: BillingTx, held: Sub, period: { start: Date; end: Date }): Promise<void> {
  const later = !held.paidThrough || period.end.getTime() > held.paidThrough.getTime();
  const current = period.end.getTime() >= held.periodEnd.getTime() - 60_000;
  if (!later && !(current && held.paymentFailedAt)) return;
  await tx.patchSubscription(held.stripeSubscriptionId, { ...(later ? { paidPeriodStart: period.start, paidThrough: period.end } : {}), ...(current ? { paymentFailedAt: null } : {}) });
}

/** Of two plans, the older: the one Stripe made first (by its id when they were made in the same second). */
const older = (a: Sub, b: Sub) => a.stripeCreatedAt.getTime() - b.stripeCreatedAt.getTime() || (a.stripeSubscriptionId < b.stripeSubscriptionId ? -1 : 1);

/**
 * Two or more of the person's plans give access now: all but the oldest are duplicates. Each gives nothing from now
 * on, and a task cancels it at Stripe and refunds its own first payment. Run after every change of a subscription
 * that leaves it giving access, under the person's lock (which the caller holds).
 */
async function settleDuplicates(tx: BillingTx, mode: StripeMode, userId: string, at: Date): Promise<void> {
  const giving = (await tx.subscriptionsOf(userId, mode)).filter((x) => subscriptionActive(x, at)).sort(older);
  for (const extra of giving.slice(1)) {
    await tx.patchSubscription(extra.stripeSubscriptionId, { duplicateOf: giving[0].stripeSubscriptionId });
    await tx.addTask({ kind: "cancel_duplicate", userId, mode, stripeSubscriptionId: extra.stripeSubscriptionId, paymentIntent: null, reason: "duplicate" });
    console.warn("[billing] a second plan of the same person: the newer is cancelled and refunded", { mode });
  }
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
 * Keep what Stripe says of a subscription, if it is newer than what is kept. Under the subscription's lock and then
 * the person's (taken before anything is written), so read, compare, write and the duplicate check are one step.
 */
export async function applySubscription(tx: BillingTx, mode: StripeMode, state: SubscriptionState): Promise<"applied" | "ignored"> {
  const o = obj(state.object);
  const s = o && readSubscription(o);
  if (!s?.id || !s.customer || !s.status) return "ignored";
  await tx.lock(`sub:${s.id}`);
  const before = await tx.subscriptionByStripeId(s.id);
  // Whose it is: a subscription RenoFlip already holds, one its own checkout made, or one of a customer it knows.
  const marked = s.metadata.app === APP_MARK ? str(s.metadata.userId) : null;
  const userId = before?.userId ?? marked ?? (await tx.userOfCustomer(s.customer))?.userId ?? null;
  if (!userId) return "ignored";
  await tx.lock(`person:${mode}:${userId}`);
  // Read again under the person's lock: a duplicate check of another plan may have just marked this one.
  const held = before && (await tx.subscriptionByStripeId(s.id));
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
    stripeCreatedAt: s.created ?? held?.stripeCreatedAt ?? s.startedAt ?? state.at,
    eventAt: state.at,
  });
  const now = await tx.subscriptionByStripeId(s.id);
  // Its latest invoice paid (Stripe was asked with it): that month is paid for.
  if (now && s.paidPeriod) await recordPaid(tx, now, s.paidPeriod);
  await settleDuplicates(tx, mode, userId, state.at);
  return "applied";
}

async function onCheckout(tx: BillingTx, event: StripeEvent, mode: StripeMode, nowMs: number): Promise<"applied" | "ignored"> {
  const o = obj(event.data.object);
  const meta = obj(o?.metadata) ?? {};
  const sessionId = str(o?.id);
  // Only a checkout RenoFlip started (checkout.ts marks it and names the person).
  const userId = meta.app === APP_MARK ? str(meta.userId) : null;
  if (!o || !sessionId || !userId) return "ignored";
  const customer = idOf(o.customer);
  if (customer) await tx.linkCustomer(userId, mode, customer);
  // A plan's access comes with its own subscription events; here only the customer is remembered.
  if (o.mode !== "payment" || (meta.kind !== "report" && meta.kind !== "zip")) return customer ? "applied" : "ignored";
  // Paid, or nothing. "no_payment_required" (a 100% discount) grants nothing: every price RenoFlip sells is at least
  // a dollar (lib/plans/settings.ts), so a session that cost nothing was not one of the owner's prices.
  if (o.payment_status !== "paid") {
    if (o.payment_status === "no_payment_required") console.warn(`[billing] a ${meta.kind} checkout completed with nothing paid; nothing was granted`);
    return "ignored";
  }
  if (await tx.purchaseBySession(sessionId)) return "ignored";
  const at = new Date(event.created * 1000);
  const paymentIntent = idOf(o.payment_intent);
  // ZIP codes run from when they are recorded, never from before: a notice that arrives days late costs no days.
  if (meta.kind === "zip") return onZipCheckout(tx, { userId, mode, sessionId, paymentIntent, at, opensAt: new Date(Math.max(at.getTime(), nowMs)), zips: str(meta.zips), amountCents: num(o.amount_total) ?? 0 });
  const credits = Math.min(20, Math.max(1, Math.round(Number(meta.credits)) || 1));
  await tx.addPurchase({ userId, mode, kind: "report", credits, amountCents: num(o.amount_total) ?? 0, status: "paid", stripeSessionId: sessionId, stripePaymentIntentId: paymentIntent, createdAt: at, expiresAt: creditExpiry(at, REPORT_CREDIT_MONTHS) });
  // A full refund or a dispute of this payment that arrived before this did: applied now.
  const reversed = paymentIntent ? await tx.takeReversal(paymentIntent, at) : null;
  if (reversed) {
    const purchase = await tx.purchaseBySession(sessionId);
    if (purchase) await tx.endPurchase(purchase.id, reversed === "refund" ? "refunded" : "disputed", at);
  }
  return "applied";
}

/**
 * ZIP codes paid for (zip-pass.ts): the purchase, and one pass for each ZIP code the checkout named, open from the
 * payment for its days; a ZIP code the person still has open runs on from where that one ends. One person's passes are
 * written one at a time (the same lock as their free ZIP code: prisma-store.ts takeFreeZip).
 */
async function onZipCheckout(tx: BillingTx, p: { userId: string; mode: StripeMode; sessionId: string; paymentIntent: string | null; /** The payment's own time (Stripe's). */ at: Date; /** When its ZIP codes open: now, where the notice came late. */ opensAt: Date; zips: string | null; amountCents: number }): Promise<"applied" | "ignored"> {
  const zips = cleanZips((p.zips ?? "").split(","));
  if (!zips) {
    // Never one of RenoFlip's own checkouts (checkout.ts names the ZIP codes): money with nothing to open needs a person.
    console.error("[billing] a ZIP-code checkout was paid but named no ZIP codes; nothing was opened. Refund it at Stripe.");
    return "ignored";
  }
  await tx.lock(`zip:${p.userId}`);
  const had = await tx.zipPassesOf(p.userId);
  const periods = zips.map((zip) => ({ zip, ...passPeriod(had, zip, p.opensAt, p.mode) }));
  const last = periods.reduce((a, b) => (b.until.getTime() > a.getTime() ? b.until : a), p.opensAt);
  // All its ZIP codes are used at once (`used`): a ZIP-code purchase is never an analysis credit.
  await tx.addPurchase({ userId: p.userId, mode: p.mode, kind: "zip", credits: zips.length, used: zips.length, amountCents: p.amountCents, status: "paid", stripeSessionId: p.sessionId, stripePaymentIntentId: p.paymentIntent, createdAt: p.at, expiresAt: last });
  const purchase = await tx.purchaseBySession(p.sessionId);
  if (!purchase) return "ignored";
  for (const period of periods) await tx.addZipPass({ userId: p.userId, mode: p.mode, zip: period.zip, source: "purchase", purchaseId: purchase.id, startsAt: period.startsAt, until: period.until, endedAt: null, searchedAt: null, failedAt: null });
  // A full refund or a dispute of this payment that arrived before this did: applied now.
  const reversed = p.paymentIntent ? await tx.takeReversal(p.paymentIntent, p.at) : null;
  if (reversed) {
    await tx.endPurchase(purchase.id, reversed === "refund" ? "refunded" : "disputed", p.opensAt);
    await tx.endZipPasses(purchase.id, p.opensAt);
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
  const first = await tx.subscriptionByStripeId(subId);
  if (!first) return "ignored";
  await tx.lock(`person:${mode}:${first.userId}`);
  const held = (await tx.subscriptionByStripeId(subId)) ?? first;
  const at = new Date(event.created * 1000);
  if (event.type === "invoice.payment_failed") {
    // The first failure of the month not yet paid: Stripe's later retries do not start the days of grace again.
    const kept = held.paymentFailedAt && held.paymentFailedAt.getTime() >= held.periodStart.getTime() ? held.paymentFailedAt : null;
    if (!kept || at.getTime() < kept.getTime()) await tx.patchSubscription(held.stripeSubscriptionId, { paymentFailedAt: at });
    return "applied";
  }
  // Paid: the month it pays for, from the invoice's own line, is recorded as paid, and moves the period on if it is a
  // later one. (Stripe's own word on the plan says the same; this holds when it could not be asked.)
  const period = linePeriod(o);
  if (period && period.end.getTime() > held.periodEnd.getTime() && !isEndedStatus(held.status)) await tx.patchSubscription(held.stripeSubscriptionId, { periodStart: period.start, periodEnd: period.end });
  const moved = (await tx.subscriptionByStripeId(subId)) ?? held;
  if (period) await recordPaid(tx, moved, period);
  else if (moved.paymentFailedAt) await tx.patchSubscription(moved.stripeSubscriptionId, { paymentFailedAt: null });
  // A plan its payment brought back may now be the second one giving access.
  await settleDuplicates(tx, mode, held.userId, fresh?.at ?? at);
  return "applied";
}

/** Take back what a refunded or disputed payment bought. A dispute is also kept as its own record (`disputeId`). */
async function takeBack(tx: BillingTx, mode: StripeMode, why: "refund" | "dispute", at: Date, paymentIntent: string | null, eventCustomer: string | null, ctx: PaymentContext | null, disputeId: string | null): Promise<"applied" | "ignored"> {
  const disputed = (userId: string, what: "report" | "zip" | "plan" | "payment") => (why === "dispute" && disputeId ? tx.addDispute({ userId, mode, stripeDisputeId: disputeId, paymentIntent, what, at }) : Promise.resolve());
  const purchase = paymentIntent ? await tx.purchaseByPaymentIntent(paymentIntent) : null;
  if (purchase) {
    await tx.endPurchase(purchase.id, why === "refund" ? "refunded" : "disputed", at);
    // ZIP codes it opened close with it.
    if (purchase.kind === "zip") await tx.endZipPasses(purchase.id, at);
    await disputed(purchase.userId, purchase.kind === "zip" ? "zip" : "report");
    return "applied";
  }
  if (ctx?.subscription) {
    await tx.lock(`sub:${ctx.subscription}`);
    const first = await tx.subscriptionByStripeId(ctx.subscription);
    if (!first) return "ignored";
    await tx.lock(`person:${mode}:${first.userId}`);
    const held = (await tx.subscriptionByStripeId(ctx.subscription)) ?? first;
    // Only the billing month this payment paid for. A refund of an older month changes nothing now (the review of
    // 2026-11-30, S6); a dispute of one still stops the person buying again (its own record, which nothing but an
    // admin clears: a refund of the month after cannot undo it).
    const current = !ctx.periodEnd || ctx.periodEnd.getTime() > at.getTime();
    await disputed(held.userId, "plan");
    if (!current) return why === "dispute" ? "applied" : "ignored";
    await tx.patchSubscription(held.stripeSubscriptionId, { revokedAt: at, revokedFor: why });
    // The ZIP codes opened from this billing cycle's allowance close with it (2026-12-02), as a refunded purchase's do.
    // Not for a duplicate plan (the second of two, refunded by RenoFlip itself): the plan that stands is the person's,
    // and so is what its allowance opened (the review of 2026-12-02).
    if (!held.duplicateOf) await tx.endPlanZips({ userId: held.userId, mode, from: held.periodStart, at });
    // Stopped at Stripe so it is not billed again: a task, written with this change and tried until it is done.
    if (!isEndedStatus(held.status)) await tx.addTask({ kind: "cancel_subscription", userId: held.userId, mode, stripeSubscriptionId: held.stripeSubscriptionId, paymentIntent: null, reason: why });
    return "applied";
  }
  // Neither a report RenoFlip recorded nor a plan's payment. A known customer's payment may be a report whose grant has
  // not arrived yet: kept, and applied when it does (onCheckout).
  const customer = ctx?.customer ?? eventCustomer;
  const owner = customer ? await tx.userOfCustomer(customer) : null;
  if (!owner) return "ignored";
  await disputed(owner.userId, "payment");
  if (!paymentIntent) return why === "dispute" && disputeId ? "applied" : "ignored";
  await tx.addTask({ kind: "reversal", userId: owner.userId, mode, stripeSubscriptionId: null, paymentIntent, reason: why });
  return "applied";
}

export type Handled = { outcome: "applied" | "ignored" | "duplicate" };

const SUBSCRIPTION_EVENTS = new Set(["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"]);

/**
 * Handle one verified event. Stripe is asked what it needs first (outside any transaction); then everything the event
 * changes is one transaction with the note that it was handled (store.once), so two deliveries at the same moment
 * change things once, and a failure changes nothing. The tasks at Stripe it wrote are run by the caller, after it has
 * answered (lib/api/billing.ts).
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
        return onCheckout(tx, event, mode, clock());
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
        return takeBack(tx, mode, "refund", eventAt, idOf(o.payment_intent), idOf(o.customer), ctx, null);
      case "charge.dispute.created":
        if (!o) return "ignored";
        return takeBack(tx, mode, "dispute", eventAt, idOf(o.payment_intent), ctx?.customer ?? null, ctx, str(o.id) ?? `dispute:${event.id}`);
      default:
        return "ignored";
    }
  });
  return { outcome };
}
