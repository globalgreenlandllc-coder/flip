/**
 * Admin → Users & money: the reading (lib/admin/money.ts has the rules). From Stripe, with the project's own key: the
 * payments of RenoFlip's own customers (charges, each with its balance transaction, which holds Stripe's fee and
 * whether the money has reached the balance), the balance, and the last payouts to the bank. From the sign-in service: the accounts. From RenoFlip's own
 * records: whose each payment is and what it bought, the monthly plans paid now, and what each account did (its runs
 * and how each ended, its deals, its ZIP codes, its messages).
 *
 * Read only: nothing is created or changed at Stripe or in the database. Every call here can fail (Stripe down, a key
 * taken away); the page catches each and says which part could not be read.
 */
import { db } from "@/lib/db";
import { periodPaid, subscriptionActive, type StripeMode } from "@/lib/billing/rules";
import { missing, stripeClient, type StripeConfig } from "@/lib/billing/stripe";
import { clerkClient } from "@clerk/nextjs/server";
import { RUN_IN_FLIGHT_MS, balanceOf, didOf, disputeOutcome, paymentFromCharge, payoutFrom, type Account, type Did, type Payment, type Payout, type PlanNow, type PurchaseSeen, type Records, type Run } from "./money";
import { adminEmails, isAdmin } from "./access";
import { ASKING_WHYS } from "@/lib/usage/why";

/** The most payments the page reads in all; past it the page says some are missing. */
export const PAYMENTS_MAX = 2_000;
/** The most customers whose payments are read (the newest); past it the page says so. */
export const CUSTOMERS_MAX = 300;
/** How many customers Stripe is asked about at once. */
const AT_ONCE = 10;
/** How long the payments may take to read in all: well inside the page's own time, so the page can say what is missing. */
const READ_BUDGET_MS = 35_000;
/** The payouts shown. */
export const PAYOUTS_SHOWN = 8;
/** The kinds of run that are analyses (a picture drawn is a run of its own kind, and is not listed among them). */
const ANALYSIS_KINDS = ["analyze", "quick"] as const;

/**
 * RenoFlip's own Stripe customers in this mode, newest first: Stripe's id → the account. One is made when a person
 * first starts a checkout, so not everyone here has paid.
 */
export async function readCustomers(mode: StripeMode): Promise<{ customers: Map<string, string>; more: boolean }> {
  const rows = await db.billingCustomer.findMany({ where: { mode }, orderBy: { createdAt: "desc" }, take: CUSTOMERS_MAX + 1, select: { userId: true, stripeCustomerId: true } });
  return { customers: new Map(rows.slice(0, CUSTOMERS_MAX).map((c) => [c.stripeCustomerId, c.userId])), more: rows.length > CUSTOMERS_MAX };
}

/** What reading the payments gave, and what it could not give. */
export interface PaymentsRead {
  payments: Payment[];
  otherCurrency: number;
  /** There were more payments than are read, or the time for reading them ran out: some are missing. */
  cut: boolean;
  /** Customers Stripe no longer has (their record here outlived them): nothing to read, nothing missing. */
  gone: number;
  /** Customers whose payments could not be read just now: the numbers are short of theirs. */
  unread: number;
}

/**
 * Every payment of these customers, as Stripe has them. Asked customer by customer (a few at once), not as the whole
 * account's list: the Stripe account may hold payments that are not RenoFlip's, and those are never read.
 *
 * One customer that cannot be read does not lose the rest: a customer Stripe no longer has is counted as gone, any
 * other failure as unread, and both are said on the page. Only when nothing at all could be read (Stripe not
 * answering) does this throw, and the page then says the money could not be read.
 *
 * A disputed payment's outcome is asked for too (there are few), so that a dispute that was won is not shown as money
 * lost; while it cannot be asked, the payment is shown as still disputed.
 */
export async function readPayments(config: StripeConfig, customerIds: readonly string[]): Promise<PaymentsRead> {
  const stripe = stripeClient(config);
  const started = Date.now();
  const out: PaymentsRead = { payments: [], otherCurrency: 0, cut: false, gone: 0, unread: 0 };
  let lastError: unknown = null;
  const one = async (customer: string) => {
    try {
      // The library asks for the next hundred by itself as the list is walked.
      for await (const charge of stripe.charges.list({ customer, limit: 100, expand: ["data.balance_transaction"] })) {
        if (out.payments.length >= PAYMENTS_MAX) {
          out.cut = true;
          return;
        }
        const read = paymentFromCharge(charge);
        if (read.payment) out.payments.push(read.payment);
        else if (read.otherCurrency) out.otherCurrency++;
      }
    } catch (err) {
      if (missing(err, "customer")) out.gone++;
      else {
        out.unread++;
        lastError = err;
      }
    }
  };
  for (let i = 0; i < customerIds.length && !out.cut; i += AT_ONCE) {
    if (Date.now() - started > READ_BUDGET_MS) {
      out.cut = true;
      out.unread += customerIds.length - i;
      break;
    }
    await Promise.all(customerIds.slice(i, i + AT_ONCE).map(one));
  }
  // Nothing could be read at all: Stripe is not answering.
  if (customerIds.length > 0 && out.unread === customerIds.length) throw lastError ?? new Error("Stripe could not be read");
  await Promise.all(
    out.payments
      .filter((p) => p.dispute !== null)
      .slice(0, 50)
      .map(async (p) => {
        try {
          const disputes = await stripe.disputes.list({ charge: p.id, limit: 5 });
          const newest = [...disputes.data].sort((a, b) => b.created - a.created)[0];
          if (newest) p.dispute = disputeOutcome(newest.status);
        } catch {
          // Not known just now: it stays "open", which is what the charge itself says.
        }
      }),
  );
  return out;
}

/** The Stripe balance in US dollars: what can be paid out to the bank, and what is still on its way to the balance. */
export async function readBalance(config: StripeConfig): Promise<{ available: number; pending: number } | null> {
  return balanceOf(await stripeClient(config).balance.retrieve());
}

/** The newest payouts from Stripe to the bank. */
export async function readPayouts(config: StripeConfig): Promise<Payout[]> {
  const res = await stripeClient(config).payouts.list({ limit: PAYOUTS_SHOWN });
  return res.data.map(payoutFrom).filter((p): p is Payout => p !== null);
}

/** What RenoFlip's own records say of these payments: whose each is (the customers already read), and what each bought. */
export async function readRecords(mode: StripeMode, customers: ReadonlyMap<string, string>, payments: readonly Payment[], ownIds: ReadonlySet<string>): Promise<Records> {
  const customerIds = [...new Set(payments.map((p) => p.customer).filter((c): c is string => c !== null))];
  const intents = [...new Set(payments.map((p) => p.paymentIntent).filter((c): c is string => c !== null))];
  const [purchases, plans] = await Promise.all([
    intents.length ? db.billingPurchase.findMany({ where: { mode, stripePaymentIntentId: { in: intents } }, select: { stripePaymentIntentId: true, kind: true, credits: true } }) : [],
    customerIds.length ? db.billingSubscription.findMany({ where: { mode, stripeCustomerId: { in: customerIds } }, select: { stripeCustomerId: true } }) : [],
  ]);
  return {
    customers,
    purchases: new Map(purchases.filter((p) => p.stripePaymentIntentId).map((p) => [p.stripePaymentIntentId as string, { kind: p.kind, credits: p.credits } satisfies PurchaseSeen])),
    planCustomers: new Set(plans.map((s) => s.stripeCustomerId)),
    ownIds,
  };
}

/**
 * The monthly plans that are paid for now (as Admin → Sign-ups counts "paying": active, giving the plan, the month it
 * is in paid; not a trial given by hand, not a renewal that failed), each with what it pays a month and whether it is
 * set to stop at the end of that month.
 */
export async function readPlansNow(mode: StripeMode, now: Date): Promise<PlanNow[]> {
  const subs = await db.billingSubscription.findMany({
    where: { mode, status: "active", duplicateOf: null },
    select: { userId: true, priceCents: true, status: true, periodStart: true, periodEnd: true, revokedAt: true, cancelAtPeriodEnd: true, paymentFailedAt: true, duplicateOf: true, stripeCreatedAt: true, paidThrough: true },
  });
  return subs.filter((s) => subscriptionActive(s, now) && periodPaid(s)).map((s) => ({ userId: s.userId, priceCents: s.priceCents, stopping: s.cancelAtPeriodEnd }));
}

/** The newest accounts the sign-in service gives in one call; past it the page says so. */
export const ACCOUNTS_READ = 500;

/** The accounts, newest first, the admins' marked (they are listed nowhere and counted nowhere), and how many there are in all. */
export async function readAccounts(): Promise<{ list: (Account & { admin: boolean })[]; total: number }> {
  const admins = adminEmails();
  const client = await clerkClient();
  const res = await client.users.getUserList({ limit: ACCOUNTS_READ, orderBy: "-created_at" });
  return {
    total: res.totalCount,
    list: res.data.map((u) => ({ id: u.id, name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || null, email: u.primaryEmailAddress?.emailAddress ?? u.emailAddresses[0]?.emailAddress ?? null, createdAt: new Date(u.createdAt), admin: isAdmin(u, admins) })),
  };
}

/** What each of these accounts did: its runs by kind and by how they ended, its deals, its ZIP codes searched, its messages. */
export async function readDid(ids: readonly string[], now: Date): Promise<Map<string, Did>> {
  if (!ids.length) return new Map();
  const userId = { in: [...ids] };
  const [ended, stuck, asked, deals, zips, messages] = await Promise.all([
    // The analyses (a full analysis, Quick numbers) by how they ended, and the AI pictures (lib/usage/pictures-store.ts
    // keeps them as runs of their own kinds).
    // A run that stopped to ask the person how to go on (lib/usage/why.ts isAsking) did not fail: it is not counted.
    db.usageRun.groupBy({ by: ["userId", "kind", "status"], where: { userId, kind: { in: [...ANALYSIS_KINDS, "picture", "stage"] }, status: { in: ["ok", "failed", "free"] }, OR: [{ why: null }, { why: { notIn: [...ASKING_WHYS] } }] }, _count: { _all: true } }),
    // An analysis left at "started" long after it began never finished.
    db.usageRun.groupBy({ by: ["userId", "kind"], where: { userId, kind: { in: [...ANALYSIS_KINDS] }, status: "started", createdAt: { lt: new Date(now.getTime() - RUN_IN_FLIGHT_MS) } }, _count: { _all: true } }),
    // …those are counted apart: where someone stopped who never got a result (lib/admin/money.ts runsWords).
    db.usageRun.groupBy({ by: ["userId"], where: { userId, kind: "analyze", why: { in: [...ASKING_WHYS] } }, _count: { _all: true } }),
    db.deal.groupBy({ by: ["userId"], where: { userId }, _count: { _all: true } }),
    db.billingZipPass.groupBy({ by: ["userId"], where: { userId, searchedAt: { not: null } }, _count: { _all: true } }),
    db.supportTicket.groupBy({ by: ["userId"], where: { userId }, _count: { _all: true } }),
  ]);
  const n = <T extends { _count: { _all: number } }>(r: T) => r._count._all;
  return didOf({
    ended: ended.map((r) => ({ userId: r.userId, kind: r.kind, status: r.status, n: n(r) })),
    stuck: stuck.map((r) => ({ userId: r.userId, kind: r.kind, n: n(r) })),
    asked: asked.map((r) => ({ userId: r.userId, n: n(r) })),
    deals: deals.map((r) => ({ userId: r.userId, n: n(r) })),
    zips: zips.map((r) => ({ userId: r.userId, n: n(r) })),
    messages: messages.map((r) => ({ userId: r.userId, n: n(r) })),
  });
}

/** When each of these accounts was last seen signed in (the newest page counted). */
export async function readLastSeen(ids: readonly string[]): Promise<Map<string, Date>> {
  if (!ids.length) return new Map();
  const rows = await db.visit.groupBy({ by: ["userId"], where: { userId: { in: [...ids] }, signedIn: true }, _max: { createdAt: true } });
  return new Map(rows.filter((r) => r.userId && r._max.createdAt).map((r) => [r.userId as string, r._max.createdAt as Date]));
}

/** The runs shown one by one. */
export const RUNS_SHOWN = 50;

/** The newest analyses of these accounts: what kind each was, where it began, and how it ended. */
export async function readRuns(ids: readonly string[]): Promise<Run[]> {
  if (!ids.length) return [];
  const rows = await db.usageRun.findMany({ where: { userId: { in: [...ids] }, kind: { in: [...ANALYSIS_KINDS] } }, orderBy: { createdAt: "desc" }, take: RUNS_SHOWN, select: { id: true, userId: true, createdAt: true, kind: true, status: true, source: true, photos: true, why: true } });
  return rows.map((r) => ({ id: r.id, userId: r.userId, at: r.createdAt, kind: r.kind, status: r.status, source: r.source, photos: r.photos, why: r.why }));
}
