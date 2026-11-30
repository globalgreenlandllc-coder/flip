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
import { refreshPlans, type Asked } from "./refresh";
import { buying, type StripeMode, type Sub } from "./rules";
import { stripeConfig, stripeGateway } from "./stripe";
import { runTasks } from "./tasks";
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

/**
 * What is kept of this person's plans, freshened where it may be stale (refresh.ts), with their waiting tasks at Stripe
 * tried again (tasks.ts). Never throws: a Stripe that cannot be asked changes nothing.
 */
async function freshPlans(userId: string, mode: StripeMode, now: Date): Promise<Sub[]> {
  let subs = await prismaBillingStore.subscriptionsOf(userId, mode);
  const config = stripeConfig();
  if (!config) return subs;
  const gateway = stripeGateway(config);
  if (await refreshPlans(prismaBillingStore, (id) => gateway.subscription(id), mode, subs, now, asked)) subs = await prismaBillingStore.subscriptionsOf(userId, mode);
  await runTasks(prismaBillingStore, gateway, { userId, limit: 2 }).catch((err) => console.error("[billing] the person's tasks could not be run", err instanceof Error ? err.name : err));
  return subs;
}

/** The plan this person is on and the limits it gives. */
export async function myPlan(userId: string, now: Date = new Date()): Promise<PersonPlan> {
  const settings = await planSettings();
  const mode = billingMode();
  const admin = await isAdminId(userId);
  let subs: Sub[] = [];
  if (mode) {
    try {
      subs = await freshPlans(userId, mode, now);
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
