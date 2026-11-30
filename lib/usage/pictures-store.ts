import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { RunOutcome } from "./limits";
import type { PictureCounts, PictureKind, PictureStore } from "./pictures";

const KINDS: PictureKind[] = ["picture", "stage"];
const paid = (startedSince: Date): Prisma.UsageRunWhereInput => ({ OR: [{ status: { in: ["ok", "failed"] } }, { status: "started", createdAt: { gte: startedSince } }] });

/** Pictures in Postgres: UsageRun rows with kind "picture" or "stage" (no new table). The rules live in pictures.ts. */
export const prismaPictureStore: PictureStore = {
  async start(run) {
    const row = await db.usageRun.create({ data: { userId: run.userId, kind: run.kind, photos: 1, createdAt: run.at }, select: { id: true } });
    return row.id;
  },
  async counts(q): Promise<PictureCounts> {
    const [month, dayAll, refusedToday] = await Promise.all([
      db.usageRun.count({ where: { userId: q.userId, kind: q.kind, createdAt: { gte: q.monthStart }, ...paid(q.startedSince) } }),
      // Refusals count toward the day's ceiling too: they are calls to the service.
      db.usageRun.count({ where: { kind: { in: KINDS }, createdAt: { gte: q.dayStart }, OR: [...(paid(q.startedSince).OR ?? []), { status: "refused" }] } }),
      db.usageRun.count({ where: { userId: q.userId, kind: { in: KINDS }, createdAt: { gte: q.dayStart }, status: "refused" } }),
    ]);
    return { month, dayAll, refusedToday };
  },
  async monthUsed(q) {
    const rows = await db.usageRun.groupBy({ by: ["kind"], where: { userId: q.userId, kind: { in: KINDS }, createdAt: { gte: q.monthStart }, ...paid(q.startedSince) }, _count: { _all: true } });
    const of = (k: PictureKind) => rows.find((r) => r.kind === k)?._count._all ?? 0;
    return { picture: of("picture"), stage: of("stage") };
  },
  async finish(id: string, outcome: RunOutcome) {
    await db.usageRun.update({
      where: { id },
      data: { status: outcome.status, model: outcome.model ?? undefined, inputTokens: outcome.inputTokens ?? undefined, outputTokens: outcome.outputTokens ?? undefined, ms: outcome.ms === undefined ? undefined : Math.round(outcome.ms) },
    });
  },
  async discard(id: string) {
    await db.usageRun.deleteMany({ where: { id } });
  },
  async drawingNow(q) {
    return db.usageRun.count({ where: { userId: q.userId, kind: { in: KINDS }, status: "started", createdAt: { gte: q.since } } });
  },
};
