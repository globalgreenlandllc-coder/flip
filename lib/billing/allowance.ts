/**
 * What one person may run, from the plan they are on (2026-11-30):
 *
 *   free plan      the free numbers, counted over the calendar month (UTC). After a plan of theirs ended in this
 *                  calendar month, from the moment it ended: runs made on the plan do not use up the free month.
 *   monthly plan   the plan's numbers, counted over the subscriber's own billing month (the period Stripe bills),
 *                  for as long as the subscription gives access (rules.ts subscriptionActive).
 *   not yet paid   at a renewal Stripe moves the plan to the new month while it is still "active" and takes the
 *                  payment about an hour later: the new month opens only once that payment is recorded (rules.ts
 *                  periodPaid). Until then the person keeps what was left of the last month they paid for.
 *   past due       a renewal failed: no new month opens. The person keeps what was left of the last month they paid
 *                  for, until a few days after the first failure (rules.ts accessEnds).
 *   an admin       never less than the admin's own month (lib/usage/limits.ts limitsFor), whatever they have bought.
 *
 * The numbers are the settings in force (lib/plans): a quota an admin changes reaches everyone on that plan at once.
 * Report credits are not part of this: they are used run by run, after the period's own allowance (limits.ts admit).
 *
 * Pure. The app's reading of it is me.ts.
 */
import { money, pictureLimitsOf, usageLimitsOf, type PlanSettings } from "../plans/settings";
import { limitsFor, monthStart, nextMonthStart, type Offers, type UsageLimits } from "../usage/limits";
import type { PictureLimits } from "../usage/pictures";
import { accessEnds, activeSubscription, isActiveStatus, periodPaid, planBlocker, type PlanBlock, type Sub } from "./rules";

export interface PersonPlan {
  plan: "free" | "plan";
  admin: boolean;
  /** The subscription that gives the plan, when there is one. */
  sub: Sub | null;
  /** A plan of theirs still open at Stripe that gives nothing now: no new plan can be started until it is settled. */
  blocked: { sub: Sub; why: Exclude<PlanBlock, "active"> } | null;
  usage: UsageLimits;
  pictures: PictureLimits;
}

const DAY_MS = 86_400_000;

/** How soon a page may say the count starts again while a renewal's payment is being taken. */
const RENEWING_MS = 10 * 60_000;

type PeriodSub = Pick<Sub, "status" | "periodStart" | "periodEnd" | "cancelAtPeriodEnd" | "paymentFailedAt" | "revokedAt" | "stripeCreatedAt" | "paidPeriodStart" | "paidThrough">;

/**
 * The stretch the plan's numbers are counted over, and whether it is a month not yet paid for.
 *   - The billing month in force, when it is paid for (rules.ts periodPaid).
 *   - Past its end with no word of the renewal yet (the days of grace): still that month. A new month opens only
 *     once it is paid.
 *   - Not paid yet (a renewal whose payment is being taken), or past due: the last month that was paid for, and no
 *     new one. Its start is the one recorded with its payment; when none was recorded, a month's length before the
 *     unpaid one (which counts more runs, never fewer).
 */
export function periodOf(sub: PeriodSub, now: Date): { start: Date; end: Date; unpaid: boolean } {
  const length = Math.max(DAY_MS, sub.periodEnd.getTime() - sub.periodStart.getTime());
  if (sub.status === "past_due" || !periodPaid(sub)) {
    const recorded = sub.paidPeriodStart && sub.paidPeriodStart.getTime() <= sub.periodStart.getTime() ? sub.paidPeriodStart : null;
    const start = recorded ?? new Date(sub.periodStart.getTime() - length);
    const end = sub.status === "past_due" ? new Date(accessEnds(sub)) : new Date(now.getTime() + RENEWING_MS);
    return { start, end, unpaid: true };
  }
  if (now.getTime() < sub.periodEnd.getTime()) return { start: sub.periodStart, end: sub.periodEnd, unpaid: false };
  return { start: sub.periodStart, end: new Date(Math.max(accessEnds(sub), now.getTime() + RENEWING_MS)), unpaid: false };
}

/**
 * When a plan of this person stopped giving access, if it did so within this calendar month (so the free month counts
 * from there). A plan that never gave access (never paid, a duplicate) changes nothing.
 */
export function planEndedAt(subs: Sub[], now: Date): Date | null {
  const from = monthStart(now).getTime();
  let latest: number | null = null;
  for (const s of subs) {
    if (s.duplicateOf || s.status === "incomplete" || s.status === "incomplete_expired") continue;
    let end: number;
    if (s.revokedAt && s.revokedAt.getTime() >= s.periodStart.getTime()) end = s.revokedAt.getTime();
    // Stopped before its month was over (cancelled at once, or Stripe gave up on it): when RenoFlip heard so.
    else if (!isActiveStatus(s.status)) end = Math.min(accessEnds(s), s.eventAt.getTime());
    else end = accessEnds(s);
    if (end >= from && end <= now.getTime()) latest = Math.max(latest ?? 0, end);
  }
  return latest === null ? null : new Date(latest);
}

/** What this person could buy, where anything is on sale to them: a report always, the plan unless they have it. */
export function offersFor(settings: PlanSettings, subscribed: boolean, buying: { allowed: boolean; test: boolean }): Offers | undefined {
  if (!buying.allowed) return undefined;
  return {
    href: "/app/billing",
    report: { price: money(settings.report.priceCents), analyses: settings.report.analyses },
    plan: subscribed ? null : { price: money(settings.plan.priceCents), analyses: settings.plan.analyses },
    test: buying.test,
  };
}

export function personPlan(o: { settings: PlanSettings; subs: Sub[]; admin: boolean; now: Date; buying: { allowed: boolean; test: boolean }; env?: Record<string, string | undefined> }): PersonPlan {
  const env = o.env ?? process.env;
  const sub = activeSubscription(o.subs, o.now);
  let usage = usageLimitsOf(o.settings, env);
  let pictures = pictureLimitsOf(o.settings, env);
  if (sub) {
    const { start, end, unpaid } = periodOf(sub, o.now);
    const period = { start, end };
    const state = sub.status === "past_due" ? { pastDue: true as const } : unpaid ? { renewing: true as const } : {};
    usage = { ...usage, monthlyAnalyses: o.settings.plan.analyses, period, plan: "plan", ...state };
    pictures = { ...pictures, monthlyPictures: o.settings.plan.pictures, monthlyStaging: o.settings.plan.staging, period };
  } else {
    // A plan that ended this calendar month: the free month counts from when it ended (the review of 2026-11-30).
    const ended = planEndedAt(o.subs, o.now);
    if (ended) {
      const period = { start: ended, end: nextMonthStart(o.now) };
      usage = { ...usage, period };
      pictures = { ...pictures, period };
    }
  }
  usage = limitsFor(usage, o.admin, env);
  const blocker = planBlocker(o.subs, o.now);
  const blocked = blocker && blocker.why !== "active" ? { sub: blocker.sub, why: blocker.why } : null;
  // The plan is offered only to someone who could start one (no plan of theirs still open at Stripe).
  const offers = offersFor(o.settings, sub !== null || blocked !== null, o.buying);
  if (offers) {
    usage = { ...usage, offers };
    if (offers.plan) pictures = { ...pictures, offer: ` The monthly plan (${offers.plan.price}) gives ${o.settings.plan.pictures} renovation pictures and ${o.settings.plan.staging} staged ones a month: see Plan & billing${offers.test ? " (test mode: no real money)" : ""}.` };
  }
  return { plan: sub ? "plan" : "free", admin: o.admin, sub, blocked, usage, pictures };
}
