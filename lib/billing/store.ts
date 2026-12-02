/**
 * Where the payment records are kept: the interface the rules work against (webhook.ts, checkout.ts, tasks.ts,
 * allowance.ts), and the same thing as plain lists for tests. The app's is prisma-store.ts; the two are held to the
 * same behaviour by the tests that run against both.
 */
import { countsToward, type RunOutcome } from "../usage/limits";
import type { SoldKind, StripeMode, Sub } from "./rules";
import { checksAllowed, passOpen, passPeriod, planZipsUsed, pulledForward, type CheckPlace, type ZipCheck, type ZipPass } from "./zip-pass";

export interface Purchase {
  id: string;
  userId: string;
  mode: StripeMode;
  /**
   * "report": a single listing analysis (`credits` full analyses, used one by one). "zip": ZIP codes opened in Find
   * deals (zip-pass.ts): `credits` of them, all used at once by the passes it paid for. Only "report" is ever counted
   * as analyses (creditsLeft, settle).
   */
  kind: "report" | "zip";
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

/** What Stripe says of a subscription (status, month, price, when it was made): replaced on every newer word. */
export type SubWrite = Omit<Sub, "id" | "revokedAt" | "revokedFor" | "paymentFailedAt" | "duplicateOf" | "paidPeriodStart" | "paidThrough">;
/** What RenoFlip itself notes of a subscription. */
export type SubPatch = Partial<Pick<Sub, "periodStart" | "periodEnd" | "revokedAt" | "revokedFor" | "paymentFailedAt" | "duplicateOf" | "paidPeriodStart" | "paidThrough">>;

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
  /** Not tried again before this (it failed: the wait grows with each try). Null: now. */
  nextTryAt: Date | null;
  /** Tried as often as it is tried (tasks.ts MAX_ATTEMPTS) and still failing: only an admin's "Try again now" runs it. */
  gaveUpAt: Date | null;
  doneAt: Date | null;
}

export type TaskWrite = Pick<Task, "kind" | "userId" | "mode" | "stripeSubscriptionId" | "paymentIntent" | "reason">;

/** The one open task of a kind for a subscription or a payment: a second add of the same is the same task. */
export const taskKey = (t: Pick<Task, "kind" | "mode" | "stripeSubscriptionId" | "paymentIntent">) => `${t.mode}:${t.kind}:${t.kind === "reversal" ? t.paymentIntent : t.stripeSubscriptionId}`;

/**
 * A disputed payment of a person (the re-check of 2026-11-30): kept as its own record, so nothing that happens to the
 * plan afterwards (a refund, a renewal) can clear it. While one is open the person may not buy; only an admin clears
 * it (Admin → Payments, "Clear dispute"), and the record stays, with who cleared it and when.
 */
export interface Dispute {
  id: string;
  userId: string;
  mode: StripeMode;
  /** Stripe's id of the dispute (one record per dispute, however often its event arrives). */
  stripeDisputeId: string;
  paymentIntent: string | null;
  what: "report" | "zip" | "plan" | "payment";
  at: Date;
  clearedAt: Date | null;
  clearedBy: string | null;
}

export type DisputeWrite = Pick<Dispute, "userId" | "mode" | "stripeDisputeId" | "paymentIntent" | "what" | "at">;

/** How a task's try ended: done, or failed with when to try next (null: given up). */
export type TaskOutcome = { ok: true } | { ok: false; error: string; nextTryAt: Date | null };

/** What a change may read and write. Everything here happens inside one transaction (`once`, `tx`). */
export interface BillingTx {
  /** Remember whose customer this is. The first customer kept for a person and mode stays theirs. */
  linkCustomer(userId: string, mode: StripeMode, customerId: string): Promise<void>;
  userOfCustomer(customerId: string): Promise<{ userId: string; mode: StripeMode } | null>;
  purchaseBySession(sessionId: string): Promise<Purchase | null>;
  purchaseByPaymentIntent(paymentIntentId: string): Promise<Purchase | null>;
  addPurchase(p: Omit<Purchase, "id" | "used" | "endedAt"> & { used?: number }): Promise<void>;
  /** Every ZIP code ever opened to this person (zip-pass.ts), oldest first. */
  zipPassesOf(userId: string): Promise<ZipPass[]>;
  /** A ZIP code a purchase paid for. The same purchase's same ZIP code is kept once. */
  addZipPass(p: Omit<ZipPass, "id">): Promise<void>;
  /**
   * A refund or a dispute of the purchase: its ZIP codes close. Passes of the same person and ZIP code that were to
   * follow them are pulled forward (zip-pass.ts pulledForward), so a payment that stands is never left a week away.
   */
  endZipPasses(purchaseId: string, at: Date): Promise<void>;
  /**
   * The plan's billing cycle taken back (its payment refunded in full, or disputed): the ZIP codes opened from that
   * cycle's allowance close with it, as a refunded purchase's do. Bought ones and the free one are not touched.
   */
  endPlanZips(q: { userId: string; mode: StripeMode; from: Date; at: Date }): Promise<void>;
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
  /** Something to do at Stripe once this transaction holds. One open task of a kind per subscription or payment, kept so by the database itself (taskKey), however many add it at once. */
  addTask(t: TaskWrite): Promise<void>;
  /** A disputed payment: one record per dispute. */
  addDispute(d: DisputeWrite): Promise<void>;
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
  /** Disputes not cleared (buying is refused to these people), newest first. */
  disputed: Dispute[];
  /** Disputes an admin cleared, newest first: the history. */
  cleared: Dispute[];
  /** Second plans of the same person, and what became of their cancel and refund. */
  duplicates: { userId: string; stripeSubscriptionId: string; duplicateOf: string; done: boolean; lastError: string | null }[];
  /** Things to do at Stripe in this mode that were tried, are not done, and are still being tried. */
  failing: Task[];
  /** Things to do at Stripe that were given up on, in EITHER mode: they need a person. */
  gaveUp: Task[];
  /** Things to do at Stripe written in the other mode: they can be done only with that mode's key. */
  otherMode: Task[];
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
  /**
   * The account's free ZIP code, used on this one: the pass, open for its days from `at`. Null when the free one was
   * used before on another ZIP code, or on this one and has run out. One per account, however many ask at once.
   */
  takeFreeZip(q: { userId: string; zip: string; at: Date; mode: StripeMode | null }): Promise<ZipPass | null>;
  /**
   * ZIP codes opened from the monthly plan's allowance (2026-12-02: `allowance` of them in each billing cycle, counted
   * from `periodStart`): one pass each, open for its days from `at`, as many as the allowance still has room for, in
   * the order given. One person's are taken one at a time, however many requests arrive together.
   */
  takePlanZips(q: { userId: string; mode: StripeMode; zips: string[]; at: Date; periodStart: Date; allowance: number }): Promise<ZipPass[]>;
  /**
   * A free or an included ZIP code given back: the search it was taken for read nothing of it (the lookups ran out, the
   * provider did not answer). Never a bought one, and only one never searched: it is the person's to use again.
   */
  returnFreeZip(q: { userId: string; passId: string }): Promise<void>;
  /** Every home the person has checked closer (or has a check running for), by ZIP code pass. */
  zipChecksOf(userId: string): Promise<ZipCheck[]>;
  /**
   * Before a closer look (Check homes): which of these homes may go ahead, by what each one's open ZIP code still
   * allows (`perPass` homes a pass; a home already checked on it is free), and a place reserved for each new one. One
   * person's are reserved one at a time, so two presses at once never check more than the pass allows.
   */
  reserveZipChecks(q: { userId: string; mode: StripeMode | null; at: Date; homes: { id: string; zip: string | null }[]; perPass: number }): Promise<{ allowed: string[]; refused: string[]; /** Each home allowed, with the pass it counts on; `own`: its place was reserved just now, by this request. */ places: CheckPlace[]; zips: { zip: string; used: number; of: number }[] }>;
  /**
   * After it: a home whose check gave a result holds its place for good (written even where the reservation it went
   * ahead on is gone: another look at the same home failed first); `failed`: the reservations to give back, the
   * caller's own only (the review of 2026-12-02: never another request's, by the home's id alone).
   */
  finishZipChecks(q: { userId: string; at: Date; done: { id: string; passId: string; zip: string }[]; failed: { id: string; passId: string }[] }): Promise<void>;
  /** These ZIP codes were searched and their homes read: each pass of the person's open on one now says so, once. */
  markZipsSearched(q: { userId: string; zips: string[]; at: Date; mode: StripeMode | null }): Promise<void>;
  /** A search of these ZIP codes could not read their homes: each pass of the person's open on one now says when (the last time). */
  markZipsFailed(q: { userId: string; zips: string[]; at: Date; mode: StripeMode | null }): Promise<void>;
  /** Report credits not used, not taken back and not expired. */
  creditsLeft(q: { userId: string; mode: StripeMode; at: Date }): Promise<number>;
  /** A payment of this person was disputed and no admin has cleared it: buying is refused to them. */
  hasDispute(userId: string, mode: StripeMode): Promise<boolean>;
  /** An admin settled it: this person's open disputes are cleared (kept, with who and when). How many were open. */
  clearDisputes(userId: string, mode: StripeMode, by: string, at: Date): Promise<number>;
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
  priceFor(mode: StripeMode, kind: SoldKind, amountCents: number): Promise<{ stripePriceId: string; stripeProductId: string } | null>;
  productFor(mode: StripeMode, kind: SoldKind): Promise<string | null>;
  /** Keep a price just made; the one already kept for this amount wins. Returns the price in force. */
  savePrice(p: { mode: StripeMode; kind: SoldKind; amountCents: number; stripeProductId: string; stripePriceId: string }): Promise<string>;
  forgetPrice(stripePriceId: string): Promise<void>;
  /** The billing portal's configuration RenoFlip made at Stripe, per mode. Null forgets it. */
  portalConfig(mode: StripeMode): Promise<string | null>;
  savePortalConfig(mode: StripeMode, id: string | null): Promise<void>;
  /**
   * Tasks to run at Stripe in this mode (reversals are not run, only matched), oldest first: the ones due now and not
   * given up on; with `force` (an admin's "Try again now"), every open one of the mode.
   */
  pendingTasks(q: { mode: StripeMode; limit: number; now: Date; force?: boolean }): Promise<Task[]>;
  /** Take a task to run it, in one atomic step: one runner at a time; a claim older than two minutes may be taken again. Never one not due or given up on, unless `force`. */
  claimTask(id: string, at: Date, force?: boolean): Promise<boolean>;
  finishTask(id: string, outcome: TaskOutcome, at: Date): Promise<void>;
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
  zipPasses: ZipPass[] = [];
  zipChecks: ZipCheck[] = [];
  subs: Sub[] = [];
  events: (EventRecord & { outcome: string })[] = [];
  uses: { runId: string; purchaseId: string; userId: string; at: Date; returned: boolean }[] = [];
  prices: { mode: StripeMode; kind: SoldKind; amountCents: number; stripeProductId: string; stripePriceId: string }[] = [];
  tasks: Task[] = [];
  disputes: Dispute[] = [];
  portal: Partial<Record<StripeMode, string>> = {};
  private made = 0;
  /** One change at a time, as the database's transactions and locks make it. */
  private queue: Promise<unknown> = Promise.resolve();

  /** `usage`: the usage record the runs are in (MemoryUsageStore), so a run turned away for want of a credit can be taken off it. */
  constructor(private usage: { runs: RunView[] } = { runs: [] }) {}

  private snapshot() {
    return JSON.stringify([this.customers, this.purchases, this.subs, this.uses, this.tasks, this.disputes, this.zipPasses, this.zipChecks]);
  }
  private restore(before: string) {
    const [customers, purchases, subs, uses, tasks, disputes, zipPasses, zipChecks] = JSON.parse(before, (_key, value) => (typeof value === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) ? new Date(value) : value));
    Object.assign(this, { customers, purchases, subs, uses, tasks, disputes, zipPasses, zipChecks });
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
  async addPurchase(p: Omit<Purchase, "id" | "used" | "endedAt"> & { used?: number }): Promise<void> {
    if (this.purchases.some((x) => x.stripeSessionId === p.stripeSessionId)) return;
    this.purchases.push({ ...p, id: `pur_${++this.made}`, used: p.used ?? 0, endedAt: null });
  }
  async zipPassesOf(userId: string) {
    return this.zipPasses.filter((p) => p.userId === userId).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  }
  async addZipPass(p: Omit<ZipPass, "id">): Promise<void> {
    if (p.purchaseId && this.zipPasses.some((x) => x.purchaseId === p.purchaseId && x.zip === p.zip)) return;
    this.zipPasses.push({ ...p, id: `zip_${++this.made}` });
  }
  async endPlanZips(q: { userId: string; mode: StripeMode; from: Date; at: Date }): Promise<void> {
    const ended = this.zipPasses.filter((p) => p.userId === q.userId && p.source === "plan" && p.mode === q.mode && !p.endedAt && p.startsAt.getTime() >= q.from.getTime());
    for (const p of ended) p.endedAt = q.at;
    for (const e of ended) {
      const theirs = this.zipPasses.filter((p) => p.userId === e.userId);
      for (const m of pulledForward(theirs, e.zip, q.at, q.mode)) Object.assign(this.zipPasses.find((p) => p.id === m.id)!, { startsAt: m.startsAt, until: m.until });
    }
  }
  async endZipPasses(purchaseId: string, at: Date): Promise<void> {
    const ended = this.zipPasses.filter((p) => p.purchaseId === purchaseId && !p.endedAt);
    for (const p of ended) p.endedAt = at;
    for (const e of ended) {
      const theirs = this.zipPasses.filter((p) => p.userId === e.userId);
      for (const m of pulledForward(theirs, e.zip, at, e.mode === "free" ? null : e.mode)) Object.assign(this.zipPasses.find((p) => p.id === m.id)!, { startsAt: m.startsAt, until: m.until });
    }
  }
  async returnFreeZip(q: { userId: string; passId: string }): Promise<void> {
    this.zipPasses = this.zipPasses.filter((p) => !(p.id === q.passId && p.userId === q.userId && p.source !== "purchase" && !p.searchedAt));
  }
  takePlanZips(q: { userId: string; mode: StripeMode; zips: string[]; at: Date; periodStart: Date; allowance: number }): Promise<ZipPass[]> {
    return this.serial(async () => {
      const made: ZipPass[] = [];
      for (const zip of q.zips) {
        const mine = this.zipPasses.filter((p) => p.userId === q.userId);
        if (planZipsUsed(mine, q.periodStart, q.mode) >= q.allowance) break;
        // One already open to them needs none of the plan's.
        if (mine.some((p) => p.zip === zip && passOpen(p, q.at, q.mode))) continue;
        const pass: ZipPass = { id: `zip_${++this.made}`, userId: q.userId, mode: q.mode, zip, source: "plan", purchaseId: null, endedAt: null, searchedAt: null, failedAt: null, ...passPeriod(mine, zip, q.at, q.mode) };
        this.zipPasses.push(pass);
        made.push(pass);
      }
      return made;
    });
  }
  async zipChecksOf(userId: string) {
    return this.zipChecks.filter((c) => c.userId === userId);
  }
  reserveZipChecks(q: { userId: string; mode: StripeMode | null; at: Date; homes: { id: string; zip: string | null }[]; perPass: number }) {
    return this.serial(async () => {
      const passes = this.zipPasses.filter((p) => p.userId === q.userId);
      const found = checksAllowed({ homes: q.homes, passes, checks: this.zipChecks.filter((c) => c.userId === q.userId), at: q.at, mode: q.mode, perPass: q.perPass });
      for (const r of found.reserve) {
        // A reservation that ran out is the same home's row: taken up again.
        const old = this.zipChecks.find((c) => c.passId === r.passId && c.listingId === r.listingId);
        if (old) Object.assign(old, { status: "reserved", at: q.at });
        else this.zipChecks.push({ id: `chk_${++this.made}`, passId: r.passId, userId: q.userId, zip: r.zip, listingId: r.listingId, status: "reserved", at: q.at });
      }
      return { allowed: found.allowed, refused: found.refused, places: found.places, zips: found.zips };
    });
  }
  finishZipChecks(q: { userId: string; at: Date; done: { id: string; passId: string; zip: string }[]; failed: { id: string; passId: string }[] }): Promise<void> {
    return this.serial(async () => {
      for (const d of q.done) {
        const row = this.zipChecks.find((c) => c.passId === d.passId && c.listingId === d.id);
        if (row) Object.assign(row, { status: "done", at: q.at });
        else this.zipChecks.push({ id: `chk_${++this.made}`, passId: d.passId, userId: q.userId, zip: d.zip, listingId: d.id, status: "done", at: q.at });
      }
      this.zipChecks = this.zipChecks.filter((c) => !(c.userId === q.userId && c.status === "reserved" && q.failed.some((f) => f.passId === c.passId && f.id === c.listingId)));
    });
  }
  async markZipsSearched(q: { userId: string; zips: string[]; at: Date; mode: StripeMode | null }): Promise<void> {
    for (const p of this.zipPasses) if (p.userId === q.userId && q.zips.includes(p.zip) && !p.searchedAt && passOpen(p, q.at, q.mode)) p.searchedAt = q.at;
  }
  async markZipsFailed(q: { userId: string; zips: string[]; at: Date; mode: StripeMode | null }): Promise<void> {
    for (const p of this.zipPasses) if (p.userId === q.userId && q.zips.includes(p.zip) && passOpen(p, q.at, q.mode)) p.failedAt = q.at;
  }
  takeFreeZip(q: { userId: string; zip: string; at: Date; mode: StripeMode | null }): Promise<ZipPass | null> {
    return this.serial(async () => {
      const had = this.zipPasses.find((p) => p.userId === q.userId && p.source === "free");
      if (had) return had.zip === q.zip && passOpen(had, q.at, q.mode) ? had : null;
      const made: ZipPass = { id: `zip_${++this.made}`, userId: q.userId, mode: "free", zip: q.zip, source: "free", purchaseId: null, endedAt: null, searchedAt: null, failedAt: null, ...passPeriod(this.zipPasses.filter((p) => p.userId === q.userId), q.zip, q.at, q.mode) };
      this.zipPasses.push(made);
      return made;
    });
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
    else this.subs.push({ ...s, id: `sub_row_${++this.made}`, revokedAt: null, revokedFor: null, paymentFailedAt: null, duplicateOf: null, paidPeriodStart: null, paidThrough: null });
  }
  async patchSubscription(stripeSubscriptionId: string, patch: SubPatch): Promise<void> {
    const have = this.subs.find((x) => x.stripeSubscriptionId === stripeSubscriptionId);
    if (have) Object.assign(have, patch);
  }
  async addTask(t: TaskWrite): Promise<void> {
    if (this.tasks.some((x) => !x.doneAt && taskKey(x) === taskKey(t))) return;
    this.tasks.push({ ...t, id: `task_${++this.made}`, createdAt: new Date(), claimedAt: null, attempts: 0, lastError: null, nextTryAt: null, gaveUpAt: null, doneAt: null });
  }
  async addDispute(d: DisputeWrite): Promise<void> {
    if (this.disputes.some((x) => x.stripeDisputeId === d.stripeDisputeId)) return;
    this.disputes.push({ ...d, id: `dispute_${++this.made}`, clearedAt: null, clearedBy: null });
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
    // Single listing analyses only: a ZIP-code purchase is never an analysis credit.
    return this.purchases.filter((p) => p.kind === "report" && p.userId === userId && p.mode === mode && p.status === "paid" && p.used < p.credits && p.expiresAt > at).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }
  async creditsLeft(q: { userId: string; mode: StripeMode; at: Date }) {
    return this.open(q.userId, q.mode, q.at).reduce((n, p) => n + p.credits - p.used, 0);
  }
  async hasDispute(userId: string, mode: StripeMode) {
    return this.disputes.some((d) => d.userId === userId && d.mode === mode && !d.clearedAt);
  }
  async clearDisputes(userId: string, mode: StripeMode, by: string, at: Date) {
    const open = this.disputes.filter((d) => d.userId === userId && d.mode === mode && !d.clearedAt);
    for (const d of open) Object.assign(d, { clearedAt: at, clearedBy: by });
    return open.length;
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
    const paid = (r: RunView) => countsToward(r.outcome.status, r.at, q.startedSince);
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
  async priceFor(mode: StripeMode, kind: SoldKind, amountCents: number) {
    return this.prices.find((p) => p.mode === mode && p.kind === kind && p.amountCents === amountCents) ?? null;
  }
  async productFor(mode: StripeMode, kind: SoldKind) {
    return this.prices.find((p) => p.mode === mode && p.kind === kind)?.stripeProductId ?? null;
  }
  async savePrice(p: { mode: StripeMode; kind: SoldKind; amountCents: number; stripeProductId: string; stripePriceId: string }) {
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
  private due(t: Task, at: Date, force = false) {
    return !t.doneAt && t.kind !== "reversal" && (force || (!t.gaveUpAt && (!t.nextTryAt || t.nextTryAt.getTime() <= at.getTime())));
  }
  async pendingTasks(q: { mode: StripeMode; limit: number; now: Date; force?: boolean }) {
    return this.tasks
      .filter((t) => t.mode === q.mode && this.due(t, q.now, q.force))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, q.limit);
  }
  async claimTask(id: string, at: Date, force = false) {
    const t = this.tasks.find((x) => x.id === id && this.due(x, at, force) && (!x.claimedAt || at.getTime() - x.claimedAt.getTime() > CLAIM_MS));
    if (!t) return false;
    t.claimedAt = at;
    return true;
  }
  async finishTask(id: string, outcome: TaskOutcome, at: Date) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return;
    t.attempts += 1;
    t.claimedAt = null;
    if (outcome.ok) Object.assign(t, { doneAt: at, lastError: null, nextTryAt: null, gaveUpAt: null });
    else Object.assign(t, { lastError: outcome.error.slice(0, 300), nextTryAt: outcome.nextTryAt, gaveUpAt: outcome.nextTryAt ? null : (t.gaveUpAt ?? at) });
  }
  async attention(mode: StripeMode, at: Date): Promise<Attention> {
    const newest = (a: Dispute, b: Dispute) => b.at.getTime() - a.at.getTime();
    const disputed = this.disputes.filter((d) => d.mode === mode && !d.clearedAt).sort(newest);
    const cleared = this.disputes.filter((d) => d.mode === mode && d.clearedAt).sort(newest);
    const duplicates = this.subs
      .filter((s) => s.mode === mode && s.duplicateOf)
      .map((s) => {
        const task = this.tasks.find((t) => t.kind === "cancel_duplicate" && t.stripeSubscriptionId === s.stripeSubscriptionId);
        return { userId: s.userId, stripeSubscriptionId: s.stripeSubscriptionId, duplicateOf: s.duplicateOf as string, done: Boolean(task?.doneAt), lastError: task?.lastError ?? null };
      });
    const open = (t: Task) => !t.doneAt && t.kind !== "reversal";
    return {
      disputed,
      cleared,
      duplicates,
      failing: this.tasks.filter((t) => t.mode === mode && open(t) && !t.gaveUpAt && t.attempts > 0),
      gaveUp: this.tasks.filter((t) => open(t) && t.gaveUpAt),
      otherMode: this.tasks.filter((t) => t.mode !== mode && open(t) && !t.gaveUpAt),
      strayReversals: this.tasks.filter((t) => t.mode === mode && !t.doneAt && t.kind === "reversal" && at.getTime() - t.createdAt.getTime() > STRAY_REVERSAL_MS),
    };
  }
}
