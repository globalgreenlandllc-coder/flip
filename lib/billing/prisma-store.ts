/**
 * The payment records in Postgres (the Billing* tables). The rules are in rules.ts, webhook.ts and
 * lib/usage/limits.ts; MemoryBillingStore (store.ts) mirrors what is done here.
 *
 * Dates are only ever compared through Prisma's own queries. The raw SQL is the advisory locks (which compare nothing:
 * one per subscription, one per person's plans, one per person's runs) and the per-window counter, which writes UTC
 * times as Prisma does.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { subscriptionActive, type StripeMode, type Sub } from "./rules";
import { checksAllowed, passOpen, passPeriod, planZipsUsed, pulledForward, type ZipCheck, type ZipPass } from "./zip-pass";
import { CLAIM_MS, STRAY_REVERSAL_MS, taskKey, type Attention, type BillingStore, type BillingTx, type Dispute, type EventRecord, type Purchase, type SubWrite, type Task, type TaskKind } from "./store";

type Client = PrismaClient | Prisma.TransactionClient;

const asMode = (mode: string): StripeMode => (mode === "live" ? "live" : "test");
type SubRow = { id: string; userId: string; mode: string; stripeSubscriptionId: string; stripeCustomerId: string; status: string; stripePriceId: string | null; priceCents: number | null; periodStart: Date; periodEnd: Date; cancelAtPeriodEnd: boolean; revokedAt: Date | null; revokedFor: string | null; paymentFailedAt: Date | null; duplicateOf: string | null; stripeCreatedAt: Date; paidPeriodStart: Date | null; paidThrough: Date | null; eventAt: Date };
const asSub = (r: SubRow): Sub => ({
  id: r.id,
  userId: r.userId,
  mode: asMode(r.mode),
  stripeSubscriptionId: r.stripeSubscriptionId,
  stripeCustomerId: r.stripeCustomerId,
  status: r.status,
  stripePriceId: r.stripePriceId,
  priceCents: r.priceCents,
  periodStart: r.periodStart,
  periodEnd: r.periodEnd,
  cancelAtPeriodEnd: r.cancelAtPeriodEnd,
  revokedAt: r.revokedAt,
  revokedFor: r.revokedFor,
  paymentFailedAt: r.paymentFailedAt,
  duplicateOf: r.duplicateOf,
  stripeCreatedAt: r.stripeCreatedAt,
  paidPeriodStart: r.paidPeriodStart,
  paidThrough: r.paidThrough,
  eventAt: r.eventAt,
});
const asPurchase = (r: { id: string; userId: string; mode: string; kind: string; credits: number; used: number; amountCents: number; status: string; stripeSessionId: string; stripePaymentIntentId: string | null; createdAt: Date; expiresAt: Date; endedAt: Date | null }): Purchase => ({
  ...r,
  mode: asMode(r.mode),
  kind: r.kind === "zip" ? "zip" : "report",
  status: r.status === "refunded" || r.status === "disputed" ? r.status : "paid",
});
type ZipPassRow = { id: string; userId: string; mode: string; zip: string; source: string; purchaseId: string | null; startsAt: Date; until: Date; endedAt: Date | null; searchedAt: Date | null; failedAt: Date | null };
const asZipPass = (r: ZipPassRow): ZipPass => ({ id: r.id, userId: r.userId, mode: r.mode === "free" ? "free" : asMode(r.mode), zip: r.zip, source: r.source === "free" ? "free" : r.source === "plan" ? "plan" : "purchase", purchaseId: r.purchaseId, startsAt: r.startsAt, until: r.until, endedAt: r.endedAt, searchedAt: r.searchedAt, failedAt: r.failedAt });
const asZipCheck = (r: { id: string; passId: string; userId: string; zip: string; listingId: string; status: string; at: Date }): ZipCheck => ({ ...r, status: r.status === "done" ? "done" : "reserved" });
const ZIP_PASS_FIELDS = { id: true, userId: true, mode: true, zip: true, source: true, purchaseId: true, startsAt: true, until: true, endedAt: true, searchedAt: true, failedAt: true } as const;
type TaskRow = { id: string; kind: string; userId: string; mode: string; stripeSubscriptionId: string | null; paymentIntent: string | null; reason: string; createdAt: Date; claimedAt: Date | null; attempts: number; lastError: string | null; nextTryAt: Date | null; gaveUpAt: Date | null; doneAt: Date | null };
const asTask = (r: TaskRow): Task => ({
  id: r.id,
  kind: r.kind as TaskKind,
  userId: r.userId,
  mode: asMode(r.mode),
  stripeSubscriptionId: r.stripeSubscriptionId,
  paymentIntent: r.paymentIntent,
  reason: r.reason === "dispute" ? "dispute" : r.reason === "duplicate" ? "duplicate" : "refund",
  createdAt: r.createdAt,
  claimedAt: r.claimedAt,
  attempts: r.attempts,
  lastError: r.lastError,
  nextTryAt: r.nextTryAt,
  gaveUpAt: r.gaveUpAt,
  doneAt: r.doneAt,
});
type DisputeRow = { id: string; userId: string; mode: string; stripeDisputeId: string; paymentIntent: string | null; what: string; at: Date; clearedAt: Date | null; clearedBy: string | null };
const asDispute = (r: DisputeRow): Dispute => ({ id: r.id, userId: r.userId, mode: asMode(r.mode), stripeDisputeId: r.stripeDisputeId, paymentIntent: r.paymentIntent, what: r.what === "report" ? "report" : r.what === "zip" ? "zip" : r.what === "plan" ? "plan" : "payment", at: r.at, clearedAt: r.clearedAt, clearedBy: r.clearedBy });

/** Paid for: finished or failed after the AI answered, or still in flight and recent (lib/usage/limits.ts paidFor). */
/** A run that uses the person's allowance: it gave a result, or it is still in flight (lib/usage/limits.ts countsToward). */
const paid = (startedSince: Date): Prisma.UsageRunWhereInput => ({ OR: [{ status: "ok" }, { status: "started", createdAt: { gte: startedSince } }] });

/** An advisory lock held until the transaction ends. Only meaningful inside one: outside, it would be let go at once. */
const lockOn = (c: Client, key: string) => c.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`renoflip:${key}`}, 0))`;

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
    async zipPassesOf(userId) {
      return (await c.billingZipPass.findMany({ where: { userId }, orderBy: { startsAt: "asc" }, select: ZIP_PASS_FIELDS })).map(asZipPass);
    },
    async addZipPass(p) {
      // The same purchase's same ZIP code is kept once (its unique index).
      await c.billingZipPass.createMany({ data: [{ userId: p.userId, mode: p.mode, zip: p.zip, source: p.source, purchaseId: p.purchaseId, startsAt: p.startsAt, until: p.until, endedAt: p.endedAt }], skipDuplicates: true });
    },
    async endPlanZips(q) {
      const where = { userId: q.userId, source: "plan", mode: q.mode, endedAt: null, startsAt: { gte: q.from } };
      const ended = (await c.billingZipPass.findMany({ where, select: ZIP_PASS_FIELDS })).map(asZipPass);
      if (!ended.length) return;
      await c.billingZipPass.updateMany({ where, data: { endedAt: q.at } });
      // A pass of the same ZIP code that was to follow (one bought while it was open): pulled forward.
      for (const e of ended) {
        const theirs = (await c.billingZipPass.findMany({ where: { userId: e.userId, zip: e.zip }, select: ZIP_PASS_FIELDS })).map(asZipPass);
        for (const m of pulledForward(theirs, e.zip, q.at, q.mode)) await c.billingZipPass.update({ where: { id: m.id }, data: { startsAt: m.startsAt, until: m.until } });
      }
    },
    async endZipPasses(purchaseId, at) {
      const ended = (await c.billingZipPass.findMany({ where: { purchaseId, endedAt: null }, select: ZIP_PASS_FIELDS })).map(asZipPass);
      if (!ended.length) return;
      await c.billingZipPass.updateMany({ where: { purchaseId, endedAt: null }, data: { endedAt: at } });
      // Passes of the same person and ZIP code that were to follow: pulled forward (zip-pass.ts pulledForward).
      for (const e of ended) {
        const theirs = (await c.billingZipPass.findMany({ where: { userId: e.userId, zip: e.zip }, select: ZIP_PASS_FIELDS })).map(asZipPass);
        for (const m of pulledForward(theirs, e.zip, at, e.mode === "free" ? null : e.mode)) await c.billingZipPass.update({ where: { id: m.id }, data: { startsAt: m.startsAt, until: m.until } });
      }
    },
    async endPurchase(id, status, at) {
      // The credits not used are taken back by making the purchase exactly as large as what was used of it.
      await c.billingPurchase.updateMany({ where: { id, status: "paid" }, data: { status, endedAt: at, credits: { set: (await c.billingPurchase.findUnique({ where: { id }, select: { used: true } }))?.used ?? 0 } } });
    },
    async lock(key) {
      await lockOn(c, key);
    },
    async subscriptionByStripeId(stripeSubscriptionId) {
      const row = await c.billingSubscription.findUnique({ where: { stripeSubscriptionId } });
      return row ? asSub(row) : null;
    },
    async subscriptionsOfCustomer(customerId) {
      return (await c.billingSubscription.findMany({ where: { stripeCustomerId: customerId } })).map(asSub);
    },
    async subscriptionsOf(userId, mode) {
      return (await c.billingSubscription.findMany({ where: { userId, mode } })).map(asSub);
    },
    async putSubscription(s: SubWrite) {
      const at = new Date();
      await c.billingSubscription.upsert({ where: { stripeSubscriptionId: s.stripeSubscriptionId }, create: { ...s, updatedAt: at }, update: { ...s, updatedAt: at } });
    },
    async patchSubscription(stripeSubscriptionId, patch) {
      await c.billingSubscription.updateMany({ where: { stripeSubscriptionId }, data: { ...patch, updatedAt: new Date() } });
    },
    async addTask(t) {
      // One open task of a kind per subscription or payment, held so by the unique open key (the re-check of
      // 2026-11-30): a refund and a dispute of one payment arriving at once make one task, not two. Done, the key is let go.
      await c.billingTask.createMany({ data: [{ ...t, openKey: taskKey(t) }], skipDuplicates: true });
    },
    async addDispute(d) {
      await c.billingDispute.createMany({ data: [d], skipDuplicates: true });
    },
    async takeReversal(paymentIntent, at) {
      const t = await c.billingTask.findFirst({ where: { kind: "reversal", paymentIntent, doneAt: null }, orderBy: { createdAt: "asc" } });
      if (!t) return null;
      const took = await c.billingTask.updateMany({ where: { id: t.id, doneAt: null }, data: { doneAt: at, openKey: null } });
      if (took.count !== 1) return null;
      return t.reason === "dispute" ? ("dispute" as const) : ("refund" as const);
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

const PORTAL_KEY = (mode: StripeMode) => `billing:portal-config:${mode}`;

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
  async tx(fn) {
    return db.$transaction((tx) => fn(ops(tx)), TX);
  },

  async customerOf(userId, mode) {
    return (await db.billingCustomer.findUnique({ where: { userId_mode: { userId, mode } }, select: { stripeCustomerId: true } }))?.stripeCustomerId ?? null;
  },
  async forgetCustomer(userId, mode, customerId) {
    await db.billingCustomer.deleteMany({ where: { userId, mode, stripeCustomerId: customerId } });
  },
  async purchasesOf(userId, mode) {
    return (await db.billingPurchase.findMany({ where: { userId, mode }, orderBy: { createdAt: "asc" } })).map(asPurchase);
  },
  async takeFreeZip(q) {
    return db.$transaction(async (tx) => {
      // One at a time for a person: reading what they have and writing the free one are one step.
      await lockOn(tx, `zip:${q.userId}`);
      const all = (await tx.billingZipPass.findMany({ where: { userId: q.userId }, select: ZIP_PASS_FIELDS })).map(asZipPass);
      const had = all.find((p) => p.source === "free");
      if (had) return had.zip === q.zip && passOpen(had, q.at, q.mode) ? had : null;
      const period = passPeriod(all, q.zip, q.at, q.mode);
      // `freeKey` is unique: an account has one free ZIP code whatever else goes wrong.
      const made = await tx.billingZipPass.createMany({ data: [{ userId: q.userId, mode: "free", zip: q.zip, source: "free", purchaseId: null, freeKey: q.userId, startsAt: period.startsAt, until: period.until }], skipDuplicates: true });
      if (made.count !== 1) return null;
      const row = await tx.billingZipPass.findUnique({ where: { freeKey: q.userId }, select: ZIP_PASS_FIELDS });
      return row ? asZipPass(row) : null;
    }, TX);
  },
  async returnFreeZip(q) {
    // Only a free or an included one, only while it was never searched: it is the person's to use again.
    await db.billingZipPass.deleteMany({ where: { id: q.passId, userId: q.userId, source: { in: ["free", "plan"] }, searchedAt: null } });
  },
  async takePlanZips(q) {
    return db.$transaction(async (tx) => {
      // The same lock as the free ZIP code and a purchase's passes: one person's are written one at a time.
      await lockOn(tx, `zip:${q.userId}`);
      const made: ZipPass[] = [];
      for (const zip of q.zips) {
        const mine = (await tx.billingZipPass.findMany({ where: { userId: q.userId }, select: ZIP_PASS_FIELDS })).map(asZipPass);
        if (planZipsUsed(mine, q.periodStart, q.mode) >= q.allowance) break;
        if (mine.some((p) => p.zip === zip && passOpen(p, q.at, q.mode))) continue;
        const period = passPeriod(mine, zip, q.at, q.mode);
        const row = await tx.billingZipPass.create({ data: { userId: q.userId, mode: q.mode, zip, source: "plan", purchaseId: null, startsAt: period.startsAt, until: period.until }, select: ZIP_PASS_FIELDS });
        made.push(asZipPass(row));
      }
      return made;
    }, TX);
  },
  async zipChecksOf(userId) {
    return (await db.billingZipCheck.findMany({ where: { userId } })).map(asZipCheck);
  },
  async reserveZipChecks(q) {
    return db.$transaction(async (tx) => {
      await lockOn(tx, `zip:${q.userId}`);
      const passes = (await tx.billingZipPass.findMany({ where: { userId: q.userId }, select: ZIP_PASS_FIELDS })).map(asZipPass);
      const checks = (await tx.billingZipCheck.findMany({ where: { userId: q.userId } })).map(asZipCheck);
      const found = checksAllowed({ homes: q.homes, passes, checks, at: q.at, mode: q.mode, perPass: q.perPass });
      for (const r of found.reserve) {
        // A reservation that ran out is the same home's row: taken up again (the unique index holds one row a home and pass).
        await tx.billingZipCheck.upsert({ where: { passId_listingId: { passId: r.passId, listingId: r.listingId } }, create: { passId: r.passId, userId: q.userId, zip: r.zip, listingId: r.listingId, status: "reserved", at: q.at }, update: { status: "reserved", at: q.at } });
      }
      return { allowed: found.allowed, refused: found.refused, places: found.places, zips: found.zips };
    }, TX);
  },
  async finishZipChecks(q) {
    if (!q.done.length && !q.failed.length) return;
    await db.$transaction(async (tx) => {
      await lockOn(tx, `zip:${q.userId}`);
      // A result holds its place for good, by the home and its pass (the row is made where the reservation it went ahead on is gone).
      for (const d of q.done) {
        await tx.billingZipCheck.upsert({ where: { passId_listingId: { passId: d.passId, listingId: d.id } }, create: { passId: d.passId, userId: q.userId, zip: d.zip, listingId: d.id, status: "done", at: q.at }, update: { status: "done", at: q.at } });
      }
      // The caller's own reservations that gave nothing: given back. Never a place that already holds a result.
      for (const f of q.failed) await tx.billingZipCheck.deleteMany({ where: { userId: q.userId, passId: f.passId, listingId: f.id, status: "reserved" } });
    }, TX);
  },
  async markZipsSearched(q) {
    if (!q.zips.length) return;
    await db.billingZipPass.updateMany({ where: { userId: q.userId, zip: { in: q.zips }, searchedAt: null, endedAt: null, startsAt: { lte: q.at }, until: { gt: q.at }, mode: { in: q.mode ? ["free", q.mode] : ["free"] } }, data: { searchedAt: q.at } });
  },
  async markZipsFailed(q) {
    if (!q.zips.length) return;
    await db.billingZipPass.updateMany({ where: { userId: q.userId, zip: { in: q.zips }, endedAt: null, startsAt: { lte: q.at }, until: { gt: q.at }, mode: { in: q.mode ? ["free", q.mode] : ["free"] } }, data: { failedAt: q.at } });
  },
  async creditsLeft(q) {
    // Single listing analyses only: a ZIP-code purchase is never an analysis credit.
    const rows = await db.billingPurchase.findMany({ where: { userId: q.userId, mode: q.mode, kind: "report", status: "paid", expiresAt: { gt: q.at } }, select: { credits: true, used: true } });
    return rows.reduce((n, r) => n + Math.max(0, r.credits - r.used), 0);
  },
  async hasDispute(userId, mode) {
    return (await db.billingDispute.count({ where: { userId, mode, clearedAt: null } })) > 0;
  },
  async clearDisputes(userId, mode, by, at) {
    return (await db.billingDispute.updateMany({ where: { userId, mode, clearedAt: null }, data: { clearedAt: at, clearedBy: by.slice(0, 120) } })).count;
  },

  async settle(q) {
    return db.$transaction(async (tx) => {
      // One person's runs are settled one at a time (the lock is let go when this transaction ends).
      await lockOn(tx, `credits:${q.userId}`);
      // A credit whose run no longer counts as paid for (it died in flight, ended without an answer, or is gone) comes back first.
      const holding = await tx.billingCreditUse.findMany({ where: { userId: q.userId, returned: false }, select: { runId: true } });
      if (holding.length) {
        const alive = new Set((await tx.usageRun.findMany({ where: { id: { in: holding.map((h) => h.runId) }, ...paid(q.startedSince) }, select: { id: true } })).map((r) => r.id));
        for (const h of holding) if (!alive.has(h.runId)) await giveBack(tx, h.runId);
      }
      const held = (await tx.billingCreditUse.findMany({ where: { userId: q.userId, returned: false, at: { gte: q.periodStart } }, select: { runId: true } })).map((h) => h.runId);
      const own = await tx.usageRun.count({ where: { userId: q.userId, kind: "analyze", createdAt: { gte: q.periodStart }, id: { notIn: held }, ...paid(q.startedSince) } });
      if (own <= q.quota) return "quota" as const;
      const open = await tx.billingPurchase.findMany({ where: { userId: q.userId, mode: q.mode, kind: "report", status: "paid", expiresAt: { gt: q.at }, used: { lt: tx.billingPurchase.fields.credits } }, orderBy: { createdAt: "asc" }, select: { id: true }, take: 5 });
      for (const p of open) {
        // Taken only if it still has one (a refund may be taking the unused ones back at this very moment).
        const took = await tx.billingPurchase.updateMany({ where: { id: p.id, kind: "report", status: "paid", used: { lt: tx.billingPurchase.fields.credits } }, data: { used: { increment: 1 } } });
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
  async portalConfig(mode) {
    return (await db.dataCache.findUnique({ where: { key: PORTAL_KEY(mode) }, select: { payload: true } }))?.payload || null;
  },
  async savePortalConfig(mode, id) {
    if (!id) {
      await db.dataCache.deleteMany({ where: { key: PORTAL_KEY(mode) } });
      return;
    }
    const now = new Date();
    // Kept as long as there is a reason to: a hundred years (DataCache needs an end).
    const until = new Date(now.getTime() + 100 * 365 * 86_400_000);
    await db.dataCache.upsert({ where: { key: PORTAL_KEY(mode) }, create: { key: PORTAL_KEY(mode), provider: "billing", fetchedAt: now, expiresAt: until, payload: id }, update: { fetchedAt: now, payload: id } });
  },

  async pendingTasks(q) {
    const open: Prisma.BillingTaskWhereInput = { mode: q.mode, doneAt: null, kind: { not: "reversal" } };
    const due: Prisma.BillingTaskWhereInput = q.force ? open : { ...open, gaveUpAt: null, OR: [{ nextTryAt: null }, { nextTryAt: { lte: q.now } }] };
    return (await db.billingTask.findMany({ where: due, orderBy: { createdAt: "asc" }, take: q.limit })).map(asTask);
  },
  async claimTask(id, at, force = false) {
    // One step: only a task that is open, due (or forced) and not held by a runner in the last two minutes is taken.
    const stale = new Date(at.getTime() - CLAIM_MS);
    const due: Prisma.BillingTaskWhereInput = force ? {} : { gaveUpAt: null, OR: [{ nextTryAt: null }, { nextTryAt: { lte: at } }] };
    const took = await db.billingTask.updateMany({ where: { id, doneAt: null, AND: [due, { OR: [{ claimedAt: null }, { claimedAt: { lt: stale } }] }] }, data: { claimedAt: at } });
    return took.count === 1;
  },
  async finishTask(id, outcome, at) {
    if (outcome.ok) {
      await db.billingTask.update({ where: { id }, data: { attempts: { increment: 1 }, claimedAt: null, doneAt: at, lastError: null, nextTryAt: null, gaveUpAt: null, openKey: null } });
      return;
    }
    const was = await db.billingTask.findUnique({ where: { id }, select: { gaveUpAt: true } });
    await db.billingTask.update({ where: { id }, data: { attempts: { increment: 1 }, claimedAt: null, lastError: outcome.error.slice(0, 300), nextTryAt: outcome.nextTryAt, gaveUpAt: outcome.nextTryAt ? null : (was?.gaveUpAt ?? at) } });
  },
  async attention(mode, at): Promise<Attention> {
    const openTask: Prisma.BillingTaskWhereInput = { doneAt: null, kind: { not: "reversal" } };
    const [disputed, cleared, dupes, failing, gaveUp, otherMode, stray] = await Promise.all([
      db.billingDispute.findMany({ where: { mode, clearedAt: null }, orderBy: { at: "desc" }, take: 50 }),
      db.billingDispute.findMany({ where: { mode, clearedAt: { not: null } }, orderBy: { at: "desc" }, take: 50 }),
      db.billingSubscription.findMany({ where: { mode, duplicateOf: { not: null } }, select: { userId: true, stripeSubscriptionId: true, duplicateOf: true }, take: 50 }),
      db.billingTask.findMany({ where: { ...openTask, mode, gaveUpAt: null, attempts: { gt: 0 } }, orderBy: { createdAt: "asc" }, take: 50 }),
      // Given up on, in either mode: they need a person whichever key is connected.
      db.billingTask.findMany({ where: { ...openTask, gaveUpAt: { not: null } }, orderBy: { createdAt: "asc" }, take: 50 }),
      db.billingTask.findMany({ where: { ...openTask, mode: { not: mode }, gaveUpAt: null }, orderBy: { createdAt: "asc" }, take: 50 }),
      db.billingTask.findMany({ where: { mode, doneAt: null, kind: "reversal", createdAt: { lt: new Date(at.getTime() - STRAY_REVERSAL_MS) } }, take: 50 }),
    ]);
    const dupTasks = dupes.length ? await db.billingTask.findMany({ where: { kind: "cancel_duplicate", stripeSubscriptionId: { in: dupes.map((d) => d.stripeSubscriptionId) } } }) : [];
    return {
      disputed: disputed.map(asDispute),
      cleared: cleared.map(asDispute),
      duplicates: dupes.map((d) => {
        const task = dupTasks.find((t) => t.stripeSubscriptionId === d.stripeSubscriptionId);
        return { userId: d.userId, stripeSubscriptionId: d.stripeSubscriptionId, duplicateOf: d.duplicateOf ?? "", done: Boolean(task?.doneAt), lastError: task?.lastError ?? null };
      }),
      failing: failing.map(asTask),
      gaveUp: gaveUp.map(asTask),
      otherMode: otherMode.map(asTask),
      strayReversals: stray.map(asTask),
    };
  },
};

/**
 * One more in a person's window, counted in one atomic step (the listing photos' pattern, lib/pictures/
 * listing-photo-store.ts): every request is counted however many arrive at once and on however many copies of the
 * server. Returns the count including this one. Throws when it cannot be counted (the caller refuses).
 */
export async function countInWindow(name: string, userId: string, windowMs: number, now = new Date()): Promise<number> {
  const start = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const key = `billing:${name}:${userId}:${start.toISOString()}`;
  const expires = new Date(start.getTime() + 2 * windowMs);
  const rows = await db.$queryRaw<{ payload: string }[]>`
    INSERT INTO "DataCache" ("key", "provider", "fetchedAt", "expiresAt", "payload")
    VALUES (${key}, 'billing', ${now.toISOString()}::timestamp(3), ${expires.toISOString()}::timestamp(3), '1')
    ON CONFLICT ("key") DO UPDATE SET "payload" = ((CASE WHEN "DataCache"."payload" ~ '^[0-9]{1,9}$' THEN "DataCache"."payload"::integer ELSE 0 END) + 1)::text
    RETURNING "payload"`;
  const count = Number.parseInt(rows[0]?.payload ?? "", 10);
  if (!Number.isInteger(count) || count < 1) throw new Error("the count could not be read");
  // The windows that are over go now and then, after nothing waits on it.
  if (count === 1) void db.dataCache.deleteMany({ where: { provider: "billing", key: { startsWith: `billing:${name}:` }, expiresAt: { lt: now } } }).catch(() => {});
  return count;
}

/**
 * The ZIP codes opened lately (bought in this mode, and the free ones), newest first, for Admin → Payments: whose, until
 * when, and whether they were searched. The Refund Policy refunds a payment whose ZIP codes were never searched: this
 * is where an admin sees which that is.
 */
export async function recentZipPasses(mode: StripeMode, limit = 20): Promise<(ZipPass & { createdAt: Date })[]> {
  const rows = await db.billingZipPass.findMany({ where: { mode: { in: ["free", mode] } }, orderBy: { createdAt: "desc" }, take: limit, select: { ...ZIP_PASS_FIELDS, createdAt: true } });
  return rows.map((r) => ({ ...asZipPass(r), createdAt: r.createdAt }));
}

/** What Admin → Payments shows of the record: the newest event from Stripe, and what is sold. */
export async function billingFigures(mode: StripeMode, now: Date): Promise<{ lastEvent: { type: string; at: Date; outcome: string } | null; events: number; subscribers: number; reportsSold: number; reportsThisMonth: number; zipsSold: number; zipsThisMonth: number; freeZips: number }> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [last, events, subs, reportsSold, reportsThisMonth, zipsSold, zipsThisMonth, freeZips] = await Promise.all([
    db.billingEvent.findFirst({ where: { mode }, orderBy: { processedAt: "desc" }, select: { type: true, processedAt: true, outcome: true } }),
    db.billingEvent.count({ where: { mode } }),
    db.billingSubscription.findMany({ where: { mode, status: { in: ["active", "trialing", "past_due"] }, duplicateOf: null }, select: { status: true, periodStart: true, periodEnd: true, revokedAt: true, cancelAtPeriodEnd: true, paymentFailedAt: true, duplicateOf: true } }),
    db.billingPurchase.count({ where: { mode, kind: "report", status: "paid" } }),
    db.billingPurchase.count({ where: { mode, kind: "report", status: "paid", createdAt: { gte: monthStart } } }),
    // ZIP codes opened by a purchase that still stands (not refunded or disputed), and the free ones taken.
    db.billingZipPass.count({ where: { mode, source: "purchase", endedAt: null } }),
    db.billingZipPass.count({ where: { mode, source: "purchase", endedAt: null, createdAt: { gte: monthStart } } }),
    db.billingZipPass.count({ where: { source: "free" } }),
  ]);
  return { lastEvent: last ? { type: last.type, at: last.processedAt, outcome: last.outcome } : null, events, subscribers: subs.filter((s) => subscriptionActive(s, now)).length, reportsSold, reportsThisMonth, zipsSold, zipsThisMonth, freeZips };
}
