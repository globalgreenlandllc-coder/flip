/**
 * What one person may run, from the plan they are on (2026-11-30):
 *
 *   free plan      the free numbers, counted over the calendar month (UTC). After a plan of theirs ended in this
 *                  calendar month, from the moment it ended: runs made on the plan do not use up the free month.
 *   monthly plan   the plan's numbers, counted over the subscriber's own billing month (the period Stripe bills),
 *                  for as long as the subscription gives access (rules.ts subscriptionActive).
 *   past due       a renewal failed: no new month opens. The person keeps what was left of the last month they paid
 *                  for, until a few days after the failure (rules.ts accessEnds).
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
import { accessEnds, activeSubscription, isActiveStatus, type Sub } from "./rules";

export interface PersonPlan {
  plan: "free" | "plan";
  admin: boolean;
  /** The subscription that gives the plan, when there is one. */
  sub: Sub | null;
  usage: UsageLimits;
  pictures: PictureLimits;
}

const DAY_MS = 86_400_000;

/**
 * The stretch the plan's numbers are counted over. The billing month in force; past its end with no word of the
 * renewal yet (the days of grace), the next one. Past due: the last month that was paid for, and no new one.
 */
export function periodOf(sub: Pick<Sub, "status" | "periodStart" | "periodEnd" | "cancelAtPeriodEnd" | "lastPaymentFailedAt" | "revokedAt">, now: Date): { start: Date; end: Date } {
  const length = Math.max(DAY_MS, sub.periodEnd.getTime() - sub.periodStart.getTime());
  if (sub.status === "past_due") {
    // Stripe moved the month on when it tried to bill it; that month is not paid. What is counted is the month before.
    return { start: new Date(sub.periodStart.getTime() - length), end: new Date(accessEnds(sub as Sub)) };
  }
  if (now.getTime() < sub.periodEnd.getTime()) return { start: sub.periodStart, end: sub.periodEnd };
  return { start: sub.periodEnd, end: new Date(sub.periodEnd.getTime() + length) };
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
    const period = periodOf(sub, o.now);
    usage = { ...usage, monthlyAnalyses: o.settings.plan.analyses, period, plan: "plan", ...(sub.status === "past_due" ? { pastDue: true as const } : {}) };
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
  const offers = offersFor(o.settings, sub !== null, o.buying);
  if (offers) {
    usage = { ...usage, offers };
    if (offers.plan) pictures = { ...pictures, offer: ` The monthly plan (${offers.plan.price}) gives ${o.settings.plan.pictures} renovation pictures and ${o.settings.plan.staging} staged ones a month: see Plan & billing${offers.test ? " (test mode: no real money)" : ""}.` };
  }
  return { plan: sub ? "plan" : "free", admin: o.admin, sub, usage, pictures };
}
