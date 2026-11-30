/**
 * The free allowance for AI pictures (2026-11-28, the owner's choice): each person gets 10 renovation pictures and 5
 * staging pictures a calendar month (UTC), free; everyone together gets a daily ceiling on the picture bill. A picture
 * is counted like an analysis (limits.ts): written down first, then counted, so a burst is turned away too eagerly,
 * never let through; one turned away leaves no row. A picture the service did not draw (refused, no answer) costs
 * nothing and is marked "free".
 *
 * Pure: the rules and the words. The rows are the UsageRun table's, with kind "picture" or "stage"
 * (pictures-store.ts), or a list in tests.
 */
import { STARTED_COUNTS_FOR_MINUTES, dayStart, monthStart, nextDayStart, nextMonthStart, paidFor, type RunOutcome } from "./limits";

export type PictureKind = "picture" | "stage";

export interface PictureLimits {
  /** Renovation pictures per person per month. */
  monthlyPictures: number;
  /** Staging pictures per person per month. */
  monthlyStaging: number;
  /** Pictures of both kinds per day (UTC), everyone together; refusals count. */
  dailyAll: number;
  /** Refusals by the picture service per person per day, past which that person's pictures pause until tomorrow. */
  refusalsPerDay: number;
  /** The stretch the two monthly numbers are counted over, when it is not the calendar month: a subscriber's billing month. */
  period?: { start: Date; end: Date };
  /** A sentence for the end of the "month is used up" message: what the person could buy (lib/billing/offers.ts). */
  offer?: string;
}

export const DEFAULT_PICTURE_LIMITS: PictureLimits = { monthlyPictures: 10, monthlyStaging: 5, dailyAll: 200, refusalsPerDay: 3 };

function whole(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

export function pictureLimitsFromEnv(env: Record<string, string | undefined> = process.env): PictureLimits {
  return {
    monthlyPictures: whole(env.FLIP_MONTHLY_PICTURES, DEFAULT_PICTURE_LIMITS.monthlyPictures),
    monthlyStaging: whole(env.FLIP_MONTHLY_STAGING, DEFAULT_PICTURE_LIMITS.monthlyStaging),
    dailyAll: whole(env.FLIP_DAILY_PICTURES_ALL, DEFAULT_PICTURE_LIMITS.dailyAll),
    refusalsPerDay: whole(env.FLIP_PICTURE_REFUSALS_PER_DAY, DEFAULT_PICTURE_LIMITS.refusalsPerDay),
  };
}

export interface PictureCounts {
  /** This person's paid-for pictures of this kind this month. */
  month: number;
  /** Everyone's pictures of both kinds today: paid for, or refused by the service. */
  dayAll: number;
  /** This person's pictures the service refused today. */
  refusedToday: number;
}

export interface PictureStore {
  start(run: { userId: string; kind: PictureKind; at: Date }): Promise<string>;
  counts(q: { userId: string; kind: PictureKind; monthStart: Date; dayStart: Date; startedSince: Date }): Promise<PictureCounts>;
  /** This person's paid-for pictures of each kind this month. */
  monthUsed(q: { userId: string; monthStart: Date; startedSince: Date }): Promise<Record<PictureKind, number>>;
  finish(id: string, outcome: RunOutcome): Promise<void>;
  discard(id: string): Promise<void>;
  /**
   * How many of this person's pictures (of either kind) were started since `since` and are not finished: being drawn
   * right now. A screen whose request lost its answer waits for these rather than draw the same picture again.
   */
  drawingNow?(q: { userId: string; since: Date }): Promise<number>;
}

/** Where a person's month stands, for the screen: "7 of 10 renovation pictures left this month". */
export interface PictureAllowance {
  picture: { used: number; limit: number };
  stage: { used: number; limit: number };
  /** ISO date the counts start again. */
  resetsOn: string;
  /** Set when the month could not be read: the limits are the ones in force, and `used` says nothing. */
  unread?: true;
}

const startedSince = (at: Date) => new Date(at.getTime() - STARTED_COUNTS_FOR_MINUTES * 60_000);
const longDate = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

export function allowanceOf(limits: PictureLimits, used: Record<PictureKind, number>, at: Date): PictureAllowance {
  return {
    picture: { used: Math.min(Math.max(0, used.picture), limits.monthlyPictures), limit: limits.monthlyPictures },
    stage: { used: Math.min(Math.max(0, used.stage), limits.monthlyStaging), limit: limits.monthlyStaging },
    resetsOn: (limits.period?.end ?? nextMonthStart(at)).toISOString().slice(0, 10),
  };
}

export async function pictureAllowance(store: PictureStore, limits: PictureLimits, userId: string, at: Date): Promise<PictureAllowance> {
  return allowanceOf(limits, await store.monthUsed({ userId, monthStart: limits.period?.start ?? monthStart(at), startedSince: startedSince(at) }), at);
}

/** The allowance when the month cannot be read: the limits in force, and nothing claimed about what was used. */
export function unreadAllowance(limits: PictureLimits, at: Date): PictureAllowance {
  return { ...allowanceOf(limits, { picture: 0, stage: 0 }, at), unread: true };
}

export type PictureAdmission = { ok: true; runId: string } | { ok: false; reason: "monthly" | "daily" | "refusals"; message: string; retryAfterSeconds: number };

/** Let a picture in, or turn it away before anything is asked of the picture service. */
export async function admitPicture(store: PictureStore, limits: PictureLimits, run: { userId: string; kind: PictureKind; at: Date }): Promise<PictureAdmission> {
  const { at } = run;
  const periodStart = limits.period?.start ?? monthStart(at);
  const periodEnd = limits.period?.end ?? nextMonthStart(at);
  const runId = await store.start(run);
  let counts: PictureCounts;
  try {
    counts = await store.counts({ userId: run.userId, kind: run.kind, monthStart: periodStart, dayStart: dayStart(at), startedSince: startedSince(at) });
  } catch (err) {
    await store.discard(runId).catch(() => {});
    throw err;
  }
  const limit = run.kind === "stage" ? limits.monthlyStaging : limits.monthlyPictures;
  let refusal: { reason: "monthly" | "daily" | "refusals"; message: string; retryAfterSeconds: number } | null = null;
  if (counts.refusedToday >= limits.refusalsPerDay) {
    refusal = {
      reason: "refusals",
      message: `The picture service turned down ${counts.refusedToday} of your photos today, so AI pictures are paused for you until tomorrow. The numbers work as before.`,
      retryAfterSeconds: Math.ceil((nextDayStart(at).getTime() - at.getTime()) / 1000),
    };
  } else if (counts.month > limit) {
    const what = run.kind === "stage" ? "staging pictures" : "renovation pictures";
    refusal = {
      reason: "monthly",
      message: `You have used all ${limit} ${what} for this month. The count starts again on ${longDate(periodEnd)}. Pictures you made are still here, and the numbers work as before.${limits.offer ?? ""}`,
      retryAfterSeconds: Math.max(1, Math.ceil((periodEnd.getTime() - at.getTime()) / 1000)),
    };
  } else if (counts.dayAll > limits.dailyAll) {
    refusal = {
      reason: "daily",
      message: "RenoFlip has reached today's limit on AI pictures for everyone. It opens again tomorrow. Pictures you made are still here.",
      retryAfterSeconds: Math.ceil((nextDayStart(at).getTime() - at.getTime()) / 1000),
    };
  }
  if (!refusal) return { ok: true, runId };
  await store.discard(runId).catch(() => {});
  return { ok: false, ...refusal };
}

/** The store as a plain list, for tests. Same counting rules as the database store. */
export class MemoryPictureStore implements PictureStore {
  runs: { id: string; userId: string; kind: PictureKind; at: Date; outcome: RunOutcome }[] = [];
  private made = 0;
  async start(run: { userId: string; kind: PictureKind; at: Date }): Promise<string> {
    const id = `pic_${++this.made}`;
    this.runs.push({ id, userId: run.userId, kind: run.kind, at: run.at, outcome: { status: "started" } });
    return id;
  }
  async counts(q: { userId: string; kind: PictureKind; monthStart: Date; dayStart: Date; startedSince: Date }): Promise<PictureCounts> {
    const paid = (r: { at: Date; outcome: RunOutcome }) => paidFor(r.outcome.status, r.at, q.startedSince);
    return {
      month: this.runs.filter((r) => r.userId === q.userId && r.kind === q.kind && r.at >= q.monthStart && paid(r)).length,
      dayAll: this.runs.filter((r) => r.at >= q.dayStart && (paid(r) || r.outcome.status === "refused")).length,
      refusedToday: this.runs.filter((r) => r.userId === q.userId && r.at >= q.dayStart && r.outcome.status === "refused").length,
    };
  }
  async monthUsed(q: { userId: string; monthStart: Date; startedSince: Date }): Promise<Record<PictureKind, number>> {
    const mine = this.runs.filter((r) => r.userId === q.userId && r.at >= q.monthStart && paidFor(r.outcome.status, r.at, q.startedSince));
    return { picture: mine.filter((r) => r.kind === "picture").length, stage: mine.filter((r) => r.kind === "stage").length };
  }
  async finish(id: string, outcome: RunOutcome): Promise<void> {
    const run = this.runs.find((r) => r.id === id);
    if (run) run.outcome = outcome;
  }
  async discard(id: string): Promise<void> {
    this.runs = this.runs.filter((r) => r.id !== id);
  }
  async drawingNow(q: { userId: string; since: Date }): Promise<number> {
    return this.runs.filter((r) => r.userId === q.userId && r.at >= q.since && r.outcome.status === "started").length;
  }
}
