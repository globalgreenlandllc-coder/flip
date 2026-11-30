/**
 * Who may run what, how often. A full analysis costs real money (the AI
 * photo reading), so each person gets a monthly allowance and a short-window
 * rate limit, and everyone together gets a daily ceiling. Quick Numbers costs
 * nothing to run, so it only has a rate limit.
 *
 * The monthly allowance is the free plan's (2026-11-29, the owner's choice at
 * launch: 5 full analyses a month; it was 40 while the site was a closed
 * beta). The people who run the site (lib/admin/access.ts) are not on the
 * free plan: `limitsFor` gives them a month of their own.
 *
 * Pure: the rules and the words. Where the runs are kept is a UsageStore
 * (prisma-store.ts in the app, a list in memory in tests).
 */

export type RunKind = "analyze" | "quick";

/**
 * started - in flight. Counts as paid for while it is recent: the AI may
 *           already have been asked. A run still "started" long after any run
 *           could be going (see STARTED_COUNTS_FOR_MINUTES) was cut off before
 *           it could say how it ended, and stops counting.
 * ok      - finished.
 * failed  - the AI answered and something went wrong after: paid for.
 * free    - ended without an answer from the AI: no photos, no price, a
 *           blocked link, an AI service that never answered. Not paid for.
 * refused - (AI pictures only) the picture service turned the photo or the
 *           instruction down. Not paid for, but counted: a person whose
 *           photos keep being refused is paused for the day (usage/pictures.ts).
 *
 * A run that is turned away by a limit leaves no row at all.
 */
export type RunStatus = "started" | "ok" | "failed" | "free" | "refused";

/** A function runs for two minutes at most. After this long a "started" row is a run that died, not one in flight. */
export const STARTED_COUNTS_FOR_MINUTES = 15;

export interface UsageLimits {
  /** Full analyses per person per calendar month (UTC). */
  monthlyAnalyses: number;
  /** Analyses that reached the AI, per person per window. */
  analysesPerWindow: number;
  /** Attempts of any kind at an analysis, per person per window: each one may fetch a page and photos. */
  attemptsPerWindow: number;
  /** Quick Numbers runs per person per window. */
  quickPerWindow: number;
  windowMinutes: number;
  /** Full analyses per day (UTC), everyone together: the ceiling on one day's AI bill. */
  dailyAnalysesAll: number;
  /**
   * The stretch `monthlyAnalyses` is counted over, when it is not the calendar month: a subscriber's own billing month
   * (lib/billing/allowance.ts). `end` is when the count starts again.
   */
  period?: { start: Date; end: Date };
  /** Which plan these are the limits of, for the words. Absent: the free plan. */
  plan?: "free" | "plan";
  /** The plan's renewal failed: the month counted is the last one paid for, and no new one opens until it is paid. */
  pastDue?: true;
  /** The plan has moved to a new month whose payment Stripe is still taking: the month counted is the last one paid for. */
  renewing?: true;
  /** What this person could buy when their month is spent, where anything is on sale to them (lib/billing/offers.ts). */
  offers?: Offers;
}

/** A way to get more analyses, as the limit message and the screen offer it. Prices are written out ("$9"). */
export interface Offers {
  /** Where to buy. */
  href: string;
  report: { price: string; analyses: number } | null;
  plan: { price: string; analyses: number } | null;
  /** A test key is connected: only admins are offered anything, and no real money moves. */
  test: boolean;
}

/** The offers as a sentence for the end of a limit message. Empty when there is nothing to offer. */
export function offerWords(offers: Offers | undefined): string {
  if (!offers) return "";
  const report = offers.report ? `buy ${offers.report.analyses === 1 ? "one more report" : `${offers.report.analyses} more reports`} for ${offers.report.price}` : "";
  const plan = offers.plan ? `start the monthly plan (${offers.plan.price} for ${offers.plan.analyses} analyses a month)` : "";
  const ways = [report, plan].filter(Boolean).join(", or ");
  return ways ? ` You can ${ways} under Plan & billing${offers.test ? " (test mode: no real money)" : ""}.` : "";
}

export const DEFAULT_LIMITS: UsageLimits = {
  monthlyAnalyses: 5,
  analysesPerWindow: 6,
  attemptsPerWindow: 30,
  quickPerWindow: 60,
  windowMinutes: 10,
  // Sign-ups are open (2026-11-29): this, with the lookup budget, is what bounds a day's bill, whatever the number of accounts.
  dailyAnalysesAll: 60,
};

function whole(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

/** The limits in force: the defaults, each replaceable by a setting on the project. */
export function limitsFromEnv(env: Record<string, string | undefined> = process.env): UsageLimits {
  return {
    monthlyAnalyses: whole(env.FLIP_MONTHLY_ANALYSES, DEFAULT_LIMITS.monthlyAnalyses),
    analysesPerWindow: whole(env.FLIP_ANALYSES_PER_10_MIN, DEFAULT_LIMITS.analysesPerWindow),
    attemptsPerWindow: whole(env.FLIP_ATTEMPTS_PER_10_MIN, DEFAULT_LIMITS.attemptsPerWindow),
    quickPerWindow: whole(env.FLIP_QUICK_PER_10_MIN, DEFAULT_LIMITS.quickPerWindow),
    windowMinutes: DEFAULT_LIMITS.windowMinutes,
    dailyAnalysesAll: whole(env.FLIP_DAILY_ANALYSES_ALL, DEFAULT_LIMITS.dailyAnalysesAll),
  };
}

/** An admin's full analyses per calendar month, unless FLIP_ADMIN_MONTHLY_ANALYSES says otherwise. */
export const DEFAULT_ADMIN_MONTHLY_ANALYSES = 200;

/**
 * The limits for one person. An admin (FLIP_ADMIN_EMAILS, a verified address) runs and tests the site, so their month
 * is not the free plan's: it is the larger of the two numbers. Everything else is the same for them: the short-window
 * limits, and the daily ceiling for everyone together, which is what bounds a day's AI bill. A month set to 0 switches
 * analyses off, for admins too.
 */
export function limitsFor(limits: UsageLimits, admin: boolean, env: Record<string, string | undefined> = process.env): UsageLimits {
  if (!admin || limits.monthlyAnalyses === 0) return limits;
  return { ...limits, monthlyAnalyses: Math.max(limits.monthlyAnalyses, whole(env.FLIP_ADMIN_MONTHLY_ANALYSES, DEFAULT_ADMIN_MONTHLY_ANALYSES)) };
}

/** The moments a count is taken between. */
export interface CountQuery {
  userId: string;
  kind: RunKind;
  monthStart: Date;
  windowStart: Date;
  dayStart: Date;
  /** "started" rows older than this no longer count as paid for. */
  startedSince: Date;
}

export interface RunCounts {
  /** This person's paid-for analyses this calendar month. */
  month: number;
  /** This person's paid-for analyses during the window. */
  windowPaid: number;
  /** This person's runs of the same kind during the window, however they ended. */
  windowAll: number;
  /** Everyone's paid-for analyses today. */
  dayAll: number;
}

export interface RunOutcome {
  status: RunStatus;
  photos?: number;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  ms?: number;
}

export interface UsageStore {
  /** Record a run as started; its id. */
  start(run: { userId: string; kind: RunKind; source?: string | null; at: Date }): Promise<string>;
  /** Counts as of the query's moments, the run just started included. */
  counts(query: CountQuery): Promise<RunCounts>;
  /** This person's paid-for analyses since `monthStart`: one cheap question, for showing where the month stands. */
  monthUsed(query: Pick<CountQuery, "userId" | "monthStart" | "startedSince">): Promise<number>;
  finish(id: string, outcome: RunOutcome): Promise<void>;
  /** Take a run back off the record: it was turned away, or could not be counted. */
  discard(id: string): Promise<void>;
  /**
   * Report credits (lib/billing), where the store has them. Asked only for a run past the period's own allowance:
   * "quota" when the run is within it after all (earlier runs were on credits), "credit" when one of the person's
   * report credits was taken for it, "none" when they have none (the run is then already off the record). One person's
   * runs are settled one at a time, so two arriving together never take two credits where one was owed, nor pass on
   * one credit together.
   */
  settle?(q: { userId: string; runId: string; at: Date; periodStart: Date; quota: number; startedSince: Date }): Promise<"quota" | "credit" | "none">;
  /** This person's runs on a report credit since `since`: they are not the period's own. */
  onCredit?(q: { userId: string; since: Date }): Promise<number>;
  /** The report credits this person has left. */
  creditsLeft?(q: { userId: string; at: Date }): Promise<number>;
}

export const monthStart = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
export const nextMonthStart = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
export const dayStart = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
export const nextDayStart = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + 1));
const startedSince = (at: Date) => new Date(at.getTime() - STARTED_COUNTS_FOR_MINUTES * 60_000);

/** Whether a run counts as paid for as of `since` (the query's startedSince). */
export function paidFor(status: RunStatus, startedAt: Date, since: Date): boolean {
  return status === "ok" || status === "failed" || (status === "started" && startedAt >= since);
}

/** What a person is shown about their month. */
export interface UsageSummary {
  used: number;
  limit: number;
  /** ISO date (YYYY-MM-DD) the monthly count starts again. */
  resetsOn: string;
  /** The plan the count is of. Absent: the free plan. */
  plan?: "free" | "plan";
  /** The report credits the person has left: given when a run used one, when a run was turned away, and where a page asks. */
  credits?: number;
  /** This run used one of the person's report credits. */
  usedCredit?: true;
  /** What the person could buy, when their month is spent and something is on sale to them. */
  offers?: Offers;
}

export type LimitReason = "monthly" | "window" | "daily";

export type Admission =
  | { ok: true; runId: string; usage: UsageSummary }
  | { ok: false; reason: LimitReason; message: string; retryAfterSeconds: number; usage: UsageSummary };

const longDate = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
/** "about 5 hours", "under an hour": how long until a moment, for a person in any time zone (the day here is UTC's). */
export function hoursUntil(then: Date, now: Date): string {
  const hours = Math.round((then.getTime() - now.getTime()) / 3_600_000);
  return hours < 1 ? "under an hour" : `about ${hours} hour${hours === 1 ? "" : "s"}`;
}

/**
 * Let a run in, or turn it away. The run is written down first and counted
 * second, so two requests arriving together see each other: a burst can be
 * turned away too eagerly, never let through. A run that is turned away, or
 * that cannot be counted, is taken back off the record, so neither a limit
 * nor a database hiccup ever uses up anybody's allowance.
 */
export async function admit(store: UsageStore, limits: UsageLimits, run: { userId: string; kind: RunKind; source?: string | null; at: Date }): Promise<Admission> {
  const { at } = run;
  // The stretch the allowance is counted over: the calendar month, or a subscriber's own billing month.
  const periodStart = limits.period?.start ?? monthStart(at);
  const periodEnd = limits.period?.end ?? nextMonthStart(at);
  const runId = await store.start(run);
  let counts: RunCounts;
  /** How a run past the period's own allowance was settled: within it after all, on a report credit, or not at all. */
  let settled: "quota" | "credit" | "none" | null = null;
  let onCredit = 0;
  let credits: number | undefined;
  try {
    counts = await store.counts({
      userId: run.userId,
      kind: run.kind,
      monthStart: periodStart,
      windowStart: new Date(at.getTime() - limits.windowMinutes * 60_000),
      dayStart: dayStart(at),
      startedSince: startedSince(at),
    });
    if (run.kind === "analyze" && counts.month > limits.monthlyAnalyses && store.settle) {
      settled = await store.settle({ userId: run.userId, runId, at, periodStart, quota: limits.monthlyAnalyses, startedSince: startedSince(at) });
      onCredit = (await store.onCredit?.({ userId: run.userId, since: periodStart })) ?? 0;
      credits = await store.creditsLeft?.({ userId: run.userId, at });
    }
  } catch (err) {
    await store.discard(runId).catch(() => {});
    throw err;
  }
  const monthly = counts.month > limits.monthlyAnalyses && (settled === null || settled === "none");
  const summary = (paid: number): UsageSummary => ({
    // Runs on a report credit are not the period's own.
    used: Math.min(Math.max(0, paid - onCredit), limits.monthlyAnalyses),
    limit: limits.monthlyAnalyses,
    resetsOn: periodEnd.toISOString().slice(0, 10),
    ...(limits.plan ? { plan: limits.plan } : {}),
    ...(credits !== undefined ? { credits } : {}),
  });

  let refusal: { reason: LimitReason; message: string; retryAfterSeconds: number } | null = null;
  const windowSeconds = limits.windowMinutes * 60;
  const wait = "Give it a few minutes and try again.";
  if (run.kind === "quick") {
    if (counts.windowAll > limits.quickPerWindow) refusal = { reason: "window", message: `That is a lot of runs in ${limits.windowMinutes} minutes. ${wait}`, retryAfterSeconds: windowSeconds };
  } else if (monthly) {
    const month = limits.plan === "plan" ? "of this billing month" : "for this month";
    refusal = {
      reason: "monthly",
      message: limits.pastDue
        ? `You have used all ${limits.monthlyAnalyses} analyses of the month you paid for, and the payment for the next one did not go through. Update your card under Plan & billing: the new month's analyses open once it is paid. Quick numbers and your saved deals still work.${offerWords(limits.offers)}`
        : limits.renewing
          ? `You have used all ${limits.monthlyAnalyses} analyses of the month you paid for. Stripe is taking the payment for the next month now: its analyses open as soon as it is paid. Quick numbers and your saved deals still work.${offerWords(limits.offers)}`
          : `You have used all ${limits.monthlyAnalyses} analyses ${month}. The count starts again on ${longDate(periodEnd)}. Quick numbers and your saved deals still work.${offerWords(limits.offers)}`,
      retryAfterSeconds: Math.max(1, Math.ceil((periodEnd.getTime() - at.getTime()) / 1000)),
    };
  } else if (counts.windowPaid > limits.analysesPerWindow) {
    refusal = { reason: "window", message: `That is ${limits.analysesPerWindow} analyses in ${limits.windowMinutes} minutes, the most one person can run that fast. ${wait}`, retryAfterSeconds: windowSeconds };
  } else if (counts.windowAll > limits.attemptsPerWindow) {
    refusal = { reason: "window", message: `That is a lot of tries in ${limits.windowMinutes} minutes. ${wait}`, retryAfterSeconds: windowSeconds };
  } else if (counts.dayAll > limits.dailyAnalysesAll) {
    refusal = {
      reason: "daily",
      message: `RenoFlip has run all the full analyses it allows in one day, for everyone together. It opens again in ${hoursUntil(nextDayStart(at), at)}. Quick numbers and your saved deals still work.`,
      retryAfterSeconds: Math.ceil((nextDayStart(at).getTime() - at.getTime()) / 1000),
    };
  }

  if (!refusal) return { ok: true, runId, usage: { ...summary(counts.month), ...(settled === "credit" ? { usedCredit: true as const } : {}) } };
  // If it cannot be taken back it stays "started", and stops counting by itself (STARTED_COUNTS_FOR_MINUTES). A store
  // with report credits gives the run's credit back when the run is taken off the record (lib/billing/usage.ts).
  await store.discard(runId).catch(() => {});
  if (settled === "credit" && credits !== undefined) credits += 1;
  // The count above included this run; turned away, it is not one of theirs.
  const usage = summary(counts.month - (run.kind === "analyze" ? 1 : 0) + (settled === "credit" ? 1 : 0));
  return { ok: false, ...refusal, usage: { ...usage, ...(credits !== undefined ? { credits } : {}), ...(refusal.reason === "monthly" && limits.offers ? { offers: limits.offers } : {}) } };
}

/** A person's month so far, without starting a run. */
export async function usageSummary(store: UsageStore, limits: UsageLimits, userId: string, at: Date): Promise<UsageSummary> {
  const since = limits.period?.start ?? monthStart(at);
  const paid = await store.monthUsed({ userId, monthStart: since, startedSince: startedSince(at) });
  // Runs on a report credit are not the period's own; asked only where the store has credits and the count is past the allowance.
  const onCredit = paid > limits.monthlyAnalyses ? ((await store.onCredit?.({ userId, since })) ?? 0) : 0;
  return {
    used: Math.min(Math.max(0, paid - onCredit), limits.monthlyAnalyses),
    limit: limits.monthlyAnalyses,
    resetsOn: (limits.period?.end ?? nextMonthStart(at)).toISOString().slice(0, 10),
    ...(limits.plan ? { plan: limits.plan } : {}),
  };
}

/** The store as a plain list, for tests and scripts. Same counting rules as the database store. */
export class MemoryUsageStore implements UsageStore {
  runs: { id: string; userId: string; kind: RunKind; source: string | null; at: Date; outcome: RunOutcome }[] = [];
  private made = 0;

  async start(run: { userId: string; kind: RunKind; source?: string | null; at: Date }): Promise<string> {
    const id = `run_${++this.made}`;
    this.runs.push({ id, userId: run.userId, kind: run.kind, source: run.source ?? null, at: run.at, outcome: { status: "started" } });
    return id;
  }

  async counts(q: CountQuery): Promise<RunCounts> {
    const paid = (r: { at: Date; outcome: RunOutcome }) => paidFor(r.outcome.status, r.at, q.startedSince);
    const analyses = this.runs.filter((r) => r.kind === "analyze");
    const mine = this.runs.filter((r) => r.userId === q.userId && r.kind === q.kind && r.at >= q.windowStart);
    return {
      month: analyses.filter((r) => r.userId === q.userId && r.at >= q.monthStart && paid(r)).length,
      windowPaid: mine.filter(paid).length,
      windowAll: mine.length,
      dayAll: analyses.filter((r) => r.at >= q.dayStart && paid(r)).length,
    };
  }

  async monthUsed(q: Pick<CountQuery, "userId" | "monthStart" | "startedSince">): Promise<number> {
    return this.runs.filter((r) => r.kind === "analyze" && r.userId === q.userId && r.at >= q.monthStart && paidFor(r.outcome.status, r.at, q.startedSince)).length;
  }

  async finish(id: string, outcome: RunOutcome): Promise<void> {
    const run = this.runs.find((r) => r.id === id);
    if (run) run.outcome = outcome;
  }

  async discard(id: string): Promise<void> {
    this.runs = this.runs.filter((r) => r.id !== id);
  }
}
