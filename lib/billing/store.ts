/**
 * Where the payment records are kept: the interface the rules work against (webhook.ts, checkout.ts, allowance.ts),
 * and the same thing as plain lists for tests. The app's is prisma-store.ts; the two are held to the same behaviour by
 * the tests that run against both.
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

export type SubWrite = Omit<Sub, "id" | "revokedAt" | "revokedFor" | "lastPaymentFailedAt">;

/** What an event's handling may read and write. Everything here happens inside the one transaction of `once`. */
export interface BillingTx {
  /** Remember whose customer this is. The first customer kept for a person and mode stays theirs. */
  linkCustomer(userId: string, mode: StripeMode, customerId: string): Promise<void>;
  userOfCustomer(customerId: string): Promise<{ userId: string; mode: StripeMode } | null>;
  purchaseBySession(sessionId: string): Promise<Purchase | null>;
  purchaseByPaymentIntent(paymentIntentId: string): Promise<Purchase | null>;
  addPurchase(p: Omit<Purchase, "id" | "used" | "endedAt">): Promise<void>;
  /** A refund or a dispute: the credits not yet used are taken back, and the purchase says why. */
  endPurchase(id: string, status: "refunded" | "disputed", at: Date): Promise<void>;
  subscriptionByStripeId(stripeSubscriptionId: string): Promise<Sub | null>;
  subscriptionsOfCustomer(customerId: string): Promise<Sub[]>;
  /** Insert, or replace what Stripe says of it (status, period, price). What RenoFlip itself noted (revoked, failed payment) stays. */
  putSubscription(s: SubWrite): Promise<void>;
  patchSubscription(stripeSubscriptionId: string, patch: Partial<Pick<Sub, "periodStart" | "periodEnd" | "revokedAt" | "revokedFor" | "lastPaymentFailedAt">>): Promise<void>;
}

export interface EventRecord {
  id: string;
  type: string;
  mode: StripeMode;
  stripeCreated: Date;
}

export interface BillingStore extends BillingTx {
  /**
   * Handle an event once. Its id is written and `apply` is run in one transaction: a second delivery of the same event,
   * even one arriving at the same moment, finds the id and does nothing ("duplicate"). If `apply` throws, nothing is
   * kept, the id included, so Stripe's next try starts clean.
   */
  once(event: EventRecord, apply: (tx: BillingTx) => Promise<"applied" | "ignored">): Promise<"applied" | "ignored" | "duplicate">;
  customerOf(userId: string, mode: StripeMode): Promise<string | null>;
  subscriptionsOf(userId: string, mode: StripeMode): Promise<Sub[]>;
  purchasesOf(userId: string, mode: StripeMode): Promise<Purchase[]>;
  /** Report credits not used, not taken back and not expired. */
  creditsLeft(q: { userId: string; mode: StripeMode; at: Date }): Promise<number>;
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
}

/** One analysis run as the credits need to see it (the UsageRun rows; in tests, MemoryUsageStore's list). */
export interface RunView {
  id: string;
  userId: string;
  kind: string;
  at: Date;
  outcome: RunOutcome;
}

/** The store as plain lists, for tests. Same rules as the database store. */
export class MemoryBillingStore implements BillingStore {
  customers: { userId: string; mode: StripeMode; customerId: string }[] = [];
  purchases: Purchase[] = [];
  subs: Sub[] = [];
  events: (EventRecord & { outcome: string })[] = [];
  uses: { runId: string; purchaseId: string; userId: string; at: Date; returned: boolean }[] = [];
  prices: { mode: StripeMode; kind: "plan" | "report"; amountCents: number; stripeProductId: string; stripePriceId: string }[] = [];
  private made = 0;
  /** One event at a time, as the database's transaction and unique id make it. */
  private queue: Promise<unknown> = Promise.resolve();

  /** `usage`: the usage record the runs are in (MemoryUsageStore), so a run turned away for want of a credit can be taken off it. */
  constructor(private usage: { runs: RunView[] } = { runs: [] }) {}

  async once(event: EventRecord, apply: (tx: BillingTx) => Promise<"applied" | "ignored">): Promise<"applied" | "ignored" | "duplicate"> {
    const turn = this.queue.then(async () => {
      if (this.events.some((e) => e.id === event.id)) return "duplicate" as const;
      const before = JSON.stringify([this.customers, this.purchases, this.subs, this.uses]);
      try {
        const outcome = await apply(this);
        this.events.push({ ...event, outcome });
        return outcome;
      } catch (err) {
        // Nothing of a failed handling is kept.
        const [customers, purchases, subs, uses] = JSON.parse(before, (key, value) => (typeof value === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) ? new Date(value) : value));
        Object.assign(this, { customers, purchases, subs, uses });
        throw err;
      }
    });
    this.queue = turn.catch(() => {});
    return turn;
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
    else this.subs.push({ ...s, id: `sub_row_${++this.made}`, revokedAt: null, revokedFor: null, lastPaymentFailedAt: null });
  }
  async patchSubscription(stripeSubscriptionId: string, patch: Partial<Pick<Sub, "periodStart" | "periodEnd" | "revokedAt" | "revokedFor" | "lastPaymentFailedAt">>): Promise<void> {
    const have = this.subs.find((x) => x.stripeSubscriptionId === stripeSubscriptionId);
    if (have) Object.assign(have, patch);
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
}
