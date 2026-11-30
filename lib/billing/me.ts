/**
 * The app's own reading of the payment rules: the settings in force, the person's subscriptions, whether they are an
 * admin, the key that is connected. What the routes and pages ask instead of the bare limits.
 *
 * Nothing here throws for a database or a Stripe that cannot answer: the person is then on the free plan as far as
 * this can tell, which is what they had before anything could be bought.
 */
import { isAdminId } from "@/lib/admin/who";
import { planSettings } from "@/lib/plans/store";
import type { PlanSettings } from "@/lib/plans/settings";
import { usageSummary, type UsageStore, type UsageSummary } from "@/lib/usage/limits";
import { prismaUsageStore } from "@/lib/usage/prisma-store";
import { personPlan, type PersonPlan } from "./allowance";
import { prismaBillingStore } from "./prisma-store";
import { buying, isActiveStatus, revoked, type StripeMode, type Sub } from "./rules";
import { stripeConfig, stripeGateway } from "./stripe";
import { usageWithCredits } from "./usage";
import { handleEvent } from "./webhook";

export const billingMode = (): StripeMode | null => stripeConfig()?.mode ?? null;

/** The usage record the app counts with: the runs, with report credits joined on when a Stripe key is connected. */
export const appUsageStore = (): UsageStore => usageWithCredits(prismaUsageStore, prismaBillingStore, billingMode());

/** Who sees a way to buy (rules.ts buying), for this person. */
export async function buyingFor(userId: string | null, settings?: PlanSettings): Promise<{ allowed: boolean; test: boolean; public: boolean; admin: boolean }> {
  const s = settings ?? (await planSettings());
  const admin = await isAdminId(userId);
  return { ...buying({ mode: billingMode(), selling: s.selling, admin }), admin };
}

const HOUR_MS = 3_600_000;
const askedAt = new Map<string, number>();

/**
 * A plan whose paid month is over with no word of its renewal: Stripe is asked what became of it, once in ten minutes
 * at most, and the answer is kept as if its event had arrived. (The event normally does arrive; this is for the one
 * that was lost.) A Stripe that cannot be asked changes nothing: the days of grace cover it (rules.ts).
 */
async function refreshStale(subs: Sub[], now: Date): Promise<boolean> {
  const config = stripeConfig();
  if (!config) return false;
  let changed = false;
  for (const sub of subs) {
    if (!isActiveStatus(sub.status) || revoked(sub) || now.getTime() < sub.periodEnd.getTime() + HOUR_MS) continue;
    if (now.getTime() - (askedAt.get(sub.stripeSubscriptionId) ?? 0) < 10 * 60_000) continue;
    askedAt.set(sub.stripeSubscriptionId, now.getTime());
    try {
      const gateway = stripeGateway(config);
      const object = await gateway.subscription(sub.stripeSubscriptionId);
      const done = await handleEvent(prismaBillingStore, { id: `refresh_${sub.stripeSubscriptionId}_${now.getTime()}`, type: "customer.subscription.updated", created: Math.floor(now.getTime() / 1000), livemode: config.mode === "live", data: { object } }, gateway);
      changed ||= done.outcome === "applied";
    } catch (err) {
      console.error("[billing] a plan past its month could not be refreshed", err instanceof Error ? err.name : err);
    }
  }
  return changed;
}

/** The plan this person is on and the limits it gives. */
export async function myPlan(userId: string, now: Date = new Date()): Promise<PersonPlan> {
  const settings = await planSettings();
  const mode = billingMode();
  const admin = await isAdminId(userId);
  let subs: Sub[] = [];
  if (mode) {
    try {
      subs = await prismaBillingStore.subscriptionsOf(userId, mode);
      if (await refreshStale(subs, now)) subs = await prismaBillingStore.subscriptionsOf(userId, mode);
    } catch (err) {
      console.error("[billing] the person's plan could not be read; the free plan stands", err instanceof Error ? err.name : err);
      subs = [];
    }
  }
  return personPlan({ settings, subs, admin, now, buying: buying({ mode, selling: settings.selling, admin }) });
}

/** Where the person's month stands, with their report credits. */
export async function myUsage(userId: string, now: Date = new Date()): Promise<UsageSummary> {
  const plan = await myPlan(userId, now);
  const store = appUsageStore();
  const summary = await usageSummary(store, plan.usage, userId, now);
  const credits = await store.creditsLeft?.({ userId, at: now });
  // With the month spent and no credit left, the page says where to get more, when anything is on sale to this person.
  const spent = summary.used >= summary.limit && !credits;
  return { ...summary, ...(credits ? { credits } : {}), ...(spent && plan.usage.offers ? { offers: plan.usage.offers } : {}) };
}
