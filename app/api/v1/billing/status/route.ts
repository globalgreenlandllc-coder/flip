import { createStatusHandler } from "@/lib/api/billing";
import { billingApiDeps } from "@/lib/billing/api-deps";

export const dynamic = "force-dynamic";

/** GET /api/v1/billing/status?session_id=…: has Stripe's event for this payment been recorded yet (lib/api/billing.ts). */
export const GET = createStatusHandler(billingApiDeps);
