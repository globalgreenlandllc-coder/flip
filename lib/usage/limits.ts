/**
 * Who may run what, how often. A full analysis costs real money (the AI
 * photo reading), so each person has an allowance and a short-window rate
 * limit, and everyone together gets a daily ceiling. Quick Numbers costs
 * nothing to run, so it only has a rate limit.
 *
 * The allowance (2026-12-01, the owner's choice "Use the design's pricing";
 * it was 5 free full analyses a month until then):
 *   - no plan       the FIRST full analysis is free, once per account, for
 *                   life (`first`); after it, a single analysis bought, one
 *                   run at a time. There is no free month any more.
 *   - monthly plan  the plan's analyses in each billing cycle
 *                   (`monthlyAnalyses` over `period`), then single analyses.
 *   - an admin      a month of their own (`limitsFor`).
 * Only a run that gives a result uses any of it ("ok", or one still in
 * flight); a run that fails, ends without an answer or is turned away uses
 * nothing, so retrying a failed run is never a second charge.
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

/**
 * How long a free first analysis held by a run in flight stays held (2026-12-01): a run lasts two minutes at most (the
 * route's maxDuration, 120 s), so a hold older than this is a run that died, and the free analysis is the person's again.
 */
export const FIRST_HOLD_MINUTES = 3;

export interface UsageLimits {
  /**
   * Full analyses per period: a subscriber's billing cycle (`period`), or an admin's calendar month (UTC). 0 for
   * someone with no plan: their allowance is `first`, then single analyses bought.
   */
  monthlyAnalyses: number;
  /**
   * Someone with no plan who is not an admin: the free analyses they have for life (one, by default: the owner's
   * "first listing analysis is free"). A run takes one of these first, then a single analysis bought. Absent: a plan or
   * an admin, whose allowance is `monthlyAnalyses`.
   */
  first?: number;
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

/**
 * "Choose how to continue": what RenoFlip sells for more analyses, with the prices in force (written out, "$12"),
 * whether or not this person can buy it right now. `open` false: buying is not open yet (no key, or selling is off
 * and this is not an admin); the prices are still said, and that buying is not open, never a button that goes nowhere.
 */
export interface Offers {
  /** Where to buy (or read about buying). */
  href: string;
  /** A single listing analysis (one full analysis, bought once). Kept as "report" in the records. */
  report: { price: string; analyses: number } | null;
  /** The monthly plan; null for someone who has it (or one still open at Stripe). */
  plan: { price: string; analyses: number } | null;
  /** This person can buy now. */
  open: boolean;
  /** A test key is connected: only admins are offered anything, and no real money moves. */
  test: boolean;
}

/** "a single listing analysis for $12", "3 single listing analyses for $30". */
export const singleWords = (o: { price: string; analyses: number }) => (o.analyses === 1 ? `a single listing analysis for ${o.price}` : `${o.analyses} listing analyses for ${o.price}`);

/** The offers as a sentence for the end of a limit message. Empty when there is nothing to offer. */
export function offerWords(offers: Offers | undefined): string {
  if (!offers) return "";
  const report = offers.report ? singleWords(offers.report) : "";
  const plan = offers.plan ? `the monthly plan, ${offers.plan.price} for ${offers.plan.analyses} analyses each billing cycle` : "";
  const ways = [report, plan].filter(Boolean).join(", or ");
  if (!ways) return "";
  if (!offers.open) return ` Choose how to continue: ${ways}. Buying is not open yet; it will be under Plan & billing.`;
  return ` Choose how to continue under Plan & billing: ${ways}${offers.test ? " (test mode: no real money)" : ""}.`;
}

/** The free analyses someone with no plan has for life, unless the project or Admin → Plans & limits says otherwise. */
export const DEFAULT_FIRST_ANALYSES = 1;

export const DEFAULT_LIMITS: UsageLimits = {
  // No free month any more (2026-12-01): someone with no plan has `first`, set from the plan settings.
  monthlyAnalyses: 0,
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

/**
 * The limits in force: the defaults, each replaceable by a setting on the project. FLIP_MONTHLY_ANALYSES (the free
 * month, until 2026-12-01) is no longer read: there is no free month. FLIP_FREE_ANALYSES is the free first analyses
 * for life when Admin → Plans & limits has saved nothing.
 */
export function limitsFromEnv(env: Record<string, string | undefined> = process.env): UsageLimits {
  return {
    monthlyAnalyses: DEFAULT_LIMITS.monthlyAnalyses,
    first: whole(env.FLIP_FREE_ANALYSES, DEFAULT_FIRST_ANALYSES),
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
 * The limits for one person. An admin (FLIP_ADMIN_EMAILS, a verified address) runs and tests the site, so their
 * allowance is a month of their own, never less than a plan's: the larger of the two numbers, counted over the calendar
 * month or the plan's billing cycle. They have no free first analysis (they do not need one). Everything else is the
 * same for them: the short-window limits, and the daily ceiling for everyone together, which is what bounds a day's AI
 * bill (a ceiling of 0 switches analyses off, for admins too).
 */
export function limitsFor(limits: UsageLimits, admin: boolean, env: Record<string, string | undefined> = process.env): UsageLimits {
  if (!admin) return limits;
  const own: UsageLimits = { ...limits, monthlyAnalyses: Math.max(limits.monthlyAnalyses, whole(env.FLIP_ADMIN_MONTHLY_ANALYSES, DEFAULT_ADMIN_MONTHLY_ANALYSES)) };
  delete own.first;
  return own;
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
  /** This person's analyses this period that use the allowance (countsToward: a result, or still in flight). */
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
  /** This person's analyses since `monthStart` that use the allowance: one cheap question, for showing where it stands. */
  monthUsed(query: Pick<CountQuery, "userId" | "monthStart" | "startedSince">): Promise<number>;
  /**
   * How a run ended. A run that took a free first analysis keeps it only when it gives a result ("ok"); ending any
   * other way gives the free analysis back.
   */
  finish(id: string, outcome: RunOutcome): Promise<void>;
  /** Take a run back off the record: it was turned away, or could not be counted. A free analysis it took comes back. */
  discard(id: string): Promise<void>;
  /**
   * The free first analyses (lib/usage, 2026-12-01): take one for this run if the person has one left of `allowance`
   * (used ones, and ones held by a run still in flight since `heldSince`). One person's are taken one at a time, so two
   * tabs or two devices never take the same free analysis twice. A person with no free analysis on record who already
   * has a full analysis that gave a result has used theirs (as the migration of 2026-12-02 marks it): it is written down
   * then. True: this run has it.
   */
  takeFirst?(q: { userId: string; runId: string; at: Date; allowance: number; heldSince: Date }): Promise<boolean>;
  /**
   * The person's free first analyses: `used` (a run gave a result; a hold whose run is recorded "ok" counts as used too)
   * and `held` (a run still in flight since `heldSince`).
   */
  firstCount?(q: { userId: string; heldSince: Date }): Promise<{ used: number; held: number }>;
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
const heldSince = (at: Date) => new Date(at.getTime() - FIRST_HOLD_MINUTES * 60_000);

/**
 * Whether a run cost RenoFlip money as of `since` (the query's startedSince): what the short window and the day's
 * ceiling count, because a run whose photos the AI read costs the same whatever happened after.
 */
export function paidFor(status: RunStatus, startedAt: Date, since: Date): boolean {
  return status === "ok" || status === "failed" || (status === "started" && startedAt >= since);
}

/**
 * Whether a run uses the person's allowance as of `since` (2026-12-01): it gave a result, or it is still in flight. A
 * run that failed after the AI answered is RenoFlip's to pay for, not the person's: retrying it costs them nothing.
 */
export function countsToward(status: RunStatus, startedAt: Date, since: Date): boolean {
  return status === "ok" || (status === "started" && startedAt >= since);
}

/** What a person is shown about their allowance. */
export interface UsageSummary {
  /** The period's analyses used (a plan's billing cycle, an admin's month). 0 with `limit` 0 for someone with no plan. */
  used: number;
  limit: number;
  /** ISO date (YYYY-MM-DD) the period's count starts again (a plan's renewal, an admin's 1st of the month). */
  resetsOn: string;
  /** The plan the count is of. Absent: no plan. */
  plan?: "free" | "plan";
  /** Someone with no plan: their free first analyses for life, and how many are used (or held by a run in flight). */
  first?: { allowance: number; used: number };
  /** The single analyses (report credits) the person has left: given when a run used one, when a run was turned away, and where a page asks. */
  credits?: number;
  /** This run used one of the person's single analyses bought. */
  usedCredit?: true;
  /** This run used the person's free first analysis. */
  usedFirst?: true;
  /** "Choose how to continue": what RenoFlip sells for more, when nothing is left (open or not: Offers.open). */
  offers?: Offers;
}

/**
 * What the next full analysis would run on, as the server takes it (admit): the period's own ("plan", a plan's billing
 * cycle; "month", an admin's month), else the free first analysis, else a single analysis bought; "none" when nothing
 * is left.
 */
export type NextRun = "plan" | "month" | "first" | "single" | "none";
export function nextRunUses(u: Pick<UsageSummary, "used" | "limit" | "first" | "credits" | "plan">): NextRun {
  if (u.used < u.limit) return u.plan === "plan" ? "plan" : "month";
  if (u.first && u.first.used < u.first.allowance) return "first";
  if ((u.credits ?? 0) > 0) return "single";
  return "none";
}

/**
 * The allowance in a few words, for the chips and the line under the Analyze button:
 *   no plan       "Your free analysis: available" / "Your free analysis: used" (+ " · 2 single analyses left");
 *                 "Full analyses are paid" when an admin set no free analysis
 *   plan          "7 of 20 this cycle, renews December 30" (+ single analyses)
 *   admin         "18 of 200 this month (admin)"
 */
export function allowanceWords(u: Pick<UsageSummary, "used" | "limit" | "first" | "credits" | "resetsOn" | "plan">, admin = false): string {
  const day = new Date(`${u.resetsOn}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  const singles = u.credits ? ` · ${u.credits} single analys${u.credits === 1 ? "is" : "es"} left` : "";
  if (u.first && u.first.allowance === 0) return `Full analyses are paid${singles}`;
  if (u.first) {
    const left = Math.max(0, u.first.allowance - u.first.used);
    const state = u.first.allowance > 1 ? (left > 0 ? `${left} of ${u.first.allowance} available` : "used") : left > 0 ? "available" : "used";
    return `${u.first.allowance > 1 ? "Your free analyses" : "Your free analysis"}: ${state}${singles}`;
  }
  if (u.plan === "plan") return `${u.used} of ${u.limit} this cycle, renews ${day}${singles}`;
  return `${u.used} of ${u.limit} this month${admin ? " (admin)" : ""}${singles}`;
}

/** What is left to run on, whatever the plan: the period's, the free first ones, and single analyses bought. */
export function analysesLeft(u: Pick<UsageSummary, "used" | "limit" | "first" | "credits">): number {
  const period = Math.max(0, u.limit - u.used);
  const first = u.first ? Math.max(0, u.first.allowance - u.first.used) : 0;
  return period + first + (u.credits ?? 0);
}

/** "running": the person's free analysis is held by a run still going in another tab or window. */
export type LimitReason = "monthly" | "running" | "window" | "daily";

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
 *
 * What a full analysis runs on, first that has room: the period's own
 * allowance (a plan's billing cycle, an admin's month); for someone with no
 * plan, their free first analysis; then a single analysis they bought. With
 * none of these it is turned away, and the answer says how to continue.
 */
export async function admit(store: UsageStore, limits: UsageLimits, run: { userId: string; kind: RunKind; source?: string | null; at: Date }): Promise<Admission> {
  const { at } = run;
  // The stretch the allowance is counted over: the calendar month, or a subscriber's own billing cycle.
  const periodStart = limits.period?.start ?? monthStart(at);
  const periodEnd = limits.period?.end ?? nextMonthStart(at);
  const runId = await store.start(run);
  let counts: RunCounts;
  /** How a run past the period's own allowance was settled: within it after all, on a free first analysis, on a single analysis bought, or not at all. */
  let settled: "quota" | "first" | "credit" | "none" | null = null;
  let onCredit = 0;
  let credits: number | undefined;
  let firsts: { used: number; held: number } | undefined;
  const since = startedSince(at);
  try {
    counts = await store.counts({
      userId: run.userId,
      kind: run.kind,
      monthStart: periodStart,
      windowStart: new Date(at.getTime() - limits.windowMinutes * 60_000),
      dayStart: dayStart(at),
      startedSince: since,
    });
    if (run.kind === "analyze" && counts.month > limits.monthlyAnalyses) {
      // The free first analysis comes before anything bought.
      if (limits.first !== undefined && limits.first > 0 && store.takeFirst && (await store.takeFirst({ userId: run.userId, runId, at, allowance: limits.first, heldSince: heldSince(at) }))) settled = "first";
      else if (store.settle) settled = await store.settle({ userId: run.userId, runId, at, periodStart, quota: limits.monthlyAnalyses, startedSince: since });
      else settled = "none";
      if (store.onCredit) onCredit = await store.onCredit({ userId: run.userId, since: periodStart });
      credits = await store.creditsLeft?.({ userId: run.userId, at });
    }
    if (run.kind === "analyze" && limits.first !== undefined) firsts = (await store.firstCount?.({ userId: run.userId, heldSince: heldSince(at) })) ?? { used: 0, held: settled === "first" ? 1 : 0 };
  } catch (err) {
    await store.discard(runId).catch(() => {});
    throw err;
  }
  const covered = settled === null || settled === "quota" || settled === "first" || settled === "credit";
  const summary = (paid: number, firstNow?: number): UsageSummary => ({
    // Runs on a single analysis bought, or on the free first one, are not the period's own.
    used: Math.min(Math.max(0, paid - onCredit - (firstNow ?? 0)), limits.monthlyAnalyses),
    limit: limits.monthlyAnalyses,
    resetsOn: periodEnd.toISOString().slice(0, 10),
    ...(limits.plan ? { plan: limits.plan } : {}),
    ...(limits.first !== undefined ? { first: { allowance: limits.first, used: Math.min(firstNow ?? 0, limits.first) } } : {}),
    ...(credits !== undefined ? { credits } : {}),
  });

  let refusal: { reason: LimitReason; message: string; retryAfterSeconds: number } | null = null;
  const windowSeconds = limits.windowMinutes * 60;
  const wait = "Give it a few minutes and try again.";
  if (run.kind === "quick") {
    if (counts.windowAll > limits.quickPerWindow) refusal = { reason: "window", message: `That is a lot of runs in ${limits.windowMinutes} minutes. ${wait}`, retryAfterSeconds: windowSeconds };
  } else if (!covered && limits.first !== undefined && firsts && firsts.held > 0 && firsts.used < limits.first) {
    // Not used: held by a run still going in another tab or window. It is not "used" until that run gives a result.
    refusal = {
      reason: "running",
      message: `Your free analysis is running in another tab or window. Its result shows there, and is saved in My deals. ${wait}`,
      retryAfterSeconds: FIRST_HOLD_MINUTES * 60,
    };
  } else if (!covered) {
    const keep = "Your saved reports stay open, and Quick numbers still works.";
    let message: string;
    if (limits.first !== undefined) {
      message =
        limits.first === 0
          ? `Full analyses are not free on RenoFlip. ${keep}${offerWords(limits.offers)}`
          : `Your free analysis is used. ${keep}${offerWords(limits.offers)}`;
    } else if (limits.pastDue) {
      message = `You have used all ${limits.monthlyAnalyses} analyses of the billing cycle you paid for, and the payment for the next one did not go through. Update your card under Plan & billing: the new cycle's analyses open once it is paid. ${keep}${offerWords(limits.offers)}`;
    } else if (limits.renewing) {
      message = `You have used all ${limits.monthlyAnalyses} analyses of the billing cycle you paid for. Stripe is taking the payment for the next one now: its analyses open as soon as it is paid. ${keep}${offerWords(limits.offers)}`;
    } else {
      const cycle = limits.plan === "plan" ? "of this billing cycle" : "for this month";
      message = `You have used all ${limits.monthlyAnalyses} analyses ${cycle}. The count starts again on ${longDate(periodEnd)}. ${keep}${offerWords(limits.offers)}`;
    }
    refusal = {
      reason: "monthly",
      message,
      // With no plan nothing comes back by itself: a day is as good a wait as any for a client that honours it.
      retryAfterSeconds: limits.first !== undefined ? 86_400 : Math.max(1, Math.ceil((periodEnd.getTime() - at.getTime()) / 1000)),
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

  if (!refusal) {
    return {
      ok: true,
      runId,
      usage: { ...summary(counts.month, firsts ? firsts.used + firsts.held : undefined), ...(settled === "credit" ? { usedCredit: true as const } : {}), ...(settled === "first" ? { usedFirst: true as const } : {}) },
    };
  }
  // If it cannot be taken back it stays "started", and stops counting by itself (STARTED_COUNTS_FOR_MINUTES). A store
  // with single analyses gives the run's back when the run is taken off the record (lib/billing/usage.ts), and the free
  // first analysis comes back with it (the store's discard).
  await store.discard(runId).catch(() => {});
  if (settled === "credit" && credits !== undefined) credits += 1;
  const firstNow = firsts ? firsts.used + firsts.held : undefined;
  const firstAfter = settled === "first" && firstNow !== undefined ? Math.max(0, firstNow - 1) : firstNow;
  // The count above included this run; turned away, it is not one of theirs.
  const usage = summary(counts.month - (run.kind === "analyze" ? 1 : 0) + (settled === "credit" ? 1 : 0) + (settled === "first" ? 1 : 0), firstAfter);
  return { ok: false, ...refusal, usage: { ...usage, ...(credits !== undefined ? { credits } : {}), ...(refusal.reason === "monthly" && limits.offers ? { offers: limits.offers } : {}) } };
}

/** A person's allowance so far, without starting a run. */
export async function usageSummary(store: UsageStore, limits: UsageLimits, userId: string, at: Date): Promise<UsageSummary> {
  const since = limits.period?.start ?? monthStart(at);
  const paid = await store.monthUsed({ userId, monthStart: since, startedSince: startedSince(at) });
  const firsts = limits.first !== undefined ? await store.firstCount?.({ userId, heldSince: heldSince(at) }) : undefined;
  const firstUsed = firsts ? firsts.used + firsts.held : 0;
  // Runs on a single analysis bought are not the period's own; asked only where the store has them and the count is past the allowance.
  const onCredit = paid > limits.monthlyAnalyses ? ((await store.onCredit?.({ userId, since })) ?? 0) : 0;
  return {
    used: Math.min(Math.max(0, paid - onCredit - firstUsed), limits.monthlyAnalyses),
    limit: limits.monthlyAnalyses,
    resetsOn: (limits.period?.end ?? nextMonthStart(at)).toISOString().slice(0, 10),
    ...(limits.plan ? { plan: limits.plan } : {}),
    ...(limits.first !== undefined ? { first: { allowance: limits.first, used: Math.min(firstUsed, limits.first) } } : {}),
  };
}

/** The store as a plain list, for tests and scripts. Same counting rules as the database store. */
export class MemoryUsageStore implements UsageStore {
  runs: { id: string; userId: string; kind: RunKind; source: string | null; at: Date; outcome: RunOutcome }[] = [];
  /** The free first analyses: one entry per run that took one. */
  firsts: { runId: string; userId: string; at: Date; status: "reserved" | "used" }[] = [];
  private made = 0;
  /** One free-analysis question at a time, as the database's lock makes it. */
  private queue: Promise<unknown> = Promise.resolve();

  async start(run: { userId: string; kind: RunKind; source?: string | null; at: Date }): Promise<string> {
    const id = `run_${++this.made}`;
    this.runs.push({ id, userId: run.userId, kind: run.kind, source: run.source ?? null, at: run.at, outcome: { status: "started" } });
    return id;
  }

  async counts(q: CountQuery): Promise<RunCounts> {
    const paid = (r: { at: Date; outcome: RunOutcome }) => paidFor(r.outcome.status, r.at, q.startedSince);
    const toward = (r: { at: Date; outcome: RunOutcome }) => countsToward(r.outcome.status, r.at, q.startedSince);
    const analyses = this.runs.filter((r) => r.kind === "analyze");
    const mine = this.runs.filter((r) => r.userId === q.userId && r.kind === q.kind && r.at >= q.windowStart);
    return {
      month: analyses.filter((r) => r.userId === q.userId && r.at >= q.monthStart && toward(r)).length,
      windowPaid: mine.filter(paid).length,
      windowAll: mine.length,
      dayAll: analyses.filter((r) => r.at >= q.dayStart && paid(r)).length,
    };
  }

  async monthUsed(q: Pick<CountQuery, "userId" | "monthStart" | "startedSince">): Promise<number> {
    return this.runs.filter((r) => r.kind === "analyze" && r.userId === q.userId && r.at >= q.monthStart && countsToward(r.outcome.status, r.at, q.startedSince)).length;
  }

  async finish(id: string, outcome: RunOutcome): Promise<void> {
    const run = this.runs.find((r) => r.id === id);
    if (run) run.outcome = outcome;
    const first = this.firsts.find((f) => f.runId === id);
    if (first) {
      if (outcome.status === "ok") first.status = "used";
      else this.firsts = this.firsts.filter((f) => f.runId !== id);
    }
  }

  async discard(id: string): Promise<void> {
    this.runs = this.runs.filter((r) => r.id !== id);
    this.firsts = this.firsts.filter((f) => f.runId !== id);
  }

  /** A hold whose run is recorded "ok" is used, whatever the hold's own row says (the database store's rule too). */
  private runOk(runId: string) {
    return this.runs.find((r) => r.id === runId)?.outcome.status === "ok";
  }

  private count(userId: string, since: Date) {
    const mine = this.firsts.filter((f) => f.userId === userId);
    const used = mine.filter((f) => f.status === "used" || this.runOk(f.runId)).length;
    const held = mine.filter((f) => f.status === "reserved" && !this.runOk(f.runId) && f.at >= since).length;
    return { used, held };
  }

  takeFirst(q: { userId: string; runId: string; at: Date; allowance: number; heldSince: Date }): Promise<boolean> {
    const turn = this.queue.then(async () => {
      // No free analysis on record, and a full analysis that gave a result: theirs is used (the migration's rule).
      if (!this.firsts.some((f) => f.userId === q.userId)) {
        const earlier = this.runs.filter((r) => r.userId === q.userId && r.kind === "analyze" && r.outcome.status === "ok").sort((a, b) => a.at.getTime() - b.at.getTime())[0];
        if (earlier) this.firsts.push({ runId: earlier.id, userId: q.userId, at: earlier.at, status: "used" });
      }
      const { used, held } = this.count(q.userId, q.heldSince);
      if (used + held >= q.allowance) return false;
      // A hold left by a run that died is cleared first; one whose run gave a result is never cleared.
      this.firsts = this.firsts.filter((f) => !(f.userId === q.userId && f.status === "reserved" && f.at < q.heldSince && !this.runOk(f.runId)));
      this.firsts.push({ runId: q.runId, userId: q.userId, at: q.at, status: "reserved" });
      return true;
    });
    this.queue = turn.catch(() => {});
    return turn;
  }

  async firstCount(q: { userId: string; heldSince: Date }): Promise<{ used: number; held: number }> {
    return this.count(q.userId, q.heldSince);
  }
}
