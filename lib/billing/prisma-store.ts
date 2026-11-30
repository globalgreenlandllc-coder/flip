/**
 * The payment records in Postgres (the Billing* tables). The rules are in rules.ts, webhook.ts and
 * lib/usage/limits.ts; MemoryBillingStore (store.ts) mirrors what is done here.
 *
 * Dates are only ever compared through Prisma's own queries: the one piece of raw SQL is the lock that settles one
 * person's runs one at a time, which compares nothing.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { subscriptionActive, type StripeMode, type Sub } from "./rules";
import type { BillingStore, BillingTx, EventRecord, Purchase, SubWrite } from "./store";

type Client = PrismaClient | Prisma.TransactionClient;

const asMode = (mode: string): StripeMode => (mode === "live" ? "live" : "test");
const asSub = (r: { id: string; userId: string; mode: string; stripeSubscriptionId: string; stripeCustomerId: string; status: string; stripePriceId: string | null; priceCents: number | null; periodStart: Date; periodEnd: Date; cancelAtPeriodEnd: boolean; revokedAt: Date | null; revokedFor: string | null; lastPaymentFailedAt: Date | null; eventAt: Date }): Sub => ({ ...r, mode: asMode(r.mode) });
const asPurchase = (r: { id: string; userId: string; mode: string; kind: string; credits: number; used: number; amountCents: number; status: string; stripeSessionId: string; stripePaymentIntentId: string | null; createdAt: Date; expiresAt: Date; endedAt: Date | null }): Purchase => ({
  ...r,
  mode: asMode(r.mode),
  kind: "report",
  status: r.status === "refunded" || r.status === "disputed" ? r.status : "paid",
});

/** Paid for: finished or failed after the AI answered, or still in flight and recent (lib/usage/limits.ts paidFor). */
const paid = (startedSince: Date): Prisma.UsageRunWhereInput => ({ OR: [{ status: { in: ["ok", "failed"] } }, { status: "started", createdAt: { gte: startedSince } }] });

function ops(c: Client): BillingTx {
  return {
    async linkCustomer(userId, mode, customerId) {
      // Skipped when the person already has a customer in this mode, or the customer is already somebody's.
      await c.billingCustomer.createMany({ data: [{ userId, mode, stripeCustomerId: customerId }], skipDuplicates: true });
    },
    async userOfCustomer(customerId) {
      const row = await c.billingCustomer.findUnique({ where: { stripeCustomerId: customerId }, select: { userId: true, mode: true } });
      return row ? { userId: row.userId, mode: asMode(row.mode) } : null;
    },
    async purchaseBySession(sessionId) {
      const row = await c.billingPurchase.findUnique({ where: { stripeSessionId: sessionId } });
      return row ? asPurchase(row) : null;
    },
    async purchaseByPaymentIntent(paymentIntentId) {
      const row = await c.billingPurchase.findUnique({ where: { stripePaymentIntentId: paymentIntentId } });
      return row ? asPurchase(row) : null;
    },
    async addPurchase(p) {
      await c.billingPurchase.createMany({ data: [p], skipDuplicates: true });
    },
    async endPurchase(id, status, at) {
      // The credits not used are taken back by making the purchase exactly as large as what was used of it.
      await c.billingPurchase.updateMany({ where: { id, status: "paid" }, data: { status, endedAt: at, credits: { set: (await c.billingPurchase.findUnique({ where: { id }, select: { used: true } }))?.used ?? 0 } } });
    },
    async subscriptionByStripeId(stripeSubscriptionId) {
      const row = await c.billingSubscription.findUnique({ where: { stripeSubscriptionId } });
      return row ? asSub(row) : null;
    },
    async subscriptionsOfCustomer(customerId) {
      return (await c.billingSubscription.findMany({ where: { stripeCustomerId: customerId } })).map(asSub);
    },
    async putSubscription(s: SubWrite) {
      const at = new Date();
      await c.billingSubscription.upsert({ where: { stripeSubscriptionId: s.stripeSubscriptionId }, create: { ...s, updatedAt: at }, update: { ...s, updatedAt: at } });
    },
    async patchSubscription(stripeSubscriptionId, patch) {
      await c.billingSubscription.updateMany({ where: { stripeSubscriptionId }, data: { ...patch, updatedAt: new Date() } });
    },
  };
}

const TX = { timeout: 15_000, maxWait: 10_000 } as const;
const unique = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

async function giveBack(c: Client, runId: string): Promise<void> {
  const use = await c.billingCreditUse.findUnique({ where: { runId }, select: { purchaseId: true, returned: true } });
  if (!use || use.returned) return;
  // Only the one who flips it gives the credit back, however many try at once.
  const flipped = await c.billingCreditUse.updateMany({ where: { runId, returned: false }, data: { returned: true } });
  if (flipped.count === 1) await c.billingPurchase.updateMany({ where: { id: use.purchaseId, used: { gt: 0 } }, data: { used: { decrement: 1 } } });
}

export const prismaBillingStore: BillingStore = {
  ...ops(db),

  async once(event: EventRecord, apply) {
    try {
      return await db.$transaction(async (tx) => {
        // The id first: a second delivery waits here for the first to finish, then fails on the id and changes nothing.
        await tx.billingEvent.create({ data: { id: event.id, type: event.type, mode: event.mode, stripeCreated: event.stripeCreated, outcome: "applied" } });
        const outcome = await apply(ops(tx));
        if (outcome !== "applied") await tx.billingEvent.update({ where: { id: event.id }, data: { outcome } });
        return outcome;
      }, TX);
    } catch (err) {
      if (unique(err) && (await db.billingEvent.findUnique({ where: { id: event.id }, select: { id: true } }))) return "duplicate";
      throw err;
    }
  },

  async customerOf(userId, mode) {
    return (await db.billingCustomer.findUnique({ where: { userId_mode: { userId, mode } }, select: { stripeCustomerId: true } }))?.stripeCustomerId ?? null;
  },
  async subscriptionsOf(userId, mode) {
    return (await db.billingSubscription.findMany({ where: { userId, mode } })).map(asSub);
  },
  async purchasesOf(userId, mode) {
    return (await db.billingPurchase.findMany({ where: { userId, mode }, orderBy: { createdAt: "asc" } })).map(asPurchase);
  },
  async creditsLeft(q) {
    const rows = await db.billingPurchase.findMany({ where: { userId: q.userId, mode: q.mode, status: "paid", expiresAt: { gt: q.at } }, select: { credits: true, used: true } });
    return rows.reduce((n, r) => n + Math.max(0, r.credits - r.used), 0);
  },

  async settle(q) {
    return db.$transaction(async (tx) => {
      // One person's runs are settled one at a time (the lock is let go when this transaction ends).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`renoflip:credits:${q.userId}`}, 0))`;
      // A credit whose run no longer counts as paid for (it died in flight, ended without an answer, or is gone) comes back first.
      const holding = await tx.billingCreditUse.findMany({ where: { userId: q.userId, returned: false }, select: { runId: true } });
      if (holding.length) {
        const alive = new Set((await tx.usageRun.findMany({ where: { id: { in: holding.map((h) => h.runId) }, ...paid(q.startedSince) }, select: { id: true } })).map((r) => r.id));
        for (const h of holding) if (!alive.has(h.runId)) await giveBack(tx, h.runId);
      }
      const held = (await tx.billingCreditUse.findMany({ where: { userId: q.userId, returned: false, at: { gte: q.periodStart } }, select: { runId: true } })).map((h) => h.runId);
      const own = await tx.usageRun.count({ where: { userId: q.userId, kind: "analyze", createdAt: { gte: q.periodStart }, id: { notIn: held }, ...paid(q.startedSince) } });
      if (own <= q.quota) return "quota" as const;
      const open = await tx.billingPurchase.findMany({ where: { userId: q.userId, mode: q.mode, status: "paid", expiresAt: { gt: q.at }, used: { lt: tx.billingPurchase.fields.credits } }, orderBy: { createdAt: "asc" }, select: { id: true }, take: 5 });
      for (const p of open) {
        // Taken only if it still has one (a refund may be taking the unused ones back at this very moment).
        const took = await tx.billingPurchase.updateMany({ where: { id: p.id, status: "paid", used: { lt: tx.billingPurchase.fields.credits } }, data: { used: { increment: 1 } } });
        if (took.count === 1) {
          await tx.billingCreditUse.create({ data: { runId: q.runId, purchaseId: p.id, userId: q.userId, at: q.at } });
          return "credit" as const;
        }
      }
      // Neither room nor a credit: the run is taken off the record here, so the runs settled after it do not count it.
      await tx.usageRun.deleteMany({ where: { id: q.runId } });
      return "none" as const;
    }, TX);
  },
  async release(runId) {
    await db.$transaction((tx) => giveBack(tx, runId), TX);
  },
  async onCredit(q) {
    return db.billingCreditUse.count({ where: { userId: q.userId, returned: false, at: { gte: q.since } } });
  },

  async priceFor(mode, kind, amountCents) {
    return db.billingPrice.findUnique({ where: { mode_kind_amountCents: { mode, kind, amountCents } }, select: { stripePriceId: true, stripeProductId: true } });
  },
  async productFor(mode, kind) {
    return (await db.billingPrice.findFirst({ where: { mode, kind }, orderBy: { createdAt: "desc" }, select: { stripeProductId: true } }))?.stripeProductId ?? null;
  },
  async savePrice(p) {
    await db.billingPrice.createMany({ data: [p], skipDuplicates: true });
    return (await db.billingPrice.findUnique({ where: { mode_kind_amountCents: { mode: p.mode, kind: p.kind, amountCents: p.amountCents } }, select: { stripePriceId: true } }))?.stripePriceId ?? p.stripePriceId;
  },
  async forgetPrice(stripePriceId) {
    await db.billingPrice.deleteMany({ where: { stripePriceId } });
  },
};

/** What Admin → Payments shows of the record: the newest event, and what is sold. */
export async function billingFigures(mode: StripeMode, now: Date): Promise<{ lastEvent: { type: string; at: Date; outcome: string } | null; events: number; subscribers: number; reportsSold: number; reportsThisMonth: number }> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [last, events, subs, reportsSold, reportsThisMonth] = await Promise.all([
    db.billingEvent.findFirst({ where: { mode }, orderBy: { processedAt: "desc" }, select: { type: true, processedAt: true, outcome: true } }),
    db.billingEvent.count({ where: { mode } }),
    db.billingSubscription.findMany({ where: { mode, status: { in: ["active", "trialing", "past_due"] } }, select: { status: true, periodStart: true, periodEnd: true, revokedAt: true } }),
    db.billingPurchase.count({ where: { mode, kind: "report", status: "paid" } }),
    db.billingPurchase.count({ where: { mode, kind: "report", status: "paid", createdAt: { gte: monthStart } } }),
  ]);
  return { lastEvent: last ? { type: last.type, at: last.processedAt, outcome: last.outcome } : null, events, subscribers: subs.filter((s) => subscriptionActive(s, now)).length, reportsSold, reportsThisMonth };
}
