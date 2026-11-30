/**
 * Asking Stripe what became of a plan, when what is kept may be stale (the review of 2026-11-30, B1 and S8):
 *   - a plan still "incomplete" a little while after it was made (events that crossed may have left it so): asked at
 *     most once a minute, for a day;
 *   - a plan whose paid month is over with no word of its renewal: asked at the end of the month, not later, and at
 *     most once in ten minutes;
 *   - a plan that moved to a new month more than two hours ago whose payment is not recorded (its invoice.paid may
 *     have been lost): at most once in ten minutes, so the new month opens once Stripe says its invoice is paid.
 * What Stripe answers is kept like what its events say (webhook.ts applySubscription), under the same lock and the
 * same "only something newer" rule, but it is not an event: nothing is added to the event table, and Admin → Payments'
 * "Last event from Stripe" is never one of these.
 *
 * Pure with respect to Stripe and the database: both are handed in. The app's use is me.ts.
 */
import { isActiveStatus, periodPaid, revoked, type StripeMode, type Sub } from "./rules";
import type { BillingStore } from "./store";
import { applySubscription } from "./webhook";

const MINUTE = 60_000;
const DAY = 86_400_000;

/** How soon this plan may be asked about again (ms), or null when there is nothing to ask. */
export function askEvery(sub: Sub, now: Date): number | null {
  if (sub.duplicateOf) return null;
  if (sub.status === "incomplete" && now.getTime() - sub.eventAt.getTime() < DAY) return MINUTE;
  if (isActiveStatus(sub.status) && !revoked(sub) && now.getTime() >= sub.periodEnd.getTime()) return 10 * MINUTE;
  if (sub.status === "active" && !revoked(sub) && !periodPaid(sub) && now.getTime() - sub.periodStart.getTime() > 2 * 60 * MINUTE) return 10 * MINUTE;
  return null;
}

/** When each plan was last asked about, per copy of the server: kept small. */
export type Asked = Map<string, number>;

export async function refreshPlans(store: BillingStore, ask: (id: string) => Promise<unknown | null>, mode: StripeMode, subs: Sub[], now: Date, asked: Asked): Promise<boolean> {
  if (asked.size > 5_000) asked.clear();
  let changed = false;
  for (const sub of subs) {
    const every = askEvery(sub, now);
    if (every === null || now.getTime() - (asked.get(sub.stripeSubscriptionId) ?? 0) < every) continue;
    asked.set(sub.stripeSubscriptionId, now.getTime());
    try {
      const object = await ask(sub.stripeSubscriptionId);
      if (!object) continue;
      const done = await store.tx((tx) => applySubscription(tx, mode, { object, at: now, source: "stripe" }));
      changed ||= done === "applied";
    } catch (err) {
      console.error("[billing] a plan could not be asked about", err instanceof Error ? err.name : err);
    }
  }
  return changed;
}
