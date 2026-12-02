import { auth } from "@clerk/nextjs/server";
import { createCheckHandler } from "@/lib/api/deals";
import { dealFinder } from "../finder";
import { resultSealKey } from "@/lib/api/result-seal-store";
import { appZipChecked, appZipChecks, appZipGate } from "@/lib/billing/me";

export const maxDuration = 120;

/** POST /api/v1/deals/check. What it accepts and does is in lib/api/deals.ts and lib/data/deal-finder.ts. */
export const POST = createCheckHandler({ userId: async () => (await auth()).userId, finder: dealFinder, marketKey: () => resultSealKey(), zipGate: appZipGate, zipChecks: appZipChecks, zipChecked: appZipChecked });
