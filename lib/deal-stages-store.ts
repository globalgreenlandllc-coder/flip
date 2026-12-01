/**
 * Deal stages on the database (lib/deal-stages.ts holds the rules and moveStage): the move as one conditional update
 * with its history row (DealStageEvent) in the same transaction, and the counts of a person's deals by stage. Only the
 * stage columns are written: the analysis (the payload, its seal, the columns it wrote) is never touched here.
 *
 * A deal keeps its latest HISTORY_KEPT history rows: each write drops the older ones in the same transaction, so saving
 * the same details over and over never grows the table without end (nothing else is limited: a person is never turned
 * away from moving their own deal).
 *
 * Server only.
 */
import { db } from "./db";
import { stageCountsFrom, type Stage, type StageStore } from "./deal-stages";

/** The history rows a deal keeps: its latest moves and saves. */
export const HISTORY_KEPT = 100;

/** The store on the database: the move written only while the deal is still where the page saw it, with its history row. */
export function prismaStageStore(): StageStore {
  return {
    async read(userId, dealId) {
      return db.deal.findFirst({ where: { id: dealId, userId }, select: { stage: true, stageFacts: true, stageVersion: true } });
    },
    async write({ userId, dealId, from, to, version, stageFacts, facts, at }) {
      return db.$transaction(async (tx) => {
        const moved = await tx.deal.updateMany({ where: { id: dealId, userId, stage: from, stageVersion: version }, data: { stage: to, stageFacts, stageVersion: { increment: 1 }, ...(from !== to ? { stageChangedAt: at } : {}) } });
        if (moved.count !== 1) return false;
        await tx.dealStageEvent.create({ data: { dealId, userId, from, to, at, facts: facts === null ? null : JSON.stringify(facts) } });
        const older = await tx.dealStageEvent.findMany({ where: { dealId }, orderBy: [{ at: "desc" }, { id: "desc" }], skip: HISTORY_KEPT, select: { id: true } });
        if (older.length > 0) await tx.dealStageEvent.deleteMany({ where: { id: { in: older.map((e) => e.id) } } });
        return true;
      });
    },
  };
}

/** How many of the person's deals are at each stage (and `all`: the pipeline's), in one grouped count. Null when it cannot be read. */
export async function stageCountsOf(userId: string | null): Promise<(Record<Stage, number> & { all: number }) | null> {
  if (!userId) return null;
  try {
    const groups = await db.deal.groupBy({ by: ["stage"], where: { userId }, _count: { _all: true } });
    return stageCountsFrom(groups);
  } catch (err) {
    console.error("[deals] the stages could not be counted", err instanceof Error ? err.name : err);
    return null;
  }
}
