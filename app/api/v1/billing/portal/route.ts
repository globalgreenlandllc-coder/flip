import { createPortalHandler } from "@/lib/api/billing";
import { billingApiDeps } from "@/lib/billing/api-deps";

export const maxDuration = 30;

/** POST /api/v1/billing/portal: Stripe's own page for the person's card, invoices and cancelling (lib/api/billing.ts). */
export const POST = createPortalHandler(billingApiDeps);
