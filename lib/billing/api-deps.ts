/** The billing API's real surroundings: the session, the database, Stripe. (lib/api/billing.ts has the rules.) */
import { after } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { isAdminId } from "@/lib/admin/who";
import type { BillingApiDeps, WebhookRouteDeps } from "@/lib/api/billing";
import { planSettings } from "@/lib/plans/store";
import { myUsage } from "./me";
import { countInWindow, prismaBillingStore } from "./prisma-store";
import { keyInUse, missing, stripeClient, stripeConfig, stripeGateway, stripeProblem } from "./stripe";
import type { StripeEvent } from "./webhook";

export const billingApiDeps: BillingApiDeps = {
  userId: async () => (await auth()).userId,
  // The address the sign-in service holds as the person's main one, when it is verified: where Stripe sends the receipt.
  email: async () => {
    const user = await currentUser();
    const main = user?.primaryEmailAddress;
    return main && main.verification?.status === "verified" ? main.emailAddress : null;
  },
  isAdmin: (userId) => isAdminId(userId),
  config: () => stripeConfig(),
  settings: (o) => planSettings(o),
  store: prismaBillingStore,
  gateway: (config) => stripeGateway(config),
  missing,
  keyInUse,
  count: (name, userId, windowMs, now) => countInWindow(name, userId, windowMs, now),
  problem: stripeProblem,
  usage: (userId, now) => myUsage(userId, now),
  env: () => process.env,
  now: () => new Date(),
};

export const webhookDeps: WebhookRouteDeps = {
  config: () => stripeConfig(),
  verify: (raw, signature, secret) => {
    const config = stripeConfig();
    if (!config) throw new Error("no key");
    return stripeClient(config).webhooks.constructEvent(raw, signature, secret) as unknown as StripeEvent;
  },
  store: prismaBillingStore,
  gateway: (config) => stripeGateway(config),
  // Next runs this once the response has been sent (the webhook route's maxDuration still bounds it).
  after: (work) => after(work),
};
