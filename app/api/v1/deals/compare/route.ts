import { auth } from "@clerk/nextjs/server";
import { createCompareHandler } from "@/lib/api/deals";
import { dealFinder } from "../finder";
import { resultSealKey } from "@/lib/api/result-seal-store";
import { noteSearched } from "@/lib/usage/progress-store";
import { appZipGate, appZipSearched } from "@/lib/billing/me";

export const maxDuration = 120;

/** POST /api/v1/deals/compare. What it accepts and does is in lib/api/deals.ts and lib/data/deal-finder.ts. */
export const POST = createCompareHandler({ userId: async () => (await auth()).userId, finder: dealFinder, searched: noteSearched, marketKey: () => resultSealKey(), zipGate: appZipGate, zipSearched: appZipSearched });
