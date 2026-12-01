/**
 * Deal stages on the database (lib/deal-stages.ts holds the rules and moveStage): the move as one conditional update
 * with its history row (DealStageEvent) in the same transaction, and the counts of a person's deals by stage. Only the
 * stage columns are written: the analysis (the payload, its seal, the columns it wrote) is never touched here.
 *
 * Server only.
 */
import { db } from "./db";
import { stageCountsFrom, type Stage, type StageStore } from "./deal-stages";

/** The store on the database: the move written only while the deal is still where the page saw it, with its history row. */
export function prismaStageStore(): StageStore {
  return {
    async read(userId, dealId) {
      return db.deal.findFirst({ where: { id: dealId, userId }, select: { stage: true, stageFacts: true } });
    },
    async write({ userId, dealId, from, to, stageFacts, facts, at }) {
      return db.$transaction(async (tx) => {
        const moved = await tx.deal.updateMany({ where: { id: dealId, userId, stage: from }, data: { stage: to, stageChangedAt: at, stageFacts } });
        if (moved.count !== 1) return false;
        await tx.dealStageEvent.create({ data: { dealId, userId, from, to, at, facts: Object.keys(facts).length > 0 ? JSON.stringify(facts) : null } });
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
