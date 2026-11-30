import { createWebhookHandler } from "@/lib/api/billing";
import { webhookDeps } from "@/lib/billing/api-deps";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST /api/billing/stripe-webhook: Stripe's signed events. Not under /api/v1, which needs a signed-in person
 * (proxy.ts): Stripe has no session, only its signature over the raw body, checked in lib/api/billing.ts. What each
 * event does is lib/billing/webhook.ts.
 */
export const POST = createWebhookHandler(webhookDeps);
