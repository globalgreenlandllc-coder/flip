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
import { analysesLeft, usageSummary, type UsageStore, type UsageSummary } from "@/lib/usage/limits";
import { prismaUsageStore } from "@/lib/usage/prisma-store";
import type { PersonPlan } from "./allowance";
import { readPlan, storedPictureLimits, type PlanReadDeps } from "./plan-read";
import { prismaBillingStore } from "./prisma-store";
import { refreshPlans, type Asked } from "./refresh";
import { buying, type StripeMode } from "./rules";
import { stripeConfig, stripeGateway } from "./stripe";
import { usageWithCredits } from "./usage";

export const billingMode = (): StripeMode | null => stripeConfig()?.mode ?? null;

/** The usage record the app counts with: the runs, with report credits joined on when a Stripe key is connected. */
export const appUsageStore = (): UsageStore => usageWithCredits(prismaUsageStore, prismaBillingStore, billingMode());

/** Who sees a way to buy (rules.ts buying), for this person. */
export async function buyingFor(userId: string | null, settings?: PlanSettings): Promise<{ allowed: boolean; test: boolean; public: boolean; admin: boolean }> {
  const s = settings ?? (await planSettings());
  const admin = await isAdminId(userId);
  return { ...buying({ mode: billingMode(), selling: s.selling, admin }), admin };
}

/** When each plan was last asked about, kept on the process (Next builds the server in several bundles). */
const memory = globalThis as unknown as { __renoflipPlansAsked?: Asked };
const asked = (memory.__renoflipPlansAsked ??= new Map());

/** The plan reader's real surroundings (plan-read.ts). */
const planDeps: PlanReadDeps = {
  settings: () => planSettings(),
  mode: billingMode,
  isAdmin: (userId) => isAdminId(userId),
  subscriptions: (userId, mode) => prismaBillingStore.subscriptionsOf(userId, mode),
  // What is kept of the person's plans, freshened where it may be stale (refresh.ts). The tasks at Stripe are never run
  // here, while a page is being made (the re-check of 2026-11-30): only after the webhook has answered, and from Admin →
  // Payments (tasks.ts).
  refresh: async (subs, mode, now) => {
    const config = stripeConfig();
    if (!config) return false;
    const gateway = stripeGateway(config);
    return refreshPlans(prismaBillingStore, (id) => gateway.subscription(id), mode, subs, now, asked);
  },
};

/** The plan this person is on and the limits it gives, with a plan that may be stale asked of Stripe first. */
export async function myPlan(userId: string, now: Date = new Date()): Promise<PersonPlan> {
  return readPlan(planDeps, userId, now, { refresh: true });
}

/** For the picture routes: the picture limits from the plan as stored, never asking Stripe (plan-read.ts). */
export const myPictureLimits = storedPictureLimits(planDeps);

/** Where the person's allowance stands: the period's, the free first analyses, and single analyses bought. */
export async function myUsage(userId: string, now: Date = new Date()): Promise<UsageSummary> {
  const plan = await myPlan(userId, now);
  const store = appUsageStore();
  const summary = await usageSummary(store, plan.usage, userId, now);
  const credits = await store.creditsLeft?.({ userId, at: now });
  const withCredits = { ...summary, ...(credits ? { credits } : {}) };
  // With nothing left, the page says how to continue: what RenoFlip sells, open to this person or not yet.
  return { ...withCredits, ...(analysesLeft(withCredits) === 0 && plan.usage.offers ? { offers: plan.usage.offers } : {}) };
}
