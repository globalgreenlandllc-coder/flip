/**
 * Writing a saved deal's row (lib/api/save-deal.ts storeDeal decides what goes in it), in one transaction (the review of
 * 2026-12-01):
 *
 *   - One result, one deal: a deal of this person's that holds the same result id (lib/pictures/result-id.ts) is the
 *     deal, returned as it is, never a second copy (a Save pressed again in a tab left open, or a Save on a result the
 *     analysis already kept). Asked under a lock on the person and the result, so two saves at once make one deal.
 *   - A report kept for a run on the free analysis (`freeRun`, lib/api/analyze.ts keptFree) is written together with
 *     that free analysis marked used and the run marked "ok": all three, or none. If the free analysis is no longer held
 *     for that run, nothing is written, and the run ends without a result (it is given back).
 *
 * Nothing here knows Next; the database client is given, so it can be tested against a real Postgres.
 */
import type { PrismaClient, Prisma } from "@prisma/client";
import { isResultId } from "@/lib/pictures/result-id";

export interface DealRowData {
  title: string;
  source: string | null;
  askingPrice: number;
  verdict: string;
  arv: number;
  maxOffer: number;
  profit: number;
  provider: string;
  payload: string;
  /** The card's photo: the first listing photo of the server-checked photoSources (lib/api/save-deal.ts), or none. */
  coverUrl?: string | null;
}

export type DealRowResult = { ok: true; id: string; existed: boolean } | { ok: false; error: string };

/** The free analysis this save was to mark is no longer held for its run: the whole save is let go. */
class FreeHoldGone extends Error {}

async function markFree(tx: Prisma.TransactionClient, userId: string, runId: string | undefined, now: Date) {
  if (!runId) return;
  const marked = await tx.freeAnalysisUse.updateMany({ where: { runId, userId, status: "reserved" }, data: { status: "used", usedAt: now } });
  if (marked.count !== 1) throw new FreeHoldGone();
  await tx.usageRun.update({ where: { id: runId }, data: { status: "ok" } });
}

export async function keepDealRow(
  db: PrismaClient,
  q: { userId: string; row: DealRowData; resultId?: string; maxDeals: number; full: string; freeRun?: string; now?: Date },
): Promise<DealRowResult> {
  const now = q.now ?? new Date();
  const resultId = isResultId(q.resultId) ? q.resultId : undefined;
  try {
    return await db.$transaction(
      async (tx) => {
        if (resultId) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`renoflip:deal:${q.userId}:${resultId}`}, 0))`;
          // The payload is JSON written by storeDeal: the id, a UUID, appears there exactly so.
          const have = await tx.deal.findFirst({ where: { userId: q.userId, payload: { contains: `"resultId":"${resultId}"` } }, orderBy: { createdAt: "asc" }, select: { id: true } });
          if (have) {
            await markFree(tx, q.userId, q.freeRun, now);
            return { ok: true as const, id: have.id, existed: true };
          }
        }
        if ((await tx.deal.count({ where: { userId: q.userId } })) >= q.maxDeals) return { ok: false as const, error: q.full };
        const made = await tx.deal.create({ data: { userId: q.userId, ...q.row }, select: { id: true } });
        await markFree(tx, q.userId, q.freeRun, now);
        return { ok: true as const, id: made.id, existed: false };
      },
      { timeout: 15_000, maxWait: 10_000 },
    );
  } catch (err) {
    if (err instanceof FreeHoldGone) return { ok: false, error: "" };
    throw err;
  }
}
