/**
 * The app's own reading of the payment rules: the settings in force, the person's subscriptions, whether they are an
 * admin, the key that is connected. What the routes and pages ask instead of the bare limits.
 *
 * Nothing here throws for a database or a Stripe that cannot answer: the person is then on the free plan as far as
 * this can tell, which is what they had before anything could be bought.
 */
import { cache } from "react";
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
import { zipChecked, zipChecks, zipGate, zipSearched, zipStanding, type CheckHeld, type TookPass, type ZipGateDeps } from "./zip-gate";
import { subscriberShare } from "@/lib/data/budget";
import { rentcastFor } from "@/lib/data/rentcast-for";

export const billingMode = (): StripeMode | null => stripeConfig()?.mode ?? null;

/** The usage record the app counts with: the runs, with report credits joined on when a Stripe key is connected. */
export const appUsageStore = (): UsageStore => usageWithCredits(prismaUsageStore, prismaBillingStore, billingMode());

/** The ZIP codes' door (zip-gate.ts) in the app's own surroundings. */
const zipGateDeps: ZipGateDeps = {
  settings: () => planSettings(),
  mode: billingMode,
  isAdmin: (userId) => isAdminId(userId),
  // The plan as stored (never asking Stripe while a search waits): its billing cycle is what the included ZIP codes are counted over.
  plan: async (userId) => {
    const plan = await readPlan(planDeps, userId, new Date(), { refresh: false });
    return plan.plan === "plan" && plan.usage.period ? { periodStart: plan.usage.period.start } : null;
  },
  store: prismaBillingStore,
  now: () => new Date(),
};
export const appZipGate = (q: { userId: string; zips: string[]; freeZip?: string | null; use?: string[]; take: boolean }) => zipGate(zipGateDeps, q);
export const appZipChecks = (q: { userId: string; homes: { id: string; zip: string | null }[] }) => zipChecks(zipGateDeps, q);
export const appZipChecked = (q: { userId: string; held: CheckHeld; done: string[]; failed: string[] }) => zipChecked(zipGateDeps, q);

/**
 * RentCast for the person asking, with a subscriber's own share of the sold-price lookups (the owner's package of
 * 2026-12-02: what the monthly plan includes needs more than one person's share of the budget gives; `plan.lookups`).
 * Never more than everyone's budget, never for an admin (their pool is their own), and with the plan out of reach the
 * share everyone has.
 */
export async function rentcastForPerson(userId: string | null) {
  const settings = await rentcastFor(userId);
  if (!settings || !userId || settings.budget.pool?.name === "admins") return settings;
  try {
    const plan = await readPlan(planDeps, userId, new Date(), { refresh: false });
    if (plan.plan !== "plan") return settings;
    return { ...settings, budget: subscriberShare(settings.budget, (await planSettings()).plan.lookups) };
  } catch {
    return settings;
  }
}
export const appZipSearched = (q: { userId: string; read: string[]; failed?: string[]; took?: TookPass[] }) => zipSearched(zipGateDeps, q);
/** What Find deals shows of a person's ZIP codes; with the records out of reach, nothing (the search itself still asks the door). */
export const appZipStanding = (userId: string) => zipStanding(zipGateDeps, userId).catch(() => null);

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

/**
 * Read once per request (React's cache: the workspace's layout and its page ask for the same person in one render, and
 * share the answer; outside a render, as in a route, every call reads).
 */
const planOnce = cache((userId: string) => readPlan(planDeps, userId, new Date(), { refresh: true }));

/**
 * The plan this person is on and the limits it gives, with a plan that may be stale asked of Stripe first. `now`: a
 * moment of the caller's own, read for it alone; without one, the request's one read.
 */
export async function myPlan(userId: string, now?: Date): Promise<PersonPlan> {
  return now ? readPlan(planDeps, userId, now, { refresh: true }) : planOnce(userId);
}

/** For the picture routes: the picture limits from the plan as stored, never asking Stripe (plan-read.ts). */
export const myPictureLimits = storedPictureLimits(planDeps);

/** Where the person's allowance stands, read once per request (as myPlan). */
const usageOnce = cache((userId: string) => usageOf(userId, undefined));

/** Where the person's allowance stands: the period's, the free first analyses, and single analyses bought. */
export async function myUsage(userId: string, now?: Date): Promise<UsageSummary> {
  return now ? usageOf(userId, now) : usageOnce(userId);
}

async function usageOf(userId: string, at: Date | undefined): Promise<UsageSummary> {
  const plan = await myPlan(userId, at);
  const now = at ?? new Date();
  const store = appUsageStore();
  const summary = await usageSummary(store, plan.usage, userId, now);
  const credits = await store.creditsLeft?.({ userId, at: now });
  const withCredits = { ...summary, ...(credits ? { credits } : {}) };
  // With nothing left, the page says how to continue: what RenoFlip sells, open to this person or not yet.
  return { ...withCredits, ...(analysesLeft(withCredits) === 0 && plan.usage.offers ? { offers: plan.usage.offers } : {}) };
}
