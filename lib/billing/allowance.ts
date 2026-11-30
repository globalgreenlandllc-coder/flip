/**
 * What one person may run, from the plan they are on (2026-11-30):
 *
 *   free plan      the free numbers, counted over the calendar month (UTC);
 *   monthly plan   the plan's numbers, counted over the subscriber's own billing month (the period Stripe bills),
 *                  for as long as the subscription gives access (rules.ts subscriptionActive);
 *   an admin       never less than the admin's own month (lib/usage/limits.ts limitsFor), whatever they have bought.
 *
 * The numbers are the settings in force (lib/plans): a quota an admin changes reaches everyone on that plan at once.
 * Report credits are not part of this: they are used run by run, after the period's own allowance (limits.ts admit).
 *
 * Pure. The app's reading of it is me.ts.
 */
import { money, pictureLimitsOf, usageLimitsOf, type PlanSettings } from "../plans/settings";
import { limitsFor, type Offers, type UsageLimits } from "../usage/limits";
import type { PictureLimits } from "../usage/pictures";
import { activeSubscription, type Sub } from "./rules";

export interface PersonPlan {
  plan: "free" | "plan";
  admin: boolean;
  /** The subscription that gives the plan, when there is one. */
  sub: Sub | null;
  usage: UsageLimits;
  pictures: PictureLimits;
}

/** The billing month in force. Past its end with no word of the renewal yet (the days of grace), the next one is counted. */
export function periodOf(sub: Pick<Sub, "periodStart" | "periodEnd">, now: Date): { start: Date; end: Date } {
  if (now.getTime() < sub.periodEnd.getTime()) return { start: sub.periodStart, end: sub.periodEnd };
  return { start: sub.periodEnd, end: new Date(sub.periodEnd.getTime() + Math.max(86_400_000, sub.periodEnd.getTime() - sub.periodStart.getTime())) };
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
    usage = { ...usage, monthlyAnalyses: o.settings.plan.analyses, period, plan: "plan" };
    pictures = { ...pictures, monthlyPictures: o.settings.plan.pictures, monthlyStaging: o.settings.plan.staging, period };
  }
  usage = limitsFor(usage, o.admin, env);
  const offers = offersFor(o.settings, sub !== null, o.buying);
  if (offers) {
    usage = { ...usage, offers };
    if (offers.plan) pictures = { ...pictures, offer: ` The monthly plan (${offers.plan.price}) gives ${o.settings.plan.pictures} renovation pictures and ${o.settings.plan.staging} staged ones a month: see Plan & billing${offers.test ? " (test mode: no real money)" : ""}.` };
  }
  return { plan: sub ? "plan" : "free", admin: o.admin, sub, usage, pictures };
}
