import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { CountQuery, RunCounts, RunKind, RunOutcome, UsageStore } from "./limits";

/** Cost RenoFlip money: finished or failed after the AI answered, or still in flight and recent (limits.ts paidFor). */
const paid = (startedSince: Date): Prisma.UsageRunWhereInput => ({ OR: [{ status: { in: ["ok", "failed"] } }, { status: "started", createdAt: { gte: startedSince } }] });
/** Uses the person's allowance: a result, or still in flight and recent (limits.ts countsToward). */
const toward = (startedSince: Date): Prisma.UsageRunWhereInput => ({ OR: [{ status: "ok" }, { status: "started", createdAt: { gte: startedSince } }] });
/** A free first analysis that is used, or held by a run still in flight (a hold older than that is a run that died). */
const firstHeld = (userId: string, startedSince: Date): Prisma.FreeAnalysisUseWhereInput => ({ userId, OR: [{ status: "used" }, { status: "reserved", at: { gte: startedSince } }] });

/** The runs in Postgres (model UsageRun), and the free first analyses (model FreeAnalysisUse). The rules live in limits.ts; MemoryUsageStore mirrors these queries. */
export const prismaUsageStore: UsageStore = {
  async start(run: { userId: string; kind: RunKind; source?: string | null; at: Date }): Promise<string> {
    const row = await db.usageRun.create({ data: { userId: run.userId, kind: run.kind, source: run.source ?? null, createdAt: run.at }, select: { id: true } });
    return row.id;
  },

  async counts(q: CountQuery): Promise<RunCounts> {
    const mineInWindow: Prisma.UsageRunWhereInput = { userId: q.userId, kind: q.kind, createdAt: { gte: q.windowStart } };
    // Quick Numbers is only ever held to its own window.
    if (q.kind === "quick") return { month: 0, windowPaid: 0, windowAll: await db.usageRun.count({ where: mineInWindow }), dayAll: 0 };
    const [month, windowPaid, windowAll, dayAll] = await Promise.all([
      db.usageRun.count({ where: { userId: q.userId, kind: "analyze", createdAt: { gte: q.monthStart }, ...toward(q.startedSince) } }),
      db.usageRun.count({ where: { ...mineInWindow, ...paid(q.startedSince) } }),
      db.usageRun.count({ where: mineInWindow }),
      db.usageRun.count({ where: { kind: "analyze", createdAt: { gte: q.dayStart }, ...paid(q.startedSince) } }),
    ]);
    return { month, windowPaid, windowAll, dayAll };
  },

  async monthUsed(q: Pick<CountQuery, "userId" | "monthStart" | "startedSince">): Promise<number> {
    return db.usageRun.count({ where: { userId: q.userId, kind: "analyze", createdAt: { gte: q.monthStart }, ...toward(q.startedSince) } });
  },

  async finish(id: string, outcome: RunOutcome): Promise<void> {
    await db.usageRun.update({
      where: { id },
      data: {
        status: outcome.status,
        photos: outcome.photos ?? undefined,
        model: outcome.model ?? undefined,
        inputTokens: outcome.inputTokens ?? undefined,
        outputTokens: outcome.outputTokens ?? undefined,
        ms: outcome.ms === undefined ? undefined : Math.round(outcome.ms),
      },
    });
    // A free first analysis this run held: kept with a result, given back otherwise.
    if (outcome.status === "ok") await db.freeAnalysisUse.updateMany({ where: { runId: id, status: "reserved" }, data: { status: "used", usedAt: new Date() } });
    else await db.freeAnalysisUse.deleteMany({ where: { runId: id } });
  },

  async discard(id: string): Promise<void> {
    // The run's free first analysis, if it held one, goes with it (onDelete: Cascade).
    await db.usageRun.deleteMany({ where: { id } });
  },

  async takeFirst(q) {
    return db.$transaction(
      async (tx) => {
        // One person's free analyses are taken one at a time (the lock is let go when this transaction ends): two tabs
        // or two devices never take the same one.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`renoflip:first:${q.userId}`}, 0))`;
        const held = await tx.freeAnalysisUse.count({ where: firstHeld(q.userId, q.startedSince) });
        if (held >= q.allowance) return false;
        // A hold left by a run that died is cleared first, so its run id can be given to nothing else.
        await tx.freeAnalysisUse.deleteMany({ where: { userId: q.userId, status: "reserved", at: { lt: q.startedSince } } });
        await tx.freeAnalysisUse.create({ data: { runId: q.runId, userId: q.userId, at: q.at } });
        return true;
      },
      { timeout: 15_000, maxWait: 10_000 },
    );
  },

  async firstUsed(q) {
    return db.freeAnalysisUse.count({ where: firstHeld(q.userId, q.startedSince) });
  },
};
