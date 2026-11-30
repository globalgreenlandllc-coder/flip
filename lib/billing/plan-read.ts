/**
 * Reading a person's plan, with everything it needs handed in: the settings in force, the connected key's mode,
 * whether they run the site, their subscriptions as stored, and (for a caller that may wait on Stripe) a refresh of
 * the plans that may be stale (refresh.ts asks Stripe about them). me.ts plugs in the real ones.
 *
 * The picture routes read the plan as stored and never ask Stripe (the check of 2026-11-30): a picture request is
 * bounded at 60 seconds and the picture service may take 40 of them, so a slow Stripe must not be what cuts off a
 * drawing that is already paid for. What is stored is what the webhook keeps current; the analysis and the pages still
 * refresh a plan that may be stale.
 *
 * Never throws for subscriptions that cannot be read: the person is then on the free plan as far as this can tell.
 */
import type { PlanSettings } from "../plans/settings";
import type { PictureLimits } from "../usage/pictures";
import { personPlan, type PersonPlan } from "./allowance";
import { buying, type StripeMode, type Sub } from "./rules";

export interface PlanReadDeps {
  settings(): Promise<PlanSettings>;
  /** The connected key's mode; null: no key. */
  mode(): StripeMode | null;
  isAdmin(userId: string): Promise<boolean>;
  /** The person's subscriptions as stored. */
  subscriptions(userId: string, mode: StripeMode): Promise<Sub[]>;
  /** Ask Stripe about the plans that may be stale, and keep its answers; true when something changed. */
  refresh(subs: Sub[], mode: StripeMode, now: Date): Promise<boolean>;
}

export async function readPlan(deps: PlanReadDeps, userId: string, now: Date, o: { refresh: boolean }): Promise<PersonPlan> {
  const settings = await deps.settings();
  const mode = deps.mode();
  const admin = await deps.isAdmin(userId);
  let subs: Sub[] = [];
  if (mode) {
    try {
      subs = await deps.subscriptions(userId, mode);
      if (o.refresh && (await deps.refresh(subs, mode, now))) subs = await deps.subscriptions(userId, mode);
    } catch (err) {
      console.error("[billing] the person's plan could not be read; the free plan stands", err instanceof Error ? err.name : err);
      subs = [];
    }
  }
  return personPlan({ settings, subs, admin, now, buying: buying({ mode, selling: settings.selling, admin }) });
}

/** The picture limits the picture routes count with: the plan as stored; Stripe is never asked here. */
export const storedPictureLimits =
  (deps: PlanReadDeps) =>
  async (userId: string, now: Date = new Date()): Promise<PictureLimits> =>
    (await readPlan(deps, userId, now, { refresh: false })).pictures;
