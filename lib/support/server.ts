/**
 * Contact us, the parts that need the server's own things (the database, the session, the AI service): what the
 * server knows of an account when a message is written, the AI reading kept with its ticket, and the two small counts
 * the workspace's frame shows (answers waiting for the person; tickets waiting for the admins).
 */
import { cache } from "react";
import { db } from "@/lib/db";
import { isAdminId } from "@/lib/admin/who";
import { myUsage } from "@/lib/billing/me";
import { browserOf, deviceOf } from "@/lib/visits/visit";
import { contextLines, parseContext, type AccountContext, type RunSeen } from "./context";
import { readTicket, readingIsSetUp } from "./reading";
import { prismaSupport, type SupportStore, type TicketRow } from "./store";
import { isKind, isUrgency, moreUrgent } from "./ticket";
import { ASKING_WHYS } from "@/lib/usage/why";

export const supportStore: SupportStore = prismaSupport(db);

/** How far back the runs that did not finish are looked for, and how many are kept with a ticket. */
const RUNS_BACK_MS = 48 * 3_600_000;
const RUNS_MAX = 5;
/** A run still "started" this soon after it began may simply be running (an analysis' request lives two minutes at most). */
const RUN_IN_FLIGHT_MS = 3 * 60_000;

/** A part that could not be read is left out: a message is never held up, or lost, over its details. */
async function soft<T>(what: string, get: () => Promise<T>, otherwise: T): Promise<T> {
  try {
    return await get();
  } catch (err) {
    console.error(`[support] could not read ${what}`, err instanceof Error ? err.name : err);
    return otherwise;
  }
}

/** What the server knows of the account as the message is written. Never throws. */
export async function accountContext(userId: string, req: Request, now: Date = new Date()): Promise<AccountContext> {
  const agent = req.headers.get("user-agent");
  const [admin, usage, runs] = await Promise.all([
    soft("who is an admin", () => isAdminId(userId), false),
    soft("the plan", () => myUsage(userId), null),
    soft<RunSeen[]>(
      "the runs",
      async () => {
        const rows = await db.usageRun.findMany({
          // A run that stopped to ask the person how to go on (a link its site refused: lib/usage/why.ts isAsking) did
          // not fail, and is not told to the desk as one that did.
          where: { userId, createdAt: { gte: new Date(now.getTime() - RUNS_BACK_MS) }, status: { in: ["failed", "free", "started"] }, OR: [{ why: null }, { why: { notIn: [...ASKING_WHYS] } }] },
          select: { createdAt: true, kind: true, status: true },
          orderBy: { createdAt: "desc" },
          take: RUNS_MAX * 2,
        });
        return rows
          .filter((r) => r.status !== "started" || now.getTime() - r.createdAt.getTime() > RUN_IN_FLIGHT_MS)
          .slice(0, RUNS_MAX)
          .map((r) => ({ at: r.createdAt.toISOString(), kind: r.kind, status: r.status }));
      },
      [],
    ),
  ]);
  return {
    device: deviceOf(agent),
    browser: browserOf(agent),
    plan: admin ? "admin" : usage ? (usage.plan === "plan" ? "plan" : "free") : null,
    credits: !admin && usage?.credits ? usage.credits : null,
    runs,
  };
}

export type ReadOutcome = "read" | "off" | "gone" | "failed";

/**
 * Read one ticket with the AI and keep the reading with it. "off": the AI service is not set up here. The urgency is
 * only ever raised by a reading (lib/support/ticket.ts moreUrgent). Never throws.
 */
export async function readAndKeep(id: number, store: SupportStore = supportStore): Promise<ReadOutcome> {
  if (!readingIsSetUp()) return "off";
  try {
    const row = await store.get(id);
    if (!row) return "gone";
    if (!isKind(row.kind)) return "failed";
    const reading = await readTicket({ kind: row.kind, message: row.message, lines: contextLines(parseContext(row.context), row.createdAt) });
    const urgency = isUrgency(row.urgency) ? moreUrgent(row.urgency, reading.urgency) : reading.urgency;
    return (await store.saveReading(id, { reading: JSON.stringify(reading), urgency })) ? "read" : "gone";
  } catch (err) {
    // The cause's own name only: a message's words never reach the log.
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause.name : "";
    console.error("[support] a ticket could not be read by the AI", err instanceof Error ? err.message : err, cause);
    return "failed";
  }
}

/** Answers waiting for this person, for the dot on their account menu. Null when it could not be read: no dot. */
export const answersWaiting = cache(async (userId: string | null | undefined): Promise<number | null> => {
  if (!userId) return null;
  return soft("the answers waiting", () => supportStore.unseenAnswers(userId), null);
});

/** Tickets waiting for an admin, for the count on Admin and on its Messages view. Read once per request. */
export const ticketsWaiting = cache(async (): Promise<number | null> => soft("the tickets waiting", () => supportStore.waiting(), null));

export type { TicketRow };
