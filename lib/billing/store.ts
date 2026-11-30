/**
 * Where the payment records are kept: the interface the rules work against (webhook.ts, checkout.ts, tasks.ts,
 * allowance.ts), and the same thing as plain lists for tests. The app's is prisma-store.ts; the two are held to the
 * same behaviour by the tests that run against both.
 */
import { paidFor, type RunOutcome } from "../usage/limits";
import type { StripeMode, Sub } from "./rules";

export interface Purchase {
  id: string;
  userId: string;
  mode: StripeMode;
  kind: "report";
  credits: number;
  used: number;
  amountCents: number;
  status: "paid" | "refunded" | "disputed";
  stripeSessionId: string;
  stripePaymentIntentId: string | null;
  createdAt: Date;
  expiresAt: Date;
  endedAt: Date | null;
}

export type SubWrite = Omit<Sub, "id" | "revokedAt" | "revokedFor" | "lastPaymentFailedAt" | "duplicateOf">;
export type SubPatch = Partial<Pick<Sub, "periodStart" | "periodEnd" | "revokedAt" | "revokedFor" | "lastPaymentFailedAt" | "duplicateOf">>;

export type TaskKind = "cancel_subscription" | "cancel_duplicate" | "reversal";

export interface Task {
  id: string;
  kind: TaskKind;
  userId: string;
  mode: StripeMode;
  stripeSubscriptionId: string | null;
  paymentIntent: string | null;
  reason: "refund" | "dispute" | "duplicate";
  createdAt: Date;
  claimedAt: Date | null;
  attempts: number;
  lastError: string | null;
  doneAt: Date | null;
}

export type TaskWrite = Pick<Task, "kind" | "userId" | "mode" | "stripeSubscriptionId" | "paymentIntent" | "reason">;

/** What a change may read and write. Everything here happens inside one transaction (`once`, `tx`). */
export interface BillingTx {
  /** Remember whose customer this is. The first customer kept for a person and mode stays theirs. */
  linkCustomer(userId: string, mode: StripeMode, customerId: string): Promise<void>;
  userOfCustomer(customerId: string): Promise<{ userId: string; mode: StripeMode } | null>;
  purchaseBySession(sessionId: string): Promise<Purchase | null>;
  purchaseByPaymentIntent(paymentIntentId: string): Promise<Purchase | null>;
  addPurchase(p: Omit<Purchase, "id" | "used" | "endedAt">): Promise<void>;
  /** A refund or a dispute: the credits not yet used are taken back, and the purchase says why. */
  endPurchase(id: string, status: "refunded" | "disputed", at: Date): Promise<void>;
  /**
   * Hold this key until the transaction ends ("sub:<id>" for a subscription, "person:<mode>:<userId>" for one person's
   * plans): whoever changes the same thing at the same moment waits here, so reading what is kept, comparing and
   * writing are one step (the review of 2026-11-30, B1). Always a subscription's key before a person's.
   */
  lock(key: string): Promise<void>;
  subscriptionByStripeId(stripeSubscriptionId: string): Promise<Sub | null>;
  subscriptionsOfCustomer(customerId: string): Promise<Sub[]>;
  subscriptionsOf(userId: string, mode: StripeMode): Promise<Sub[]>;
  /** Insert, or replace what Stripe says of it (status, period, price). What RenoFlip itself noted (revoked, failed payment, duplicate) stays. */
  putSubscription(s: SubWrite): Promise<void>;
  patchSubscription(stripeSubscriptionId: string, patch: SubPatch): Promise<void>;
  /** Something to do at Stripe once this transaction holds. One open task of a kind per subscription or payment. */
  addTask(t: TaskWrite): Promise<void>;
  /** A full refund or dispute already seen for this payment, waiting for its purchase: taken (marked done) here. */
  takeReversal(paymentIntent: string, at: Date): Promise<"refund" | "dispute" | null>;
}

export interface EventRecord {
  id: string;
  type: string;
  mode: StripeMode;
  stripeCreated: Date;
}

export interface Attention {
  /** People with a disputed payment: buying is refused to them. */
  disputed: { userId: string; at: Date; what: string }[];
  /** Second plans of the same person, and what became of their cancel and refund. */
  duplicates: { userId: string; stripeSubscriptionId: string; duplicateOf: string; done: boolean; lastError: string | null }[];
  /** Things to do at Stripe that were tried and are not done. */
  failing: Task[];
  /** A full refund or dispute of a payment that, an hour later, is still not one RenoFlip recorded. */
  strayReversals: Task[];
}

export interface BillingStore extends BillingTx {
  /**
   * Handle an event once. Its id is written and `apply` is run in one transaction: a second delivery of the same event,
   * even one arriving at the same moment, finds the id and does nothing ("duplicate"). If `apply` throws, nothing is
   * kept, the id included, so Stripe's next try starts clean.
   */
  once(event: EventRecord, apply: (tx: BillingTx) => Promise<"applied" | "ignored">): Promise<"applied" | "ignored" | "duplicate">;
  /** A change that is not an event (what Stripe says of a plan when RenoFlip asks it): one transaction, no event row. */
  tx<T>(fn: (tx: BillingTx) => Promise<T>): Promise<T>;
  customerOf(userId: string, mode: StripeMode): Promise<string | null>;
  /** Stripe no longer has this customer: forget it, so the next purchase makes a new one. */
  forgetCustomer(userId: string, mode: StripeMode, customerId: string): Promise<void>;
  purchasesOf(userId: string, mode: StripeMode): Promise<Purchase[]>;
  /** Report credits not used, not taken back and not expired. */
  creditsLeft(q: { userId: string; mode: StripeMode; at: Date }): Promise<number>;
  /** A payment of this person was disputed (a report, or the plan): buying is refused to them. */
  hasDispute(userId: string, mode: StripeMode): Promise<boolean>;
  /**
   * See UsageStore.settle (lib/usage/limits.ts). One person's runs are settled one at a time. A run for which there is
   * neither room in the period nor a credit is taken off the usage record here, at once, so the runs settled after it
   * do not count it: of a burst at the edge of the allowance, exactly as many get in as there is room and credit for.
   */
  settle(q: { userId: string; mode: StripeMode; runId: string; at: Date; periodStart: Date; quota: number; startedSince: Date }): Promise<"quota" | "credit" | "none">;
  /** Give back the credit a run was on, if it was on one: the run ended without the AI having answered, or was turned away. */
  release(runId: string): Promise<void>;
  onCredit(q: { userId: string; since: Date }): Promise<number>;
  /** The Stripe price for this amount, if RenoFlip has made one. */
  priceFor(mode: StripeMode, kind: "plan" | "report", amountCents: number): Promise<{ stripePriceId: string; stripeProductId: string } | null>;
  productFor(mode: StripeMode, kind: "plan" | "report"): Promise<string | null>;
  /** Keep a price just made; the one already kept for this amount wins. Returns the price in force. */
  savePrice(p: { mode: StripeMode; kind: "plan" | "report"; amountCents: number; stripeProductId: string; stripePriceId: string }): Promise<string>;
  forgetPrice(stripePriceId: string): Promise<void>;
  /** The billing portal's configuration RenoFlip made at Stripe, per mode. Null forgets it. */
  portalConfig(mode: StripeMode): Promise<string | null>;
  savePortalConfig(mode: StripeMode, id: string | null): Promise<void>;
  /** Tasks to run at Stripe (reversals are not run, only matched), oldest first; one person's when `userId` is given. */
  pendingTasks(q: { userId?: string; limit: number }): Promise<Task[]>;
  /** Take a task to run it: one runner at a time; a claim older than two minutes may be taken again. */
  claimTask(id: string, at: Date): Promise<boolean>;
  finishTask(id: string, outcome: { ok: true } | { ok: false; error: string }, at: Date): Promise<void>;
  attention(mode: StripeMode, at: Date): Promise<Attention>;
}

/** One analysis run as the credits need to see it (the UsageRun rows; in tests, MemoryUsageStore's list). */
export interface RunView {
  id: string;
  userId: string;
  kind: string;
  at: Date;
  outcome: RunOutcome;
}

export const CLAIM_MS = 2 * 60_000;
export const STRAY_REVERSAL_MS = 3_600_000;

/** The store as plain lists, for tests. Same rules as the database store. */
export class MemoryBillingStore implements BillingStore {
  customers: { userId: string; mode: StripeMode; customerId: string }[] = [];
  purchases: Purchase[] = [];
  subs: Sub[] = [];
  events: (EventRecord & { outcome: string })[] = [];
  uses: { runId: string; purchaseId: string; userId: string; at: Date; returned: boolean }[] = [];
  prices: { mode: StripeMode; kind: "plan" | "report"; amountCents: number; stripeProductId: string; stripePriceId: string }[] = [];
  tasks: Task[] = [];
  portal: Partial<Record<StripeMode, string>> = {};
  private made = 0;
  /** One change at a time, as the database's transactions and locks make it. */
  private queue: Promise<unknown> = Promise.resolve();

  /** `usage`: the usage record the runs are in (MemoryUsageStore), so a run turned away for want of a credit can be taken off it. */
  constructor(private usage: { runs: RunView[] } = { runs: [] }) {}

  private snapshot() {
    return JSON.stringify([this.customers, this.purchases, this.subs, this.uses, this.tasks]);
  }
  private restore(before: string) {
    const [customers, purchases, subs, uses, tasks] = JSON.parse(before, (_key, value) => (typeof value === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) ? new Date(value) : value));
    Object.assign(this, { customers, purchases, subs, uses, tasks });
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const turn = this.queue.then(fn);
    this.queue = turn.catch(() => {});
    return turn;
  }

  async once(event: EventRecord, apply: (tx: BillingTx) => Promise<"applied" | "ignored">): Promise<"applied" | "ignored" | "duplicate"> {
    return this.serial(async () => {
      if (this.events.some((e) => e.id === event.id)) return "duplicate" as const;
      const before = this.snapshot();
      try {
        const outcome = await apply(this);
        this.events.push({ ...event, outcome });
        return outcome;
      } catch (err) {
        // Nothing of a failed handling is kept.
        this.restore(before);
        throw err;
      }
    });
  }
  async tx<T>(fn: (tx: BillingTx) => Promise<T>): Promise<T> {
    return this.serial(async () => {
      const before = this.snapshot();
      try {
        return await fn(this);
      } catch (err) {
        this.restore(before);
        throw err;
      }
    });
  }

  async linkCustomer(userId: string, mode: StripeMode, customerId: string): Promise<void> {
    if (!this.customers.some((c) => (c.userId === userId && c.mode === mode) || c.customerId === customerId)) this.customers.push({ userId, mode, customerId });
  }
  async userOfCustomer(customerId: string) {
    const c = this.customers.find((x) => x.customerId === customerId);
    return c ? { userId: c.userId, mode: c.mode } : null;
  }
  async customerOf(userId: string, mode: StripeMode) {
    return this.customers.find((c) => c.userId === userId && c.mode === mode)?.customerId ?? null;
  }
  async forgetCustomer(userId: string, mode: StripeMode, customerId: string) {
    this.customers = this.customers.filter((c) => !(c.userId === userId && c.mode === mode && c.customerId === customerId));
  }
  async purchaseBySession(sessionId: string) {
    return this.purchases.find((p) => p.stripeSessionId === sessionId) ?? null;
  }
  async purchaseByPaymentIntent(paymentIntentId: string) {
    return this.purchases.find((p) => p.stripePaymentIntentId === paymentIntentId) ?? null;
  }
  async addPurchase(p: Omit<Purchase, "id" | "used" | "endedAt">): Promise<void> {
    if (this.purchases.some((x) => x.stripeSessionId === p.stripeSessionId)) return;
    this.purchases.push({ ...p, id: `pur_${++this.made}`, used: 0, endedAt: null });
  }
  async endPurchase(id: string, status: "refunded" | "disputed", at: Date): Promise<void> {
    const p = this.purchases.find((x) => x.id === id);
    if (!p || p.status !== "paid") return;
    Object.assign(p, { status, credits: p.used, endedAt: at });
  }
  async lock(): Promise<void> {
    // The memory store runs one change at a time already.
  }
  async subscriptionByStripeId(stripeSubscriptionId: string) {
    return this.subs.find((s) => s.stripeSubscriptionId === stripeSubscriptionId) ?? null;
  }
  async subscriptionsOfCustomer(customerId: string) {
    return this.subs.filter((s) => s.stripeCustomerId === customerId);
  }
  async subscriptionsOf(userId: string, mode: StripeMode) {
    return this.subs.filter((s) => s.userId === userId && s.mode === mode);
  }
  async putSubscription(s: SubWrite): Promise<void> {
    const have = this.subs.find((x) => x.stripeSubscriptionId === s.stripeSubscriptionId);
    if (have) Object.assign(have, s);
    else this.subs.push({ ...s, id: `sub_row_${++this.made}`, revokedAt: null, revokedFor: null, lastPaymentFailedAt: null, duplicateOf: null });
  }
  async patchSubscription(stripeSubscriptionId: string, patch: SubPatch): Promise<void> {
    const have = this.subs.find((x) => x.stripeSubscriptionId === stripeSubscriptionId);
    if (have) Object.assign(have, patch);
  }
  async addTask(t: TaskWrite): Promise<void> {
    if (this.tasks.some((x) => !x.doneAt && x.kind === t.kind && x.stripeSubscriptionId === t.stripeSubscriptionId && x.paymentIntent === t.paymentIntent)) return;
    this.tasks.push({ ...t, id: `task_${++this.made}`, createdAt: new Date(), claimedAt: null, attempts: 0, lastError: null, doneAt: null });
  }
  async takeReversal(paymentIntent: string, at: Date) {
    const t = this.tasks.find((x) => x.kind === "reversal" && !x.doneAt && x.paymentIntent === paymentIntent);
    if (!t) return null;
    t.doneAt = at;
    return t.reason === "dispute" ? ("dispute" as const) : ("refund" as const);
  }
  async purchasesOf(userId: string, mode: StripeMode) {
    return this.purchases.filter((p) => p.userId === userId && p.mode === mode).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }
  private open(userId: string, mode: StripeMode, at: Date) {
    return this.purchases.filter((p) => p.userId === userId && p.mode === mode && p.status === "paid" && p.used < p.credits && p.expiresAt > at).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }
  async creditsLeft(q: { userId: string; mode: StripeMode; at: Date }) {
    return this.open(q.userId, q.mode, q.at).reduce((n, p) => n + p.credits - p.used, 0);
  }
  async hasDispute(userId: string, mode: StripeMode) {
    return this.purchases.some((p) => p.userId === userId && p.mode === mode && p.status === "disputed") || this.subs.some((s) => s.userId === userId && s.mode === mode && s.revokedFor === "dispute");
  }
  private giveBack(runId: string) {
    const use = this.uses.find((u) => u.runId === runId && !u.returned);
    if (!use) return;
    use.returned = true;
    const p = this.purchases.find((x) => x.id === use.purchaseId);
    if (p && p.used > 0) p.used -= 1;
  }
  async settle(q: { userId: string; mode: StripeMode; runId: string; at: Date; periodStart: Date; quota: number; startedSince: Date }): Promise<"quota" | "credit" | "none"> {
    const runs = this.usage.runs;
    const paid = (r: RunView) => paidFor(r.outcome.status, r.at, q.startedSince);
    // A credit whose run no longer counts as paid for (it died, or is gone) comes back first.
    for (const use of this.uses.filter((u) => u.userId === q.userId && !u.returned)) {
      const run = runs.find((r) => r.id === use.runId);
      if (!run || !paid(run)) this.giveBack(use.runId);
    }
    const held = new Set(this.uses.filter((u) => !u.returned).map((u) => u.runId));
    const own = runs.filter((r) => r.userId === q.userId && r.kind === "analyze" && r.at >= q.periodStart && paid(r) && !held.has(r.id)).length;
    if (own <= q.quota) return "quota";
    const purchase = this.open(q.userId, q.mode, q.at)[0];
    if (!purchase) {
      // Turned away: off the record at once, so the next run settled does not count it.
      this.usage.runs = runs.filter((r) => r.id !== q.runId);
      return "none";
    }
    purchase.used += 1;
    this.uses.push({ runId: q.runId, purchaseId: purchase.id, userId: q.userId, at: q.at, returned: false });
    return "credit";
  }
  async release(runId: string): Promise<void> {
    this.giveBack(runId);
  }
  async onCredit(q: { userId: string; since: Date }) {
    return this.uses.filter((u) => u.userId === q.userId && !u.returned && u.at >= q.since).length;
  }
  async priceFor(mode: StripeMode, kind: "plan" | "report", amountCents: number) {
    return this.prices.find((p) => p.mode === mode && p.kind === kind && p.amountCents === amountCents) ?? null;
  }
  async productFor(mode: StripeMode, kind: "plan" | "report") {
    return this.prices.find((p) => p.mode === mode && p.kind === kind)?.stripeProductId ?? null;
  }
  async savePrice(p: { mode: StripeMode; kind: "plan" | "report"; amountCents: number; stripeProductId: string; stripePriceId: string }) {
    const have = this.prices.find((x) => x.mode === p.mode && x.kind === p.kind && x.amountCents === p.amountCents);
    if (have) return have.stripePriceId;
    this.prices.push(p);
    return p.stripePriceId;
  }
  async forgetPrice(stripePriceId: string) {
    this.prices = this.prices.filter((p) => p.stripePriceId !== stripePriceId);
  }
  async portalConfig(mode: StripeMode) {
    return this.portal[mode] ?? null;
  }
  async savePortalConfig(mode: StripeMode, id: string | null) {
    if (id) this.portal[mode] = id;
    else delete this.portal[mode];
  }
  async pendingTasks(q: { userId?: string; limit: number }) {
    return this.tasks.filter((t) => !t.doneAt && t.kind !== "reversal" && (!q.userId || t.userId === q.userId)).slice(0, q.limit);
  }
  async claimTask(id: string, at: Date) {
    const t = this.tasks.find((x) => x.id === id && !x.doneAt && (!x.claimedAt || at.getTime() - x.claimedAt.getTime() > CLAIM_MS));
    if (!t) return false;
    t.claimedAt = at;
    return true;
  }
  async finishTask(id: string, outcome: { ok: true } | { ok: false; error: string }, at: Date) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return;
    t.attempts += 1;
    t.claimedAt = null;
    if (outcome.ok) Object.assign(t, { doneAt: at, lastError: null });
    else t.lastError = outcome.error.slice(0, 300);
  }
  async attention(mode: StripeMode, at: Date): Promise<Attention> {
    const disputed = [
      ...this.purchases.filter((p) => p.mode === mode && p.status === "disputed").map((p) => ({ userId: p.userId, at: p.endedAt ?? p.createdAt, what: "a report" })),
      ...this.subs.filter((s) => s.mode === mode && s.revokedFor === "dispute").map((s) => ({ userId: s.userId, at: s.revokedAt ?? s.eventAt, what: "the monthly plan" })),
    ];
    const duplicates = this.subs
      .filter((s) => s.mode === mode && s.duplicateOf)
      .map((s) => {
        const task = this.tasks.find((t) => t.kind === "cancel_duplicate" && t.stripeSubscriptionId === s.stripeSubscriptionId);
        return { userId: s.userId, stripeSubscriptionId: s.stripeSubscriptionId, duplicateOf: s.duplicateOf as string, done: Boolean(task?.doneAt), lastError: task?.lastError ?? null };
      });
    return {
      disputed,
      duplicates,
      failing: this.tasks.filter((t) => t.mode === mode && !t.doneAt && t.kind !== "reversal" && t.attempts > 0),
      strayReversals: this.tasks.filter((t) => t.mode === mode && !t.doneAt && t.kind === "reversal" && at.getTime() - t.createdAt.getTime() > STRAY_REVERSAL_MS),
    };
  }
}
