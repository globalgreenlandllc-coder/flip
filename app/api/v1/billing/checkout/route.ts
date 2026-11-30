import { createCheckoutHandler } from "@/lib/api/billing";
import { billingApiDeps } from "@/lib/billing/api-deps";

export const maxDuration = 30;

/** POST /api/v1/billing/checkout. What it accepts and does is in lib/api/billing.ts and lib/billing/checkout.ts. */
export const POST = createCheckoutHandler(billingApiDeps);
